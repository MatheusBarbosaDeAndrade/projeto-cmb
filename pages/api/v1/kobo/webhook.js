import crypto from "node:crypto";
import database from "infra/database.js";
import { rota, ErroHttp } from "lib/api.js";
import { processarEnvio } from "lib/kobo.js";
import { atualizarViewsDepois } from "lib/views.js";

export const config = { api: { bodyParser: { sizeLimit: "5mb" } } };

function tokenOk(req) {
  const esperado = process.env.KOBO_WEBHOOK_TOKEN || "";
  if (!esperado) return false;
  const recebido = String(req.query.token || req.headers["x-kobo-token"] || "");
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Endpoint do REST Service do Kobo. Configurar no Kobo (Configurações > REST Services):
//   URL: https://<homologacao>/api/v1/kobo/webhook?formulario=cadastro&token=<KOBO_WEBHOOK_TOKEN>
//   (formulario=moving no projeto do Diagnóstico social)
// Recebe o JSON do envio, valida com as mesmas regras e grava. Idempotente.
export default rota({
  POST: {
    publico: true,
    fn: async (req) => {
      if (!tokenOk(req)) throw new ErroHttp(401, "Token do webhook inválido");
      const formulario =
        req.query.formulario === "moving" ? "moving" : "cadastro";
      const payload =
        typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      if (!payload || typeof payload !== "object")
        throw new ErroHttp(400, "JSON inválido");
      try {
        const r = await processarEnvio(database, payload, {
          via: "webhook",
          formulario,
          assetUid: payload._xform_id_string || null,
        });
        await atualizarViewsDepois(database);
        return r;
      } catch (e) {
        if (/instanceID/.test(e.message)) throw new ErroHttp(400, e.message);
        throw e;
      }
    },
  },
});
