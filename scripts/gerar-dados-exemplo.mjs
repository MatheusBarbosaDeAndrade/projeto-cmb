// Gera ARQUIVOS BRUTOS FICTÍCIOS nos mesmos formatos das fontes reais, para o
// pipeline (carga do TSE + migração) rodar de ponta a ponta antes de os arquivos
// reais chegarem:
//   data/exemplo/tse/        votacao_secao_<ano>_PA.csv, eleitorado_local_votacao_<ano>.csv,
//                            consulta_cand_<ano>_PA.csv   (latin-1, separados por ";")
//   data/exemplo/base44/     Cadastro.csv                 (export do Base44)
//   data/exemplo/sendpulse/  *.csv                         (listas do SendPulse)
//   data/exemplo/lotes.json  origem de cada lote
//   data/exemplo/raiox_classificacao.csv
//
// Os totais do Dr. Wanderlan em Belém batem com os números de conferência do
// direcionamento (16.531 em 2022, 12.841 em 2026; Pedreira + Jurunas + Terra Firme
// + Cabanagem perdem 1.737). TODO O RESTO É FICTÍCIO. Dados pessoais são inventados
// (CPFs válidos gerados ao acaso).
//
// Uso: node scripts/gerar-dados-exemplo.mjs [pasta-destino]

import fs from "node:fs";
import path from "node:path";
import { BAIRROS, BAIRROS_PERDA_CITADOS } from "../lib/dados/bairros-belem.js";
import { gerarCsv } from "../lib/importacao/csv.js";

const DEST = process.argv[2] || path.join(process.cwd(), "data", "exemplo");

// ---------- aleatoriedade determinística ----------
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261111);
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const escolher = (arr) => arr[Math.floor(rnd() * arr.length)];
const chance = (p) => rnd() < p;
function escolherPeso(itens, pesos) {
  const t = pesos.reduce((a, b) => a + b, 0);
  let r = rnd() * t;
  for (let i = 0; i < itens.length; i++)
    if ((r -= pesos[i]) < 0) return itens[i];
  return itens[itens.length - 1];
}
// Distribui `total` inteiro proporcionalmente aos pesos (maiores restos).
function distribuir(total, pesos) {
  const soma = pesos.reduce((a, b) => a + b, 0);
  const brutos = pesos.map((p) => (p / soma) * total);
  const base = brutos.map(Math.floor);
  let falta = total - base.reduce((a, b) => a + b, 0);
  const ordem = brutos
    .map((b, i) => [b - Math.floor(b), i])
    .sort((x, y) => y[0] - x[0]);
  for (let k = 0; falta > 0; k = (k + 1) % ordem.length, falta--)
    base[ordem[k][1]]++;
  return base;
}

function escreverLatin1(arquivo, texto) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, Buffer.from(texto, "latin1"));
}
function escreverUtf8(arquivo, texto) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, texto, "utf8");
}

// ---------- território eleitoral ----------
const ZONAS = [1, 28, 29, 30, 73, 74, 75, 76, 95, 96, 97, 98];
const peso = BAIRROS.map((b) =>
  b.grupo === "continente" ? 1 + rnd() * 2.2 : 0.3 + rnd() * 0.6,
);
const locais = [];
let nrLocalPorZona = {};
BAIRROS.forEach((b, bi) => {
  const zona = ZONAS[bi % ZONAS.length];
  const nLocais = b.grupo === "continente" ? entre(3, 6) : entre(1, 2);
  for (let k = 0; k < nLocais; k++) {
    nrLocalPorZona[zona] = (nrLocalPorZona[zona] || 1000) + 10;
    const tipo = escolher([
      "E.E.E.F.",
      "E.M.E.F.",
      "ESCOLA ESTADUAL",
      "UNIDADE PEDAGÓGICA",
      "COLÉGIO",
    ]);
    locais.push({
      zona,
      nr_local: nrLocalPorZona[zona],
      nome: `${tipo} ${escolher(["SANTA", "PROF.", "DOM", "PADRE", "IRMÃ", "DR."])} ${escolher(["MARIA", "JOSÉ", "ANTÔNIO", "LUÍZA", "PEDRO", "ANA", "RAIMUNDO"])} ${escolher(["DA SILVA", "DE NAZARÉ", "COSTA", "MONTEIRO", "BARATA", "DO CARMO"])}`,
      endereco: `${escolher(["RUA", "TRAVESSA", "PASSAGEM", "AVENIDA"])} ${escolher(["DOS MUNDURUCUS", "PADRE EUTÍQUIO", "SÃO MIGUEL", "BARÃO DE IGARAPÉ-MIRI", "DA MARINHA", "ALMIRANTE BARROSO", "PEDRO MIRANDA", "DUQUE DE CAXIAS", "JOSÉ BONIFÁCIO"])}, ${entre(10, 2500)}`,
      bairro: b.nome.toUpperCase(),
      bairroIdx: bi,
      lat: b.lat + (rnd() - 0.5) * 0.006,
      lon: b.lon + (rnd() - 0.5) * 0.006,
      semCoord: chance(0.08), // TSE às vezes não traz coordenada: geocodificar
      nSecoes: b.grupo === "continente" ? entre(8, 16) : entre(4, 8),
    });
  }
});
// Seções (numeração muda entre eleições — por isso sempre carregar com o ano)
function secoesDoAno(ano) {
  const contador = {};
  const lista = [];
  const r = mulberry32(ano);
  locais.forEach((l, li) => {
    for (let s = 0; s < l.nSecoes; s++) {
      contador[l.zona] =
        (contador[l.zona] || 0) + 1 + (r() < 0.05 && ano < 2026 ? 1 : 0);
      lista.push({
        ano,
        zona: l.zona,
        secao: contador[l.zona],
        localIdx: li,
        aptos: 260 + Math.floor(r() * 160),
      });
    }
  });
  return lista;
}

// ---------- votos do Dr. Wanderlan por bairro ----------
const TOT_2022 = 16531;
const TOT_2026 = 12841;
const PERDA_CITADOS = {
  Jurunas: 528,
  "Terra Firme": 463,
  Pedreira: 412,
  Cabanagem: 334,
}; // soma 1.737
const pesoVoto = BAIRROS.map(
  (b, i) =>
    peso[i] *
    (BAIRROS_PERDA_CITADOS.includes(b.nome) ? 3.2 : 1) *
    (0.5 + rnd()),
);
// Bairros citados: base de 2022 grande o bastante para a perda (perde 40–60%)
const v2022 = new Array(BAIRROS.length).fill(0);
const fixos = {};
for (const [nome, perda] of Object.entries(PERDA_CITADOS))
  fixos[nome] = Math.round(perda / (0.4 + rnd() * 0.2));
const somaFixos = Object.values(fixos).reduce((a, b) => a + b, 0);
const idxLivres = BAIRROS.map((b, i) =>
  fixos[b.nome] === undefined ? i : -1,
).filter((i) => i >= 0);
distribuir(
  TOT_2022 - somaFixos,
  idxLivres.map((i) => pesoVoto[i]),
).forEach((v, k) => (v2022[idxLivres[k]] = v));
BAIRROS.forEach(
  (b, i) => fixos[b.nome] !== undefined && (v2022[i] = fixos[b.nome]),
);
const v2026 = new Array(BAIRROS.length).fill(0);
let somaCitados2026 = 0;
BAIRROS.forEach((b, i) => {
  if (PERDA_CITADOS[b.nome] !== undefined) {
    v2026[i] = v2022[i] - PERDA_CITADOS[b.nome];
    somaCitados2026 += v2026[i];
  }
});
const outros = BAIRROS.map((b, i) =>
  PERDA_CITADOS[b.nome] === undefined ? i : -1,
).filter((i) => i >= 0);
const fatores = outros.map((i) => v2022[i] * (0.62 + rnd() * 0.65));
const dist = distribuir(TOT_2026 - somaCitados2026, fatores);
outros.forEach((i, k) => (v2026[i] = dist[k]));
const v2018 = distribuir(
  11870,
  pesoVoto.map((p) => p * (0.6 + rnd() * 0.8)),
);
const ver2020 = distribuir(
  6214,
  peso.map((p) => p * (0.4 + rnd())),
);
const ver2024 = distribuir(
  7389,
  peso.map((p) => p * (0.4 + rnd())),
);

// ---------- arquivos do TSE ----------
const TSE_MUN = "04278";
// Números iguais aos dos candidatos acompanhados (lib/dados/referencia.js);
// nomes fictícios.
const CAND = {
  7: [
    { nr: "15615", nome: "DR. WANDERLAN", sq: "140001", partido: "MDB" },
    { nr: "15150", nome: "CONCORRENTE A", sq: "140002", partido: "MDB" },
    { nr: "50123", nome: "CANDIDATO B", sq: "140003", partido: "PSOL" },
    { nr: "44444", nome: "CANDIDATO C", sq: "140004", partido: "UNIÃO" },
    { nr: "40555", nome: "CANDIDATO D", sq: "140005", partido: "PSB" },
  ],
  13: [
    { nr: "15615", nome: "VEREADORA", sq: "150001", partido: "MDB" },
    { nr: "45123", nome: "VEREADOR X", sq: "150002", partido: "PSDB" },
    { nr: "13456", nome: "VEREADOR Y", sq: "150003", partido: "PT" },
  ],
};

function gerarEleicao(ano, cargo, votosPorBairro) {
  const secoes = secoesDoAno(ano);
  const porBairro = BAIRROS.map(() => []);
  secoes.forEach((s, si) => porBairro[locais[s.localIdx].bairroIdx].push(si));
  const principal = new Array(secoes.length).fill(0);
  porBairro.forEach((idxs, bi) => {
    if (!idxs.length) return;
    const d = distribuir(
      votosPorBairro[bi],
      idxs.map((si) => secoes[si].aptos * (0.5 + rnd())),
    );
    idxs.forEach((si, k) => (principal[si] = d[k]));
  });
  const cab = [
    "DT_GERACAO",
    "HH_GERACAO",
    "ANO_ELEICAO",
    "CD_TIPO_ELEICAO",
    "NM_TIPO_ELEICAO",
    "NR_TURNO",
    "CD_ELEICAO",
    "DS_ELEICAO",
    "DT_ELEICAO",
    "TP_ABRANGENCIA",
    "SG_UF",
    "SG_UE",
    "NM_UE",
    "CD_MUNICIPIO",
    "NM_MUNICIPIO",
    "NR_ZONA",
    "NR_SECAO",
    "CD_CARGO",
    "DS_CARGO",
    "NR_VOTAVEL",
    "NM_VOTAVEL",
    "QT_VOTOS",
    "NR_LOCAL_VOTACAO",
    "SQ_CANDIDATO",
    "NM_LOCAL_VOTACAO",
    "DS_LOCAL_VOTACAO_ENDERECO",
  ];
  const linhas = [];
  const dsCargo = cargo === 7 ? "DEPUTADO ESTADUAL" : "VEREADOR";
  secoes.forEach((s, si) => {
    const l = locais[s.localIdx];
    const comparecimento = Math.round(s.aptos * (0.72 + rnd() * 0.12));
    const brancos = Math.round(comparecimento * 0.03);
    const nulos = Math.round(comparecimento * 0.05);
    const validos = Math.max(principal[si], comparecimento - brancos - nulos);
    let resto = validos - principal[si];
    const outrosCand = CAND[cargo].slice(1);
    const partes = distribuir(
      resto,
      outrosCand.map(() => 0.5 + rnd()),
    );
    const registros = [
      [CAND[cargo][0], principal[si]],
      ...outrosCand.map((c, k) => [c, partes[k]]),
      [{ nr: "95", nome: "VOTO BRANCO", sq: "-1" }, brancos],
      [{ nr: "96", nome: "VOTO NULO", sq: "-1" }, nulos],
    ];
    for (const [c, qt] of registros) {
      linhas.push({
        DT_GERACAO: "05/10/" + ano,
        HH_GERACAO: "10:00:00",
        ANO_ELEICAO: ano,
        CD_TIPO_ELEICAO: 2,
        NM_TIPO_ELEICAO: "ELEIÇÃO ORDINÁRIA",
        NR_TURNO: 1,
        CD_ELEICAO: cargo === 7 ? 546 : 426,
        DS_ELEICAO: `ELEIÇÃO GERAL ${ano}`,
        DT_ELEICAO: `0${ano % 2 ? 4 : 2}/10/${ano}`,
        TP_ABRANGENCIA: cargo === 7 ? "E" : "M",
        SG_UF: "PA",
        SG_UE: cargo === 7 ? "PA" : TSE_MUN,
        NM_UE: cargo === 7 ? "PARÁ" : "BELÉM",
        CD_MUNICIPIO: TSE_MUN,
        NM_MUNICIPIO: "BELÉM",
        NR_ZONA: s.zona,
        NR_SECAO: s.secao,
        CD_CARGO: cargo,
        DS_CARGO: dsCargo,
        NR_VOTAVEL: c.nr,
        NM_VOTAVEL: c.nome,
        QT_VOTOS: qt,
        NR_LOCAL_VOTACAO: l.nr_local,
        SQ_CANDIDATO: c.sq,
        NM_LOCAL_VOTACAO: l.nome,
        DS_LOCAL_VOTACAO_ENDERECO: l.endereco,
      });
    }
  });
  // Uma seção de outro município (deve ser filtrada na carga)
  linhas.push({
    ...linhas[0],
    CD_MUNICIPIO: "04308",
    NM_MUNICIPIO: "ANANINDEUA",
    QT_VOTOS: 999,
  });
  escreverLatin1(
    path.join(DEST, "tse", `votacao_secao_${ano}_PA.csv`),
    gerarCsv(linhas, cab, { separador: ";", aspasSempre: true }),
  );

  const eleitorado = secoes.map((s) => {
    const l = locais[s.localIdx];
    return {
      AA_ELEICAO: ano,
      SG_UF: "PA",
      CD_MUNICIPIO: TSE_MUN,
      NM_MUNICIPIO: "BELÉM",
      NR_ZONA: s.zona,
      NR_SECAO: s.secao,
      NR_LOCAL_VOTACAO: l.nr_local,
      NM_LOCAL_VOTACAO: l.nome,
      DS_ENDERECO: l.endereco,
      NM_BAIRRO: l.bairro,
      NR_CEP: `66${entre(0, 999).toString().padStart(3, "0")}000`,
      NR_LATITUDE: l.semCoord ? "-1" : l.lat.toFixed(6),
      NR_LONGITUDE: l.semCoord ? "-1" : l.lon.toFixed(6),
      QT_ELEITOR_SECAO: s.aptos,
    };
  });
  escreverLatin1(
    path.join(DEST, "tse", `eleitorado_local_votacao_${ano}.csv`),
    gerarCsv(eleitorado, null, { separador: ";", aspasSempre: true }),
  );

  const cands = CAND[cargo].map((c) => ({
    ANO_ELEICAO: ano,
    SG_UF: "PA",
    SG_UE: cargo === 7 ? "PA" : TSE_MUN,
    CD_CARGO: cargo,
    DS_CARGO: dsCargo,
    SQ_CANDIDATO: c.sq,
    NR_CANDIDATO: c.nr,
    NM_URNA_CANDIDATO: c.nome,
    SG_PARTIDO: c.partido,
  }));
  escreverLatin1(
    path.join(DEST, "tse", `consulta_cand_${ano}_PA.csv`),
    gerarCsv(cands, null, { separador: ";", aspasSempre: true }),
  );
  return secoes;
}

gerarEleicao(2018, 7, v2018);
gerarEleicao(2020, 13, ver2020);
gerarEleicao(2022, 7, v2022);
gerarEleicao(2024, 13, ver2024);
const secoes2026 = gerarEleicao(2026, 7, v2026);

// Classificação do Raio-X (fictícia, derivada da variação) — substituir pela real
const classif = BAIRROS.map((b, i) => {
  const varPct = v2022[i] ? (v2026[i] - v2022[i]) / v2022[i] : 0;
  let c;
  if (BAIRROS_PERDA_CITADOS.includes(b.nome) || varPct < -0.3) c = "Recuperar";
  else if (v2026[i] > 380) c = "Reduto";
  else if (v2026[i] > 160) c = "Base";
  else c = "Expandir";
  return { bairro: b.nome, classificacao: c };
});
escreverUtf8(path.join(DEST, "raiox_classificacao.csv"), gerarCsv(classif));

// ---------- cadastros (Base44 + SendPulse) ----------
const NOMES = [
  "MARIA",
  "ANA",
  "JOSÉ",
  "JOÃO",
  "ANTÔNIO",
  "FRANCISCA",
  "RAIMUNDA",
  "PEDRO",
  "LUCAS",
  "JULIANA",
  "FERNANDA",
  "CARLOS",
  "PAULO",
  "ADRIANA",
  "MÁRCIA",
  "RAIMUNDO",
  "SEBASTIÃO",
  "ROSÂNGELA",
  "EDILENE",
  "CLEIDE",
  "WANDERSON",
  "JOSIANE",
  "RENATO",
  "PATRÍCIA",
  "BRUNO",
  "LETÍCIA",
  "GABRIEL",
  "TATIANE",
  "DENISE",
  "MANOEL",
  "BENEDITA",
  "ELIANE",
  "JORGE",
  "SANDRA",
  "ALESSANDRA",
  "KLEBER",
  "NAZARÉ",
  "CONCEIÇÃO",
  "IVONE",
  "ROBSON",
];
const MEIOS = ["DA", "DE", "DOS", "DO", ""];
const SOBRENOMES = [
  "SILVA",
  "SANTOS",
  "OLIVEIRA",
  "SOUZA",
  "COSTA",
  "PEREIRA",
  "FERREIRA",
  "RODRIGUES",
  "ALMEIDA",
  "NASCIMENTO",
  "LIMA",
  "ARAÚJO",
  "BARBOSA",
  "CARDOSO",
  "MONTEIRO",
  "PINHEIRO",
  "MORAES",
  "QUARESMA",
  "BARATA",
  "NAZARÉ",
  "CONCEIÇÃO",
  "TAVARES",
  "CAMPOS",
  "MACIEL",
  "GOMES",
  "BRAGA",
  "FARIAS",
  "CORRÊA",
];
const RUAS = [
  "Rua dos Mundurucus",
  "Tv. Padre Eutíquio",
  "Pass. São Pedro",
  "Rua São Miguel",
  "Av. Almirante Barroso",
  "Tv. Mauriti",
  "Rua Nova",
  "Pass. Boa Esperança",
  "Av. Pedro Miranda",
  "Tv. WE 20",
  "Rua da Paz",
  "Pass. Santa Maria",
  "Av. Bernardo Sayão",
  "Rua Liberato de Castro",
  "Tv. Lomas Valentinas",
];

function gerarCpf() {
  const d = Array.from({ length: 9 }, () => entre(0, 9));
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += d[i] * (n + 1 - i);
    const r = (s * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join("");
}
const fmtCpf = (c) =>
  `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;

// formatos bagunçados de telefone, como chegam nas exportações
function telBagunçado(num8) {
  const t = "9" + num8;
  return escolher([
    `(91) ${t.slice(0, 5)}-${t.slice(5)}`,
    `91${t}`,
    `+55 91 ${t}`,
    `${t.slice(0, 5)}-${t.slice(5)}`,
    `091 ${t}`,
    `5591${t}`,
    `(91)${num8}`,
  ]);
}
function bairroBagunçado(nome) {
  return escolher([
    nome,
    nome.toUpperCase(),
    nome.normalize("NFD").replace(/[̀-ͯ]/g, ""),
    ` ${nome.toLowerCase()} `,
    nome,
  ]);
}
const BAIRROS_NAO_RECONHECIDOS = [
  ["Bairro do Jurunas", 0], // reconhecido (nome alternativo) — controle
  ["TERRA FIRMI", 1],
  ["Jurunass", 1],
  ["Pedrera", 1],
  ["Sacramentaa", 1],
  ["perto da feira", 0],
  ["Conj. Satélite", 0],
  ["Cohab", 0],
  ["Estrada Nova", 0],
];

const pesoCad = BAIRROS.map(
  (b, i) => peso[i] * (BAIRROS_PERDA_CITADOS.includes(b.nome) ? 2.2 : 1),
);
const N_PESSOAS = 19150;
const AGORA = new Date("2026-11-05T12:00:00-03:00");
const pessoas = [];
for (let i = 0; i < N_PESSOAS; i++) {
  const bi = BAIRROS.indexOf(escolherPeso(BAIRROS, pesoCad));
  const b = BAIRROS[bi];
  const nome =
    `${escolher(NOMES)}${chance(0.5) ? " " + escolher(NOMES) : ""} ${escolher(MEIOS)} ${escolher(SOBRENOMES)} ${escolher(SOBRENOMES)}`.replace(
      /\s+/g,
      " ",
    );
  const citado = BAIRROS_PERDA_CITADOS.includes(b.nome);
  // Bairros citados têm base "envelhecida": cadastros mais antigos
  const diasAtras = citado
    ? entre(200, 2400)
    : chance(0.45)
      ? entre(5, 365)
      : entre(366, 2200);
  const criado = new Date(
    AGORA.getTime() - diasAtras * 86400000 - entre(0, 86399) * 1000,
  );
  const temSecao = chance(0.38);
  const sec = temSecao
    ? escolher(secoes2026.filter((s) => locais[s.localIdx].bairroIdx === bi)) ||
      escolher(secoes2026)
    : null;
  pessoas.push({
    nome,
    cpf: chance(0.82) ? gerarCpf() : "",
    tel8: chance(0.93) ? String(entre(10000000, 99999999)) : "",
    email: chance(0.3)
      ? `${nome.split(" ")[0].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}${entre(1, 999)}@exemplo.com`
      : "",
    endereco: chance(0.88) ? `${escolher(RUAS)}, ${entre(1, 3000)}` : "",
    cep: chance(0.6)
      ? `66${entre(0, 999).toString().padStart(3, "0")}${entre(0, 999).toString().padStart(3, "0")}`
      : "",
    bairro: b.nome,
    zona: sec ? sec.zona : "",
    secao: sec ? sec.secao : "",
    nasc: chance(0.7)
      ? `${String(entre(1, 28)).padStart(2, "0")}/${String(entre(1, 12)).padStart(2, "0")}/${entre(1945, 2007)}`
      : "",
    criado,
    origem: escolherPeso(
      ["Moving", "Gabinete", "Campanha 2026", ""],
      citado ? [2, 3, 2, 3] : [5, 3, 3, 2],
    ),
  });
}

const base44 = [];
const spMoving = [];
const spGeral = [];
let seq = 1;
function linhaBase44(p, variante = false) {
  let bairro = bairroBagunçado(p.bairro);
  if (chance(0.025)) bairro = escolher(BAIRROS_NAO_RECONHECIDOS)[0];
  if (chance(0.004)) bairro = "";
  let cpf = p.cpf ? (chance(0.5) ? fmtCpf(p.cpf) : p.cpf) : "";
  if (cpf && chance(0.035))
    cpf = cpf.slice(0, -1) + ((Number(cpf.slice(-1)) + 1) % 10); // dígito errado
  return {
    id: `b44_${(seq++).toString(36)}${entre(100, 999)}`,
    created_date: p.criado.toISOString(),
    updated_date: p.criado.toISOString(),
    created_by: escolher([
      "gabinete@exemplo.org",
      "moving@exemplo.org",
      "campanha@exemplo.org",
      "",
    ]),
    nome_completo: variante
      ? p.nome.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
      : chance(0.3)
        ? ` ${p.nome.toLowerCase()} `
        : p.nome,
    cpf,
    telefone: p.tel8 ? telBagunçado(p.tel8) : chance(0.3) ? "0000-0000" : "",
    email: p.email,
    endereco: p.endereco,
    cep:
      p.cep && chance(0.7) ? `${p.cep.slice(0, 5)}-${p.cep.slice(5)}` : p.cep,
    bairro,
    zona_eleitoral: p.zona,
    secao_eleitoral: p.secao,
    data_nascimento: p.nasc,
    projeto: p.origem,
  };
}
for (const p of pessoas) {
  if (p.origem === "" && chance(0.5)) {
    // Parte dos sem-origem está só no SendPulse
    (chance(0.4) ? spMoving : spGeral).push(p);
    continue;
  }
  base44.push(linhaBase44(p));
  // Duplicados: mesmo CPF em outro projeto/data, ou mesmo telefone com nome escrito diferente
  if (chance(0.11)) {
    const outro = {
      ...p,
      criado: new Date(p.criado.getTime() + entre(20, 400) * 86400000),
      origem: escolher(["Moving", "Gabinete", "Campanha 2026"]),
    };
    if (outro.criado > AGORA) outro.criado = AGORA;
    if (!p.cpf || chance(0.3)) outro.cpf = "";
    base44.push(linhaBase44(outro, true));
  }
}
// Alguns do SendPulse também estão no Base44 (mesmo telefone + nome)
const duplicadosSp = pessoas
  .filter((p) => p.origem !== "" && p.tel8)
  .slice(0, 900);
function linhaSp(p) {
  return {
    email: p.email || "",
    phone: p.tel8 ? `+5591${"9" + p.tel8}` : "",
    name: p.nome.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    "Data de adição": p.criado
      .toISOString()
      .slice(0, 10)
      .split("-")
      .reverse()
      .join("/"),
    bairro: chance(0.02)
      ? escolher(BAIRROS_NAO_RECONHECIDOS)[0]
      : bairroBagunçado(p.bairro),
    cpf: p.cpf && chance(0.4) ? p.cpf : "",
    status: escolher(["ativo", "ativo", "ativo", "não confirmado"]),
  };
}
const spMovingLinhas = [
  ...spMoving.map(linhaSp),
  ...duplicadosSp.slice(0, 400).map(linhaSp),
];
const spGeralLinhas = [
  ...spGeral.map(linhaSp),
  ...duplicadosSp.slice(400).map(linhaSp),
];

escreverUtf8(path.join(DEST, "base44", "Cadastro.csv"), gerarCsv(base44));
escreverUtf8(
  path.join(DEST, "sendpulse", "lista_moving_2025.csv"),
  gerarCsv(spMovingLinhas, null, { separador: ";" }),
);
escreverUtf8(
  path.join(DEST, "sendpulse", "lista_geral.csv"),
  gerarCsv(spGeralLinhas, null, { separador: ";" }),
);

// Origem por lote (passo 2 da migração). Onde o dado não traz origem, o lote define;
// "perguntar ao Philipe" = origem ainda indefinida -> "Outros" até a resposta.
const lotes = {
  "base44/Cadastro.csv": {
    fonte: "base44",
    origem_por_campo: "projeto",
    origem_padrao: "Outros",
    observacao: "registros sem 'projeto' -> Outros (perguntar ao Philipe)",
  },
  "sendpulse/lista_moving_2025.csv": { fonte: "sendpulse", origem: "Moving" },
  "sendpulse/lista_geral.csv": {
    fonte: "sendpulse",
    origem: "Outros",
    observacao: "lista sem origem definida — perguntar ao Philipe",
  },
};
escreverUtf8(
  path.join(DEST, "lotes.json"),
  JSON.stringify(lotes, null, 2) + "\n",
);

const total = base44.length + spMovingLinhas.length + spGeralLinhas.length;
console.log(`Dados de exemplo gerados em ${DEST}`);
console.log(
  `  cadastros brutos: ${total} (Base44 ${base44.length}, SendPulse ${spMovingLinhas.length + spGeralLinhas.length})`,
);
console.log(
  `  Dr. Wanderlan em Belém: 2022 = ${v2022.reduce((a, b) => a + b)}, 2026 = ${v2026.reduce((a, b) => a + b)}`,
);
console.log(`  seções 2026: ${secoes2026.length}, locais: ${locais.length}`);
