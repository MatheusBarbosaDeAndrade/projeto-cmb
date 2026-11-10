import database from "infra/database.js";
import { rota } from "lib/api.js";
import { verificarAlertas } from "lib/demandas.js";

// Alertas de prazo do usuário logado (responsável ou coordenação).
export default rota({
  GET: {
    capacidade: "verDemandas",
    fn: async (req, res, { usuario }) => {
      await verificarAlertas(database);
      const { rows } = await database.query(
        `SELECT a.id, a.mensagem, a.criado_em, a.lido, a.demanda_id FROM alerta a
          WHERE a.usuario_id = $1 ORDER BY a.criado_em DESC, a.id DESC LIMIT 50`,
        [usuario.id],
      );
      return { alertas: rows };
    },
  },
  POST: {
    capacidade: "verDemandas",
    fn: async (req, res, { usuario }) => {
      await database.query(
        "UPDATE alerta SET lido = true WHERE usuario_id = $1",
        [usuario.id],
      );
      return { ok: true };
    },
  },
});
