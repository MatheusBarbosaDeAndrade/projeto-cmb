// Prepara o ambiente de homologação do zero (reexecutável):
//   1. migrações do banco
//   2. tabela única dos 71 bairros (+ contornos oficiais do IBGE, + classificação do Raio-X)
//   3. listas: origens, categorias, órgãos, serviços e polos, candidatos acompanhados
//   4. equipes e usuários de teste (um por papel), com segundo fator
//   5. carga do TSE (2018–2026) + conferência com o Raio-X
//   6. migração Base44/SendPulse + relatório
//   7. dados de demonstração: pessoas do roteiro, demandas, envios do Kobo
//
// Uso: npm run seed            (usa data/brutos se existir, senão data/exemplo)
//      npm run seed -- --sem-demo   (pula o passo 7)

import fs from "node:fs";
import path from "node:path";
import database from "../infra/database.js";
import { migrate } from "../infra/migrate.js";
import {
  carregarBairros,
  carregarClassificacao,
  carregarGeojsonBairros,
} from "../lib/importacao/bairros.js";
import { BAIRROS } from "../lib/dados/bairros-belem.js";
import {
  carregarAnoTse,
  anosDisponiveis,
  conferirRaioX,
} from "../lib/importacao/tse.js";
import { rodarMigracao, pastaBrutos } from "../lib/importacao/migracao.js";
import {
  ORIGENS,
  CATEGORIAS,
  ORGAOS,
  SERVICOS,
  CANDIDATOS,
} from "../lib/dados/referencia.js";
import { hashSenha } from "../lib/auth/senha.js";
import { gerarSegredo } from "../lib/auth/totp.js";
import { atualizarViews } from "../lib/views.js";
import { semearDemo } from "./demo.mjs";
import { vincularPorTerritorio } from "../lib/equipes.js";

const semDemo = process.argv.includes("--sem-demo");
// Contornos oficiais dos bairros (IBGE, Censo 2022), versionados com o código
const MALHA_OFICIAL = path.join(
  process.cwd(),
  "lib",
  "dados",
  "bairros-belem-ibge2022.geojson",
);
const SENHA = process.env.SENHA_HOMOLOGACAO || "homolog2026";

async function listas() {
  for (const o of ORIGENS) {
    await database.query(
      "INSERT INTO origem (nome, peso, cor) VALUES ($1, $2, $3) ON CONFLICT (nome) DO NOTHING",
      [o.nome, o.peso, o.cor],
    );
  }
  for (const c of CATEGORIAS)
    await database.query(
      "INSERT INTO categoria (nome) VALUES ($1) ON CONFLICT DO NOTHING",
      [c],
    );
  for (const o of ORGAOS) {
    await database.query(
      "INSERT INTO orgao (nome, esfera, contato) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [o.nome, o.esfera, o.contato],
    );
  }
  for (const s of SERVICOS) {
    await database.query(
      "INSERT INTO servico (nome) VALUES ($1) ON CONFLICT (nome) DO NOTHING",
      [s.nome],
    );
    for (const p of s.polos)
      await database.query(
        `INSERT INTO polo (servico_id, nome) SELECT id, $2 FROM servico WHERE nome = $1
         ON CONFLICT (servico_id, nome) DO NOTHING`,
        [s.nome, p],
      );
  }
  for (const c of CANDIDATOS) {
    await database.query(
      "INSERT INTO candidato_acompanhado (numero, nome, ano, cargo, principal) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
      [c.numero, c.nome, c.ano, c.cargo, c.principal],
    );
  }
}

const EQUIPES = [
  {
    nome: "Equipe Jurunas",
    regiao: "Jurunas, Condor, Cidade Velha, Batista Campos",
    bairros: [
      "Jurunas",
      "Condor",
      "Cidade Velha",
      "Batista Campos",
      "Cremação",
    ],
  },
  {
    nome: "Equipe Guamá",
    regiao: "Guamá, Terra Firme, Universitário, Canudos",
    bairros: ["Guamá", "Terra Firme", "Universitário", "Canudos"],
  },
  {
    nome: "Equipe Pedreira",
    regiao: "Pedreira, Sacramenta, Telégrafo",
    bairros: ["Pedreira", "Sacramenta", "Telégrafo", "Fátima"],
  },
];

const USUARIOS = [
  {
    nome: "Coordenação Exemplo",
    email: "coordenacao@exemplo.org",
    papel: "coordenacao",
  },
  { nome: "Ana", email: "ana@exemplo.org", papel: "assessor" },
  { nome: "Bruno", email: "bruno@exemplo.org", papel: "assessor" },
  {
    nome: "João Exemplo",
    email: "joao@exemplo.org",
    papel: "guerreiro",
    equipe: "Equipe Jurunas",
    guerreiro: true,
  },
  {
    nome: "Maria Exemplo",
    email: "maria.guerreira@exemplo.org",
    papel: "guerreiro",
    equipe: "Equipe Guamá",
    guerreiro: true,
  },
  {
    nome: "Pedro Exemplo",
    email: "pedro@exemplo.org",
    papel: "guerreiro",
    equipe: "Equipe Pedreira",
    guerreiro: true,
  },
  {
    nome: "Formiguinha F-07",
    email: "f07@exemplo.org",
    papel: "formiguinha",
    equipe: "Equipe Jurunas",
    apelido: "F-07",
    kobo: "f07_jurunas",
  },
  {
    nome: "Formiguinha F-03",
    email: "f03@exemplo.org",
    papel: "formiguinha",
    equipe: "Equipe Jurunas",
    apelido: "F-03",
    kobo: "f03_jurunas",
  },
  {
    nome: "Formiguinha F-12",
    email: "f12@exemplo.org",
    papel: "formiguinha",
    equipe: "Equipe Guamá",
    apelido: "F-12",
    kobo: "f12_guama",
  },
  {
    nome: "Formiguinha F-21",
    email: "f21@exemplo.org",
    papel: "formiguinha",
    equipe: "Equipe Pedreira",
    apelido: "F-21",
    kobo: "f21_pedreira",
  },
];

async function equipesEUsuarios() {
  for (const e of EQUIPES) {
    await database.query(
      `INSERT INTO equipe (nome, regiao, bairros_ids)
       VALUES ($1, $2, (SELECT coalesce(array_agg(id), '{}') FROM bairro WHERE nome_oficial = ANY($3::text[])))
       ON CONFLICT (nome) DO UPDATE SET bairros_ids = EXCLUDED.bairros_ids`,
      [e.nome, e.regiao, e.bairros],
    );
  }
  const segredos = [];
  for (const u of USUARIOS) {
    const { rows: eq } = await database.query(
      "SELECT id FROM equipe WHERE nome = $1",
      [u.equipe ?? ""],
    );
    const { rows: ex } = await database.query(
      "SELECT id, mfa_segredo FROM usuario WHERE email = $1",
      [u.email],
    );
    let id = ex[0]?.id;
    let segredo = ex[0]?.mfa_segredo;
    if (!id) {
      segredo = gerarSegredo();
      const { rows } = await database.query(
        `INSERT INTO usuario (nome, email, senha_hash, papel, equipe_id, apelido, kobo_username, mfa_ativo, mfa_segredo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8) RETURNING id`,
        [
          u.nome,
          u.email,
          hashSenha(SENHA),
          u.papel,
          eq[0]?.id ?? null,
          u.apelido ?? null,
          u.kobo ?? null,
          segredo,
        ],
      );
      id = rows[0].id;
    }
    if (u.guerreiro)
      await database.query(
        "UPDATE equipe SET guerreiro_id = $1 WHERE id = $2",
        [id, eq[0].id],
      );
    segredos.push({ email: u.email, papel: u.papel, segredo });
  }
  return segredos;
}

async function main() {
  const t0 = Date.now();
  await migrate();
  await database.transaction(async (tx) => {
    await carregarBairros(tx);
  });
  const malha = await carregarGeojsonBairros(
    database,
    MALHA_OFICIAL,
    "NM_BAIRRO",
  );
  if (malha.naoReconhecidos.length)
    console.log(
      "  atenção: bairros da malha do IBGE sem correspondência:",
      malha.naoReconhecidos,
    );
  const pasta = pastaBrutos();
  // Classificação real tem prioridade mesmo sem os cadastros reais (lotes.json):
  // senão o seed trocaria a classificação real pela fictícia de data/exemplo.
  const raioxReal = path.join(
    process.cwd(),
    "data",
    "brutos",
    "raiox_classificacao.csv",
  );
  const classificacao = await carregarClassificacao(
    database,
    fs.existsSync(raioxReal)
      ? raioxReal
      : path.join(pasta, "raiox_classificacao.csv"),
  );
  const nClass = classificacao.atualizados;
  console.log(
    `bairros: ${BAIRROS.length} carregados (${malha.atualizados} com contorno oficial do IBGE), ${nClass} com classificação do Raio-X`,
  );
  await listas();
  const segredos = await equipesEUsuarios();

  // Votos reais do TSE têm prioridade mesmo sem os cadastros reais (lotes.json):
  // senão o seed trocaria os votos reais pelos fictícios de data/exemplo.
  const tseReal = path.join(process.cwd(), "data", "brutos", "tse");
  const pastaTse = (await anosDisponiveis(tseReal)).length
    ? tseReal
    : path.join(pasta, "tse");
  console.log(`TSE: ${pastaTse}`);
  for (const ano of await anosDisponiveis(pastaTse)) {
    const rel = await carregarAnoTse(database, pastaTse, ano);
    if (rel.locais_fora_de_belem.length)
      console.log(
        `  atenção: ${rel.locais_fora_de_belem.length} locais fora de Belém para conferir à mão`,
      );
  }
  await database.query(
    `INSERT INTO importacao_execucao (tipo, concluida_em, relatorio) VALUES ('tse', now(), $1)`,
    [{ conferencia_raiox: await conferirRaioX(database) }],
  );
  for (const c of await conferirRaioX(database)) {
    console.log(
      `conferência Raio-X ${c.ano}: esperado ${c.esperado}, carregado ${c.obtido} -> ${c.confere ? "OK" : "DIVERGENTE"}`,
    );
  }

  await rodarMigracao(database, { pasta });
  if (!semDemo) await semearDemo(database);
  await vincularPorTerritorio(database);
  await atualizarViews(database, { analisar: true });

  fs.mkdirSync(path.join(process.cwd(), "data"), { recursive: true });
  console.log(
    `\nPronto em ${Math.round((Date.now() - t0) / 1000)}s. Usuários de teste (senha: ${SENHA}):`,
  );
  for (const s of segredos) console.log(`  ${s.papel.padEnd(12)} ${s.email}`);
  console.log(
    "Código do segundo fator: npm run totp -- <email>  (ou cadastre o segredo num app autenticador)",
  );
  await database.end();
}

main().catch(async (e) => {
  console.error(e);
  await database.end();
  process.exit(1);
});
