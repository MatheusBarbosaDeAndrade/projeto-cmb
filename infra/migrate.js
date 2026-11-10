import fs from "node:fs";
import path from "node:path";
import database from "./database.js";

const DIR = path.join(process.cwd(), "infra", "migrations");

// Aplica, em ordem, os arquivos .sql de infra/migrations ainda não aplicados.
export async function migrate({ log = console.log } = {}) {
  await database.query(
    "CREATE TABLE IF NOT EXISTS _migracoes (nome text PRIMARY KEY, aplicada_em timestamptz NOT NULL DEFAULT now())",
  );
  const { rows } = await database.query("SELECT nome FROM _migracoes");
  const aplicadas = new Set(rows.map((r) => r.nome));
  const arquivos = fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const novas = [];
  for (const arquivo of arquivos) {
    if (aplicadas.has(arquivo)) continue;
    const sql = fs.readFileSync(path.join(DIR, arquivo), "utf8");
    await database.transaction(async (client) => {
      await client.query(sql);
      await client.query("INSERT INTO _migracoes (nome) VALUES ($1)", [
        arquivo,
      ]);
    });
    log(`migração aplicada: ${arquivo}`);
    novas.push(arquivo);
  }
  return novas;
}
