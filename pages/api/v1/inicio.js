import database from "infra/database.js";
import { rota } from "lib/api.js";
import { escopoPessoa, escopoDemanda, pode } from "lib/auth/permissoes.js";

// Painel do celular (Guerreiro/formiguinha): números da equipe e últimos envios do Kobo.
export default rota({
  GET: {
    capacidade: "verCadastros",
    fn: async (req, res, { usuario }) => {
      const pp = [];
      const { rows: cad } = await database.query(
        `SELECT count(*)::int AS n FROM pessoa p WHERE ${escopoPessoa(usuario, pp)}`,
        pp,
      );
      const equipe =
        usuario.papel === "coordenacao" || usuario.papel === "assessor"
          ? null
          : usuario.equipe_id;
      const soMeu = usuario.papel === "formiguinha" ? usuario.id : null;
      const { rows: vis } = await database.query(
        `SELECT count(*)::int AS n FROM kobo_envio WHERE enviado_em >= date_trunc('week', now())
           AND ($1::int IS NULL OR equipe_id = $1) AND ($2::int IS NULL OR usuario_id = $2)`,
        [equipe, soMeu],
      );
      let abertas = 0;
      if (pode(usuario, "verDemandas")) {
        const pd = [];
        const { rows } = await database.query(
          `SELECT count(*)::int AS n FROM demanda d WHERE d.status NOT IN ('resolvida','nao_atendida') AND ${escopoDemanda(usuario, pd)}`,
          pd,
        );
        abertas = rows[0].n;
      }
      const { rows: form } = await database.query(
        `SELECT count(DISTINCT usuario_id)::int AS n FROM kobo_envio k JOIN usuario u ON u.id = k.usuario_id
          WHERE u.papel = 'formiguinha' AND k.enviado_em >= now() - interval '7 days' AND ($1::int IS NULL OR k.equipe_id = $1)`,
        [equipe],
      );
      const { rows: envios } = await database.query(
        `SELECT k.id, coalesce(u.apelido, k.coletor) AS coletor, k.status_validacao,
                coalesce(k.dados->>'endereco/endereco', k.dados->>'endereco', '') AS endereco, k.enviado_em
           FROM kobo_envio k LEFT JOIN usuario u ON u.id = k.usuario_id
          WHERE ($1::int IS NULL OR k.equipe_id = $1) AND ($2::int IS NULL OR k.usuario_id = $2)
          ORDER BY k.enviado_em DESC NULLS LAST LIMIT 8`,
        [equipe, soMeu],
      );
      return {
        cadastros_equipe: cad[0].n,
        visitas_semana: vis[0].n,
        demandas_abertas: abertas,
        formiguinhas_ativas: form[0].n,
        ultimos_envios: envios.map((e) => ({
          ...e,
          endereco: e.endereco.replace(/,\s*\d+.*$/, ""),
        })),
      };
    },
  },
});
