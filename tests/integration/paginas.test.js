// Cada tela do site responde 200, e uma página que não existe responde 404.
// Requer o app rodando (npm run dev).
import { URL_BASE } from "tests/orquestrador.js";

test.each([
  "/",
  "/login",
  "/inicio",
  "/cadastros",
  "/demandas",
  "/mapa",
  "/agenda",
  "/importacao",
  "/usuarios",
])("página %s retorna 200", async (rota) => {
  const r = await fetch(`${URL_BASE}${rota}`);
  expect(r.status).toBe(200);
});

test("página que não existe retorna 404", async () => {
  const r = await fetch(`${URL_BASE}/pagina-que-nao-existe`);
  expect(r.status).toBe(404);
});
