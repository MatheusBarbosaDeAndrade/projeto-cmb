import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { pode, escopoDemanda } from "lib/auth/permissoes.js";
import { lerFiltros, cteCadastros, condDemandas } from "lib/mapa.js";

const fc = (rows) => ({
  type: "FeatureCollection",
  features: rows.map(({ lon, lat, ...props }) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [lon, lat] },
    properties: props,
  })),
});

// Camadas de pontos: secoes | trabalho_rua | demandas | cadastros
export default rota({
  GET: {
    capacidade: "verMapa",
    fn: async (req, res, { usuario }) => {
      const f = lerFiltros(req.query, usuario);
      const camada = req.query.camada;

      if (camada === "secoes") {
        // Pontos nos locais de votação, tamanho pelos votos (mv_secao_resumo)
        const { rows } = await database.query(
          `SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat, local_nome AS nome, zona,
                  count(*)::int AS secoes, sum(votos)::int AS votos, sum(eleitores_aptos)::int AS aptos, sum(cadastros)::int AS cadastros
             FROM mv_secao_resumo
            WHERE ano = $1 AND cargo = $2 AND candidato_numero = $3 AND geom IS NOT NULL
            GROUP BY local_votacao_id, geom, local_nome, zona`,
          [f.anoB, f.cargo, f.candidato],
        );
        return fc(rows);
      }

      if (camada === "trabalho_rua") {
        // Pontos de visita do Kobo por formiguinha, Guerreiro e dia
        const dias = Math.min(Number.parseInt(req.query.dias, 10) || 30, 365);
        const { rows } = await database.query(
          `SELECT ST_X(k.geom) AS lon, ST_Y(k.geom) AS lat, k.id, coalesce(u.apelido, k.coletor) AS coletor, e.nome AS equipe,
                  g.nome AS guerreiro, to_char(k.enviado_em AT TIME ZONE 'America/Belem', 'DD/MM HH24:MI') AS quando,
                  to_char(k.enviado_em AT TIME ZONE 'America/Belem', 'YYYY-MM-DD') AS dia, k.status_validacao,
                  k.pessoa_id IS NOT NULL AS gerou_cadastro, k.formulario
             FROM kobo_envio k LEFT JOIN usuario u ON u.id = k.usuario_id LEFT JOIN equipe e ON e.id = k.equipe_id
             LEFT JOIN usuario g ON g.id = e.guerreiro_id
            WHERE k.geom IS NOT NULL AND k.enviado_em >= now() - make_interval(days => $1)
              AND ($2::int IS NULL OR k.equipe_id = $2)`,
          [dias, f.equipe],
        );
        return fc(rows);
      }

      if (camada === "demandas") {
        const params = [];
        const esc = escopoDemanda(usuario, params);
        const cond = condDemandas(f, params);
        const { rows } = await database.query(
          `SELECT ST_X(d.geom) AS lon, ST_Y(d.geom) AS lat, d.id, d.protocolo, d.titulo, d.status, c.nome AS categoria,
                  (d.status NOT IN ('resolvida','nao_atendida') AND d.prazo < current_date) AS atrasada
             FROM demanda d JOIN categoria c ON c.id = d.categoria_id
            WHERE d.geom IS NOT NULL AND ${esc} AND ${cond}`,
          params,
        );
        return fc(rows);
      }

      if (camada === "cadastros") {
        // Pontos individuais só para quem vê o mapa completo; o Guerreiro vê agregado.
        if (!pode(usuario, "mapaCompleto"))
          throw new ErroHttp(403, "Seu perfil vê o mapa agregado por bairro");
        const params = [];
        const cte = cteCadastros(f, usuario, params);
        const { rows } = await database.query(
          `WITH ${cte} SELECT ST_X(geom) AS lon, ST_Y(geom) AS lat, peso::float AS peso,
                  ('Moving' = ANY(origens)) AS moving FROM ult WHERE geom IS NOT NULL`,
          params,
        );
        return fc(rows);
      }
      throw new ErroHttp(400, "Camada desconhecida");
    },
  },
});
