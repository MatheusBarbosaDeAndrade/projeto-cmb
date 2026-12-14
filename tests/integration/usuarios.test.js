// Estado no banco depois do POST /api/v1/usuarios: o registro foi gravado com
// os dados certos (e só ele), a senha não fica em texto e a criação fica na
// auditoria. Os usuários criados aqui são apagados no fim.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import { conferirSenha } from "lib/auth/senha.js";
import {
  entrar,
  obter,
  enviar,
  encerrar,
  emailDeTeste,
  removerUsuariosDeTeste,
} from "tests/orquestrador.js";

const SENHA = "senha-de-teste";

let coord;
let coordId;
let equipe;

async function linhaDoUsuario(email) {
  const { rows } = await database.query(
    "SELECT * FROM usuario WHERE email = $1",
    [email],
  );
  return rows;
}

beforeAll(async () => {
  coord = await entrar();
  const me = await (await obter("/api/v1/me", coord)).json();
  coordId = me.usuario.id;
  const { rows } = await database.query(
    "SELECT id FROM equipe WHERE nome = 'Equipe Jurunas'",
  );
  equipe = rows[0].id;
});

afterAll(async () => {
  await removerUsuariosDeTeste("usuarios");
  await encerrar();
});

describe("POST /api/v1/usuarios grava o usuário no banco", () => {
  let email;
  let id;
  let antes;

  beforeAll(async () => {
    email = emailDeTeste("usuarios");
    antes = new Date();
    const r = await enviar("/api/v1/usuarios", coord, {
      tipo: "usuario",
      nome: "Formiguinha Teste",
      // espaços e maiúsculas: o e-mail é gravado aparado e em minúsculas
      email: `  ${email.toUpperCase()}  `,
      senha: SENHA,
      papel: "formiguinha",
      equipe_id: String(equipe),
      apelido: "F-99",
      kobo_username: email.split("@")[0],
    });
    expect(r.status).toBe(200);
    ({ id } = await r.json());
  });

  test("uma única linha, com os dados enviados", async () => {
    const linhas = await linhaDoUsuario(email);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({
      id,
      nome: "Formiguinha Teste",
      email,
      papel: "formiguinha",
      equipe_id: equipe,
      apelido: "F-99",
      kobo_username: email.split("@")[0],
    });
  });

  test("começa ativo, sem segundo fator e com data de criação", async () => {
    const [u] = await linhaDoUsuario(email);
    expect(u.ativo).toBe(true);
    expect(u.mfa_ativo).toBe(false);
    expect(u.mfa_segredo).toBeNull();
    expect(u.criado_em.getTime()).toBeGreaterThanOrEqual(
      antes.getTime() - 5000,
    );
  });

  test("a senha é gravada só como hash", async () => {
    const [u] = await linhaDoUsuario(email);
    expect(u.senha_hash).not.toContain(SENHA);
    expect(conferirSenha(SENHA, u.senha_hash)).toBe(true);
    expect(conferirSenha("outra-senha", u.senha_hash)).toBe(false);
  });

  test("a criação fica na auditoria, sem a senha", async () => {
    const { rows } = await database.query(
      "SELECT * FROM auditoria WHERE tabela = 'usuario' AND acao = 'criar' AND registro_id = $1",
      [id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].usuario_id).toBe(coordId);
    expect(rows[0].depois).toMatchObject({
      nome: "Formiguinha Teste",
      papel: "formiguinha",
    });
    expect(rows[0].depois.email.trim().toLowerCase()).toBe(email);
    expect(JSON.stringify(rows[0])).not.toContain(SENHA);
  });

  test("aparece na listagem da API", async () => {
    const corpo = await (await obter("/api/v1/usuarios", coord)).json();
    expect(corpo.usuarios.find((u) => u.id === id)).toMatchObject({
      email,
      equipe: "Equipe Jurunas",
    });
  });

  test("e-mail repetido responde 409 e não cria outra linha", async () => {
    const r = await enviar("/api/v1/usuarios", coord, {
      tipo: "usuario",
      nome: "Duplicado",
      email,
      senha: SENHA,
      papel: "assessor",
    });
    expect(r.status).toBe(409);
    const linhas = await linhaDoUsuario(email);
    expect(linhas).toHaveLength(1);
    expect(linhas[0].nome).toBe("Formiguinha Teste");
  });
});

test("campos opcionais vazios são gravados como null", async () => {
  const email = emailDeTeste("usuarios");
  const r = await enviar("/api/v1/usuarios", coord, {
    tipo: "usuario",
    nome: "Assessor Teste",
    email,
    senha: SENHA,
    papel: "assessor",
    apelido: "",
  });
  expect(r.status).toBe(200);
  const [u] = await linhaDoUsuario(email);
  expect(u).toMatchObject({
    papel: "assessor",
    equipe_id: null,
    apelido: null,
    kobo_username: null,
  });
});
