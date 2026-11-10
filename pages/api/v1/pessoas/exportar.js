import database from "infra/database.js";
import { rota } from "lib/api.js";
import { gerarCsv } from "lib/importacao/csv.js";
import { registrarAuditoria } from "lib/pessoas.js";

// Exportação da base (só coordenação). Toda exportação fica na auditoria.
export default rota({
  GET: {
    capacidade: "exportar",
    fn: async (req, res, { usuario }) => {
      const { rows } = await database.query(
        `SELECT p.id, p.nome, p.cpf, to_char(p.data_nascimento, 'DD/MM/YYYY') AS data_nascimento, p.telefone, p.email,
                p.endereco, p.cep, b.nome_oficial AS bairro, p.zona, p.secao, g.nome AS guerreiro,
                (SELECT string_agg(DISTINCT o.nome, '|') FROM cadastro c JOIN origem o ON o.id = c.origem_id WHERE c.pessoa_id = p.id) AS origens,
                (SELECT to_char(min(c.data_cadastro), 'DD/MM/YYYY') FROM cadastro c WHERE c.pessoa_id = p.id) AS primeiro_cadastro,
                (SELECT to_char(max(c.data_cadastro), 'DD/MM/YYYY') FROM cadastro c WHERE c.pessoa_id = p.id) AS ultimo_cadastro
           FROM pessoa p JOIN bairro b ON b.id = p.bairro_id LEFT JOIN usuario g ON g.id = p.guerreiro_id
          ORDER BY p.id`,
      );
      await registrarAuditoria(database, {
        usuario_id: usuario.id,
        acao: "exportar",
        tabela: "pessoa",
        descricao: `Exportação CSV de ${rows.length} pessoas`,
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="cadastros_${new Date().toISOString().slice(0, 10)}.csv"`,
      );
      res.status(200).send("﻿" + gerarCsv(rows, null, { separador: ";" }));
    },
  },
});
