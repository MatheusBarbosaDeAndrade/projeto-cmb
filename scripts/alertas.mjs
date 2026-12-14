// Job diário: gera alertas de demandas paradas além do prazo.
// Na Vercel quem agenda é o vercel.json (rota /api/v1/cron/alertas).
import database from "../infra/database.js";
import { gerarAlertas } from "../lib/jobs.js";

const { alertas_novos } = await gerarAlertas(database);
console.log(`${alertas_novos} alertas novos`);
await database.end();
