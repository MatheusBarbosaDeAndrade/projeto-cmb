import fs from "node:fs";
import path from "node:path";
import { lerCsvEmPartes } from "./csv.js";
import { carregarReconhecedor } from "../bairros.js";
import { geocodificarEndereco } from "../geocodificacao.js";

// Carga dos dados do TSE (Portal de Dados Abertos), por ano:
//   votacao_secao_<ano>_PA.csv          votos de cada candidato em cada seção
//   eleitorado_local_votacao_<ano>.csv  locais de votação, seções e eleitores aptos
//   consulta_cand_<ano>_PA.csv          nome de urna, número e partido
// Cuidados (direcionamento): latin-1 + ";" (convertido para UTF-8 na leitura),
// filtro do município de Belém, seção = zona + seção carregada SEMPRE com o ano,
// local sem coordenada -> geocodificar e conferir os que caírem fora de Belém.
// Reexecutável: apaga o ano e recarrega.
// Aceita os arquivos ORIGINAIS do portal (votação do PA inteiro, ~600 MB; locais
// do Brasil inteiro): a leitura é em blocos e só as linhas de Belém ficam na memória.

export const BELEM_TSE = "04278";
export const CONFERENCIA_RAIOX = { 2022: 16531, 2026: 12841 }; // Dr. Wanderlan em Belém

const num = (v) => {
  const n = Number.parseInt(String(v ?? "").trim(), 10);
  return Number.isFinite(n) ? n : null;
};

function ehBelem(r) {
  if (r.CD_MUNICIPIO !== undefined && r.CD_MUNICIPIO !== "")
    return String(r.CD_MUNICIPIO).padStart(5, "0") === BELEM_TSE;
  return String(r.NM_MUNICIPIO || "").toUpperCase() === "BELÉM";
}

// Candidatos: o arquivo do PA traz os vereadores de TODOS os municípios, e o
// mesmo número se repete de uma cidade para outra. Fica só Belém (SG_UE 04278)
// e as candidaturas estaduais/federais (SG_UE = sigla, ex.: PA).
function candidatoValeParaBelem(r) {
  const ue = String(r.SG_UE ?? "").trim();
  if (!/^\d+$/.test(ue)) return true;
  return ue.padStart(5, "0") === BELEM_TSE;
}

const LER_TSE = { codificacao: "latin1", separador: ";" };

function arquivosDoAno(pasta, ano) {
  const lista = fs.existsSync(pasta) ? fs.readdirSync(pasta) : [];
  const achar = (re) =>
    lista.filter((f) => re.test(f)).map((f) => path.join(pasta, f));
  // A partir de 2026 o zip de locais vem com um arquivo por UF + um _BRASIL.
  // Se houver o do PA, lê só ele (evita ler o Brasil duas vezes).
  const eleitorado = achar(
    new RegExp(`^eleitorado_local_votacao_${ano}.*\\.csv$`, "i"),
  );
  const eleitoradoPa = eleitorado.filter((f) =>
    /_PA\.csv$/i.test(path.basename(f)),
  );
  return {
    votacao: achar(new RegExp(`^votacao_secao_${ano}_PA.*\\.csv$`, "i")),
    eleitorado: eleitoradoPa.length ? eleitoradoPa : eleitorado,
    candidatos: achar(new RegExp(`^consulta_cand_${ano}_PA.*\\.csv$`, "i")),
  };
}

export async function anosDisponiveis(pasta) {
  const lista = fs.existsSync(pasta) ? fs.readdirSync(pasta) : [];
  const anos = new Set();
  for (const f of lista) {
    const m = f.match(/^votacao_secao_(\d{4})_PA/i);
    if (m) anos.add(Number(m[1]));
  }
  return [...anos].sort();
}

export async function carregarAnoTse(
  db,
  pasta,
  ano,
  { log = console.log } = {},
) {
  const arq = arquivosDoAno(pasta, ano);
  if (!arq.votacao.length || !arq.eleitorado.length)
    throw new Error(`Arquivos do TSE de ${ano} não encontrados em ${pasta}`);
  const relatorio = {
    ano,
    locais: 0,
    secoes: 0,
    linhas_votacao: 0,
    ignoradas_outros_municipios: 0,
    locais_sem_coordenada: 0,
    locais_geocodificados: 0,
    locais_fora_de_belem: [],
    bairros_tse_nao_reconhecidos: {},
  };
  const reconhecedor = await carregarReconhecedor(db);

  // Candidatos (nome de urna, partido)
  const candidatos = new Map();
  for (const f of arq.candidatos) {
    for await (const r of lerCsvEmPartes(f, LER_TSE)) {
      if (!candidatoValeParaBelem(r)) continue;
      candidatos.set(`${r.CD_CARGO}|${r.NR_CANDIDATO}`, {
        nome: r.NM_URNA_CANDIDATO,
        partido: r.SG_PARTIDO,
      });
    }
  }

  await db.query("DELETE FROM votacao_secao WHERE ano = $1", [ano]);
  await db.query("DELETE FROM secao WHERE ano = $1", [ano]);
  await db.query("DELETE FROM local_votacao WHERE ano = $1", [ano]);

  // Locais e seções
  const locais = new Map();
  const secoes = [];
  for (const f of arq.eleitorado) {
    for await (const r of lerCsvEmPartes(f, LER_TSE)) {
      if (!ehBelem(r)) continue;
      const zona = num(r.NR_ZONA);
      const nrLocal = num(r.NR_LOCAL_VOTACAO);
      const chave = `${zona}|${nrLocal}`;
      if (!locais.has(chave)) {
        const lat = Number(String(r.NR_LATITUDE).replace(",", "."));
        const lon = Number(String(r.NR_LONGITUDE).replace(",", "."));
        const temCoord =
          Number.isFinite(lat) &&
          Number.isFinite(lon) &&
          lat !== -1 &&
          lon !== -1 &&
          lat !== 0;
        locais.set(chave, {
          zona,
          nrLocal,
          nome: r.NM_LOCAL_VOTACAO,
          endereco: r.DS_ENDERECO,
          bairroTse: r.NM_BAIRRO,
          cep: r.NR_CEP,
          lat: temCoord ? lat : null,
          lon: temCoord ? lon : null,
        });
      }
      secoes.push({
        zona,
        secao: num(r.NR_SECAO),
        chave,
        aptos: num(r.QT_ELEITOR_SECAO ?? r.QT_ELEITOR),
      });
    }
  }

  const idPorChave = new Map();
  for (const [chave, l] of locais) {
    const rec = reconhecedor.reconhecer(l.bairroTse);
    if (!rec.bairro)
      relatorio.bairros_tse_nao_reconhecidos[l.bairroTse] =
        (relatorio.bairros_tse_nao_reconhecidos[l.bairroTse] || 0) + 1;
    let { lat, lon } = l;
    if (lat === null) {
      relatorio.locais_sem_coordenada++;
      const g = await geocodificarEndereco(db, {
        endereco: l.endereco,
        cep: l.cep,
        bairroId: rec.bairro?.id,
        semente: l.zona * 10000 + l.nrLocal,
      });
      if (g) {
        ({ lat, lon } = g);
        relatorio.locais_geocodificados++;
      }
    }
    const { rows } = await db.query(
      `INSERT INTO local_votacao (ano, zona, nr_local, nome, endereco, bairro_tse, bairro_id, geom)
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $8::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($9, $8), 4326) END)
       RETURNING id`,
      [
        ano,
        l.zona,
        l.nrLocal,
        l.nome,
        l.endereco,
        l.bairroTse,
        rec.bairro?.id ?? null,
        lat,
        lon,
      ],
    );
    idPorChave.set(chave, rows[0].id);
    relatorio.locais++;
  }
  // Sem bairro reconhecido pelo nome: tenta pelo ponto dentro do polígono
  await db.query(
    `UPDATE local_votacao lv SET bairro_id = b.id FROM bairro b
      WHERE lv.ano = $1 AND lv.bairro_id IS NULL AND lv.geom IS NOT NULL AND ST_Within(lv.geom, b.geom)`,
    [ano],
  );
  // Conferência manual: pontos fora de Belém
  const { rows: fora } = await db.query(
    `SELECT zona, nr_local, nome FROM local_votacao lv
      WHERE ano = $1 AND geom IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM bairro b WHERE ST_DWithin(b.geom, lv.geom, 0.01))`,
    [ano],
  );
  relatorio.locais_fora_de_belem = fora;

  const zonas = [];
  const nums = [];
  const lids = [];
  const aptos = [];
  const vistas = new Set();
  for (const s of secoes) {
    const k = `${s.zona}|${s.secao}`;
    if (vistas.has(k)) continue;
    vistas.add(k);
    zonas.push(s.zona);
    nums.push(s.secao);
    lids.push(idPorChave.get(s.chave));
    aptos.push(s.aptos);
  }
  await db.query(
    `INSERT INTO secao (ano, zona, secao, local_votacao_id, eleitores_aptos)
     SELECT $1, * FROM unnest($2::int[], $3::int[], $4::int[], $5::int[])`,
    [ano, zonas, nums, lids, aptos],
  );
  relatorio.secoes = zonas.length;

  // Votação por seção (agrega se o arquivo trouxer mais de um turno/linha)
  const agregado = new Map();
  for (const f of arq.votacao) {
    for await (const r of lerCsvEmPartes(f, LER_TSE)) {
      if (!ehBelem(r)) {
        relatorio.ignoradas_outros_municipios++;
        continue;
      }
      if (num(r.NR_TURNO) && num(r.NR_TURNO) !== 1) continue; // 1º turno (proporcionais)
      if ((num(r.QT_VOTOS) ?? 0) < 0) {
        relatorio.linhas_com_votos_negativos =
          (relatorio.linhas_com_votos_negativos || 0) + 1;
        continue;
      }
      const cargo = num(r.CD_CARGO);
      const k = `${cargo}|${num(r.NR_ZONA)}|${num(r.NR_SECAO)}|${String(r.NR_VOTAVEL).trim()}`;
      const atual = agregado.get(k);
      if (atual) atual.votos += num(r.QT_VOTOS) || 0;
      else {
        const c = candidatos.get(`${cargo}|${String(r.NR_VOTAVEL).trim()}`);
        agregado.set(k, {
          cargo,
          zona: num(r.NR_ZONA),
          secao: num(r.NR_SECAO),
          numero: String(r.NR_VOTAVEL).trim(),
          nome: c?.nome || r.NM_VOTAVEL,
          partido: c?.partido || null,
          votos: num(r.QT_VOTOS) || 0,
        });
      }
    }
  }
  const linhas = [...agregado.values()];
  const LOTE = 5000;
  for (let i = 0; i < linhas.length; i += LOTE) {
    const parte = linhas.slice(i, i + LOTE);
    await db.query(
      `INSERT INTO votacao_secao (ano, cargo, zona, secao, candidato_numero, candidato_nome, partido, votos)
       SELECT $1, * FROM unnest($2::int[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[], $8::int[])`,
      [
        ano,
        parte.map((l) => l.cargo),
        parte.map((l) => l.zona),
        parte.map((l) => l.secao),
        parte.map((l) => l.numero),
        parte.map((l) => l.nome),
        parte.map((l) => l.partido),
        parte.map((l) => l.votos),
      ],
    );
  }
  relatorio.linhas_votacao = linhas.length;
  log(
    `TSE ${ano}: ${relatorio.locais} locais, ${relatorio.secoes} seções, ${relatorio.linhas_votacao} linhas de votação`,
  );
  return relatorio;
}

// Conferência contra o Raio-X Votos (totais do Dr. Wanderlan em Belém)
export async function conferirRaioX(db) {
  const { rows } = await db.query(
    `SELECT ano, sum(votos)::int AS votos FROM votacao_secao
      WHERE candidato_numero = '15615' AND cargo = 7 AND ano = ANY($1::int[]) GROUP BY ano`,
    [Object.keys(CONFERENCIA_RAIOX).map(Number)],
  );
  return Object.entries(CONFERENCIA_RAIOX).map(([ano, esperado]) => {
    const obtido = rows.find((r) => r.ano === Number(ano))?.votos ?? 0;
    return { ano: Number(ano), esperado, obtido, confere: obtido === esperado };
  });
}
