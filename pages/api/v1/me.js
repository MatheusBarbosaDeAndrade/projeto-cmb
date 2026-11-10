import database from "infra/database.js";
import { rota } from "lib/api.js";
import { capacidadesDe, PAPEIS } from "lib/auth/permissoes.js";

export default rota({
  GET: {
    fn: async (req, res, { usuario }) => {
      const { rows } = await database.query(
        "SELECT count(*)::int AS n FROM alerta WHERE usuario_id = $1 AND NOT lido",
        [usuario.id],
      );
      return {
        usuario: { ...usuario, papel_nome: PAPEIS[usuario.papel] },
        pode: capacidadesDe(usuario),
        alertas_nao_lidos: rows[0].n,
        ambiente: process.env.AMBIENTE || "Homologação",
      };
    },
  },
});
