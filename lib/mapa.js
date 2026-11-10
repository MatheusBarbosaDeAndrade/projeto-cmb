import { escopoPessoa } from "./auth/permissoes.js";

// Filtros do mapa (direcionamento, "Mapa > Filtros"):
//  - período do cadastro: 3m, 6m, 1a, antigos (mais de 1 ano) ou intervalo livre (de/ate)
//  - origem: lista de origens marcadas (Moving pode ser destacado ou isolado)
//  - eleição e candidato: anoA x anoB, cargo, candidato
//  - Guerreiro/equipe
// O Guerreiro vê o mapa agregado só da própria equipe (cadastros); votos são públicos.

const int = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

export function lerFiltros(query, usuario) {
  const equipeForcada = ["guerreiro", "formiguinha"].includes(usuario.papel)
    ? usuario.equipe_id
    : null;
  return {
    anoA: int(query.anoA) ?? 2022,
    anoB: int(query.anoB) ?? 2026,
    cargo: int(query.cargo) ?? 7,
    candidato: String(query.candidato || "15615"),
    periodo: String(query.periodo || "todos"),
    de: query.de || null,
    ate: query.ate || null,
    origens: query.origens
      ? String(query.origens).split(",").map(int).filter(Boolean)
      : null,
    equipe: equipeForcada ?? int(query.equipe),
    ponderar: query.ponderar === "1",
    demStatus: query.dem_status || null, // abertas | resolvidas | <status>
    demCategoria: int(query.dem_categoria),
  };
}

// CTE "ult": uma linha por pessoa visível com a data do último cadastro dentro das
// origens marcadas, o peso da origem (máximo) e o bairro de moradia.
export function cteCadastros(f, usuario, params) {
  const escopo = escopoPessoa(usuario, params);
  let cond = "TRUE";
  if (f.origens?.length) {
    params.push(f.origens);
    cond += ` AND c.origem_id = ANY($${params.length}::int[])`;
  }
  let condPessoa = escopo;
  if (f.equipe) {
    params.push(f.equipe);
    const i = params.length;
    condPessoa += ` AND (p.guerreiro_id = (SELECT guerreiro_id FROM equipe WHERE id = $${i})
                     OR EXISTS (SELECT 1 FROM cadastro cx JOIN usuario ux ON ux.id = cx.cadastrado_por WHERE cx.pessoa_id = p.id AND ux.equipe_id = $${i}))`;
  }
  let periodo = "TRUE";
  switch (f.periodo) {
    case "3m":
      periodo = "ultimo >= now() - interval '3 months'";
      break;
    case "6m":
      periodo = "ultimo >= now() - interval '6 months'";
      break;
    case "1a":
      periodo = "ultimo >= now() - interval '1 year'";
      break;
    case "antigos":
      periodo = "ultimo < now() - interval '1 year'";
      break;
    case "intervalo":
      if (f.de) {
        params.push(f.de);
        periodo += ` AND ultimo >= $${params.length}::date`;
      }
      if (f.ate) {
        params.push(f.ate);
        periodo += ` AND ultimo < $${params.length}::date + 1`;
      }
      break;
  }
  return `
    base AS (
      SELECT p.id AS pessoa_id, p.bairro_id, p.geom, max(c.data_cadastro) AS ultimo, max(o.peso) AS peso,
             (array_agg(o.nome ORDER BY c.data_cadastro DESC))[1] AS origem_recente,
             array_agg(DISTINCT o.nome) AS origens
        FROM pessoa p JOIN cadastro c ON c.pessoa_id = p.id JOIN origem o ON o.id = c.origem_id
       WHERE ${condPessoa} AND ${cond}
       GROUP BY p.id
    ),
    ult AS (SELECT * FROM base WHERE ${periodo})`;
}

export function condDemandas(f, params, alias = "d") {
  let cond = "TRUE";
  if (f.demStatus === "abertas")
    cond += ` AND ${alias}.status NOT IN ('resolvida','nao_atendida')`;
  else if (f.demStatus === "resolvidas")
    cond += ` AND ${alias}.status IN ('resolvida','nao_atendida')`;
  else if (f.demStatus) {
    params.push(f.demStatus);
    cond += ` AND ${alias}.status = $${params.length}`;
  }
  if (f.demCategoria) {
    params.push(f.demCategoria);
    cond += ` AND ${alias}.categoria_id = $${params.length}`;
  }
  return cond;
}

// Métrica-síntese: perda de votos A->B × (1 − cobertura de cadastros recentes).
// Cobertura recente = cadastros com último cadastro nos últimos 12 meses por mil
// eleitores, relativa ao bairro de maior cobertura (0..1).
export function indicePrioridade(perda, cobertura) {
  return Math.max(0, perda) * (1 - Math.min(1, Math.max(0, cobertura)));
}
