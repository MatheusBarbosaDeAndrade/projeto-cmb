import fs from "node:fs";
import path from "node:path";
import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { PASTA_ANEXOS } from "lib/demandas.js";
import { carregarDemanda } from "../[id]/index.js";

// Download de anexo (foto, ofício, resposta), respeitando o escopo da demanda.
export default rota({
  GET: {
    capacidade: "verDemandas",
    fn: async (req, res, { usuario }) => {
      const { rows } = await database.query(
        "SELECT * FROM demanda_anexo WHERE id = $1",
        [inteiro(req.query.id)],
      );
      const anexo = rows[0];
      if (!anexo) throw new ErroHttp(404, "Anexo não encontrado");
      await carregarDemanda(anexo.demanda_id, usuario);
      let conteudo = anexo.conteudo;
      if (!conteudo) {
        const raiz = path.resolve(PASTA_ANEXOS());
        const arquivo = anexo.arquivo && path.resolve(raiz, anexo.arquivo);
        if (
          !arquivo ||
          !arquivo.startsWith(raiz + path.sep) ||
          !fs.existsSync(arquivo)
        )
          throw new ErroHttp(404, "Arquivo não está no armazenamento");
        conteudo = fs.readFileSync(arquivo);
      }
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${anexo.nome.replace(/"/g, "")}"`,
      );
      res.setHeader("Content-Type", "application/octet-stream");
      res.status(200).send(conteudo);
    },
  },
});
