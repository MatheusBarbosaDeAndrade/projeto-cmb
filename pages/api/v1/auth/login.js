import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { conferirSenha } from "lib/auth/senha.js";
import { criarSessao, cookieSessao } from "lib/auth/sessao.js";
import { gerarSegredo, uriOtpauth } from "lib/auth/totp.js";
import { bloqueado, registrarFalha, limpar } from "lib/auth/limite.js";

// Etapa 1 de 2: e-mail e senha. Cria uma sessão ainda SEM o segundo fator.
export default rota({
  POST: {
    publico: true,
    fn: async (req, res) => {
      const email = String(req.body?.email ?? "")
        .trim()
        .toLowerCase();
      const senha = String(req.body?.senha ?? "");
      const chave = `senha:${email}`;
      if (bloqueado(chave))
        throw new ErroHttp(429, "Muitas tentativas. Aguarde 15 minutos.");
      const { rows } = await database.query(
        "SELECT * FROM usuario WHERE email = $1 AND ativo",
        [email],
      );
      const u = rows[0];
      // Mesmo custo para usuário inexistente (não revela quais e-mails existem)
      const ok = conferirSenha(senha, u?.senha_hash ?? "scrypt$00$00") && u;
      if (!ok) {
        registrarFalha(chave);
        throw new ErroHttp(401, "E-mail ou senha incorretos");
      }
      limpar(chave);

      let configurar = null;
      if (!u.mfa_ativo) {
        // Primeiro acesso: gera o segredo para o app autenticador
        const segredo = u.mfa_segredo || gerarSegredo();
        await database.query(
          "UPDATE usuario SET mfa_segredo = $2 WHERE id = $1",
          [u.id, segredo],
        );
        configurar = { segredo, uri: uriOtpauth(segredo, u.email) };
      }
      const token = await criarSessao(u.id, false);
      res.setHeader("Set-Cookie", cookieSessao(token));
      return { etapa: 2, configurar };
    },
  },
});
