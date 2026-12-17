// Envio de e-mail pelo Resend (https://resend.com), pela API HTTP: sem SDK.
//
// Variáveis:
//   RESEND_API_KEY   chave da API (Resend > API Keys)
//   EMAIL_REMETENTE  ex.: "Base Territorial <nao-responda@seudominio.com.br>".
//                    Sem domínio verificado no Resend, use o padrão
//                    (onboarding@resend.dev), que só entrega no e-mail da
//                    própria conta Resend.
//
// Sem RESEND_API_KEY, fora de produção, o e-mail é só mostrado no console do
// servidor (desenvolvimento). Em produção, sem a chave, o envio falha, a menos
// que EMAIL_SIMULADO=1 (só para o CI, que roda o build de produção com dados
// fictícios); na produção da Vercel essa variável é ignorada.
import { ErroHttp } from "./api.js";

const REMETENTE_PADRAO = "Base Territorial <onboarding@resend.dev>";

export function emailConfigurado() {
  return Boolean(process.env.RESEND_API_KEY);
}

// Mostrar no console em vez de enviar (nunca em produção de verdade)
function podeSimular() {
  if (process.env.NODE_ENV !== "production") return true;
  return (
    process.env.EMAIL_SIMULADO === "1" &&
    process.env.VERCEL_ENV !== "production"
  );
}

export async function enviarEmail({ para, assunto, texto, html }) {
  if (!emailConfigurado()) {
    if (!podeSimular())
      throw new ErroHttp(
        503,
        "Envio de e-mail não configurado. Fale com a coordenação.",
      );
    console.log(
      `\n[e-mail de desenvolvimento, não enviado]\nPara: ${para}\nAssunto: ${assunto}\n${texto}\n`,
    );
    return { simulado: true };
  }
  let resposta;
  try {
    resposta = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_REMETENTE || REMETENTE_PADRAO,
        to: [para],
        subject: assunto,
        text: texto,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (erro) {
    console.error("Resend inacessível:", erro.message);
    throw new ErroHttp(
      502,
      "Não foi possível enviar o e-mail agora. Tente de novo.",
    );
  }
  if (!resposta.ok) {
    // O corpo traz o motivo (ex.: domínio não verificado)
    const corpo = await resposta.text().catch(() => "");
    console.error(`Resend recusou o envio (${resposta.status}): ${corpo}`);
    throw new ErroHttp(
      502,
      "Não foi possível enviar o e-mail agora. Tente de novo.",
    );
  }
  return { id: (await resposta.json().catch(() => ({}))).id };
}
