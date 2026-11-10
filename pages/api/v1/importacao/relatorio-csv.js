import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { gerarCsv } from "lib/importacao/csv.js";
import { registrarAuditoria } from "lib/pessoas.js";

// Exporta o relatório da migração (indicador;valor) — vai para a demo.
export default rota({
  GET: {
    capacidade: "exportar",
    fn: async (req, res, { usuario }) => {
      const { rows } = await database.query(
        "SELECT id, concluida_em, relatorio FROM importacao_execucao WHERE tipo = 'migracao_base44' AND concluida_em IS NOT NULL ORDER BY id DESC LIMIT 1",
      );
      if (!rows[0]) throw new ErroHttp(404, "Nenhuma execução concluída");
      const r = rows[0].relatorio;
      const linhas = [
        [
          "Execução",
          `#${rows[0].id} · ${new Date(rows[0].concluida_em).toLocaleString("pt-BR", { timeZone: "America/Belem" })}`,
        ],
        ["Fonte dos dados", r.fonte_dos_dados],
        ["Registros lidos", r.registros_lidos],
        ["Pessoas únicas depois da deduplicação", r.pessoas_unicas],
        ["Duplicados unidos", r.duplicados_unidos],
        ["Corrigidos automaticamente (padronização)", r.corrigidos],
        ["CPF inválido", r.cpf_invalido],
        ["Sem telefone válido", r.sem_telefone_valido],
        ["Bairro não reconhecido", r.bairro_nao_reconhecido],
        ["Pendentes na fila de correção", r.pendentes_na_fila],
        ["Com zona e seção", `${r.com_zona_secao} (${r.com_zona_secao_pct}%)`],
        [
          "Geocodificados",
          `${r.geocodificados} (${r.geocodificados_pct}%) — ${r.geocodificacao_metodo}`,
        ],
        ...r.por_origem.map((o) => [
          `Origem: ${o.origem}`,
          `${o.pessoas} pessoas / ${o.cadastros} cadastros`,
        ]),
        ...r.por_ano.map((a) => [`Ano de cadastro: ${a.ano}`, a.cadastros]),
        ...Object.entries(r.problemas || {}).map(([k, v]) => [
          `Problema: ${k.replace(/_/g, " ")}`,
          v,
        ]),
        ...(r.arquivos || []).map((a) => [
          `Arquivo bruto: ${a.arquivo}`,
          `sha256 ${a.sha256}`,
        ]),
      ].map(([indicador, valor]) => ({ indicador, valor }));
      await registrarAuditoria(database, {
        usuario_id: usuario.id,
        acao: "exportar",
        tabela: "importacao_execucao",
        registro_id: rows[0].id,
        descricao: "Relatório da migração (CSV)",
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="relatorio_migracao_${rows[0].id}.csv"`,
      );
      res
        .status(200)
        .send(
          "﻿" + gerarCsv(linhas, ["indicador", "valor"], { separador: ";" }),
        );
    },
  },
});
