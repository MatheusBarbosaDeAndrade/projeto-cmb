import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { lerCsv } from "./csv.js";
import { padronizarPessoa, CAMPOS_PESSOA } from "../pessoas.js";
import { carregarReconhecedor } from "../bairros.js";
import {
  similaridadeNome,
  normalizarTexto,
  somenteDigitos,
} from "../validacao.js";
import { geocodificarPessoasPendentes } from "../geocodificacao.js";
import { atualizarViews } from "../views.js";
import { vincularPorTerritorio } from "../equipes.js";

// Migração do Base44 e do SendPulse — script REEXECUTÁVEL: roda do zero quantas
// vezes for preciso e, com os mesmos arquivos, gera o mesmo resultado e relatório.
//  1. Arquivos brutos ficam intocados (só leitura; checksum no relatório)
//  2. Origem de cada lote marcada antes de qualquer limpeza (lotes.json)
//  3. Padronização: nome, CPF, telefone (+55 DDD), CEP, datas
//  4. Bairro pela tabela única; não reconhecidos -> fila de correção
//  5. Duplicados: CPF; sem CPF, telefone + nome parecido. Mantém o mais completo e
//     guarda TODAS as datas e origens na tabela cadastro
//  6. Geocodificação de endereço/CEP
//  7. Carga no banco + relatório

export const PREFIXO_LOTE = "migracao:";

export function pastaBrutos() {
  if (process.env.DADOS_BRUTOS) return process.env.DADOS_BRUTOS;
  const real = path.join(process.cwd(), "data", "brutos");
  if (fs.existsSync(path.join(real, "lotes.json"))) return real;
  return path.join(process.cwd(), "data", "exemplo");
}

// Mapeia as colunas de cada fonte para os campos do nosso modelo.
const MAPEAMENTO = {
  base44: (r) => ({
    id_externo: r.id,
    data: r.created_date,
    nome: r.nome_completo ?? r.nome ?? r.full_name,
    cpf: r.cpf,
    telefone: r.telefone ?? r.phone,
    email: r.email,
    endereco: r.endereco ?? r.address,
    cep: r.cep,
    bairro: r.bairro ?? r.neighborhood,
    zona: r.zona_eleitoral ?? r.zona,
    secao: r.secao_eleitoral ?? r.secao,
    data_nascimento: r.data_nascimento,
  }),
  sendpulse: (r) => ({
    id_externo: r.email || r.phone,
    data: r["Data de adição"] ?? r.created ?? r.data,
    nome: r.name ?? r.nome,
    cpf: r.cpf,
    telefone: r.phone ?? r.telefone,
    email: r.email,
    bairro: r.bairro,
  }),
  planilha: (r) => ({
    id_externo: r.id,
    data: r.data_cadastro ?? r.data,
    nome: r.nome,
    cpf: r.cpf,
    telefone: r.telefone,
    email: r.email,
    endereco: r.endereco,
    cep: r.cep,
    bairro: r.bairro,
    zona: r.zona,
    secao: r.secao,
    data_nascimento: r.data_nascimento,
  }),
};

function dataCadastro(valor) {
  const s = String(valor ?? "").trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m)
    return new Date(
      `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T12:00:00-03:00`,
    );
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const completude = (d) =>
  CAMPOS_PESSOA.filter(
    (c) => d[c] !== undefined && d[c] !== null && d[c] !== "",
  ).length;

// Lê e padroniza um lote. Devolve registros prontos (com bairro_id) e pendentes.
export function prepararRegistros(
  linhas,
  { fonte, lote, origemDe },
  reconhecedor,
  contagem,
) {
  const prontos = [];
  const pendentes = [];
  const mapear = MAPEAMENTO[fonte] || MAPEAMENTO.planilha;
  for (const linha of linhas) {
    contagem.registros_lidos++;
    const bruto = mapear(linha);
    const origem = origemDe(linha);
    const { dados, problemas } = padronizarPessoa(bruto);
    if (problemas.includes("cpf_invalido")) contagem.cpf_invalido++;
    if (!dados.telefone) contagem.sem_telefone_valido++;
    if (problemas.includes("data_invalida"))
      contagem.problemas.data_nascimento_invalida++;
    if (bruto.email && !dados.email) contagem.problemas.email_invalido++;
    if (/^0+-?0+$/.test(somenteDigitos(bruto.telefone)) && bruto.telefone)
      contagem.problemas.telefone_zerado++;
    if (!dados.nome) {
      contagem.problemas.sem_nome++;
      continue;
    }
    // Corrigido automaticamente: algum campo mudou na padronização
    // (caixa/espaços do nome não contam como correção)
    const corrigiu =
      (dados.telefone && dados.telefone !== bruto.telefone) ||
      (dados.cpf && dados.cpf !== bruto.cpf) ||
      (dados.cep && dados.cep !== bruto.cep);
    const data = dataCadastro(bruto.data);
    if (!data) contagem.problemas.data_cadastro_invalida++;
    const reg = {
      dados,
      origem,
      data: data || new Date("2020-01-01T12:00:00-03:00"),
      lote: PREFIXO_LOTE + lote,
      id_externo: bruto.id_externo || null,
      fonte,
    };
    const rec = reconhecedor.reconhecer(bruto.bairro);
    if (rec.bairro) {
      if (
        normalizarTexto(bruto.bairro) !==
        normalizarTexto(rec.bairro.nome_oficial)
      )
        contagem.bairro_por_apelido++;
      dados.bairro_id = rec.bairro.id;
      if (corrigiu) contagem.corrigidos++;
      prontos.push(reg);
    } else {
      contagem.bairro_nao_reconhecido++;
      pendentes.push({
        ...reg,
        texto_original: String(bruto.bairro ?? "").trim() || "(vazio)",
        chave: rec.chave || "(vazio)",
        sugestao_id: rec.sugestao?.id ?? null,
      });
    }
  }
  return { prontos, pendentes };
}

// Deduplicação em memória (determinística: ordem por data, depois por lote/id).
export function deduplicar(registros, existentes = []) {
  const grupos = [];
  const porCpf = new Map();
  const porTel = new Map();
  const add = (g) => {
    if (g.dados.cpf) porCpf.set(g.dados.cpf, g);
    if (g.dados.telefone) {
      if (!porTel.has(g.dados.telefone)) porTel.set(g.dados.telefone, []);
      if (!porTel.get(g.dados.telefone).includes(g))
        porTel.get(g.dados.telefone).push(g);
    }
  };
  for (const e of existentes) {
    const g = { existenteId: e.id, dados: { ...e }, registros: [], unidos: [] };
    grupos.push(g);
    add(g);
  }
  const ordenados = [...registros].sort(
    (a, b) =>
      a.data - b.data ||
      String(a.lote + a.id_externo).localeCompare(
        String(b.lote + b.id_externo),
      ),
  );
  let duplicados = 0;
  let unidosExistentes = 0;
  for (const r of ordenados) {
    let g = r.dados.cpf ? porCpf.get(r.dados.cpf) : null;
    let chave = g ? "cpf" : null;
    if (!g && r.dados.telefone) {
      for (const c of porTel.get(r.dados.telefone) || []) {
        if (r.dados.cpf && c.dados.cpf && c.dados.cpf !== r.dados.cpf) continue;
        if (similaridadeNome(c.dados.nome, r.dados.nome) >= 0.75) {
          g = c;
          chave = "telefone_nome";
          break;
        }
      }
    }
    if (g) {
      if (g.existenteId && !g.registros.length) unidosExistentes++;
      else duplicados++;
      // Mantém o mais completo; preenche lacunas com os outros
      const base =
        completude(r.dados) > completude(g.dados)
          ? { ...r.dados }
          : { ...g.dados };
      const outro = base === g.dados ? r.dados : g.dados;
      for (const c of CAMPOS_PESSOA)
        if (
          (base[c] === undefined || base[c] === null || base[c] === "") &&
          outro[c]
        )
          base[c] = outro[c];
      if (g.existenteId) base.nome = g.dados.nome; // não renomeia quem já está na base
      g.dados = base;
      g.registros.push(r);
      g.unidos.push({ chave, data: r.data, origem: r.origem });
      add(g);
    } else {
      const novo = { dados: { ...r.dados }, registros: [r], unidos: [] };
      grupos.push(novo);
      add(novo);
    }
  }
  return { grupos, duplicados, unidosExistentes };
}

async function limparMigracaoAnterior(db) {
  // Apaga o resultado da rodada anterior (só o que veio da migração).
  await db.query(`DELETE FROM cadastro WHERE lote LIKE $1`, [
    PREFIXO_LOTE + "%",
  ]);
  await db.query(
    `DELETE FROM auditoria WHERE tabela = 'pessoa' AND usuario_id IS NULL AND descricao LIKE 'Migração:%'`,
  );
  await db.query(
    `DELETE FROM pessoa p WHERE NOT EXISTS (SELECT 1 FROM cadastro c WHERE c.pessoa_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM demanda d WHERE d.pessoa_id = p.id)
        AND NOT EXISTS (SELECT 1 FROM kobo_envio k WHERE k.pessoa_id = p.id)`,
  );
  await db.query(
    `DELETE FROM fila_correcao WHERE resolvido_em IS NULL AND lote LIKE $1`,
    [PREFIXO_LOTE + "%"],
  );
}

export async function rodarMigracao(
  db,
  { pasta = pastaBrutos(), usuarioId = null, log = console.log } = {},
) {
  const lotes = JSON.parse(
    fs.readFileSync(path.join(pasta, "lotes.json"), "utf8"),
  );
  const { rows: origens } = await db.query("SELECT id, nome FROM origem");
  const origemId = new Map(origens.map((o) => [normalizarTexto(o.nome), o.id]));
  const idDaOrigem = (nome) =>
    origemId.get(normalizarTexto(nome)) ?? origemId.get("outros");

  const { rows: exec } = await db.query(
    "INSERT INTO importacao_execucao (tipo, usuario_id) VALUES ('migracao_base44', $1) RETURNING id, iniciada_em",
    [usuarioId],
  );
  const execucaoId = exec[0].id;
  log(`Migração #${execucaoId} — lendo ${pasta}`);

  const contagem = {
    registros_lidos: 0,
    cpf_invalido: 0,
    sem_telefone_valido: 0,
    bairro_nao_reconhecido: 0,
    bairro_por_apelido: 0,
    corrigidos: 0,
    problemas: {
      sem_nome: 0,
      data_nascimento_invalida: 0,
      data_cadastro_invalida: 0,
      email_invalido: 0,
      telefone_zerado: 0,
    },
  };
  const arquivos = [];
  let prontos = [];
  let pendentes = [];
  const reconhecedor = await carregarReconhecedor(db);
  for (const [arquivo, cfg] of Object.entries(lotes)) {
    const caminho = path.join(pasta, arquivo);
    const buffer = fs.readFileSync(caminho);
    arquivos.push({
      arquivo,
      sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      fonte: cfg.fonte,
    });
    const linhas = lerCsv(caminho);
    const origemDe = (linha) => {
      if (cfg.origem) return cfg.origem;
      const v = cfg.origem_por_campo
        ? String(linha[cfg.origem_por_campo] ?? "").trim()
        : "";
      return v || cfg.origem_padrao || "Outros";
    };
    const r = prepararRegistros(
      linhas,
      { fonte: cfg.fonte, lote: arquivo, origemDe },
      reconhecedor,
      contagem,
    );
    prontos = prontos.concat(r.prontos);
    pendentes = pendentes.concat(r.pendentes);
    log(`  ${arquivo}: ${linhas.length} linhas`);
  }

  const relatorio = await db.transaction(async (tx) => {
    await limparMigracaoAnterior(tx);
    const { rows: existentes } = await tx.query(
      `SELECT id, ${CAMPOS_PESSOA.join(", ")} FROM pessoa`,
    );
    for (const e of existentes)
      if (e.data_nascimento instanceof Date)
        e.data_nascimento = e.data_nascimento.toISOString().slice(0, 10);
    const { grupos, duplicados, unidosExistentes } = deduplicar(
      prontos,
      existentes,
    );

    // Pessoas novas em lote
    const novos = grupos.filter((g) => !g.existenteId && g.registros.length);
    const col = (c) => novos.map((g) => g.dados[c] ?? null);
    const { rows: ids } = await tx.query(
      `INSERT INTO pessoa (nome, cpf, data_nascimento, telefone, email, endereco, cep, bairro_id, zona, secao, criado_em)
       SELECT * FROM unnest($1::text[], $2::text[], $3::date[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[], $9::int[], $10::int[], $11::timestamptz[])
       RETURNING id`,
      [
        col("nome"),
        col("cpf"),
        col("data_nascimento"),
        col("telefone"),
        col("email"),
        col("endereco"),
        col("cep"),
        col("bairro_id"),
        col("zona"),
        col("secao"),
        novos.map((g) => g.registros[0].data),
      ],
    );
    novos.forEach((g, i) => (g.id = ids[i].id));
    // Existentes que receberam dados novos: completa lacunas
    for (const g of grupos.filter((x) => x.existenteId && x.registros.length)) {
      g.id = g.existenteId;
      await tx.query(
        `UPDATE pessoa SET cpf = coalesce(cpf, $2), telefone = coalesce(telefone, $3), email = coalesce(email, $4),
                endereco = coalesce(endereco, $5), cep = coalesce(cep, $6), zona = coalesce(zona, $7), secao = coalesce(secao, $8),
                data_nascimento = coalesce(data_nascimento, $9::date) WHERE id = $1`,
        [
          g.id,
          g.dados.cpf,
          g.dados.telefone,
          g.dados.email,
          g.dados.endereco,
          g.dados.cep,
          g.dados.zona,
          g.dados.secao,
          g.dados.data_nascimento,
        ],
      );
    }
    // Todas as datas e origens na tabela cadastro
    const cad = grupos.flatMap((g) =>
      g.registros.map((r) => ({
        pessoa: g.id,
        origem: idDaOrigem(r.origem),
        data: r.data,
        lote: r.lote,
        ext: r.id_externo,
      })),
    );
    for (let i = 0; i < cad.length; i += 5000) {
      const p = cad.slice(i, i + 5000);
      await tx.query(
        `INSERT INTO cadastro (pessoa_id, origem_id, data_cadastro, lote, id_externo, observacao)
         SELECT a, b, c, d, e, 'migração Base44/SendPulse' FROM unnest($1::int[], $2::int[], $3::timestamptz[], $4::text[], $5::text[]) AS t(a, b, c, d, e)`,
        [
          p.map((x) => x.pessoa),
          p.map((x) => x.origem),
          p.map((x) => x.data),
          p.map((x) => x.lote),
          p.map((x) => x.ext),
        ],
      );
    }
    // Histórico: duplicados unidos
    const unioes = grupos.flatMap((g) =>
      g.unidos.map((u) => ({ id: g.id, ...u })),
    );
    for (let i = 0; i < unioes.length; i += 5000) {
      const p = unioes.slice(i, i + 5000);
      await tx.query(
        `INSERT INTO auditoria (acao, tabela, registro_id, descricao, depois)
         SELECT 'unir_duplicado', 'pessoa', a, b, c FROM unnest($1::int[], $2::text[], $3::jsonb[]) AS t(a, b, c)`,
        [
          p.map((u) => u.id),
          p.map((u) =>
            u.chave === "cpf"
              ? "Migração: duplicado unido (mesmo CPF)"
              : "Migração: duplicado unido (telefone + nome parecido)",
          ),
          p.map((u) =>
            JSON.stringify({ origem: u.origem, data_cadastro: u.data }),
          ),
        ],
      );
    }
    // Fila de correção
    for (let i = 0; i < pendentes.length; i += 2000) {
      const p = pendentes.slice(i, i + 2000);
      await tx.query(
        `INSERT INTO fila_correcao (texto_original, texto_normal, fonte, lote, registro, bairro_id)
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::jsonb[], $6::int[])`,
        [
          p.map((x) => x.texto_original),
          p.map((x) => x.chave),
          p.map((x) => x.fonte),
          p.map((x) => x.lote),
          p.map((x) =>
            JSON.stringify({
              dados: x.dados,
              origem: x.origem,
              data: x.data,
              lote: x.lote,
              id_externo: x.id_externo,
            }),
          ),
          p.map((x) => x.sugestao_id),
        ],
      );
    }

    const geocod = await geocodificarPessoasPendentes(tx);
    await vincularPorTerritorio(tx);
    return montarRelatorio(tx, {
      contagem,
      duplicados,
      unidosExistentes,
      arquivos,
      geocod,
      pasta,
    });
  });

  await atualizarViews(db, { analisar: true });
  await db.query(
    "UPDATE importacao_execucao SET concluida_em = now(), relatorio = $2 WHERE id = $1",
    [execucaoId, relatorio],
  );
  log(
    `Migração #${execucaoId} concluída: ${relatorio.pessoas_unicas} pessoas únicas, ${relatorio.duplicados_unidos} duplicados unidos, ${relatorio.pendentes_na_fila} na fila`,
  );
  return { execucaoId, relatorio };
}

async function montarRelatorio(
  db,
  { contagem, duplicados, unidosExistentes, arquivos, geocod, pasta },
) {
  const lote = PREFIXO_LOTE + "%";
  const um = async (sql, p = [lote]) => (await db.query(sql, p)).rows[0];
  const { n: pessoas } = await um(
    `SELECT count(DISTINCT pessoa_id)::int AS n FROM cadastro WHERE lote LIKE $1`,
  );
  const { n: zonaSecao } = await um(
    `SELECT count(*)::int AS n FROM pessoa p WHERE zona IS NOT NULL AND secao IS NOT NULL AND EXISTS (SELECT 1 FROM cadastro c WHERE c.pessoa_id = p.id AND c.lote LIKE $1)`,
  );
  const { n: geo } = await um(
    `SELECT count(*)::int AS n FROM pessoa p WHERE geom IS NOT NULL AND EXISTS (SELECT 1 FROM cadastro c WHERE c.pessoa_id = p.id AND c.lote LIKE $1)`,
  );
  const { rows: porOrigem } = await db.query(
    `SELECT o.nome AS origem, count(DISTINCT c.pessoa_id)::int AS pessoas, count(*)::int AS cadastros
       FROM cadastro c JOIN origem o ON o.id = c.origem_id WHERE c.lote LIKE $1 GROUP BY o.nome ORDER BY pessoas DESC`,
    [lote],
  );
  const { rows: porAno } = await db.query(
    `SELECT extract(year FROM data_cadastro)::int AS ano, count(*)::int AS cadastros FROM cadastro WHERE lote LIKE $1 GROUP BY 1 ORDER BY 1`,
    [lote],
  );
  const { n: pendentes } = await um(
    `SELECT count(*)::int AS n FROM fila_correcao WHERE resolvido_em IS NULL AND lote LIKE $1`,
  );
  const pct = (x) => (pessoas ? Math.round((x / pessoas) * 1000) / 10 : 0);
  return {
    fonte_dos_dados: pasta.endsWith("exemplo")
      ? "exemplo (fictício)"
      : "brutos",
    arquivos,
    registros_lidos: contagem.registros_lidos,
    pessoas_unicas: pessoas,
    duplicados_unidos: duplicados,
    unidos_a_cadastros_do_app: unidosExistentes,
    corrigidos: contagem.corrigidos,
    bairro_por_apelido: contagem.bairro_por_apelido,
    cpf_invalido: contagem.cpf_invalido,
    sem_telefone_valido: contagem.sem_telefone_valido,
    bairro_nao_reconhecido: contagem.bairro_nao_reconhecido,
    pendentes_na_fila: pendentes,
    com_zona_secao: zonaSecao,
    com_zona_secao_pct: pct(zonaSecao),
    geocodificados: geo,
    geocodificados_pct: pct(geo),
    geocodificacao_metodo: process.env.NOMINATIM_URL
      ? "nominatim + aproximação pelo bairro"
      : "aproximação pelo bairro (Nominatim não configurado)",
    geocodificados_nesta_rodada: geocod,
    por_origem: porOrigem,
    por_ano: porAno,
    problemas: contagem.problemas,
  };
}

// Resolve um texto da fila: vira apelido do bairro (e reprocessa todos os registros
// com o mesmo texto) ou só aplica o bairro escolhido a esses registros.
export async function resolverFila(
  db,
  { texto_normal, bairro_id, virar_apelido, usuario },
) {
  const { gravarPessoa } = await import("../pessoas.js");
  return db.transaction(async (tx) => {
    const { rows: b } = await tx.query(
      "SELECT id, nome_oficial, nomes_alternativos FROM bairro WHERE id = $1",
      [bairro_id],
    );
    if (!b[0]) throw new Error("Bairro inválido");
    const { rows: itens } = await tx.query(
      "SELECT * FROM fila_correcao WHERE texto_normal = $1 AND resolvido_em IS NULL ORDER BY id FOR UPDATE",
      [texto_normal],
    );
    if (virar_apelido && itens[0]) {
      const apelido = itens[0].texto_original;
      if (!b[0].nomes_alternativos.includes(apelido)) {
        await tx.query(
          "UPDATE bairro SET nomes_alternativos = array_append(nomes_alternativos, $2) WHERE id = $1",
          [bairro_id, apelido],
        );
      }
    }
    const { rows: origens } = await tx.query("SELECT id, nome FROM origem");
    const origemId = new Map(
      origens.map((o) => [normalizarTexto(o.nome), o.id]),
    );
    let gravados = 0;
    for (const item of itens) {
      const r = item.registro;
      await gravarPessoa(
        tx,
        { ...r.dados, bairro_id },
        {
          origem_id:
            origemId.get(normalizarTexto(r.origem)) ?? origemId.get("outros"),
          data_cadastro: r.data,
          lote: r.lote,
          id_externo: r.id_externo,
          usuario_id: r.usuario_id ?? null,
          modo: "completar",
          geom: r.geom ?? null,
          geocodificacao: r.geom ? "kobo_gps" : null,
        },
      );
      gravados++;
    }
    await tx.query(
      "UPDATE fila_correcao SET resolvido_em = now(), resolvido_por = $2, bairro_id = $3 WHERE texto_normal = $1 AND resolvido_em IS NULL",
      [texto_normal, usuario?.id ?? null, bairro_id],
    );
    await tx.query(
      `INSERT INTO auditoria (usuario_id, acao, tabela, registro_id, descricao, depois)
       VALUES ($1, 'corrigir_bairro', 'bairro', $2, $3, $4)`,
      [
        usuario?.id ?? null,
        bairro_id,
        virar_apelido
          ? "Texto aceito como apelido do bairro"
          : "Bairro escolhido manualmente",
        { texto_normal, registros: gravados },
      ],
    );
    await geocodificarPessoasPendentes(tx);
    return { gravados, bairro: b[0].nome_oficial };
  });
}
