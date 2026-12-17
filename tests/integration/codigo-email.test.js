// Segundo fator por e-mail (usuario.mfa_metodo = 'email').
// Sem RESEND_API_KEY o app em desenvolvimento só mostra o e-mail no console;
// o teste não lê o e-mail: grava no banco o hash de um código conhecido.
// Cria usuários de teste (teste-codigoemail-…@exemplo.org) e os apaga no fim.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import { hashCodigo } from "lib/auth/codigo-email.js";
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
const CODIGO = "482915";
let coord;

function cookies(resposta) {
  const lista = resposta.headers.getSetCookie?.() ?? [];
  return Object.fromEntries(
    lista.map((c) => {
      const par = c.split(";")[0];
      return [par.split("=")[0], par];
    }),
  );
}

function post(rota, corpo, cookie) {
  return fetch(`${URL_BASE}/api/v1${rota}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(corpo ?? {}),
  });
}

async function idDe(email) {
  const { rows } = await database.query(
    "SELECT id FROM usuario WHERE email = $1",
    [email],
  );
  return rows[0].id;
}

async function criarUsuario(mfa_metodo = "email") {
  const email = emailDeTeste("codigoemail");
  const r = await enviar("/api/v1/usuarios", coord, {
    tipo: "usuario",
    nome: "Código Email Teste",
    email,
    senha: SENHA,
    papel: "assessor",
    mfa_metodo,
  });
  expect(r.status).toBe(200);
  return email;
}

// Troca o último código enviado por um conhecido (o real só foi "enviado").
async function fixarCodigo(email, codigo = CODIGO) {
  const id = await idDe(email);
  await database.query(
    `UPDATE codigo_email SET codigo_hash = $2
      WHERE id = (SELECT id FROM codigo_email WHERE usuario_id = $1
                   ORDER BY criado_em DESC, id DESC LIMIT 1)`,
    [id, hashCodigo(id, codigo)],
  );
}

// Faz a etapa 1 e devolve { corpo, sessao }.
async function etapa1(email) {
  const r = await post("/auth/login", { email, senha: SENHA });
  expect(r.status).toBe(200);
  return { corpo: await r.json(), sessao: cookies(r).bt_sessao };
}

// Libera o "Reenviar" sem esperar os 60 s.
async function pularEspera(email) {
  await database.query(
    "UPDATE codigo_email SET criado_em = criado_em - interval '2 minutes' WHERE usuario_id = $1",
    [await idDe(email)],
  );
}

beforeAll(async () => {
  coord = await entrar("coordenacao@exemplo.org");
});

afterAll(async () => {
  await removerUsuariosDeTeste("codigoemail");
  await encerrar();
});

test("etapa 1 envia o código por e-mail, sem QR code", async () => {
  const email = await criarUsuario();
  const { corpo } = await etapa1(email);
  expect(corpo).toMatchObject({
    etapa: 2,
    metodo: "email",
    aguardar: 60,
    validade_min: 10,
  });
  expect(corpo.configurar).toBeUndefined();
  expect(corpo.email).toMatch(/^te\*\*\*@exemplo\.org$/);
  const { rows } = await database.query(
    "SELECT count(*)::int AS n FROM codigo_email WHERE usuario_id = $1",
    [await idDe(email)],
  );
  expect(rows[0].n).toBe(1);
});

test("código certo libera a sessão e só vale uma vez", async () => {
  const email = await criarUsuario();
  const { sessao } = await etapa1(email);
  await fixarCodigo(email);

  expect((await obter("/api/v1/me", sessao)).status).toBe(401);
  const r = await post("/auth/verificar", { codigo: CODIGO }, sessao);
  expect(r.status).toBe(200);
  expect((await obter("/api/v1/me", sessao)).status).toBe(200);

  const { rows } = await database.query(
    "SELECT mfa_ativo FROM usuario WHERE email = $1",
    [email],
  );
  expect(rows[0].mfa_ativo).toBe(true);

  // Novo login logo em seguida: código usado não vale nem bloqueia o envio
  const outra = await etapa1(email);
  const r2 = await post("/auth/verificar", { codigo: CODIGO }, outra.sessao);
  expect(r2.status).toBe(401);
});

test("código errado é recusado e 5 erros invalidam o código", async () => {
  const email = await criarUsuario();
  const { sessao } = await etapa1(email);
  await fixarCodigo(email);
  await database.query(
    "UPDATE codigo_email SET tentativas = 4 WHERE usuario_id = $1",
    [await idDe(email)],
  );
  expect(
    (await post("/auth/verificar", { codigo: "000000" }, sessao)).status,
  ).toBe(401);
  // Já são 5 erros: nem o certo vale mais
  expect(
    (await post("/auth/verificar", { codigo: CODIGO }, sessao)).status,
  ).toBe(401);
});

test("código vencido é recusado", async () => {
  const email = await criarUsuario();
  const { sessao } = await etapa1(email);
  await fixarCodigo(email);
  await database.query(
    "UPDATE codigo_email SET expira_em = now() - interval '1 second' WHERE usuario_id = $1",
    [await idDe(email)],
  );
  expect(
    (await post("/auth/verificar", { codigo: CODIGO }, sessao)).status,
  ).toBe(401);
});

test("reenviar respeita a espera e só o último código vale", async () => {
  const email = await criarUsuario();
  const { sessao } = await etapa1(email);
  await fixarCodigo(email, "111111");

  const cedo = await post("/auth/reenviar", {}, sessao);
  expect(cedo.status).toBe(429);
  expect((await cedo.json()).erro).toMatch(/Aguarde \d+ segundos/);

  await pularEspera(email);
  const r = await post("/auth/reenviar", {}, sessao);
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ ok: true, aguardar: 60 });
  await fixarCodigo(email, "222222");

  expect(
    (await post("/auth/verificar", { codigo: "111111" }, sessao)).status,
  ).toBe(401);
  expect(
    (await post("/auth/verificar", { codigo: "222222" }, sessao)).status,
  ).toBe(200);
});

test("clique duplo no login não envia outro código", async () => {
  const email = await criarUsuario();
  await etapa1(email);
  const { corpo } = await etapa1(email);
  expect(corpo.aguardar).toBeGreaterThan(0);
  const { rows } = await database.query(
    "SELECT count(*)::int AS n FROM codigo_email WHERE usuario_id = $1",
    [await idDe(email)],
  );
  expect(rows[0].n).toBe(1);
});

test("no máximo 5 códigos por hora", async () => {
  const email = await criarUsuario();
  const { sessao } = await etapa1(email);
  for (let i = 0; i < 4; i++) {
    await pularEspera(email);
    // pularEspera tira 2 min de todos; ainda dentro da hora
    expect((await post("/auth/reenviar", {}, sessao)).status).toBe(200);
  }
  await pularEspera(email);
  const r = await post("/auth/reenviar", {}, sessao);
  expect(r.status).toBe(429);
  expect((await r.json()).erro).toMatch(/Muitos códigos/);
});

test("reenviar exige a sessão da senha e o método e-mail", async () => {
  expect((await post("/auth/reenviar", {})).status).toBe(401);
  const email = await criarUsuario("totp");
  const { corpo, sessao } = await etapa1(email);
  expect(corpo.metodo).toBe("totp");
  expect((await post("/auth/reenviar", {}, sessao)).status).toBe(400);
});

test("trocar o método recomeça o 2º fator e derruba as sessões", async () => {
  const email = await criarUsuario("totp");
  const id = await idDe(email);
  const r = await enviar(
    "/api/v1/usuarios",
    coord,
    { tipo: "usuario", id, mfa_metodo: "email" },
    "PUT",
  );
  expect(r.status).toBe(200);
  const { corpo } = await etapa1(email);
  expect(corpo.metodo).toBe("email");

  const lista = await (await obter("/api/v1/usuarios", coord)).json();
  expect(lista.usuarios.find((u) => u.id === id)).toMatchObject({
    mfa_metodo: "email",
    mfa_ativo: false,
  });

  const invalido = await enviar(
    "/api/v1/usuarios",
    coord,
    { tipo: "usuario", id, mfa_metodo: "sms" },
    "PUT",
  );
  expect(invalido.status).toBe(400);
});
