// Jobs diários. Chamados pelos scripts (cron do servidor) e pela rota
// /api/v1/cron/[tarefa] (Vercel Cron) — a mesma lógica nos dois caminhos.
import { reconciliar } from "./kobo.js";
import { atualizarViews } from "./views.js";
import { verificarAlertas } from "./demandas.js";

// Puxa os envios pela API v2 do Kobo e atualiza o que mudou (edições e
// validações não disparam o webhook). Registra a execução em importacao_execucao.
export async function reconciliarKobo(db) {
  const { rows } = await db.query(
    "INSERT INTO importacao_execucao (tipo) VALUES ('kobo_reconciliacao') RETURNING id",
  );
  try {
    const total = await reconciliar(db);
    await atualizarViews(db, { analisar: true });
    await db.query(
      "UPDATE importacao_execucao SET concluida_em = now(), relatorio = $2 WHERE id = $1",
      [rows[0].id, total],
    );
    return total;
  } catch (e) {
    await db.query(
      "UPDATE importacao_execucao SET problemas = $2 WHERE id = $1",
      [rows[0].id, { erro: e.message }],
    );
    throw e;
  }
}

// Demandas paradas além do prazo -> alertas.
export async function gerarAlertas(db) {
  return { alertas_novos: await verificarAlertas(db) };
}

export const JOBS = {
  "kobo-reconciliar": reconciliarKobo,
  alertas: gerarAlertas,
};
