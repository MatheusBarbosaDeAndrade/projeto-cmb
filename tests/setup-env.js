// Carrega as variáveis do banco de desenvolvimento para os testes (as que já
// estiverem definidas no ambiente, como no CI, têm prioridade).
// Não use process.loadEnvFile: ele grava no process.env real do Node, e o Jest
// dá a cada arquivo de teste uma cópia própria do process.env.
import fs from "node:fs";
import { parseEnv } from "node:util";

if (fs.existsSync(".env.development")) {
  const vars = parseEnv(fs.readFileSync(".env.development", "utf8"));
  for (const [nome, valor] of Object.entries(vars)) process.env[nome] ??= valor;
}
