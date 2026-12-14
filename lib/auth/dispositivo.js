import crypto from "node:crypto";
import database from "../../infra/database.js";

// "Lembrar este aparelho": depois do código de 6 dígitos, o aparelho recebe um
// cookie próprio e, por DIAS_DISPOSITIVO, o login nele pede só a senha. A senha
// continua sendo exigida sempre; o código volta a ser pedido em aparelho novo,
// depois do prazo, ou quando a coordenação reseta o 2FA, troca a senha ou
// desativa o usuário (esquecerDispositivos).
export const COOKIE_DISPOSITIVO = "bt_dispositivo";
export const DIAS_DISPOSITIVO = 30;

const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");

function lerTokenDispositivo(req) {
  const cookie = req.headers.cookie || "";
  const m = cookie.match(new RegExp(`(?:^|; )${COOKIE_DISPOSITIVO}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export async function lembrarDispositivo(usuarioId, req) {
  await database.query(
    "DELETE FROM dispositivo_confiavel WHERE usuario_id = $1 AND expira_em <= now()",
    [usuarioId],
  );
  const token = crypto.randomBytes(32).toString("base64url");
  await database.query(
    `INSERT INTO dispositivo_confiavel (token_hash, usuario_id, descricao, expira_em)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [
      hash(token),
      usuarioId,
      String(req.headers["user-agent"] || "").slice(0, 200) || null,
      DIAS_DISPOSITIVO,
    ],
  );
  return token;
}

// true se o cookie do aparelho é deste usuário e ainda está no prazo.
export async function dispositivoConfiavel(req, usuarioId) {
  const token = lerTokenDispositivo(req);
  if (!token) return false;
  const { rowCount } = await database.query(
    `UPDATE dispositivo_confiavel SET ultimo_uso = now()
      WHERE token_hash = $1 AND usuario_id = $2 AND expira_em > now()`,
    [hash(token), usuarioId],
  );
  return rowCount === 1;
}

export async function esquecerDispositivos(db, usuarioId) {
  await db.query("DELETE FROM dispositivo_confiavel WHERE usuario_id = $1", [
    usuarioId,
  ]);
}

// Só as rotas de login recebem este cookie.
export function cookieDispositivo(token) {
  const seguro =
    process.env.NODE_ENV === "production" && process.env.COOKIE_INSEGURO !== "1"
      ? "; Secure"
      : "";
  return `${COOKIE_DISPOSITIVO}=${token}; Path=/api/v1/auth; HttpOnly; SameSite=Lax; Max-Age=${DIAS_DISPOSITIVO * 86400}${seguro}`;
}
