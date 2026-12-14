import pg from "pg";

// Pool único por processo (antes cada query abria um Client e nunca fechava).
// Em dev, o Next recarrega módulos: guardamos o pool em globalThis.
//
// Banco gerenciado (Vercel + Neon/Supabase): DATABASE_URL com a URL do *pooler*
// do provedor e POSTGRES_SSL=1. Em serverless cada instância abre o seu pool,
// por isso o tamanho padrão é pequeno lá (POSTGRES_POOL_MAX ajusta).
function configuracao() {
  const max =
    Number.parseInt(process.env.POSTGRES_POOL_MAX, 10) ||
    (process.env.VERCEL ? 3 : 10);
  const ssl =
    process.env.POSTGRES_SSL === "1" ? { rejectUnauthorized: true } : undefined;
  if (process.env.DATABASE_URL) {
    return { connectionString: process.env.DATABASE_URL, ssl, max };
  }
  return {
    host: process.env.POSTGRES_HOST,
    port: process.env.POSTGRES_PORT,
    user: process.env.POSTGRES_USER,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
    ssl,
    max,
  };
}

function getPool() {
  if (!globalThis.__pgPool) {
    globalThis.__pgPool = new pg.Pool(configuracao());
  }
  return globalThis.__pgPool;
}

async function query(queryObject, values) {
  return getPool().query(queryObject, values);
}

// Executa fn(client) dentro de uma transação.
async function transaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function end() {
  if (globalThis.__pgPool) {
    await globalThis.__pgPool.end();
    globalThis.__pgPool = undefined;
  }
}

const database = {
  query,
  transaction,
  end,
};

export default database;
