import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { lerSessao } from "lib/auth/sessao.js";
import { enviarCodigo } from "lib/auth/codigo-email.js";

// Entre a etapa 1 e a 2: envia outro código por e-mail (botão "Reenviar").
// Exige a sessão criada pela senha; os limites de envio ficam em enviarCodigo.
export default rota({
  POST: {
    publico: true,
    fn: async (req) => {
      const sessao = await lerSessao(req);
      if (!sessao) throw new ErroHttp(401, "Sessão expirada, entre de novo");
      const { rows } = await database.query(
        "SELECT id, email, mfa_metodo FROM usuario WHERE id = $1",
        [sessao.usuario.id],
      );
      if (rows[0]?.mfa_metodo !== "email")
        throw new ErroHttp(400, "Seu segundo fator é o app autenticador");
      const { aguardar } = await enviarCodigo(rows[0]);
      return { ok: true, aguardar };
    },
  },
});
