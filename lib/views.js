// Tabelas lidas pelas views do mapa. Depois de uma carga grande (TSE, migração,
// planilha) as estatísticas do planejador ficam desatualizadas e o REFRESH pode
// escolher um plano ruim: com 2,3 milhões de linhas do TSE recém-inseridas, o
// mv_secao_resumo passou de 2 s para mais de 12 min. `candidato_acompanhado` é
// pequena demais para o autovacuum analisar sozinho, e foi ela que enganou o plano.
const TABELAS_DAS_VIEWS = [
  "votacao_secao",
  "secao",
  "local_votacao",
  "candidato_acompanhado",
  "bairro",
  "pessoa",
  "cadastro",
  "origem",
];

// Atualiza as views materializadas do mapa (chamado a cada importação).
// `analisar: true` roda ANALYZE antes. Use depois de cargas em lote; para uma
// gravação avulsa (um cadastro, um envio do Kobo) não é preciso.
export async function atualizarViews(db, { analisar = false } = {}) {
  if (analisar) await db.query(`ANALYZE ${TABELAS_DAS_VIEWS.join(", ")}`);
  await db.query("REFRESH MATERIALIZED VIEW mv_bairro_resumo");
  await db.query("REFRESH MATERIALIZED VIEW mv_secao_resumo");
}

// Atualiza as views sem segurar a resposta (gravação avulsa). Na Vercel a
// função congela assim que responde, então lá a resposta espera o REFRESH.
// Uso: await atualizarViewsDepois(db)
export function atualizarViewsDepois(db, opcoes) {
  const pendente = atualizarViews(db, opcoes).catch((e) =>
    console.error("atualizarViews:", e.message),
  );
  return process.env.VERCEL ? pendente : undefined;
}
