import QRCode from "qrcode";
import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { conferirSenha } from "lib/auth/senha.js";
import { criarSessao, cookieSessao } from "lib/auth/sessao.js";
import { gerarSegredo, uriOtpauth } from "lib/auth/totp.js";
import { bloqueado, registrarFalha, limpar } from "lib/auth/limite.js";
import {
  dispositivoConfiavel,
  DIAS_DISPOSITIVO,
} from "lib/auth/dispositivo.js";
import {
  enviarCodigo,
  mascararEmail,
  VALIDADE_MIN,
} from "lib/auth/codigo-email.js";
import { registrarAuditoria } from "lib/pessoas.js";

// Etapa 1 de 2: e-mail e senha. Cria uma sessão ainda SEM o segundo fator.
// Segundo fator por e-mail (usuario.mfa_metodo = 'email'): envia o código aqui.
// Em aparelho lembrado (ver lib/auth/dispositivo.js) o login termina aqui:
// responde { etapa: "pronto" } com a sessão já completa.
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

      if (u.mfa_ativo && (await dispositivoConfiavel(req, u.id))) {
        const token = await criarSessao(u.id, true);
        res.setHeader("Set-Cookie", cookieSessao(token));
        await registrarAuditoria(database, {
          usuario_id: u.id,
          acao: "login",
          tabela: "usuario",
          registro_id: u.id,
          descricao: "aparelho lembrado (sem o código de 6 dígitos)",
        });
        return { etapa: "pronto", papel: u.papel };
      }

      if (u.mfa_metodo === "email") {
        const { aguardar } = await enviarCodigo(u, {
          seRecente: "reaproveitar",
        });
        const token = await criarSessao(u.id, false);
        res.setHeader("Set-Cookie", cookieSessao(token));
        return {
          etapa: 2,
          metodo: "email",
          email: mascararEmail(u.email),
          aguardar,
          validade_min: VALIDADE_MIN,
          dias_lembrar: DIAS_DISPOSITIVO,
        };
      }

      let configurar = null;
      if (!u.mfa_ativo) {
        // Primeiro acesso: gera o segredo para o app autenticador
        const segredo = u.mfa_segredo || gerarSegredo();
        await database.query(
          "UPDATE usuario SET mfa_segredo = $2 WHERE id = $1",
          [u.id, segredo],
        );
        const uri = uriOtpauth(segredo, u.email);
        // QR code para ler com a câmera do app autenticador (SVG, sem imagem externa)
        const qr = await QRCode.toString(uri, { type: "svg", margin: 1 });
        configurar = { segredo, uri, qr };
      }
      const token = await criarSessao(u.id, false);
      res.setHeader("Set-Cookie", cookieSessao(token));
      return {
        etapa: 2,
        metodo: "totp",
        configurar,
        dias_lembrar: DIAS_DISPOSITIVO,
      };
    },
  },
});
