import { rota } from "lib/api.js";
import { lerToken, encerrarSessao, cookieSessao } from "lib/auth/sessao.js";

export default rota({
  POST: {
    publico: true,
    fn: async (req, res) => {
      await encerrarSessao(lerToken(req));
      res.setHeader("Set-Cookie", cookieSessao("", true));
      return { ok: true };
    },
  },
});
