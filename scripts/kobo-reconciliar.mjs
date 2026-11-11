// Job diário: puxa os envios pela API v2 do Kobo e atualiza o que mudou
// (edições e validações não disparam o webhook). Agendar no cron do servidor:
//   0 3 * * *  cd /app && npm run kobo:reconciliar
import database from "../infra/database.js";
import { reconciliar } from "../lib/kobo.js";
import { atualizarViews } from "../lib/views.js";

const { rows } = await database.query(
  "INSERT INTO importacao_execucao (tipo) VALUES ('kobo_reconciliacao') RETURNING id",
);
try {
  const total = await reconciliar(database);
  await atualizarViews(database, { analisar: true });
  await database.query(
    "UPDATE importacao_execucao SET concluida_em = now(), relatorio = $2 WHERE id = $1",
    [rows[0].id, total],
  );
  console.log(total);
} catch (e) {
  await database.query(
    "UPDATE importacao_execucao SET problemas = $2 WHERE id = $1",
    [rows[0].id, { erro: e.message }],
  );
  console.error(e.message);
  process.exitCode = 1;
}
await database.end();
