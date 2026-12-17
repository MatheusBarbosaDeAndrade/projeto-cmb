// Backup do banco com pg_dump (formato custom), feito da sua máquina.
// Pensado para o banco gerenciado da Vercel (Neon), que não tem o container
// `backup` do servidor próprio (ver infra/backup.sh).
//
// Uso:
//   npm run remoto:backup                      # grava em backups/ (fora do Git)
//   npm run remoto:backup -- --pasta /caminho  # outra pasta (ou BACKUP_PASTA)
//   npm run remoto:backup -- --manter 30       # quantos arquivos manter (padrão 14)
//
// Restaurar (ex.: num banco local para conferir):
//   pg_restore --no-owner --no-acl -d <url-do-banco> backups/bt_remoto_AAAA-MM-DD_HHMM.dump
//
// O arquivo tem dados pessoais (LGPD): guarde em local protegido e nunca no Git.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function argumento(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

function falhar(mensagem) {
  console.error(`backup falhou: ${mensagem}`);
  process.exit(1);
}

// Conexão pelas variáveis PG* do libpq: a senha não aparece na lista de processos.
function variaveisConexao() {
  const env = { ...process.env };
  if (process.env.DATABASE_URL) {
    const url = new URL(process.env.DATABASE_URL);
    // pg_dump não funciona bem pelo pooler (PgBouncer): usa o host direto da Neon
    let host = url.hostname;
    if (host.includes("-pooler.")) {
      host = host.replace("-pooler.", ".");
      console.log("aviso: DATABASE_URL é do pooler; usando a conexão direta");
    }
    env.PGHOST = host;
    env.PGPORT = url.port || "5432";
    env.PGUSER = decodeURIComponent(url.username);
    env.PGPASSWORD = decodeURIComponent(url.password);
    env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
    const sslmode = url.searchParams.get("sslmode");
    const binding = url.searchParams.get("channel_binding");
    if (sslmode) env.PGSSLMODE = sslmode;
    if (binding) env.PGCHANNELBINDING = binding;
  } else {
    env.PGHOST = process.env.POSTGRES_HOST;
    env.PGPORT = process.env.POSTGRES_PORT;
    env.PGUSER = process.env.POSTGRES_USER;
    env.PGPASSWORD = process.env.POSTGRES_PASSWORD;
    env.PGDATABASE = process.env.POSTGRES_DB;
  }
  if (process.env.POSTGRES_SSL === "1" && !env.PGSSLMODE)
    env.PGSSLMODE = "require";
  return env;
}

function executar(comando, args, env) {
  const r = spawnSync(comando, args, { env, encoding: "utf8" });
  if (r.error?.code === "ENOENT")
    falhar(
      `"${comando}" não encontrado. Instale o cliente do PostgreSQL (versão igual ou maior que a do banco), ex.: sudo apt install postgresql-client`,
    );
  return r;
}

const pasta = path.resolve(
  argumento("pasta", process.env.BACKUP_PASTA || "backups"),
);
const manter = Number.parseInt(argumento("manter", "14"), 10);
if (!(manter > 0)) falhar("--manter precisa ser um número maior que zero");

const env = variaveisConexao();
if (!env.PGHOST) falhar("sem DATABASE_URL nem POSTGRES_HOST no ambiente");

fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
const agora = new Date();
const carimbo = agora
  .toLocaleString("sv-SE", { timeZone: "America/Belem" })
  .slice(0, 16)
  .replace(" ", "_")
  .replace(":", "");
const arquivo = path.join(pasta, `bt_remoto_${carimbo}.dump`);
const parcial = `${arquivo}.parcial`;

console.log(`fazendo backup de ${env.PGHOST}/${env.PGDATABASE}...`);
const inicio = Date.now();
const dump = executar(
  "pg_dump",
  ["--format=custom", "--no-owner", "--no-acl", `--file=${parcial}`],
  env,
);
if (dump.status !== 0) {
  fs.rmSync(parcial, { force: true });
  falhar(dump.stderr.trim() || `pg_dump saiu com código ${dump.status}`);
}

// Confere se o arquivo é legível pelo pg_restore e traz as tabelas principais
const lista = executar("pg_restore", ["--list", parcial], env);
const conteudo = lista.stdout ?? "";
const faltando = ["pessoa", "usuario", "demanda", "_migracoes"].filter(
  (t) => !new RegExp(`TABLE DATA public ${t} `).test(conteudo),
);
if (lista.status !== 0 || faltando.length) {
  fs.rmSync(parcial, { force: true });
  falhar(
    lista.status !== 0
      ? `pg_restore não conseguiu ler o arquivo: ${lista.stderr.trim()}`
      : `tabelas ausentes no backup: ${faltando.join(", ")}`,
  );
}
fs.renameSync(parcial, arquivo);
fs.chmodSync(arquivo, 0o600);

// Mantém só os N mais recentes
const antigos = fs
  .readdirSync(pasta)
  .filter((f) => /^bt_remoto_.*\.dump$/.test(f))
  .sort()
  .reverse()
  .slice(manter);
for (const f of antigos) fs.rmSync(path.join(pasta, f));

const mb = (fs.statSync(arquivo).size / 1024 / 1024).toFixed(1);
const tabelas = (conteudo.match(/TABLE DATA /g) ?? []).length;
console.log(
  `backup ok: ${arquivo} (${mb} MB, ${tabelas} tabelas, ${((Date.now() - inicio) / 1000).toFixed(0)} s)` +
    (antigos.length ? `; ${antigos.length} antigo(s) removido(s)` : ""),
);
