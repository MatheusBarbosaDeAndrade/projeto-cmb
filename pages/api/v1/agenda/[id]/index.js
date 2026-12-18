import database from "infra/database.js";
import { rota, inteiro } from "lib/api.js";
import {
  carregarEvento,
  atualizarEvento,
  excluirEvento,
  apagarArquivos,
} from "lib/agenda.js";

// Um evento da agenda: detalhe com a lista de anexos, edição e exclusão.
export default rota({
  GET: {
    capacidade: "verAgenda",
    fn: async (req) => ({
      evento: await carregarEvento(database, inteiro(req.query.id)),
    }),
  },
  PUT: {
    capacidade: "gerenciarAgenda",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      await database.transaction((tx) =>
        atualizarEvento(tx, id, req.body || {}, usuario),
      );
      return { evento: await carregarEvento(database, id) };
    },
  },
  DELETE: {
    capacidade: "gerenciarAgenda",
    fn: async (req, res, { usuario }) => {
      const arquivos = await database.transaction((tx) =>
        excluirEvento(tx, inteiro(req.query.id), usuario),
      );
      apagarArquivos(arquivos);
      return { ok: true };
    },
  },
});
