// Classificação do Raio-X dos Bairros (Reduto, Recuperar, Base, Expandir, Manter).
// Uso: npm run raiox -- [arquivo.csv]   (padrão: data/brutos/raiox_classificacao.csv)
// CSV com as colunas bairro e classificacao; separador "," ou ";".
// Reexecutável: só altera os bairros com nota preenchida no arquivo.
import fs from "node:fs";
import path from "node:path";
import database from "../infra/database.js";
import {
  carregarClassificacao,
  CLASSIFICACOES,
} from "../lib/importacao/bairros.js";

const arquivo =
  process.argv[2] ||
  path.join(process.cwd(), "data", "brutos", "raiox_classificacao.csv");
if (!fs.existsSync(arquivo)) {
  console.error(`Arquivo não encontrado: ${arquivo}`);
  console.error("Uso: npm run raiox -- <arquivo.csv>");
  process.exit(1);
}

const r = await carregarClassificacao(database, arquivo);
const { rows } = await database.query(
  "SELECT coalesce(classificacao, '(sem nota)') AS classificacao, count(*)::int AS bairros FROM bairro GROUP BY 1 ORDER BY 2 DESC",
);
const { rows: sem } = await database.query(
  "SELECT nome_oficial FROM bairro WHERE classificacao IS NULL ORDER BY 1",
);
await database.end();

console.log(`${r.atualizados} bairros classificados a partir de ${arquivo}`);
if (r.em_branco.length)
  console.log(
    `Nota em branco no arquivo (${r.em_branco.length}):`,
    r.em_branco,
  );
if (r.bairro_nao_reconhecido.length)
  console.log(
    `Bairro não reconhecido (${r.bairro_nao_reconhecido.length}) — confira o nome:`,
    r.bairro_nao_reconhecido,
  );
if (r.classificacao_invalida.length)
  console.log(
    `Nota inválida (${r.classificacao_invalida.length}) — use ${CLASSIFICACOES.join(", ")}:`,
    r.classificacao_invalida,
  );
console.table(rows);
if (sem.length)
  console.log(
    `Bairros ainda sem nota no sistema (${sem.length}):`,
    sem.map((b) => b.nome_oficial),
  );
