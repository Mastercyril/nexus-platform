/** Game Maker wake check. Does not call QAI. */
export default function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.status(200).json({ ok: true, warm: true, ready: true });
}
