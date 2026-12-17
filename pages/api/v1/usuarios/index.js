import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { hashSenha } from "lib/auth/senha.js";
import { esquecerDispositivos } from "lib/auth/dispositivo.js";
import { apagarCodigos } from "lib/auth/codigo-email.js";
import { PAPEIS } from "lib/auth/permissoes.js";
import { registrarAuditoria } from "lib/pessoas.js";
import { vincularPorTerritorio } from "lib/equipes.js";

// Segundo fator: app autenticador (padrão) ou código por e-mail
const METODOS_MFA = ["totp", "email"];

// Gestão de usuários, equipes e listas (só coordenação).
export default rota({
  GET: {
    capacidade: "gerenciarUsuarios",
    fn: async () => {
      const { rows: usuarios } = await database.query(
        `SELECT u.id, u.nome, u.email, u.papel, u.equipe_id, e.nome AS equipe, u.apelido, u.kobo_username, u.mfa_ativo, u.mfa_metodo, u.ativo
           FROM usuario u LEFT JOIN equipe e ON e.id = u.equipe_id ORDER BY u.ativo DESC, u.papel, u.nome`,
      );
      const { rows: equipes } = await database.query(
        `SELECT e.id, e.nome, e.regiao, e.guerreiro_id, g.nome AS guerreiro, e.bairros_ids,
                (SELECT array_agg(b.nome_oficial ORDER BY b.nome_oficial) FROM bairro b WHERE b.id = ANY(e.bairros_ids)) AS bairros,
                (SELECT count(*)::int FROM usuario x WHERE x.equipe_id = e.id AND x.papel = 'formiguinha' AND x.ativo) AS formiguinhas,
                (SELECT count(*)::int FROM pessoa p WHERE p.guerreiro_id = e.guerreiro_id) AS pessoas
           FROM equipe e LEFT JOIN usuario g ON g.id = e.guerreiro_id ORDER BY e.nome`,
      );
      const { rows: categorias } = await database.query(
        "SELECT id, nome, ativa FROM categoria ORDER BY nome",
      );
      const { rows: orgaos } = await database.query(
        "SELECT id, nome, esfera, contato FROM orgao ORDER BY esfera, nome",
      );
      return { usuarios, equipes, categorias, orgaos, papeis: PAPEIS };
    },
  },
  POST: {
    capacidade: "gerenciarUsuarios",
    fn: async (req, res, { usuario }) => {
      const { tipo } = req.body || {};
      if (tipo === "usuario") {
        const { nome, email, senha, papel, apelido, kobo_username } = req.body;
        if (!nome || !email || !senha || !PAPEIS[papel])
          throw new ErroHttp(400, "Preencha nome, e-mail, senha e papel");
        if (String(senha).length < 8)
          throw new ErroHttp(400, "Senha com no mínimo 8 caracteres");
        const mfaMetodo = req.body.mfa_metodo || "totp";
        if (!METODOS_MFA.includes(mfaMetodo))
          throw new ErroHttp(400, "Segundo fator inválido");
        const { rows } = await database.query(
          `INSERT INTO usuario (nome, email, senha_hash, papel, equipe_id, apelido, kobo_username, mfa_metodo) VALUES ($1, lower($2), $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            nome,
            email.trim(),
            hashSenha(senha),
            papel,
            inteiro(req.body.equipe_id),
            apelido || null,
            kobo_username || null,
            mfaMetodo,
          ],
        );
        await registrarAuditoria(database, {
          usuario_id: usuario.id,
          acao: "criar",
          tabela: "usuario",
          registro_id: rows[0].id,
          depois: { nome, email, papel, mfa_metodo: mfaMetodo },
        });
        return { id: rows[0].id };
      }
      if (tipo === "equipe") {
        const { nome, regiao } = req.body;
        if (!nome) throw new ErroHttp(400, "Informe o nome da equipe");
        const { rows } = await database.query(
          "INSERT INTO equipe (nome, regiao, guerreiro_id) VALUES ($1, $2, $3) RETURNING id",
          [nome, regiao || null, inteiro(req.body.guerreiro_id)],
        );
        return { id: rows[0].id };
      }
      if (tipo === "categoria") {
        if (!req.body.nome) throw new ErroHttp(400, "Informe o nome");
        await database.query(
          "INSERT INTO categoria (nome) VALUES ($1) ON CONFLICT (nome) DO UPDATE SET ativa = true",
          [req.body.nome.trim()],
        );
        return { ok: true };
      }
      if (tipo === "orgao") {
        const { nome, esfera, contato } = req.body;
        if (!nome || !["municipal", "estadual", "federal"].includes(esfera))
          throw new ErroHttp(400, "Informe nome e esfera");
        await database.query(
          "INSERT INTO orgao (nome, esfera, contato) VALUES ($1, $2, $3)",
          [nome.trim(), esfera, contato || null],
        );
        return { ok: true };
      }
      throw new ErroHttp(400, "Tipo desconhecido");
    },
  },
  PUT: {
    capacidade: "gerenciarUsuarios",
    fn: async (req, res, { usuario }) => {
      const { tipo } = req.body || {};
      const id = inteiro(req.body?.id);
      if (tipo === "usuario") {
        const { rows: antes } = await database.query(
          "SELECT nome, papel, equipe_id, ativo, apelido, kobo_username, mfa_metodo FROM usuario WHERE id = $1",
          [id],
        );
        if (!antes[0]) throw new ErroHttp(404, "Usuário não encontrado");
        const b = req.body;
        if (b.papel && !PAPEIS[b.papel])
          throw new ErroHttp(400, "Papel inválido");
        if (b.mfa_metodo && !METODOS_MFA.includes(b.mfa_metodo))
          throw new ErroHttp(400, "Segundo fator inválido");
        // Trocar o método recomeça o segundo fator, como "Resetar 2FA"
        const resetarMfa =
          Boolean(b.resetar_mfa) ||
          Boolean(b.mfa_metodo && b.mfa_metodo !== antes[0].mfa_metodo);
        if (
          id === usuario.id &&
          (b.ativo === false || (b.papel && b.papel !== "coordenacao"))
        )
          throw new ErroHttp(
            400,
            "Você não pode remover o próprio acesso de coordenação",
          );
        await database.query(
          `UPDATE usuario SET nome = coalesce($2, nome), papel = coalesce($3, papel),
                  equipe_id = CASE WHEN $4::boolean THEN $5::int ELSE equipe_id END,
                  ativo = coalesce($6, ativo), apelido = coalesce($7, apelido), kobo_username = coalesce($8, kobo_username),
                  mfa_ativo = CASE WHEN $9::boolean THEN false ELSE mfa_ativo END,
                  mfa_segredo = CASE WHEN $9::boolean THEN NULL ELSE mfa_segredo END,
                  senha_hash = coalesce($10, senha_hash),
                  mfa_metodo = coalesce($11, mfa_metodo)
            WHERE id = $1`,
          [
            id,
            b.nome || null,
            b.papel || null,
            "equipe_id" in b,
            inteiro(b.equipe_id),
            typeof b.ativo === "boolean" ? b.ativo : null,
            b.apelido || null,
            b.kobo_username || null,
            resetarMfa,
            b.nova_senha ? hashSenha(b.nova_senha) : null,
            b.mfa_metodo || null,
          ],
        );
        if (b.ativo === false || resetarMfa || b.nova_senha) {
          await database.query("DELETE FROM sessao WHERE usuario_id = $1", [
            id,
          ]);
          // Aparelhos lembrados voltam a pedir o código de 6 dígitos
          await esquecerDispositivos(database, id);
          await apagarCodigos(database, id);
        }
        await registrarAuditoria(database, {
          usuario_id: usuario.id,
          acao: "editar",
          tabela: "usuario",
          registro_id: id,
          antes: antes[0],
          depois: { ...b, nova_senha: b.nova_senha ? "***" : undefined },
        });
        return { ok: true };
      }
      if (tipo === "equipe") {
        const b = req.body;
        await database.query(
          `UPDATE equipe SET nome = coalesce($2, nome), regiao = coalesce($3, regiao),
                  guerreiro_id = CASE WHEN $4::boolean THEN $5::int ELSE guerreiro_id END,
                  bairros_ids = coalesce($6::int[], bairros_ids) WHERE id = $1`,
          [
            id,
            b.nome || null,
            b.regiao || null,
            "guerreiro_id" in b,
            inteiro(b.guerreiro_id),
            Array.isArray(b.bairros_ids) ? b.bairros_ids.map(Number) : null,
          ],
        );
        const vinculadas = await vincularPorTerritorio(database);
        return { ok: true, vinculadas };
      }
      if (tipo === "categoria") {
        await database.query(
          "UPDATE categoria SET nome = coalesce($2, nome), ativa = coalesce($3, ativa) WHERE id = $1",
          [
            id,
            req.body.nome || null,
            typeof req.body.ativa === "boolean" ? req.body.ativa : null,
          ],
        );
        return { ok: true };
      }
      throw new ErroHttp(400, "Tipo desconhecido");
    },
  },
});
