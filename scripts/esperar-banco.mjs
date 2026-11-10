// Espera o Postgres aceitar conexões (usado no `npm run dev`).
import database from "../infra/database.js";

for (let i = 0; i < 60; i++) {
  try {
    await database.query("SELECT 1");
    await database.end();
    process.exit(0);
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
  }
}
console.error("Banco não respondeu em 60s");
process.exit(1);
