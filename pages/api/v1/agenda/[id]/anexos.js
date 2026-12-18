import database from "infra/database.js";
import { rota, inteiro } from "lib/api.js";
import { salvarAnexoEvento, carregarEvento } from "lib/agenda.js";

export const config = { api: { bodyParser: { sizeLimit: "15mb" } } };

// Anexa um documento ao evento: { nome, conteudo_base64 }.
export default rota({
  POST: {
    capacidade: "gerenciarAgenda",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      await database.transaction((tx) =>
        salvarAnexoEvento(tx, id, req.body || {}, usuario),
      );
      return { evento: await carregarEvento(database, id) };
    },
  },
});
