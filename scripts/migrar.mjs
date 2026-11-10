import database from "../infra/database.js";
import { migrate } from "../infra/migrate.js";

const novas = await migrate();
if (!novas.length) console.log("banco já está atualizado");
await database.end();
