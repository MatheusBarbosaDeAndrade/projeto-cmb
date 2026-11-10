import database from "infra/database.js";

async function status(request, response) {
  const atualizadoEm = new Date().toISOString();
  const { rows } = await database.query(
    "SELECT current_setting('server_version') AS versao, postgis_lib_version() AS postgis, (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS conexoes",
  );
  response.status(200).json({
    status: 200,
    atualizado_em: atualizadoEm,
    dependencias: {
      banco: {
        versao: rows[0].versao,
        postgis: rows[0].postgis,
        conexoes_abertas: rows[0].conexoes,
      },
    },
  });
}

export default status;
