import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { parseCsv, decodificar } from "lib/importacao/csv.js";
import { prepararRegistros } from "lib/importacao/migracao.js";
import { carregarReconhecedor } from "lib/bairros.js";
import { gravarPessoa } from "lib/pessoas.js";
import { geocodificarPessoasPendentes } from "lib/geocodificacao.js";
import { atualizarViewsDepois } from "lib/views.js";

export const config = { api: { bodyParser: { sizeLimit: "25mb" } } };

// Importação de planilha/CSV avulsa (colunas: nome, cpf, telefone, email, endereco,
// cep, bairro, zona, secao, data_nascimento, data_cadastro). Mesmas regras de
// qualquer fonte; bairro não reconhecido vai para a fila de correção.
export default rota({
  POST: {
    capacidade: "importar",
    fn: async (req, res, { usuario }) => {
      const { nome_arquivo, conteudo_base64 } = req.body || {};
      const origemId = inteiro(req.body?.origem_id);
      if (!conteudo_base64) throw new ErroHttp(400, "Envie o arquivo CSV");
      const { rows: org } = await database.query(
        "SELECT id, nome FROM origem WHERE id = $1",
        [origemId],
      );
      if (!org[0]) throw new ErroHttp(400, "Escolha a origem do lote");
      const linhas = parseCsv(
        decodificar(Buffer.from(conteudo_base64, "base64")),
      );
      if (!linhas.length || !("nome" in linhas[0]))
        throw new ErroHttp(400, "CSV sem a coluna 'nome'");

      const lote = `planilha:${new Date().toISOString().slice(0, 16)}:${String(nome_arquivo || "arquivo.csv").slice(0, 60)}`;
      const contagem = {
        registros_lidos: 0,
        cpf_invalido: 0,
        sem_telefone_valido: 0,
        bairro_nao_reconhecido: 0,
        bairro_por_apelido: 0,
        corrigidos: 0,
        problemas: {
          sem_nome: 0,
          data_nascimento_invalida: 0,
          data_cadastro_invalida: 0,
          email_invalido: 0,
          telefone_zerado: 0,
        },
      };
      const reconhecedor = await carregarReconhecedor(database);
      const { prontos, pendentes } = prepararRegistros(
        linhas,
        { fonte: "planilha", lote, origemDe: () => org[0].nome },
        reconhecedor,
        contagem,
      );

      const r = await database.transaction(async (tx) => {
        let novos = 0;
        let unidos = 0;
        for (const p of prontos) {
          const g = await gravarPessoa(tx, p.dados, {
            origem_id: org[0].id,
            data_cadastro: p.data,
            usuario_id: usuario.id,
            lote: p.lote.replace(/^migracao:/, ""),
            id_externo: p.id_externo,
            modo: "completar",
          });
          g.unido ? unidos++ : novos++;
        }
        for (const p of pendentes) {
          await tx.query(
            "INSERT INTO fila_correcao (texto_original, texto_normal, fonte, lote, registro, bairro_id) VALUES ($1, $2, 'planilha', $3, $4, $5)",
            [
              p.texto_original,
              p.chave,
              lote,
              {
                dados: p.dados,
                origem: org[0].nome,
                data: p.data,
                lote,
                id_externo: p.id_externo,
                usuario_id: usuario.id,
              },
              p.sugestao_id,
            ],
          );
        }
        await geocodificarPessoasPendentes(tx);
        return { novos, unidos };
      });
      const relatorio = {
        ...contagem,
        ...r,
        pendentes_na_fila: pendentes.length,
        lote,
      };
      await database.query(
        "INSERT INTO importacao_execucao (tipo, usuario_id, concluida_em, relatorio) VALUES ('planilha', $1, now(), $2)",
        [usuario.id, relatorio],
      );
      await atualizarViewsDepois(database, { analisar: true });
      return relatorio;
    },
  },
});
