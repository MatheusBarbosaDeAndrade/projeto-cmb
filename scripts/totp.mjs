// Mostra o código atual do segundo fator de um usuário de HOMOLOGAÇÃO.
// Uso: npm run totp -- coordenacao@exemplo.org
import database from "../infra/database.js";
import { codigoTotp, uriOtpauth } from "../lib/auth/totp.js";

const email = process.argv[2];
const { rows } = await database.query(
  "SELECT email, mfa_segredo FROM usuario WHERE ($1::text IS NULL OR email = $1) ORDER BY id",
  [email ?? null],
);
for (const u of rows) {
  if (!u.mfa_segredo) continue;
  console.log(
    `${u.email.padEnd(30)} código: ${codigoTotp(u.mfa_segredo)}   (app autenticador: ${uriOtpauth(u.mfa_segredo, u.email)})`,
  );
}
await database.end();
