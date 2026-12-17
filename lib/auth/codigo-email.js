import crypto from "node:crypto";
import database from "../../infra/database.js";
import { ErroHttp } from "../api.js";
import { enviarEmail } from "../email.js";

// Segundo fator por e-mail: alternativa ao app autenticador (TOTP), escolhida
// por usuário em /usuarios (usuario.mfa_metodo = 'email'). É mais simples de
// usar e mais fraco: quem acessa o e-mail da pessoa recebe o código.
//
// Regras: código de 6 dígitos, vale VALIDADE_MIN minutos e uma única vez; só o
// último código enviado vale; MAX_TENTATIVAS erros invalidam o código; novo
// envio só depois de ESPERA_S segundos e no máximo MAX_POR_HORA por hora (os
// limites ficam no banco, valem com várias instâncias na Vercel).
export const VALIDADE_MIN = 10;
export const ESPERA_S = 60;
const MAX_POR_HORA = 5;
const MAX_TENTATIVAS = 5;

export function hashCodigo(usuarioId, codigo) {
  return crypto
    .createHash("sha256")
    .update(`${usuarioId}:${codigo}`)
    .digest("hex");
}

// "maria.silva@gmail.com" -> "ma***@gmail.com"
export function mascararEmail(email) {
  const [nome, dominio] = String(email).split("@");
  if (!dominio) return "***";
  return `${nome.slice(0, Math.min(2, nome.length - 1))}***@${dominio}`;
}

function iguais(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Envia um código novo para o e-mail do usuário.
// Com { seRecente: "reaproveitar" } (login), se já há um código válido enviado
// há menos de ESPERA_S segundos, não envia outro (ex.: clique duplo); com o
// padrão "recusar" (botão Reenviar), responde 429 com o tempo de espera.
// Devolve { enviado, aguardar } (aguardar = segundos até poder reenviar).
export async function enviarCodigo(usuario, { seRecente = "recusar" } = {}) {
  await database.query(
    "DELETE FROM codigo_email WHERE criado_em < now() - interval '1 day'",
  );
  const { rows } = await database.query(
    `SELECT
       count(*) FILTER (WHERE criado_em > now() - interval '1 hour')::int AS na_hora,
       -- código já usado não conta para a espera (sair e entrar de novo logo)
       ceil(extract(epoch FROM max(criado_em) FILTER (WHERE usado_em IS NULL)
                                + make_interval(secs => $2) - now()))::int AS aguardar,
       bool_or(criado_em > now() - make_interval(secs => $2)
               AND usado_em IS NULL AND expira_em > now()) AS recente_valido
       FROM codigo_email WHERE usuario_id = $1`,
    [usuario.id, ESPERA_S],
  );
  const { na_hora, recente_valido } = rows[0];
  const aguardar = Math.max(0, rows[0].aguardar ?? 0);
  if (aguardar > 0) {
    if (seRecente === "reaproveitar" && recente_valido)
      return { enviado: false, aguardar };
    throw new ErroHttp(
      429,
      `Aguarde ${aguardar} segundos para pedir outro código.`,
    );
  }
  if (na_hora >= MAX_POR_HORA)
    throw new ErroHttp(
      429,
      "Muitos códigos pedidos. Aguarde uma hora ou fale com a coordenação.",
    );

  const codigo = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const { rows: novo } = await database.query(
    `INSERT INTO codigo_email (usuario_id, codigo_hash, expira_em)
     VALUES ($1, $2, now() + make_interval(mins => $3)) RETURNING id`,
    [usuario.id, hashCodigo(usuario.id, codigo), VALIDADE_MIN],
  );
  try {
    await enviarEmail({
      para: usuario.email,
      assunto: `Código de acesso à Base Territorial: ${codigo}`,
      texto:
        `Seu código de acesso à Base Territorial é ${codigo}.\n\n` +
        `Ele vale por ${VALIDADE_MIN} minutos e só uma vez.\n` +
        "Se não foi você que tentou entrar, troque sua senha e avise a coordenação.",
      html:
        `<p>Seu código de acesso à <b>Base Territorial</b> é:</p>` +
        `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${codigo}</p>` +
        `<p>Ele vale por ${VALIDADE_MIN} minutos e só uma vez.</p>` +
        `<p style="color:#666">Se não foi você que tentou entrar, troque sua senha e avise a coordenação.</p>`,
    });
  } catch (erro) {
    // Falhou o envio: o código não conta para os limites
    await database.query("DELETE FROM codigo_email WHERE id = $1", [
      novo[0].id,
    ]);
    throw erro;
  }
  return { enviado: true, aguardar: ESPERA_S };
}

// true se o código é o do último envio, está no prazo e não foi usado.
export async function conferirCodigo(usuarioId, codigo) {
  const c = String(codigo ?? "").replace(/\D/g, "");
  if (c.length !== 6) return false;
  const { rows } = await database.query(
    `SELECT id, codigo_hash, tentativas, usado_em, expira_em > now() AS no_prazo
       FROM codigo_email WHERE usuario_id = $1
      ORDER BY criado_em DESC, id DESC LIMIT 1`,
    [usuarioId],
  );
  const ultimo = rows[0];
  if (
    !ultimo ||
    ultimo.usado_em ||
    !ultimo.no_prazo ||
    ultimo.tentativas >= MAX_TENTATIVAS
  )
    return false;
  if (!iguais(ultimo.codigo_hash, hashCodigo(usuarioId, c))) {
    await database.query(
      "UPDATE codigo_email SET tentativas = tentativas + 1 WHERE id = $1",
      [ultimo.id],
    );
    return false;
  }
  // Uso único, mesmo com duas requisições ao mesmo tempo
  const { rowCount } = await database.query(
    "UPDATE codigo_email SET usado_em = now() WHERE id = $1 AND usado_em IS NULL",
    [ultimo.id],
  );
  return rowCount === 1;
}

export async function apagarCodigos(db, usuarioId) {
  await db.query("DELETE FROM codigo_email WHERE usuario_id = $1", [usuarioId]);
}
