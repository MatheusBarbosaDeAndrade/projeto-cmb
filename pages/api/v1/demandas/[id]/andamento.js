import database from "infra/database.js";
import { rota, inteiro } from "lib/api.js";
import { registrarAndamento } from "lib/demandas.js";
import { carregarDemanda } from "./index.js";

export const config = { api: { bodyParser: { sizeLimit: "15mb" } } };

// Registra andamento: mudança de status, anotação, órgão/instrumento e anexos.
// Ao encerrar (Resolvida/Não atendida) o retorno ao solicitante é obrigatório.
export default rota({
  POST: {
    capacidade: "gerenciarDemandas",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      await carregarDemanda(id, usuario);
      const corpo = req.body || {};
      return database.transaction((tx) =>
        registrarAndamento(
          tx,
          id,
          {
            status: corpo.status,
            anotacao: corpo.anotacao,
            orgao_id: inteiro(corpo.orgao_id),
            instrumento: corpo.instrumento || null,
            prazo: corpo.prazo || null,
            responsavel_id: inteiro(corpo.responsavel_id),
            anexos: corpo.anexos || [],
          },
          usuario,
        ),
      );
    },
  },
});
