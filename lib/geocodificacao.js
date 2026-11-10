// Geocodificação de endereço/CEP.
// - Com NOMINATIM_URL (Nominatim próprio, ou público respeitando 1 req/s), consulta o
//   endereço e só aceita resultados dentro de Belém.
// - Sem Nominatim (ou se falhar), usa um ponto APROXIMADO dentro do polígono do bairro
//   (determinístico pela semente), marcado como 'aprox_bairro' — nunca confundido
//   com coordenada real.

const CAIXA_BELEM = {
  latMin: -1.55,
  latMax: -1.0,
  lonMin: -48.65,
  lonMax: -48.3,
};
let ultimaChamada = 0;

async function nominatim(endereco, cep) {
  const base = process.env.NOMINATIM_URL;
  if (!base || (!endereco && !cep)) return null;
  const espera = 1100 - (Date.now() - ultimaChamada);
  if (/nominatim\.openstreetmap\.org/.test(base) && espera > 0)
    await new Promise((r) => setTimeout(r, espera));
  ultimaChamada = Date.now();
  const q = [endereco, cep, "Belém", "PA", "Brasil"].filter(Boolean).join(", ");
  const url = `${base.replace(/\/$/, "")}/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(q)}`;
  try {
    const resp = await fetch(url, {
      headers: { "User-Agent": "base-territorial-homologacao" },
    });
    if (!resp.ok) return null;
    const [r] = await resp.json();
    if (!r) return null;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    const c = CAIXA_BELEM;
    if (lat < c.latMin || lat > c.latMax || lon < c.lonMin || lon > c.lonMax)
      return null;
    return { lat, lon, metodo: "nominatim" };
  } catch {
    return null;
  }
}

export async function geocodificarEndereco(
  db,
  { endereco, cep, bairroId, semente = 1 },
) {
  const real = await nominatim(endereco, cep);
  if (real) return real;
  if (!bairroId) return null;
  const { rows } = await db.query(
    `SELECT ST_Y(g) AS lat, ST_X(g) AS lon FROM (
       SELECT (ST_Dump(ST_GeneratePoints(geom, 1, $2))).geom AS g FROM bairro WHERE id = $1 AND geom IS NOT NULL
     ) x`,
    [bairroId, Math.max(1, Math.abs(semente) % 2147483647)],
  );
  return rows[0] ? { ...rows[0], metodo: "aprox_bairro" } : null;
}

// Geocodifica em lote as pessoas sem ponto que têm endereço ou CEP.
export async function geocodificarPessoasPendentes(db) {
  if (process.env.NOMINATIM_URL) {
    const { rows } = await db.query(
      "SELECT id, endereco, cep, bairro_id FROM pessoa WHERE geom IS NULL AND (endereco IS NOT NULL OR cep IS NOT NULL)",
    );
    for (const p of rows) {
      const g = await nominatim(p.endereco, p.cep);
      if (g) {
        await db.query(
          "UPDATE pessoa SET geom = ST_SetSRID(ST_MakePoint($2, $3), 4326), geocodificacao = 'nominatim' WHERE id = $1",
          [p.id, g.lon, g.lat],
        );
      }
    }
  }
  // O que falhar (ou sem Nominatim): ponto aproximado no bairro
  const { rowCount } = await db.query(
    `UPDATE pessoa p SET geom = ST_GeometryN(ST_GeneratePoints(b.geom, 1, p.id), 1), geocodificacao = 'aprox_bairro'
       FROM bairro b
      WHERE b.id = p.bairro_id AND p.geom IS NULL AND b.geom IS NOT NULL
        AND (p.endereco IS NOT NULL OR p.cep IS NOT NULL)`,
  );
  return rowCount;
}
