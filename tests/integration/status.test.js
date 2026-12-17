// Requer o servidor rodando (npm run dev).
test("GET to /api/v1/status should be 200", async () => {
  const response = await fetch("http://localhost:3000/api/v1/status");
  expect(response.status).toBe(200);
  const corpo = await response.json();
  expect(corpo.dependencias.banco.postgis).toBeDefined();
});

test("GET to /api/v1/status retorna a versão do banco", async () => {
  const response = await fetch("http://localhost:3000/api/v1/status");
  const corpo = await response.json();
  console.log(corpo.dependencias.banco.versao);
});

test("rotas protegidas exigem login", async () => {
  for (const rota of [
    "/api/v1/pessoas",
    "/api/v1/demandas",
    "/api/v1/mapa/bairros",
    "/api/v1/importacao",
  ]) {
    const r = await fetch(`http://localhost:3000${rota}`);
    expect(r.status).toBe(401);
  }
});

test("webhook do Kobo exige token", async () => {
  const r = await fetch("http://localhost:3000/api/v1/kobo/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  expect(r.status).toBe(401);
});
