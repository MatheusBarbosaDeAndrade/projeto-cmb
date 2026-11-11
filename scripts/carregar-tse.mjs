// Carga do TSE. Uso: npm run tse -- <pasta-com-os-csv> [ano ...]
import database from "../infra/database.js";
import {
  carregarAnoTse,
  anosDisponiveis,
  conferirRaioX,
} from "../lib/importacao/tse.js";
import { atualizarViews } from "../lib/views.js";

const [pasta, ...anos] = process.argv.slice(2);
if (!pasta) {
  console.error("Uso: npm run tse -- <pasta> [ano ...]");
  process.exit(1);
}
const lista = anos.length ? anos.map(Number) : await anosDisponiveis(pasta);
const relatorios = [];
for (const ano of lista)
  relatorios.push(await carregarAnoTse(database, pasta, ano));
await atualizarViews(database, { analisar: true });
const conferencia = await conferirRaioX(database);
await database.query(
  "INSERT INTO importacao_execucao (tipo, concluida_em, relatorio) VALUES ('tse', now(), $1)",
  [{ relatorios, conferencia_raiox: conferencia }],
);
console.table(conferencia);
await database.end();
