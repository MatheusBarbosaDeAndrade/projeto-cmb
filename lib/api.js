import { lerSessao } from "./auth/sessao.js";
import { pode } from "./auth/permissoes.js";

export class ErroHttp extends Error {
  constructor(status, mensagem, detalhes) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
  }
}

// Cria um handler de API com métodos, autenticação (sessão + segundo fator) e
// capacidade exigida. Ex.:
//   export default rota({ GET: { capacidade: "verCadastros", fn: async (req, res, ctx) => ... } })
// Nenhuma tela fala direto com o banco: tudo passa por estas rotas.
export function rota(metodos) {
  return async function handler(req, res) {
    const def = metodos[req.method];
    if (!def) {
      res.setHeader("Allow", Object.keys(metodos).join(", "));
      return res.status(405).json({ erro: "Método não permitido" });
    }
    try {
      let ctx = {};
      if (def.publico !== true) {
        const sessao = await lerSessao(req);
        if (!sessao || !sessao.mfaOk)
          throw new ErroHttp(401, "Não autenticado");
        if (def.capacidade && !pode(sessao.usuario, def.capacidade)) {
          throw new ErroHttp(403, "Seu perfil não tem acesso a esta ação");
        }
        ctx = { usuario: sessao.usuario, sessao };
      }
      const resultado = await def.fn(req, res, ctx);
      if (!res.headersSent) res.status(200).json(resultado ?? { ok: true });
    } catch (erro) {
      if (erro instanceof ErroHttp) {
        return res
          .status(erro.status)
          .json({ erro: erro.message, detalhes: erro.detalhes });
      }
      if (erro?.code === "23505") {
        return res
          .status(409)
          .json({ erro: "Registro duplicado", detalhes: erro.detail });
      }
      console.error(erro);
      return res.status(500).json({ erro: "Erro interno" });
    }
  };
}

export function inteiro(valor, padrao = null) {
  const n = Number.parseInt(valor, 10);
  return Number.isFinite(n) ? n : padrao;
}
