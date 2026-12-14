// Job diário: puxa os envios pela API v2 do Kobo e atualiza o que mudou
// (edições e validações não disparam o webhook). Agendar no cron do servidor:
//   0 3 * * *  cd /app && npm run kobo:reconciliar
// Na Vercel quem agenda é o vercel.json (rota /api/v1/cron/kobo-reconciliar).
import database from "../infra/database.js";
import { reconciliarKobo } from "../lib/jobs.js";

try {
  console.log(await reconciliarKobo(database));
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
await database.end();
