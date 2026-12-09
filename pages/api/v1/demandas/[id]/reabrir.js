import database from "infra/database.js";
import { rota, inteiro } from "lib/api.js";
import { reabrirDemanda } from "lib/demandas.js";
import { carregarDemanda } from "./index.js";

// Reabre uma demanda encerrada: só a coordenação, com motivo e prazo novo, até
// PRAZO_REABERTURA_DIAS depois do encerramento (regras em lib/demandas.js).
export default rota({
  POST: {
    capacidade: "reabrirDemanda",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      await carregarDemanda(id, usuario);
      const corpo = req.body || {};
      return database.transaction((tx) =>
        reabrirDemanda(
          tx,
          id,
          { motivo: corpo.motivo, prazo: corpo.prazo },
          usuario,
        ),
      );
    },
  },
});
