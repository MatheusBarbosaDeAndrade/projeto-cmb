import crypto from "node:crypto";
import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { JOBS } from "lib/jobs.js";

// Jobs diários disparados pelo Vercel Cron (ver vercel.json). A Vercel manda
// "Authorization: Bearer <CRON_SECRET>"; sem CRON_SECRET configurado a rota
// fica fechada. No servidor próprio os mesmos jobs rodam pelos scripts.
function segredoOk(req) {
  const esperado = process.env.CRON_SECRET || "";
  if (!esperado) return false;
  const a = Buffer.from(String(req.headers.authorization || ""));
  const b = Buffer.from(`Bearer ${esperado}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default rota({
  GET: {
    publico: true,
    fn: async (req) => {
      if (!segredoOk(req)) throw new ErroHttp(401, "Não autorizado");
      const job = JOBS[req.query.tarefa];
      if (!job) throw new ErroHttp(404, "Tarefa desconhecida");
      return { tarefa: req.query.tarefa, resultado: await job(database) };
    },
  },
});
