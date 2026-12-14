import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { rodarMigracao } from "lib/importacao/migracao.js";
import { conferirRaioX } from "lib/importacao/tse.js";

let emExecucao = false;

export default rota({
  // Relatório da última execução da migração + fila de correção + conferências
  GET: {
    capacidade: "importar",
    fn: async () => {
      const { rows: exec } = await database.query(
        `SELECT e.id, e.iniciada_em, e.concluida_em, e.relatorio, u.nome AS usuario
           FROM importacao_execucao e LEFT JOIN usuario u ON u.id = e.usuario_id
          WHERE tipo = 'migracao_base44' AND concluida_em IS NOT NULL ORDER BY id DESC LIMIT 1`,
      );
      const { rows: fila } = await database.query(
        `SELECT f.texto_normal, min(f.texto_original) AS texto_original, count(*)::int AS ocorrencias,
                array_agg(DISTINCT f.fonte) AS fontes, max(b.id) AS sugestao_id, max(b.nome_oficial) AS sugestao
           FROM fila_correcao f LEFT JOIN bairro b ON b.id = f.bairro_id
          WHERE f.resolvido_em IS NULL
          GROUP BY f.texto_normal ORDER BY ocorrencias DESC, texto_normal`,
      );
      const { rows: kobo } = await database.query(
        `SELECT count(*)::int AS envios, count(*) FILTER (WHERE recebido_via = 'webhook')::int AS via_webhook,
                count(*) FILTER (WHERE recebido_via = 'reconciliacao')::int AS via_reconciliacao,
                count(*) FILTER (WHERE status_validacao = 'aprovado')::int AS aprovados,
                count(*) FILTER (WHERE status_validacao = 'em_espera')::int AS em_espera,
                count(*) FILTER (WHERE status_validacao = 'nao_aprovado')::int AS nao_aprovados,
                count(pessoa_id)::int AS viraram_cadastro, max(recebido_em) AS ultimo
           FROM kobo_envio`,
      );
      const { rows: ultimaRec } = await database.query(
        "SELECT concluida_em, relatorio, problemas FROM importacao_execucao WHERE tipo = 'kobo_reconciliacao' ORDER BY id DESC LIMIT 1",
      );
      const { rows: execucoes } = await database.query(
        "SELECT count(*)::int AS n FROM importacao_execucao WHERE tipo = 'migracao_base44' AND concluida_em IS NOT NULL",
      );
      return {
        execucao: exec[0] || null,
        numero_execucoes: execucoes[0].n,
        fila,
        tse: await conferirRaioX(database),
        kobo: { ...kobo[0], ultima_reconciliacao: ultimaRec[0] || null },
        em_execucao: emExecucao,
      };
    },
  },
  // "Rodar de novo": o script é reexecutável e gera o mesmo resultado
  POST: {
    capacidade: "importar",
    fn: async (req, res, { usuario }) => {
      // Na Vercel não há os arquivos brutos nem tempo de execução para a carga:
      // ela roda da linha de comando, apontando para o banco remoto.
      if (process.env.VERCEL)
        throw new ErroHttp(
          501,
          "Nesta hospedagem a migração roda pela linha de comando (veja docs/operacao.md).",
        );
      if (emExecucao) throw new ErroHttp(409, "Migração já está rodando");
      emExecucao = true;
      try {
        const { execucaoId, relatorio } = await rodarMigracao(database, {
          usuarioId: usuario.id,
          log: () => {},
        });
        return { execucaoId, relatorio };
      } finally {
        emExecucao = false;
      }
    },
  },
});
