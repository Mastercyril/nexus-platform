#!/usr/bin/env python3
"""Universal Codex math tools for qai2-codex-evolve (pure Python stdlib).

Formulas (13th Chamber LLC Universal Codex):
  Codex:   theta_i = bit_i * pi/2 + g_f * pi/8           (g_f = 1.058 default)
  State:   R_y(theta)|0> = cos(theta/2)|0> + sin(theta/2)|1>
  QSAM:    theta_i = b_i * pi/2 + g_i * pi/8,  g_i = 1/(w_i^2 + 0.1), w_i = (i+1)/n
  Decode:  bit_i = clip(round((theta_i - g*pi/8) / (pi/2)), {0, 1})
  Pi map:  catalog entry i (1-based) -> digit i of pi, leading 3 = position 1
  Knot:    Delta_41(t) = -t + 3 - t^-1   (figure-eight knot 4_1)
"""
from __future__ import annotations

import cmath
import math

G_F_DEFAULT = 1.058
PHI = (1 + math.sqrt(5)) / 2


# ---------------------------------------------------------------- pi digits
def pi_digits(count: int) -> str:
    """Return the first `count` decimal digits of pi, including the leading 3.

    Uses Machin's formula pi/4 = 4*arctan(1/5) - arctan(1/239) with exact
    integer fixed-point arithmetic, so the result is deterministic.
    """
    if count < 1:
        return ""
    guard = 15
    scale = 10 ** (count + guard)

    def arctan_inv(x: int) -> int:
        x2 = x * x
        term = scale // x
        total = term
        k = 1
        sign = -1
        while term:
            term //= x2
            total += sign * (term // (2 * k + 1))
            sign = -sign
            k += 1
        return total

    pi_scaled = 4 * (4 * arctan_inv(5) - arctan_inv(239))
    digits = str(pi_scaled // 10 ** guard)
    return digits[:count].ljust(count, "0")


PI_REFERENCE_PREFIX = "31415926535897932384626433832795028841971693993751058209749445923078164062862089986280348253421170679"


def pi_digit_map(names, start: int = 1):
    """Sequential pi-digit mapper: entry i (1-based) gets digit i of pi.

    `start` lets a catalog continue from a later pi position.
    """
    names = list(names)
    if start < 1:
        raise ValueError("start must be >= 1")
    digits = pi_digits(start - 1 + len(names))
    out = []
    for offset, name in enumerate(names):
        pos = start + offset
        out.append({"index": offset + 1, "pi_position": pos, "pi_digit": int(digits[pos - 1]), "name": name})
    return out


# ---------------------------------------------------------------- Fibonacci
def fibonacci(n: int) -> int:
    """F(1) = 1, F(2) = 1, F(n) = F(n-1) + F(n-2); F(0) = 0."""
    if n < 0:
        raise ValueError("n must be >= 0")
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a


def fibonacci_sequence(count: int):
    return [fibonacci(i) for i in range(1, count + 1)]


def fibonacci_ratios(count: int):
    """F(i+1)/F(i) for i = 1..count, approaching phi."""
    return [fibonacci(i + 1) / fibonacci(i) for i in range(1, count + 1)]


def fibonacci_mod10(count: int):
    """F(i) mod 10 for i = 1..count (Pisano period 60)."""
    return [fibonacci(i) % 10 for i in range(1, count + 1)]


# ---------------------------------------------------------------- knots
def alexander_figure_eight(t):
    """Delta_41(t) = -t + 3 - t^-1 for the figure-eight knot 4_1."""
    if t == 0:
        raise ValueError("t must be nonzero")
    return -t + 3 - 1 / t


def alexander_trefoil(t):
    """Delta_31(t) = t - 1 + t^-1 for the trefoil knot 3_1 (comparison)."""
    if t == 0:
        raise ValueError("t must be nonzero")
    return t - 1 + 1 / t


def figure_eight_on_circle(theta: float) -> float:
    """Delta_41(exp(i*theta)) = 3 - 2*cos(theta), which is real."""
    return 3 - 2 * math.cos(theta)


def figure_eight_index_phases(count: int):
    """theta = 2*pi*i/8 for i = 1..count (8-sector cycle)."""
    return [figure_eight_on_circle(2 * math.pi * i / 8) for i in range(1, count + 1)]


def figure_eight_pi_digit_phases(count: int):
    """theta = 2*pi*d_i/10 using the sequential pi digits."""
    return [figure_eight_on_circle(2 * math.pi * int(d) / 10) for d in pi_digits(count)]


def figure_eight_checks():
    det = abs(alexander_figure_eight(-1))
    at_one = alexander_figure_eight(1)
    circle = alexander_figure_eight(cmath.exp(1j * 0.7))
    return {
        "polynomial": "-t + 3 - t^-1",
        "delta_at_1": at_one,
        "determinant_abs_delta_at_-1": det,
        "circle_matches_3_minus_2cos": abs(circle.real - figure_eight_on_circle(0.7)) < 1e-12 and abs(circle.imag) < 1e-12,
        "ok": abs(at_one - 1) < 1e-12 and abs(det - 5) < 1e-12,
    }


# ---------------------------------------------------------------- Codex / QSAM
def _as_bits(bits):
    if isinstance(bits, str):
        bits = list(bits.replace(" ", ""))
    out = []
    for b in bits:
        b = int(b)
        if b not in (0, 1):
            raise ValueError("bits must be 0 or 1")
        out.append(b)
    return out


def codex_encode(bits, g_f: float = G_F_DEFAULT):
    """theta_i = bit_i * pi/2 + g_f * pi/8."""
    return [b * math.pi / 2 + g_f * math.pi / 8 for b in _as_bits(bits)]


def qsam_gains(n: int):
    """g_i = 1/(w_i^2 + 0.1), w_i = (i+1)/n for i = 0..n-1."""
    if n < 1:
        return []
    gains = []
    for i in range(n):
        w = (i + 1) / n
        gains.append(1 / (w * w + 0.1))
    return gains


def qsam_encode(bits):
    bits = _as_bits(bits)
    gains = qsam_gains(len(bits))
    return [b * math.pi / 2 + g * math.pi / 8 for b, g in zip(bits, gains)], gains


def decode_angles(thetas, gains):
    """Published decode: bit = clip(round((theta - g*pi/8)/(pi/2)), {0,1})."""
    thetas = list(thetas)
    gains = list(gains)
    if len(thetas) != len(gains):
        raise ValueError("thetas and gains must have the same length")
    out = []
    for theta, g in zip(thetas, gains):
        x = (theta - g * math.pi / 8) / (math.pi / 2)
        out.append(max(0, min(1, int(math.floor(x + 0.5)))))
    return out


def codex_decode(thetas, g_f: float = G_F_DEFAULT):
    return decode_angles(thetas, [g_f] * len(thetas))


def qsam_decode(thetas, gains=None):
    if gains is None:
        gains = qsam_gains(len(thetas))
    return decode_angles(thetas, gains)


def p_one(theta: float) -> float:
    """P(|1>) = sin^2(theta/2) for R_y(theta)|0>."""
    return math.sin(theta / 2) ** 2


def roundtrip_report(bits, mode: str = "codex", g_f: float = G_F_DEFAULT):
    bits = _as_bits(bits)
    if mode == "qsam":
        thetas, gains = qsam_encode(bits)
        decoded = qsam_decode(thetas, gains)
    else:
        mode = "codex"
        thetas = codex_encode(bits, g_f)
        gains = [g_f] * len(bits)
        decoded = codex_decode(thetas, g_f)
    return {
        "mode": mode,
        "bits": bits,
        "gains": [round(g, 9) for g in gains],
        "theta": [round(t, 9) for t in thetas],
        "p_one": [round(p_one(t), 9) for t in thetas],
        "decoded": decoded,
        "roundtrip_ok": decoded == bits,
    }


def text_to_bits(text: str) -> str:
    return "".join(format(b, "08b") for b in text.encode("utf-8"))


# ---------------------------------------------------------------- Pi-Codex digits 1..9
PI_CODEX = math.pi * PHI  # pi_codex_1to9.py: PI_CODEX = pi * phi


def digit_weight(d: int) -> float:
    """pi_codex_1to9.py: w = frac(frac(d*phi) * pi*phi), floored at 1e-9."""
    if not 1 <= d <= 9:
        raise ValueError("digit must be 1..9")
    raw = math.modf(d * PHI)[0]
    mixed = math.modf(raw * PI_CODEX)[0]
    return max(mixed, 1e-9)


def digit_to_bits(d: int, width: int = 4) -> str:
    """pi_codex_1to9.py: digit 1..9 as fixed 4-bit binary."""
    if not 1 <= d <= 9:
        raise ValueError("digit must be 1..9")
    return format(d, f"0{width}b")


def pi_codex_angles_for_digit(d: int, width: int = 4):
    """digit -> bits -> QSAM angles with cosmo = digit_weight(d) * (PI_CODEX / pi) = digit_weight(d) * phi."""
    bits = digit_to_bits(d, width)
    cosmo = digit_weight(d) * (PI_CODEX / math.pi)
    n = max(len(bits), 1)
    out = []
    for i, ch in enumerate(bits):
        w = (i + 1) / n
        g = cosmo / (w * w + 0.1)
        out.append((1.0 if ch == "1" else 0.0) * math.pi / 2 + g * math.pi / 8)
    return out


def jones_figure_eight(q):
    """Figure-eight Jones polynomial from 'The Pi-Codex' note: V(q) = q^-2 - q^-1 + 1 - q + q^2."""
    if q == 0:
        raise ValueError("q must be nonzero")
    return q ** -2 - q ** -1 + 1 - q + q ** 2


def self_test():
    checks = []

    def check(name, ok, detail=""):
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    d = pi_digits(len(PI_REFERENCE_PREFIX))
    check("pi digits match reference prefix", d == PI_REFERENCE_PREFIX, d[:20])
    m = pi_digit_map(["Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn"])
    got = [r["pi_digit"] for r in m]
    check("pi sequential mapper Sun..Saturn = 3,1,4,1,5,9,2", got == [3, 1, 4, 1, 5, 9, 2], str(got))
    check("Fibonacci sequence", fibonacci_sequence(10) == [1, 1, 2, 3, 5, 8, 13, 21, 34, 55])
    check("Fibonacci ratio -> phi", abs(fibonacci_ratios(40)[-1] - PHI) < 1e-9)
    seq = fibonacci_mod10(120)
    check("Pisano mod 10 period 60", seq[:60] == seq[60:])
    fc = figure_eight_checks()
    check("figure-eight 4_1 Alexander Delta(1)=1, |Delta(-1)|=5", fc["ok"] and fc["circle_matches_3_minus_2cos"])
    check("Pi-Codex digit bits 1..9 are 4-bit binary", [digit_to_bits(d) for d in range(1, 10)] == [format(d, "04b") for d in range(1, 10)])
    check("Pi-Codex weights in (0, 1]", all(0 < digit_weight(d) <= 1 for d in range(1, 10)))
    jq = jones_figure_eight(cmath.exp(2j * math.pi / 5))
    check("figure-eight Jones V(1) = 1", abs(jones_figure_eight(1) - 1) < 1e-12, f"V(exp(2 pi i/5)) = {jq:.6f}")
    patterns = ["0", "1", "01", "10", "010110", "11110000", text_to_bits("QAI2 Codex"), "0" * 64, "1" * 64]
    ok_c = all(roundtrip_report(p, "codex")["roundtrip_ok"] for p in patterns)
    ok_q = all(roundtrip_report(p, "qsam")["roundtrip_ok"] for p in patterns)
    ok_g = all(roundtrip_report(p, "codex", g)["roundtrip_ok"] for p in patterns for g in (0.0, 0.5, 1.9, -1.9))
    check("Codex bit-to-angle roundtrip", ok_c and ok_g)
    check("QSAM weighted roundtrip", ok_q)
    return {"passed": sum(c["ok"] for c in checks), "total": len(checks), "checks": checks}


if __name__ == "__main__":
    import json
    import sys

    args = sys.argv[1:]
    if not args or args[0] == "self-test":
        res = self_test()
        print(json.dumps(res, indent=2))
        sys.exit(0 if res["passed"] == res["total"] else 1)
    cmd = args[0]
    if cmd == "pi-map":
        print(json.dumps(pi_digit_map(args[1:] or ["Sun", "Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn"]), indent=2))
    elif cmd == "fibonacci":
        n = int(args[1]) if len(args) > 1 else 12
        print(json.dumps({"sequence": fibonacci_sequence(n), "ratios": fibonacci_ratios(n), "mod10": fibonacci_mod10(n)}, indent=2))
    elif cmd == "figure8":
        print(json.dumps(figure_eight_checks(), indent=2))
    elif cmd in ("encode", "qsam"):
        bits = args[1] if len(args) > 1 else "0101"
        if not set(bits) <= {"0", "1"}:
            bits = text_to_bits(bits)
        print(json.dumps(roundtrip_report(bits, "qsam" if cmd == "qsam" else "codex"), indent=2))
    else:
        print("usage: codex_math.py [self-test|pi-map NAMES...|fibonacci N|figure8|encode BITS|qsam BITS]")
        sys.exit(2)
