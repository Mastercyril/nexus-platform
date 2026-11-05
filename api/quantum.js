// Server route for the Quantum Calculator.
// simulate runs the local TypeScript engine. ibm calls IBM Quantum only when
// IBM_QUANTUM_TOKEN (or QISKIT_IBM_TOKEN) is set in the server environment.
import { handleQuantum } from "./_lib/quantum-route.js";

export default function handler(req, res) {
  return handleQuantum(req, res);
}
