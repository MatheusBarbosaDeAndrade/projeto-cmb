import crypto from "node:crypto";
import database from "../../infra/database.js";

export const COOKIE = "bt_sessao";
const DURACAO_H = 12;

const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");

export async function criarSessao(usuarioId, mfaOk = false) {
  const token = crypto.randomBytes(32).toString("base64url");
  await database.query(
    `INSERT INTO sessao (token_hash, usuario_id, mfa_ok, expira_em)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [hash(token), usuarioId, mfaOk, DURACAO_H],
  );
  return token;
}

export async function marcarMfaOk(token) {
  await database.query(
    "UPDATE sessao SET mfa_ok = true WHERE token_hash = $1",
    [hash(token)],
  );
}

export async function encerrarSessao(token) {
  if (token)
    await database.query("DELETE FROM sessao WHERE token_hash = $1", [
      hash(token),
    ]);
}

export function lerToken(req) {
  const cookie = req.headers.cookie || "";
  const m = cookie.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function cookieSessao(token, apagar = false) {
  const seguro =
    process.env.NODE_ENV === "production" && process.env.COOKIE_INSEGURO !== "1"
      ? "; Secure"
      : "";
  if (apagar)
    return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DURACAO_H * 3600}${seguro}`;
}

// Devolve { usuario, mfaOk, token } ou null.
export async function lerSessao(req) {
  const token = lerToken(req);
  if (!token) return null;
  const { rows } = await database.query(
    `SELECT s.mfa_ok, u.id, u.nome, u.email, u.papel, u.equipe_id, u.apelido, u.mfa_ativo,
            e.nome AS equipe_nome
       FROM sessao s JOIN usuario u ON u.id = s.usuario_id
       LEFT JOIN equipe e ON e.id = u.equipe_id
      WHERE s.token_hash = $1 AND s.expira_em > now() AND u.ativo`,
    [hash(token)],
  );
  if (!rows[0]) return null;
  const { mfa_ok, ...usuario } = rows[0];
  return { usuario, mfaOk: mfa_ok, token };
}
