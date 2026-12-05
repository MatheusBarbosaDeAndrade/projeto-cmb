import {
  cpfValido,
  somenteDigitos,
  normalizarTelefone,
  normalizarCep,
  normalizarNome,
  normalizarEmail,
  normalizarData,
  similaridadeNome,
} from "./validacao.js";
import { ErroHttp } from "./api.js";

export const CAMPOS_PESSOA = [
  "nome",
  "cpf",
  "rg",
  "data_nascimento",
  "telefone",
  "telefone2",
  "email",
  "endereco",
  "cep",
  "bairro_id",
  "zona",
  "secao",
  "guerreiro_id",
];

// Padroniza e valida os campos vindos de qualquer fonte.
// Devolve { dados, problemas[] }. Problemas não impedem a gravação (CPF inválido
// é descartado e contado), exceto bairro ausente, tratado por quem chama.
export function padronizarPessoa(entrada) {
  const problemas = [];
  const dados = {};
  dados.nome = normalizarNome(entrada.nome);
  if (!dados.nome) problemas.push("sem_nome");

  const cpfBruto = somenteDigitos(entrada.cpf);
  if (cpfBruto) {
    const cpf = cpfBruto.padStart(11, "0");
    if (cpfValido(cpf)) dados.cpf = cpf;
    else problemas.push("cpf_invalido");
  }
  if (entrada.telefone) {
    dados.telefone = normalizarTelefone(entrada.telefone);
    if (!dados.telefone) problemas.push("telefone_invalido");
  } else problemas.push("sem_telefone");
  if (entrada.rg)
    dados.rg =
      String(entrada.rg)
        .replace(/[^0-9A-Za-z]/g, "")
        .toUpperCase() || null;
  if (entrada.telefone2) {
    dados.telefone2 = normalizarTelefone(entrada.telefone2);
    if (!dados.telefone2) problemas.push("telefone2_invalido");
  }
  if (entrada.email) dados.email = normalizarEmail(entrada.email);
  if (entrada.cep) dados.cep = normalizarCep(entrada.cep);
  if (entrada.data_nascimento) {
    dados.data_nascimento = normalizarData(entrada.data_nascimento);
    if (!dados.data_nascimento) problemas.push("data_invalida");
  }
  if (entrada.endereco)
    dados.endereco =
      String(entrada.endereco).replace(/\s+/g, " ").trim() || null;
  const zona = Number.parseInt(entrada.zona, 10);
  const secao = Number.parseInt(entrada.secao, 10);
  if (zona > 0 && secao > 0) {
    dados.zona = zona;
    dados.secao = secao;
  }
  if (entrada.bairro_id) dados.bairro_id = Number(entrada.bairro_id);
  if (entrada.guerreiro_id) dados.guerreiro_id = Number(entrada.guerreiro_id);
  return { dados, problemas };
}

// Procura a pessoa já existente: 1º por CPF; sem CPF, por telefone + nome parecido.
export async function encontrarExistente(db, dados) {
  if (dados.cpf) {
    const { rows } = await db.query("SELECT * FROM pessoa WHERE cpf = $1", [
      dados.cpf,
    ]);
    if (rows[0]) return { pessoa: rows[0], chave: "cpf" };
  }
  if (dados.telefone) {
    const { rows } = await db.query(
      "SELECT * FROM pessoa WHERE telefone = $1",
      [dados.telefone],
    );
    for (const p of rows) {
      if (dados.cpf && p.cpf && p.cpf !== dados.cpf) continue; // CPFs diferentes: outra pessoa
      if (similaridadeNome(p.nome, dados.nome) >= 0.75)
        return { pessoa: p, chave: "telefone_nome" };
    }
  }
  return null;
}

function camposDe(p) {
  const o = {};
  for (const c of CAMPOS_PESSOA)
    o[c] =
      p[c] instanceof Date ? p[c].toISOString().slice(0, 10) : (p[c] ?? null);
  return o;
}

export async function registrarAuditoria(
  db,
  { usuario_id, acao, tabela, registro_id, antes, depois, descricao },
) {
  await db.query(
    `INSERT INTO auditoria (usuario_id, acao, tabela, registro_id, antes, depois, descricao)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      usuario_id ?? null,
      acao,
      tabela,
      registro_id ?? null,
      antes ?? null,
      depois ?? null,
      descricao ?? null,
    ],
  );
}

// Grava uma pessoa seguindo as regras de cadastro:
//  - CPF repetido não cria registro novo: atualiza o existente
//  - sem CPF, telefone + nome parecido também identifica a mesma pessoa
//  - todo registro guarda origem, data e quem cadastrou (tabela cadastro)
// modo "completar" (importações): só preenche campos vazios — mantém o mais completo.
// modo "sobrescrever" (tela): os campos informados substituem os atuais.
export async function gravarPessoa(db, dados, opcoes) {
  const {
    origem_id,
    data_cadastro = new Date(),
    usuario_id = null,
    guerreiro_id = null,
    lote = null,
    id_externo = null,
    observacao = null,
    modo = "completar",
    geom = null, // { lon, lat } quando houver (GPS do Kobo)
    geocodificacao = null,
  } = opcoes;
  if (!dados.bairro_id)
    throw new ErroHttp(400, "Bairro é obrigatório (escolha da lista oficial)");
  if (!dados.nome) throw new ErroHttp(400, "Nome é obrigatório");

  const existente = await encontrarExistente(db, dados);
  let pessoaId;
  let acao;
  if (existente) {
    const atual = existente.pessoa;
    const antes = camposDe(atual);
    const novo = { ...antes };
    for (const c of CAMPOS_PESSOA) {
      const v = dados[c];
      if (v === undefined || v === null || v === "") continue;
      if (modo === "sobrescrever" || novo[c] === null || novo[c] === "")
        novo[c] = v;
    }
    const mudou = CAMPOS_PESSOA.filter(
      (c) => String(novo[c] ?? "") !== String(antes[c] ?? ""),
    );
    if (mudou.length) {
      const sets = mudou.map((c, i) => `${c} = $${i + 2}`).join(", ");
      await db.query(
        `UPDATE pessoa SET ${sets}, atualizado_em = now() WHERE id = $1`,
        [atual.id, ...mudou.map((c) => novo[c])],
      );
    }
    pessoaId = atual.id;
    acao = "unir_duplicado";
    await registrarAuditoria(db, {
      usuario_id,
      acao,
      tabela: "pessoa",
      registro_id: pessoaId,
      antes: Object.fromEntries(mudou.map((c) => [c, antes[c]])),
      depois: Object.fromEntries(mudou.map((c) => [c, novo[c]])),
      descricao:
        existente.chave === "cpf"
          ? "Duplicado unido (mesmo CPF)"
          : "Duplicado unido (telefone + nome parecido)",
    });
  } else {
    const cols = CAMPOS_PESSOA.filter(
      (c) => dados[c] !== undefined && dados[c] !== null,
    );
    const vals = cols.map((c) => dados[c]);
    const { rows } = await db.query(
      `INSERT INTO pessoa (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      vals,
    );
    pessoaId = rows[0].id;
    acao = "criar";
  }

  if (geom) {
    await db.query(
      "UPDATE pessoa SET geom = ST_SetSRID(ST_MakePoint($2, $3), 4326), geocodificacao = $4 WHERE id = $1",
      [pessoaId, geom.lon, geom.lat, geocodificacao || "gps"],
    );
  }

  const { rows: cad } = await db.query(
    `INSERT INTO cadastro (pessoa_id, origem_id, data_cadastro, cadastrado_por, guerreiro_id, observacao, lote, id_externo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      pessoaId,
      origem_id,
      data_cadastro,
      usuario_id,
      guerreiro_id ?? dados.guerreiro_id ?? null,
      observacao,
      lote,
      id_externo,
    ],
  );
  if (acao === "criar") {
    await registrarAuditoria(db, {
      usuario_id,
      acao,
      tabela: "pessoa",
      registro_id: pessoaId,
      depois: dados,
      descricao: "Cadastro criado",
    });
  }
  return { pessoaId, cadastroId: cad[0].id, unido: acao === "unir_duplicado" };
}

// Edição pela tela: grava antes/depois na auditoria (histórico da edição).
export async function editarPessoa(db, id, entrada, usuario) {
  const { rows } = await db.query(
    "SELECT * FROM pessoa WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (!rows[0]) throw new ErroHttp(404, "Cadastro não encontrado");
  const antes = camposDe(rows[0]);

  const { dados, problemas } = padronizarPessoa({ ...antes, ...entrada });
  if (problemas.includes("cpf_invalido"))
    throw new ErroHttp(400, "CPF inválido (dígito verificador)");
  if (problemas.includes("telefone_invalido"))
    throw new ErroHttp(400, "Telefone inválido");
  if (problemas.includes("telefone2_invalido"))
    throw new ErroHttp(400, "Telefone 2 inválido");
  if (problemas.includes("data_invalida"))
    throw new ErroHttp(400, "Data de nascimento inválida");
  if (!dados.nome) throw new ErroHttp(400, "Nome é obrigatório");
  if (!dados.bairro_id)
    throw new ErroHttp(400, "Bairro é obrigatório (lista oficial)");
  // Campos limpos explicitamente
  for (const c of CAMPOS_PESSOA)
    if (entrada[c] === "" || entrada[c] === null) dados[c] = null;
  if (!dados.zona || !dados.secao) {
    dados.zona = null;
    dados.secao = null;
  }

  if (dados.cpf && dados.cpf !== antes.cpf) {
    const { rows: outro } = await db.query(
      "SELECT id FROM pessoa WHERE cpf = $1 AND id <> $2",
      [dados.cpf, id],
    );
    if (outro[0])
      throw new ErroHttp(
        409,
        `Já existe outro cadastro com este CPF (#${outro[0].id})`,
      );
  }

  const mudou = CAMPOS_PESSOA.filter(
    (c) => String(dados[c] ?? "") !== String(antes[c] ?? ""),
  );
  if (!mudou.length) return { mudou: [] };
  const sets = mudou.map((c, i) => `${c} = $${i + 2}`).join(", ");
  await db.query(
    `UPDATE pessoa SET ${sets}, atualizado_em = now() WHERE id = $1`,
    [id, ...mudou.map((c) => dados[c])],
  );
  if (mudou.includes("bairro_id") || mudou.includes("endereco")) {
    // Ponto aproximado volta a ser calculado pelo novo bairro
    await db.query(
      `UPDATE pessoa p SET geom = ST_GeometryN(ST_GeneratePoints(b.geom, 1, p.id), 1), geocodificacao = 'aprox_bairro'
         FROM bairro b WHERE b.id = p.bairro_id AND p.id = $1 AND coalesce(p.geocodificacao, 'aprox_bairro') = 'aprox_bairro'`,
      [id],
    );
  }
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "editar",
    tabela: "pessoa",
    registro_id: id,
    antes: Object.fromEntries(mudou.map((c) => [c, antes[c]])),
    depois: Object.fromEntries(mudou.map((c) => [c, dados[c]])),
  });
  return { mudou };
}
