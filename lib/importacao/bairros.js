import fs from "node:fs";
import { BAIRROS } from "../dados/bairros-belem.js";
import { lerCsv } from "./csv.js";
import { carregarReconhecedor } from "../bairros.js";
import { normalizarTexto } from "../validacao.js";

// Monta a tabela única de bairros. Polígonos ESQUEMÁTICOS (Voronoi a partir do
// centro aproximado de cada bairro, recortado por área contínua) até a malha
// oficial ser carregada com carregarGeojsonBairros().
export async function carregarBairros(db) {
  for (const b of BAIRROS) {
    await db.query(
      `INSERT INTO bairro (nome_oficial, nomes_alternativos, regiao) VALUES ($1, $2, $3)
       ON CONFLICT (nome_oficial) DO UPDATE SET
         nomes_alternativos = coalesce((SELECT array_agg(DISTINCT x) FROM unnest(bairro.nomes_alternativos || EXCLUDED.nomes_alternativos) x), '{}'),
         regiao = EXCLUDED.regiao`,
      [b.nome, b.alt, b.regiao],
    );
  }
  await db.query(
    "CREATE TEMP TABLE IF NOT EXISTS _centro (nome text, grupo text, g geometry)",
  );
  await db.query("TRUNCATE _centro");
  for (const b of BAIRROS) {
    await db.query(
      "INSERT INTO _centro VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))",
      [b.nome, b.grupo, b.lon, b.lat],
    );
  }
  await db.query(`
    WITH grupos AS (
      SELECT grupo, ST_Collect(g) AS pts,
             ST_Buffer(ST_ConvexHull(ST_Collect(g)), CASE WHEN count(*) > 10 THEN 0.006 ELSE 0.009 END) AS recorte
        FROM _centro GROUP BY grupo
    ),
    celulas AS (
      SELECT g.grupo, (ST_Dump(ST_VoronoiPolygons(g.pts, 0, g.recorte))).geom AS cel, g.recorte FROM grupos g
    )
    UPDATE bairro b SET geom = ST_Multi(ST_Intersection(c.cel, c.recorte))
      FROM celulas c JOIN _centro p ON p.grupo = c.grupo AND ST_Contains(c.cel, p.g)
     WHERE b.nome_oficial = p.nome AND b.geom_fonte = 'esquematico'`);
}

export const CLASSIFICACOES = [
  "Reduto",
  "Recuperar",
  "Base",
  "Expandir",
  "Manter",
];

// Cabeçalho tolerante a planilha preenchida à mão: "Bairro", "Classificação"…
const chaveColuna = (h) => normalizarTexto(h).replace(/\s+/g, "_");

// Classificação do Raio-X a partir de CSV com as colunas bairro e classificacao
// (outras colunas são ignoradas; separador "," ou ";"). Linha com a nota em
// branco é pulada: a planilha pode ser carregada mesmo preenchida pela metade.
// Nota fora da lista ou bairro não reconhecido não interrompe a carga: volta
// no relatório para correção.
export async function carregarClassificacao(db, arquivo) {
  const relatorio = {
    atualizados: 0,
    em_branco: [],
    bairro_nao_reconhecido: [],
    classificacao_invalida: [],
  };
  if (!fs.existsSync(arquivo)) return relatorio;
  const reconhecedor = await carregarReconhecedor(db);
  const valida = new Map(CLASSIFICACOES.map((c) => [normalizarTexto(c), c]));
  for (const linha of lerCsv(arquivo)) {
    const r = Object.fromEntries(
      Object.entries(linha).map(([k, v]) => [chaveColuna(k), String(v).trim()]),
    );
    const nomeBairro = r.bairro ?? "";
    const texto = r.classificacao ?? "";
    if (!nomeBairro) continue;
    const b = reconhecedor.reconhecer(nomeBairro).bairro;
    if (!b) {
      relatorio.bairro_nao_reconhecido.push(nomeBairro);
      continue;
    }
    if (!texto) {
      relatorio.em_branco.push(b.nome_oficial);
      continue;
    }
    const classificacao = valida.get(normalizarTexto(texto));
    if (!classificacao) {
      relatorio.classificacao_invalida.push(`${b.nome_oficial}: ${texto}`);
      continue;
    }
    await db.query("UPDATE bairro SET classificacao = $2 WHERE id = $1", [
      b.id,
      classificacao,
    ]);
    relatorio.atualizados++;
  }
  return relatorio;
}

// Malha oficial: GeoJSON (FeatureCollection) com o nome do bairro numa propriedade.
export async function carregarGeojsonBairros(
  db,
  arquivo,
  propriedade = "nome",
) {
  const fc = JSON.parse(fs.readFileSync(arquivo, "utf8"));
  const reconhecedor = await carregarReconhecedor(db);
  const naoReconhecidos = [];
  let n = 0;
  for (const f of fc.features) {
    const nome =
      f.properties?.[propriedade] ?? f.properties?.NOME ?? f.properties?.name;
    const b = reconhecedor.reconhecer(nome).bairro;
    if (!b) {
      naoReconhecidos.push(nome);
      continue;
    }
    await db.query(
      "UPDATE bairro SET geom = ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($2), 4326)), geom_fonte = 'oficial' WHERE id = $1",
      [b.id, JSON.stringify(f.geometry)],
    );
    n++;
  }
  return { atualizados: n, naoReconhecidos };
}
