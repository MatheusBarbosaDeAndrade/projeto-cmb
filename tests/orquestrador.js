// Apoio dos testes de integração: endereço do app e login de um usuário de
// homologação pelo fluxo real (senha + código do app autenticador).
// Requer o app rodando (npm run dev) e o banco com o seed (npm run seed).
import database from "infra/database.js";
import { codigoTotp } from "lib/auth/totp.js";

export const URL_BASE = process.env.URL_BASE || "http://localhost:3000";
const SENHA = process.env.SENHA_HOMOLOGACAO || "homolog2026";

function cookieDe(resposta) {
  const setCookie = resposta.headers.get("set-cookie") || "";
  return setCookie.split(";")[0];
}

// Faz o login em duas etapas e devolve o cookie da sessão ("bt_sessao=...").
export async function entrar(email = "coordenacao@exemplo.org") {
  const login = await fetch(`${URL_BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, senha: SENHA }),
  });
  if (login.status !== 200)
    throw new Error(`Login de ${email} falhou: ${login.status}`);
  const cookie = cookieDe(login);

  const { rows } = await database.query(
    "SELECT mfa_segredo FROM usuario WHERE email = $1",
    [email],
  );
  const verificar = await fetch(`${URL_BASE}/api/v1/auth/verificar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ codigo: codigoTotp(rows[0].mfa_segredo) }),
  });
  if (verificar.status !== 200)
    throw new Error(`Segundo fator de ${email} falhou: ${verificar.status}`);
  return cookie;
}

// GET autenticado com o cookie da sessão.
export function obter(rota, cookie) {
  return fetch(`${URL_BASE}${rota}`, { headers: { Cookie: cookie } });
}

// POST (ou outro método) autenticado com corpo JSON.
export function enviar(rota, cookie, corpo, metodo = "POST") {
  return fetch(`${URL_BASE}${rota}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(corpo),
  });
}

export async function encerrar() {
  await database.end();
}
