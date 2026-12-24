#!/usr/bin/env python3
"""Decoder for quantum runtime job result exports (13th Chamber evidence review).

Stdlib-only port of the Runtime v22 ``quantum_utils/decode_job_results.py``.
The v22 original imported numpy; this version reads the same payloads with the
standard library only, and fixes two gaps found while verifying the v22 ZIP:

- SamplerV2: only the first PUB and its first BitArray field were decoded.
  All PUBs and all BitArray fields are decoded here; a field name repeated
  across PUBs has its counts merged.

Formats:
- SamplerV2 ``__type__``/``__value__`` BitArray payloads (zlib + base64 .npy uint8 arrays).
- v0.2 schema bool arrays (base64 packed bits, numpy packbits big bit order).

Usage: python3 decode_job_results.py <job-result.json> [output_counts.json]
This decodes exported results only. It never submits jobs or contacts hardware.
"""
from __future__ import annotations

import ast
import base64
import io
import json
import struct
import sys
import zipfile
import zlib


def _read_npy_uint8(raw: bytes):
    """Minimal .npy reader for uint8 arrays. Returns (shape, flat list of ints)."""
    if raw[:6] != b"\x93NUMPY":
        raise ValueError("BitArray payload is not a .npy array")
    major = raw[6]
    if major == 1:
        hlen = struct.unpack("<H", raw[8:10])[0]
        start = 10
    else:
        hlen = struct.unpack("<I", raw[8:12])[0]
        start = 12
    header = ast.literal_eval(raw[start:start + hlen].decode("latin1"))
    descr = header.get("descr")
    if descr not in ("|u1", "<u1", ">u1", "uint8"):
        raise ValueError(f"unsupported BitArray dtype {descr}")
    shape = tuple(header.get("shape") or ())
    data = raw[start + hlen:]
    if header.get("fortran_order") and len(shape) > 1:
        # column-major -> row-major
        size = 1
        for s in shape:
            size *= s
        strides = []
        acc = 1
        for s in shape:
            strides.append(acc)
            acc *= s
        flat = []
        for idx in range(size):
            rem, src = idx, 0
            coords = []
            for s in reversed(shape):
                coords.append(rem % s)
                rem //= s
            coords.reverse()
            for c, st in zip(coords, strides):
                src += c * st
            flat.append(data[src])
        data = flat
    return shape, list(data)


def _rows(shape, flat):
    if not shape:
        return []
    width = 1
    for s in shape[1:]:
        width *= s
    if len(shape) == 1:
        return [flat]
    return [flat[i * width:(i + 1) * width] for i in range(shape[0])]


def _add(counts, key):
    counts[key] = counts.get(key, 0) + 1


def _decode_sampler_v2(d):
    val = d.get("__value__", d)
    pubs = val.get("pub_results") or val.get("results") or []
    out = {}
    for pv in pubs:
        pv = pv.get("__value__", pv) if isinstance(pv, dict) else {}
        data = pv.get("data", {}) if isinstance(pv, dict) else {}
        data = data.get("__value__", data) if isinstance(data, dict) else {}
        fields = data.get("fields", {}) if isinstance(data, dict) else {}
        for fname, fval in fields.items():
            if not isinstance(fval, dict) or fval.get("__type__") != "BitArray":
                continue
            bv = fval["__value__"]
            num_bits = int(bv["num_bits"])
            raw = zlib.decompress(base64.b64decode(bv["array"]["__value__"]))
            if raw[:2] == b"PK":  # np.savez archive
                with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                    raw = zf.read(zf.namelist()[0])
            shape, flat = _read_npy_uint8(raw)
            counts = out.setdefault(fname, {})
            for row in _rows(shape, flat):
                bits = "".join(bin(int(b))[2:].zfill(8) for b in row)[-num_bits:]
                _add(counts, bits)
    return out


def _decode_v02(d):
    out = {}
    for item in d.get("data", []):
        for reg, v in item.get("results", {}).items():
            shape = v["shape"]
            raw = base64.b64decode(v["data"])
            n = shape[0] * shape[1]
            bits = []
            for byte in raw:
                for shift in range(7, -1, -1):  # big bit order, same as numpy.unpackbits
                    bits.append((byte >> shift) & 1)
            bits = bits[:n]
            width = shape[1]
            counts = out.setdefault(reg, {})
            for i in range(shape[0]):
                _add(counts, "".join(str(b) for b in bits[i * width:(i + 1) * width]))
    return out


def decode(path):
    with open(path, encoding="utf-8") as fh:
        d = json.load(fh)
    out = _decode_sampler_v2(d)
    if out:
        return out
    if "schema_version" in d:
        return _decode_v02(d)
    return {}


if __name__ == "__main__":
    res = decode(sys.argv[1])
    out = sys.argv[2] if len(sys.argv) > 2 else sys.argv[1].replace(".json", "_counts.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(res, fh, indent=1)
    print(json.dumps({k: {"shots": sum(v.values()), "distinct_states": len(v),
                          "top5": dict(sorted(v.items(), key=lambda x: -x[1])[:5])} for k, v in res.items()}, indent=1))
