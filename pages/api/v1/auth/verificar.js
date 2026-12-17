import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { lerSessao, marcarMfaOk } from "lib/auth/sessao.js";
import { conferirTotp } from "lib/auth/totp.js";
import { conferirCodigo } from "lib/auth/codigo-email.js";
import { registrarAuditoria } from "lib/pessoas.js";
import { bloqueado, registrarFalha, limpar } from "lib/auth/limite.js";
import { lembrarDispositivo, cookieDispositivo } from "lib/auth/dispositivo.js";

// Etapa 2 de 2: código de 6 dígitos do app autenticador ou do e-mail
// (conforme usuario.mfa_metodo).
// Com { lembrar: true }, o aparelho fica confiável (só senha por 30 dias).
export default rota({
  POST: {
    publico: true,
    fn: async (req, res) => {
      const sessao = await lerSessao(req);
      if (!sessao) throw new ErroHttp(401, "Sessão expirada, entre de novo");
      const chave = `2fa:${sessao.usuario.id}`;
      if (bloqueado(chave))
        throw new ErroHttp(429, "Muitas tentativas. Aguarde 15 minutos.");
      const { rows } = await database.query(
        "SELECT mfa_segredo, mfa_ativo, mfa_metodo FROM usuario WHERE id = $1",
        [sessao.usuario.id],
      );
      const porEmail = rows[0].mfa_metodo === "email";
      const valido = porEmail
        ? await conferirCodigo(sessao.usuario.id, req.body?.codigo)
        : conferirTotp(rows[0].mfa_segredo, req.body?.codigo);
      if (!valido) {
        registrarFalha(chave);
        throw new ErroHttp(
          401,
          porEmail
            ? "Código inválido ou vencido. Use o do último e-mail ou peça outro."
            : "Código inválido",
        );
      }
      limpar(chave);
      if (!rows[0].mfa_ativo)
        await database.query(
          "UPDATE usuario SET mfa_ativo = true WHERE id = $1",
          [sessao.usuario.id],
        );
      await marcarMfaOk(sessao.token);
      if (req.body?.lembrar === true)
        res.setHeader(
          "Set-Cookie",
          cookieDispositivo(await lembrarDispositivo(sessao.usuario.id, req)),
        );
      await registrarAuditoria(database, {
        usuario_id: sessao.usuario.id,
        acao: "login",
        tabela: "usuario",
        registro_id: sessao.usuario.id,
        descricao: porEmail ? "código por e-mail" : undefined,
      });
      return { ok: true, papel: sessao.usuario.papel };
    },
  },
});
