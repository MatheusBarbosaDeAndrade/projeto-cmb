// TESTE PROPOSITAL: este arquivo existe só para ver o workflow Jest falhar.
// Não fazer merge deste PR.
test("página que não existe retorna 200 (errado de propósito: o certo é 404)", async () => {
  const r = await fetch("http://localhost:3000/pagina-que-nao-existe");
  expect(r.status).toBe(200);
});
