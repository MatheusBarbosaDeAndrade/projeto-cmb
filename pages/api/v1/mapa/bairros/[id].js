import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { escopoDemanda } from "lib/auth/permissoes.js";
import { lerFiltros, cteCadastros } from "lib/mapa.js";

// Ficha do bairro (ao clicar): votos nas duas eleições e variação; seções com votos e
// eleitores aptos; cadastros totais, por origem e por período; cadastros por mil
// eleitores; idade média da base; classificação; demandas abertas e resolvidas.
export default rota({
  GET: {
    capacidade: "verMapa",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      const f = lerFiltros(req.query, usuario);
      const { rows: b } = await database.query(
        "SELECT id, nome_oficial AS nome, regiao, classificacao, nomes_alternativos FROM bairro WHERE id = $1",
        [id],
      );
      if (!b[0]) throw new ErroHttp(404, "Bairro não encontrado");

      const { rows: votos } = await database.query(
        `SELECT ano, votos, votos_validos, eleitores_aptos FROM mv_bairro_resumo
          WHERE bairro_id = $1 AND cargo = $2 AND candidato_numero = $3 AND ano = ANY($4::int[])`,
        [id, f.cargo, f.candidato, [f.anoA, f.anoB]],
      );
      const va = votos.find((v) => v.ano === f.anoA);
      const vb = votos.find((v) => v.ano === f.anoB);

      const { rows: secoes } = await database.query(
        `SELECT s.zona, s.secao, lv.nome AS local, s.eleitores_aptos AS aptos,
                coalesce((SELECT votos FROM votacao_secao v WHERE v.ano = s.ano AND v.cargo = $3 AND v.zona = s.zona AND v.secao = s.secao AND v.candidato_numero = $4), 0) AS votos,
                (SELECT count(*)::int FROM pessoa p WHERE p.zona = s.zona AND p.secao = s.secao) AS cadastros
           FROM secao s JOIN local_votacao lv ON lv.id = s.local_votacao_id
          WHERE lv.bairro_id = $1 AND s.ano = $2
          ORDER BY votos DESC, s.zona, s.secao`,
        [id, f.anoB, f.cargo, f.candidato],
      );

      const params = [id];
      const cte = cteCadastros({ ...f, periodo: "todos" }, usuario, params);
      const { rows: cad } = await database.query(
        `WITH ${cte}
         SELECT count(*)::int AS total,
                count(*) FILTER (WHERE ultimo >= now() - interval '3 months')::int AS p3m,
                count(*) FILTER (WHERE ultimo >= now() - interval '6 months')::int AS p6m,
                count(*) FILTER (WHERE ultimo >= now() - interval '1 year')::int AS p1a,
                count(*) FILTER (WHERE ultimo < now() - interval '1 year')::int AS antigos,
                round(avg(extract(epoch FROM now() - ultimo) / 86400))::int AS idade_media_dias
           FROM ult WHERE bairro_id = $1`,
        params,
      );
      const p2 = [id];
      const cte2 = cteCadastros({ ...f, periodo: "todos" }, usuario, p2);
      const { rows: porOrigem } = await database.query(
        `WITH ${cte2}
         SELECT o.nome, o.cor, count(DISTINCT u.pessoa_id)::int AS n
           FROM ult u, unnest(u.origens) AS x(nome) JOIN origem o ON o.nome = x.nome
          WHERE u.bairro_id = $1 GROUP BY o.nome, o.cor, o.id ORDER BY o.id`,
        p2,
      );
      const pd = [id];
      const { rows: dem } = await database.query(
        `SELECT count(*) FILTER (WHERE status NOT IN ('resolvida','nao_atendida'))::int AS abertas,
                count(*) FILTER (WHERE status IN ('resolvida','nao_atendida'))::int AS resolvidas,
                count(*) FILTER (WHERE status NOT IN ('resolvida','nao_atendida') AND prazo < current_date)::int AS atrasadas
           FROM demanda d WHERE d.bairro_id = $1 AND ${escopoDemanda(usuario, pd)}`,
        pd,
      );
      const { rows: visitas } = await database.query(
        `SELECT count(*)::int AS n30 FROM kobo_envio k
          WHERE ST_Within(k.geom, (SELECT geom FROM bairro WHERE id = $1)) AND k.enviado_em >= now() - interval '30 days'
            AND ($2::int IS NULL OR k.equipe_id = $2)`,
        [id, f.equipe],
      );

      const aptos = secoes.reduce((s, x) => s + (x.aptos || 0), 0);
      return {
        bairro: b[0],
        eleicao: {
          anoA: f.anoA,
          anoB: f.anoB,
          cargo: f.cargo,
          candidato: f.candidato,
        },
        votos_a: va?.votos ?? 0,
        votos_b: vb?.votos ?? 0,
        variacao: (vb?.votos ?? 0) - (va?.votos ?? 0),
        variacao_pct: va?.votos
          ? Math.round((((vb?.votos ?? 0) - va.votos) / va.votos) * 1000) / 10
          : null,
        eleitores_aptos: aptos,
        secoes,
        cadastros: cad[0],
        cadastros_por_mil: aptos
          ? Math.round((cad[0].total * 10000) / aptos) / 10
          : 0,
        cadastros_por_origem: porOrigem,
        demandas: dem[0],
        visitas_30_dias: visitas[0].n30,
      };
    },
  },
});
