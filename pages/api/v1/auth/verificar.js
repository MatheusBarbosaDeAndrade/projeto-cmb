import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { lerSessao, marcarMfaOk } from "lib/auth/sessao.js";
import { conferirTotp } from "lib/auth/totp.js";
import { registrarAuditoria } from "lib/pessoas.js";
import { bloqueado, registrarFalha, limpar } from "lib/auth/limite.js";
import { lembrarDispositivo, cookieDispositivo } from "lib/auth/dispositivo.js";

// Etapa 2 de 2: código de 6 dígitos do app autenticador.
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
        "SELECT mfa_segredo, mfa_ativo FROM usuario WHERE id = $1",
        [sessao.usuario.id],
      );
      if (!conferirTotp(rows[0].mfa_segredo, req.body?.codigo)) {
        registrarFalha(chave);
        throw new ErroHttp(401, "Código inválido");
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
      });
      return { ok: true, papel: sessao.usuario.papel };
    },
  },
});
