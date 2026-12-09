// Todos os endpoints GET da API respondem 200 para a coordenação (que vê tudo).
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import { entrar, obter, encerrar, URL_BASE } from "tests/orquestrador.js";

let cookie;
let ids;

beforeAll(async () => {
  cookie = await entrar();
  // ids reais do seed para as rotas com [id]
  const [pessoas, demandas, bairros] = await Promise.all([
    obter("/api/v1/pessoas?limite=1", cookie).then((r) => r.json()),
    obter("/api/v1/demandas", cookie).then((r) => r.json()),
    obter("/api/v1/mapa/bairros", cookie).then((r) => r.json()),
  ]);
  ids = {
    pessoa: pessoas.resultados[0].id,
    demanda: demandas.demandas[0].id,
    bairro: bairros.features[0].properties.id,
  };
});

afterAll(encerrar);

describe("GET nos endpoints da API retorna 200", () => {
  test.each([
    "/api/v1/status",
    "/api/v1/me",
    "/api/v1/inicio",
    "/api/v1/alertas",
    "/api/v1/listas",
    "/api/v1/pessoas",
    "/api/v1/pessoas/exportar",
    "/api/v1/demandas",
    "/api/v1/importacao",
    "/api/v1/importacao/relatorio-csv",
    "/api/v1/mapa/bairros",
    "/api/v1/mapa/pontos?camada=secoes",
    "/api/v1/mapa/pontos?camada=trabalho_rua",
    "/api/v1/mapa/pontos?camada=demandas",
    "/api/v1/mapa/pontos?camada=cadastros",
    "/api/v1/usuarios",
  ])("%s", async (rota) => {
    const r = await obter(rota, cookie);
    expect(r.status).toBe(200);
  });

  test("/api/v1/pessoas/[id]", async () => {
    const r = await obter(`/api/v1/pessoas/${ids.pessoa}`, cookie);
    expect(r.status).toBe(200);
  });

  test("/api/v1/demandas/[id]", async () => {
    const r = await obter(`/api/v1/demandas/${ids.demanda}`, cookie);
    expect(r.status).toBe(200);
  });

  test("/api/v1/mapa/bairros/[id]", async () => {
    const r = await obter(`/api/v1/mapa/bairros/${ids.bairro}`, cookie);
    expect(r.status).toBe(200);
  });
});

describe("registros inexistentes retornam 404", () => {
  test.each([
    "/api/v1/pessoas/999999999",
    "/api/v1/demandas/999999999",
    "/api/v1/mapa/bairros/999999999",
    "/api/v1/demandas/anexo/999999999",
  ])("%s", async (rota) => {
    const r = await obter(rota, cookie);
    expect(r.status).toBe(404);
  });
});

test("rota de API que não existe retorna 404", async () => {
  const r = await obter("/api/v1/rota-que-nao-existe", cookie);
  expect(r.status).toBe(404);
});

test("sair encerra a sessão", async () => {
  const outra = await entrar();
  const sair = await fetch(`${URL_BASE}/api/v1/auth/sair`, {
    method: "POST",
    headers: { Cookie: outra },
  });
  expect(sair.status).toBe(200);
  const me = await obter("/api/v1/me", outra);
  expect(me.status).toBe(401);
});
