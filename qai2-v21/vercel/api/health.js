import { publicHealth } from "../../../src/lib/public-surface.ts";

export default function handler(_req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json(publicHealth(process.env));
}
