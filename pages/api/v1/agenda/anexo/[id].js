import database from "infra/database.js";
import { rota, inteiro } from "lib/api.js";
import {
  lerAnexoEvento,
  removerAnexoEvento,
  apagarArquivos,
  tipoVisualizavel,
  disposicao,
} from "lib/agenda.js";

// Documento de um evento da agenda.
// GET abre na aba (PDF, imagem, texto) ou baixa (demais tipos, ou ?baixar=1).
// DELETE remove o anexo (coordenação).
export default rota({
  GET: {
    capacidade: "verAgenda",
    fn: async (req, res) => {
      const anexo = await lerAnexoEvento(database, inteiro(req.query.id));
      const tipo = req.query.baixar ? null : tipoVisualizavel(anexo.nome);
      res.setHeader("Content-Type", tipo || "application/octet-stream");
      res.setHeader("Content-Disposition", disposicao(anexo.nome, !!tipo));
      // Só PDF, imagem e texto abrem na aba (tipo fixo pela extensão); com
      // nosniff o navegador não "adivinha" HTML e não roda script do arquivo.
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.status(200).send(anexo.conteudo);
    },
  },
  DELETE: {
    capacidade: "gerenciarAgenda",
    fn: async (req, res, { usuario }) => {
      const arquivo = await database.transaction((tx) =>
        removerAnexoEvento(tx, inteiro(req.query.id), usuario),
      );
      if (arquivo) apagarArquivos([arquivo]);
      return { ok: true };
    },
  },
});
