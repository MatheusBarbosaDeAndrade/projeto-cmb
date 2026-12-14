import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { escopoPessoa } from "lib/auth/permissoes.js";
import { padronizarPessoa, gravarPessoa } from "lib/pessoas.js";
import { somenteDigitos } from "lib/validacao.js";
import { geocodificarPessoasPendentes } from "lib/geocodificacao.js";
import { atualizarViewsDepois } from "lib/views.js";

export default rota({
  // Busca por nome, CPF, telefone 1 ou telefone 2 (do mais recente ao mais antigo)
  GET: {
    capacidade: "verCadastros",
    fn: async (req, res, { usuario }) => {
      const params = [];
      const escopo = escopoPessoa(usuario, params);
      const termo = String(req.query.q ?? "").trim();
      const digitos = somenteDigitos(termo);
      let filtro = "TRUE";
      if (
        termo &&
        digitos.length >= 3 &&
        digitos.length >= termo.replace(/[\s.\-()+]/g, "").length
      ) {
        params.push(digitos);
        const i = params.length;
        params.push(
          `%${digitos.length > 9 && digitos.startsWith("55") ? digitos.slice(2) : digitos}%`,
        );
        filtro = `(p.cpf LIKE $${i} || '%'
                   OR regexp_replace(p.telefone, '\\D', '', 'g') LIKE $${i + 1}
                   OR regexp_replace(p.telefone2, '\\D', '', 'g') LIKE $${i + 1})`;
      } else if (termo) {
        params.push(`%${termo}%`);
        filtro = `unaccent(p.nome) ILIKE unaccent($${params.length})`;
      }
      if (req.query.bairro_id) {
        params.push(inteiro(req.query.bairro_id));
        filtro += ` AND p.bairro_id = $${params.length}`;
      }
      const limite = Math.min(inteiro(req.query.limite, 50), 200);
      const { rows } = await database.query(
        `SELECT p.id, p.nome, p.telefone, p.telefone2, p.cpf IS NOT NULL AS tem_cpf, b.nome_oficial AS bairro,
                (SELECT array_agg(DISTINCT o.nome) FROM cadastro c JOIN origem o ON o.id = c.origem_id WHERE c.pessoa_id = p.id) AS origens,
                (SELECT max(c.data_cadastro) FROM cadastro c WHERE c.pessoa_id = p.id) AS ultimo_cadastro
           FROM pessoa p JOIN bairro b ON b.id = p.bairro_id
          WHERE ${escopo} AND ${filtro}
          ORDER BY ultimo_cadastro DESC NULLS LAST, p.id DESC
          LIMIT ${limite}`,
        params,
      );
      const pTotal = [];
      const { rows: tot } = await database.query(
        `SELECT count(*)::int AS n FROM pessoa p WHERE ${escopoPessoa(usuario, pTotal)}`,
        pTotal,
      );
      return { resultados: rows, total_visivel: tot[0].n };
    },
  },

  // Novo cadastro pela tela. CPF repetido não cria registro novo: atualiza o existente.
  POST: {
    capacidade: "criarCadastro",
    fn: async (req, res, { usuario }) => {
      const corpo = req.body || {};
      const { dados, problemas } = padronizarPessoa(corpo);
      if (problemas.includes("cpf_invalido"))
        throw new ErroHttp(400, "CPF inválido (dígito verificador)");
      if (problemas.includes("telefone_invalido"))
        throw new ErroHttp(400, "Telefone inválido");
      if (problemas.includes("telefone2_invalido"))
        throw new ErroHttp(400, "Telefone 2 inválido");
      if (problemas.includes("data_invalida"))
        throw new ErroHttp(400, "Data de nascimento inválida");
      if (!dados.bairro_id)
        throw new ErroHttp(400, "Escolha o bairro na lista oficial");

      const { rows: eq } = await database.query(
        "SELECT guerreiro_id FROM equipe WHERE id = $1",
        [usuario.equipe_id ?? -1],
      );
      const guerreiro =
        usuario.papel === "guerreiro"
          ? usuario.id
          : usuario.papel === "formiguinha"
            ? eq[0]?.guerreiro_id
            : dados.guerreiro_id;
      if (guerreiro) dados.guerreiro_id = guerreiro;
      const { rows: org } = await database.query(
        "SELECT id FROM origem WHERE id = $1",
        [inteiro(corpo.origem_id)],
      );
      if (!org[0]) throw new ErroHttp(400, "Informe a origem do cadastro");

      const resultado = await database.transaction((tx) =>
        gravarPessoa(tx, dados, {
          origem_id: org[0].id,
          usuario_id: usuario.id,
          guerreiro_id: guerreiro ?? null,
          lote: "app",
          observacao: corpo.observacao || null,
          modo: "completar",
        }),
      );
      await geocodificarPessoasPendentes(database);
      await atualizarViewsDepois(database);
      return { id: resultado.pessoaId, unido: resultado.unido };
    },
  },
});
