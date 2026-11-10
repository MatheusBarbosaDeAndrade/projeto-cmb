import database from "infra/database.js";
import { rota } from "lib/api.js";
import { escopoDemanda } from "lib/auth/permissoes.js";
import {
  lerFiltros,
  cteCadastros,
  condDemandas,
  indicePrioridade,
} from "lib/mapa.js";

// Camadas por bairro (GeoJSON): Votos (variação A->B), Cadastros (por mil eleitores),
// Prioridade (classificação), Demandas (abertas/resolvidas) + lista de prioridades.
export default rota({
  GET: {
    capacidade: "verMapa",
    fn: async (req, res, { usuario }) => {
      const f = lerFiltros(req.query, usuario);
      const params = [f.anoA, f.anoB, f.cargo, f.candidato];
      const cte = cteCadastros(f, usuario, params);
      const pd = [];
      const escDem = escopoDemanda(usuario, pd, "d");
      const condDem = condDemandas(f, pd, "d");
      // renumera os parâmetros das demandas para depois dos do mapa
      const deslocar = (sql) =>
        sql.replace(/\$(\d+)/g, (_, n) => `$${Number(n) + params.length}`);
      const todos = [...params, ...pd];

      const { rows } = await database.query(
        `WITH ${cte},
         cad AS (
           SELECT bairro_id, count(*)::int AS cadastros, sum(peso)::float AS ponderados,
                  count(*) FILTER (WHERE ultimo >= now() - interval '1 year')::int AS recentes,
                  round(avg(extract(epoch FROM now() - ultimo) / 86400))::int AS idade_media_dias,
                  count(*) FILTER (WHERE 'Moving' = ANY(origens))::int AS moving
             FROM ult GROUP BY bairro_id
         ),
         va AS (SELECT bairro_id, votos, eleitores_aptos FROM mv_bairro_resumo WHERE ano = $1 AND cargo = $3 AND candidato_numero = $4),
         vb AS (SELECT bairro_id, votos, eleitores_aptos, votos_validos FROM mv_bairro_resumo WHERE ano = $2 AND cargo = $3 AND candidato_numero = $4),
         aptos AS (SELECT lv.bairro_id, sum(s.eleitores_aptos)::int AS aptos FROM secao s JOIN local_votacao lv ON lv.id = s.local_votacao_id WHERE s.ano = $2 GROUP BY 1),
         dem AS (
           SELECT d.bairro_id,
                  count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida'))::int AS abertas,
                  count(*) FILTER (WHERE d.status IN ('resolvida','nao_atendida'))::int AS resolvidas,
                  count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida') AND d.prazo < current_date)::int AS atrasadas
             FROM demanda d WHERE ${deslocar(escDem)} AND ${deslocar(condDem)} GROUP BY 1
         )
         SELECT b.id, b.nome_oficial AS nome, b.regiao, b.classificacao,
                ST_AsGeoJSON(b.geom, 5)::json AS geometry,
                ST_X(ST_PointOnSurface(b.geom)) AS cx, ST_Y(ST_PointOnSurface(b.geom)) AS cy,
                coalesce(va.votos, 0) AS votos_a, coalesce(vb.votos, 0) AS votos_b, vb.votos_validos,
                coalesce(ap.aptos, 0) AS eleitores_aptos,
                coalesce(cad.cadastros, 0) AS cadastros, coalesce(cad.ponderados, 0) AS cadastros_ponderados,
                coalesce(cad.recentes, 0) AS recentes, cad.idade_media_dias, coalesce(cad.moving, 0) AS moving,
                coalesce(dem.abertas, 0) AS demandas_abertas, coalesce(dem.resolvidas, 0) AS demandas_resolvidas,
                coalesce(dem.atrasadas, 0) AS demandas_atrasadas
           FROM bairro b
           LEFT JOIN va ON va.bairro_id = b.id LEFT JOIN vb ON vb.bairro_id = b.id
           LEFT JOIN aptos ap ON ap.bairro_id = b.id LEFT JOIN cad ON cad.bairro_id = b.id
           LEFT JOIN dem ON dem.bairro_id = b.id
          ORDER BY b.nome_oficial`,
        todos,
      );

      const porMil = (n, aptos) =>
        aptos > 0 ? Math.round((n * 10000) / aptos) / 10 : 0;
      const recentesPorMil = rows.map((r) =>
        porMil(r.recentes, r.eleitores_aptos),
      );
      const maxRecentes = Math.max(...recentesPorMil, 0.0001);
      const features = rows.map((r, i) => {
        const variacao = r.votos_b - r.votos_a;
        const cobertura = recentesPorMil[i] / maxRecentes;
        const props = {
          id: r.id,
          nome: r.nome,
          regiao: r.regiao,
          classificacao: r.classificacao,
          votos_a: r.votos_a,
          votos_b: r.votos_b,
          variacao,
          variacao_pct: r.votos_a
            ? Math.round((variacao / r.votos_a) * 1000) / 10
            : null,
          eleitores_aptos: r.eleitores_aptos,
          cadastros: r.cadastros,
          cadastros_por_mil: porMil(
            f.ponderar ? r.cadastros_ponderados : r.cadastros,
            r.eleitores_aptos,
          ),
          recentes: r.recentes,
          cobertura_recente: Math.round(cobertura * 1000) / 10,
          idade_media_dias: r.idade_media_dias,
          moving: r.moving,
          demandas_abertas: r.demandas_abertas,
          demandas_resolvidas: r.demandas_resolvidas,
          demandas_atrasadas: r.demandas_atrasadas,
          indice: Math.round(indicePrioridade(-variacao, cobertura)),
          cx: r.cx,
          cy: r.cy,
        };
        return {
          type: "Feature",
          id: r.id,
          geometry: r.geometry,
          properties: props,
        };
      });
      const prioridades = features
        .map((x) => x.properties)
        .filter((p) => p.indice > 0)
        .sort((a, b) => b.indice - a.indice)
        .slice(0, 15);
      const totais = {
        votos_a: rows.reduce((s, r) => s + r.votos_a, 0),
        votos_b: rows.reduce((s, r) => s + r.votos_b, 0),
        cadastros: rows.reduce((s, r) => s + r.cadastros, 0),
      };
      return {
        type: "FeatureCollection",
        features,
        prioridades,
        totais,
        filtros: f,
      };
    },
  },
});
