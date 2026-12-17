// Contrato do JSON: o corpo das respostas tem exatamente os campos esperados,
// nos tipos certos. Campo a mais (ex.: senha_hash vazando) ou a menos quebra
// o teste — se o contrato mudar de propósito, atualize o esquema aqui.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import {
  entrar,
  obter,
  enviar,
  encerrar,
  emailDeTeste,
  removerUsuariosDeTeste,
  URL_BASE,
} from "tests/orquestrador.js";
import { conferirContrato } from "tests/contrato.js";

let coord;

beforeAll(async () => {
  coord = await entrar();
});

afterAll(async () => {
  await removerUsuariosDeTeste("contrato");
  await encerrar();
});

describe("GET /api/v1/status", () => {
  let corpo;
  beforeAll(async () => {
    corpo = await (await fetch(`${URL_BASE}/api/v1/status`)).json();
  });

  test("tem os campos e tipos do contrato", () => {
    conferirContrato(corpo, {
      status: "number",
      atualizado_em: "data",
      dependencias: "objeto",
    });
    conferirContrato(corpo.dependencias, { banco: "objeto" });
    conferirContrato(corpo.dependencias.banco, {
      versao: "string",
      postgis: "string",
      conexoes_abertas: "number",
    });
  });

  test("informa a versão real do banco e do PostGIS", async () => {
    const { rows } = await database.query(
      "SELECT current_setting('server_version') AS versao, postgis_lib_version() AS postgis",
    );
    expect(corpo.dependencias.banco.versao).toBe(rows[0].versao);
    expect(corpo.dependencias.banco.postgis).toBe(rows[0].postgis);
    expect(corpo.dependencias.banco.conexoes_abertas).toBeGreaterThan(0);
  });
});

test("GET /api/v1/me não expõe senha nem segredo do segundo fator", async () => {
  const corpo = await (await obter("/api/v1/me", coord)).json();
  conferirContrato(corpo, {
    usuario: "objeto",
    pode: "objeto",
    alertas_nao_lidos: "number",
    ambiente: "string",
  });
  conferirContrato(corpo.usuario, {
    id: "number",
    nome: "string",
    email: "string",
    papel: "string",
    papel_nome: "string",
    equipe_id: "number|null",
    equipe_nome: "string|null",
    apelido: "string|null",
    mfa_ativo: "boolean",
  });
  for (const valor of Object.values(corpo.pode))
    expect(typeof valor).toBe("boolean");
});

test("GET /api/v1/usuarios: lista de usuários sem dados sensíveis", async () => {
  const corpo = await (await obter("/api/v1/usuarios", coord)).json();
  conferirContrato(corpo, {
    usuarios: "array",
    equipes: "array",
    categorias: "array",
    orgaos: "array",
    papeis: "objeto",
  });
  expect(corpo.usuarios.length).toBeGreaterThan(0);
  for (const u of corpo.usuarios)
    conferirContrato(u, {
      id: "number",
      nome: "string",
      email: "string",
      papel: "string",
      equipe_id: "number|null",
      equipe: "string|null",
      apelido: "string|null",
      kobo_username: "string|null",
      mfa_ativo: "boolean",
      mfa_metodo: "string",
      ativo: "boolean",
    });
});

test("GET /api/v1/pessoas/[id]: ficha da pessoa", async () => {
  const lista = await (await obter("/api/v1/pessoas?limite=1", coord)).json();
  const corpo = await (
    await obter(`/api/v1/pessoas/${lista.resultados[0].id}`, coord)
  ).json();
  conferirContrato(corpo, {
    pessoa: "objeto",
    cadastros: "array",
    historico: "array",
    demandas: "array",
  });
  conferirContrato(corpo.pessoa, {
    id: "number",
    nome: "string",
    cpf: "string|null",
    data_nascimento: "data|null",
    telefone: "string|null",
    telefone2: "string|null",
    rg: "string|null",
    email: "string|null",
    endereco: "string|null",
    cep: "string|null",
    bairro_id: "number",
    bairro: "string",
    zona: "number|null",
    secao: "number|null",
    guerreiro_id: "number|null",
    geocodificacao: "string|null",
    lat: "number|null",
    lon: "number|null",
    criado_em: "data",
    atualizado_em: "data",
  });
});

test("POST /api/v1/usuarios devolve só o id criado", async () => {
  const r = await enviar("/api/v1/usuarios", coord, {
    tipo: "usuario",
    nome: "Contrato Teste",
    email: emailDeTeste("contrato"),
    senha: "senha-de-teste",
    papel: "assessor",
  });
  expect(r.status).toBe(200);
  conferirContrato(await r.json(), { id: "number" });
});

test("erro tem o formato { erro }", async () => {
  const r = await enviar("/api/v1/usuarios", coord, { tipo: "usuario" });
  expect(r.status).toBe(400);
  conferirContrato(await r.json(), { erro: "string" });
});
