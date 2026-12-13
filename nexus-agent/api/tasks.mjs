import { handleApi } from "../lib/handlers.mjs";
import { delegate } from "../lib/node-adapter.mjs";

export const config = { maxDuration: 300 };

export default function handler(req, res) {
  return delegate(req, res, (request) => handleApi(request));
}
