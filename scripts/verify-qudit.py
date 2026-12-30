"""Offline independent check of JS outputs with Qiskit. No cloud account."""
import json
import subprocess
from importlib.metadata import version
from pathlib import Path
import numpy as np
from qiskit import qasm3, transpile
from qiskit.quantum_info import Statevector

def cases():
    for d in range(3,10):
        for j in range(d):
            for op in ["X","Z","F","R"]:
                g = {"op":op}
                if op=="R":
                    g.update(a=d-1,b=0,theta=1.2,phi=-0.43)
                yield dict(d=d,initial=[j],gates=[g])
        for target in [0,1]:
            yield dict(d=d,registers=2,initial=[d-1,1],gates=[
                {"op":"F","target":1-target},{"op":"SUM","target":target},
                {"op":"R","target":target,"a":0,"b":d-1,"theta":0.34,"phi":1.1},
                {"op":"Z","target":1-target},{"op":"X","target":target}])

def main():
    inputs=list(cases())
    js = """import {runQudit} from './api/_lib/qudit.mjs';
    import {readFileSync} from 'node:fs';
    for(const row of JSON.parse(readFileSync(0,'utf8'))) console.log(JSON.stringify(runQudit(row)));"""
    results=subprocess.run(["node","--input-type=module","-e",js],input=json.dumps(inputs),
        text=True,capture_output=True,check=True,cwd=Path(__file__).resolve().parents[1])
    worst=0
    worst_leak=0
    for case,line in zip(inputs,results.stdout.splitlines(),strict=True):
        out=json.loads(line)
        qc=qasm3.loads(out["qasm"]).remove_final_measurements(inplace=False)
        expected=np.zeros(2**out["qubits"],dtype=complex)
        valid=[]
        for row in out["outcomes"]:
            i=int(row["bits"],2)
            expected[i]=complex(*row["amplitude"])
            valid.append(i)
        actual=Statevector.from_instruction(qc).data
        error=np.max(abs(actual-expected))
        leaked=np.sum(np.abs(np.delete(actual,valid))**2)
        if not (error<1e-8 and leaked<1e-12):
            raise AssertionError((case,error,leaked))
        worst=max(worst,error)
        worst_leak=max(worst_leak,leaked)
        if case.get("registers")==2 and case["d"] in [3,9] and case["gates"][1]["target"]==1:
            basic=transpile(qc,basis_gates=["rz","sx","x","cx"],optimization_level=1,seed_transpiler=13)
            print("Example d =",case["d"],"CX:",basic.count_ops().get("cx"),"depth:",basic.depth(),flush=True)
    print("Qiskit",version("qiskit"),"cases:",len(inputs),"max error:",worst,"max ideal leakage:",worst_leak)

if __name__=="__main__":
    main()
