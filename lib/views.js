// Atualiza as views materializadas do mapa (chamado a cada importação).
export async function atualizarViews(db) {
  await db.query("REFRESH MATERIALIZED VIEW mv_bairro_resumo");
  await db.query("REFRESH MATERIALIZED VIEW mv_secao_resumo");
}
