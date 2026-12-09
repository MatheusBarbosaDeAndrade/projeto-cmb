// Carrega as variáveis do banco de desenvolvimento para os testes (as que já
// estiverem definidas no ambiente, como no CI, têm prioridade).
import fs from "node:fs";

if (fs.existsSync(".env.development")) process.loadEnvFile(".env.development");
