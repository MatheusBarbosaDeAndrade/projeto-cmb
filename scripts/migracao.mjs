// Migração Base44 + SendPulse (reexecutável). Uso: npm run migracao [-- pasta-dos-brutos]
import database from "../infra/database.js";
import { rodarMigracao, pastaBrutos } from "../lib/importacao/migracao.js";

const pasta = process.argv[2] || pastaBrutos();
const { relatorio } = await rodarMigracao(database, { pasta });
console.log(JSON.stringify(relatorio, null, 2));
await database.end();
