import database from "infra/database.js";
import { rota } from "lib/api.js";
import { listarEventosDoMes, criarEvento, carregarEvento } from "lib/agenda.js";

// Agenda do gabinete: eventos de um mês (?mes=AAAA-MM) e criação de evento.
// Os anexos vão depois, um por requisição, em /agenda/:id/anexos.
export default rota({
  GET: {
    capacidade: "verAgenda",
    fn: async (req) => ({
      eventos: await listarEventosDoMes(database, req.query.mes),
    }),
  },
  POST: {
    capacidade: "gerenciarAgenda",
    fn: async (req, res, { usuario }) => {
      const id = await database.transaction((tx) =>
        criarEvento(tx, req.body || {}, usuario),
      );
      return { evento: await carregarEvento(database, id) };
    },
  },
});
