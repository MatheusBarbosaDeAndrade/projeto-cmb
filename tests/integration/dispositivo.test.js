// "Lembrar este aparelho" e QR code do primeiro acesso.
// Cria usuários de teste (teste-dispositivo-…@exemplo.org) e os apaga no fim.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import { codigoTotp } from "lib/auth/totp.js";
import {
  entrar,
  obter,
  enviar,
  encerrar,
  emailDeTeste,
  removerUsuariosDeTeste,
  URL_BASE,
} from "tests/orquestrador.js";

const SENHA = "senha-de-teste-123";
let coord;

// Cookies "nome=valor" da resposta, por nome.
function cookies(resposta) {
  const lista = resposta.headers.getSetCookie?.() ?? [];
  return Object.fromEntries(
    lista.map((c) => {
      const par = c.split(";")[0];
      return [par.split("=")[0], par];
    }),
  );
}

function login(email, cookieDispositivo, senha = SENHA) {
  return fetch(`${URL_BASE}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookieDispositivo ? { Cookie: cookieDispositivo } : {}),
    },
    body: JSON.stringify({ email, senha }),
  });
}

async function segredo(email) {
  const { rows } = await database.query(
    "SELECT mfa_segredo FROM usuario WHERE email = $1",
    [email],
  );
  return rows[0].mfa_segredo;
}

async function criarUsuario() {
  const email = emailDeTeste("dispositivo");
  const r = await enviar("/api/v1/usuarios", coord, {
    tipo: "usuario",
    nome: "Dispositivo Teste",
    email,
    senha: SENHA,
    papel: "assessor",
  });
  expect(r.status).toBe(200);
  return email;
}

// Primeiro acesso completo; devolve o cookie do aparelho (ou null).
async function primeiroAcesso(email, lembrar) {
  const r1 = await login(email);
  const sessao = cookies(r1).bt_sessao;
  const r2 = await fetch(`${URL_BASE}/api/v1/auth/verificar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: sessao },
    body: JSON.stringify({ codigo: codigoTotp(await segredo(email)), lembrar }),
  });
  expect(r2.status).toBe(200);
  return cookies(r2).bt_dispositivo ?? null;
}

beforeAll(async () => {
  coord = await entrar("coordenacao@exemplo.org");
});

afterAll(async () => {
  await removerUsuariosDeTeste("dispositivo");
  await encerrar();
});

test("primeiro acesso traz o QR code do app autenticador", async () => {
  const email = await criarUsuario();
  const r = await login(email);
  expect(r.status).toBe(200);
  const corpo = await r.json();
  expect(corpo.etapa).toBe(2);
  expect(corpo.dias_lembrar).toBe(30);
  expect(corpo.configurar.uri).toMatch(/^otpauth:\/\/totp\//);
  expect(corpo.configurar.qr).toMatch(/^<svg[\s>]/);
});

test("sem marcar 'lembrar', o aparelho não fica confiável", async () => {
  const email = await criarUsuario();
  expect(await primeiroAcesso(email, false)).toBeNull();
  expect((await (await login(email)).json()).etapa).toBe(2);
});

test("aparelho lembrado entra só com a senha, com sessão completa", async () => {
  const email = await criarUsuario();
  const aparelho = await primeiroAcesso(email, true);
  expect(aparelho).toMatch(/^bt_dispositivo=/);

  const r = await login(email, aparelho);
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ etapa: "pronto", papel: "assessor" });
  const me = await obter("/api/v1/me", cookies(r).bt_sessao);
  expect(me.status).toBe(200);
});

test("aparelho lembrado ainda exige a senha certa", async () => {
  const email = await criarUsuario();
  const aparelho = await primeiroAcesso(email, true);
  const r = await login(email, aparelho, "senha-errada");
  expect(r.status).toBe(401);
});

test("aparelho lembrado de um usuário não vale para outro", async () => {
  const [a, b] = [await criarUsuario(), await criarUsuario()];
  const aparelhoDeA = await primeiroAcesso(a, true);
  await primeiroAcesso(b, false);
  expect((await (await login(b, aparelhoDeA)).json()).etapa).toBe(2);
});

test("aparelho vencido volta a pedir o código", async () => {
  const email = await criarUsuario();
  const aparelho = await primeiroAcesso(email, true);
  await database.query(
    `UPDATE dispositivo_confiavel SET expira_em = now() - interval '1 minute'
      WHERE usuario_id = (SELECT id FROM usuario WHERE email = $1)`,
    [email],
  );
  expect((await (await login(email, aparelho)).json()).etapa).toBe(2);
});

test.each([
  ["resetar o 2FA", { resetar_mfa: true }],
  ["trocar a senha", { nova_senha: SENHA }],
])(
  "%s faz os aparelhos lembrados pedirem o código de novo",
  async (_, mudanca) => {
    const email = await criarUsuario();
    const aparelho = await primeiroAcesso(email, true);
    const { rows } = await database.query(
      "SELECT id FROM usuario WHERE email = $1",
      [email],
    );
    const r = await enviar(
      "/api/v1/usuarios",
      coord,
      { tipo: "usuario", id: rows[0].id, ...mudanca },
      "PUT",
    );
    expect(r.status).toBe(200);
    expect((await (await login(email, aparelho)).json()).etapa).toBe(2);
  },
);
