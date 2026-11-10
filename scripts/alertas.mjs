// Job diário: gera alertas de demandas paradas além do prazo.
import database from "../infra/database.js";
import { verificarAlertas } from "../lib/demandas.js";

console.log(`${await verificarAlertas(database)} alertas novos`);
await database.end();
