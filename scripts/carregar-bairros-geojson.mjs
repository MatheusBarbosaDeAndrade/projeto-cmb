// Troca os polígonos esquemáticos pela malha oficial de bairros.
// Uso: npm run bairros:geojson -- bairros.geojson [propriedade-do-nome]
import database from "../infra/database.js";
import { carregarGeojsonBairros } from "../lib/importacao/bairros.js";
import { atualizarViews } from "../lib/views.js";

const [arquivo, prop = "nome"] = process.argv.slice(2);
const r = await carregarGeojsonBairros(database, arquivo, prop);
console.log(`${r.atualizados} bairros atualizados`);
if (r.naoReconhecidos.length)
  console.log(
    "Nomes não reconhecidos (adicione como nome alternativo):",
    r.naoReconhecidos,
  );
await database.query(
  "UPDATE local_votacao lv SET bairro_id = b.id FROM bairro b WHERE lv.bairro_id IS NULL AND ST_Within(lv.geom, b.geom)",
);
await atualizarViews(database, { analisar: true });
await database.end();
