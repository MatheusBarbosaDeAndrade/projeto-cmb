import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ErroHttp } from "./api.js";
import { registrarAuditoria } from "./pessoas.js";
import { PASTA_ANEXOS, anexosNoBanco, limiteAnexoMb } from "./demandas.js";

// Agenda do gabinete: eventos num dia do calendário, com documentos anexados.
// A coordenação cria e edita; assessor e guerreiro consultam
// (capacidades verAgenda e gerenciarAgenda em lib/auth/permissoes.js).
// Os anexos usam o mesmo armazenamento das demandas (disco ou banco).

export const TITULO_MAX = 200;
export const DESCRICAO_MAX = 5000;
export const NOME_ARQUIVO_MAX = 200;

// Tipos que o navegador mostra direto na aba (sem baixar). Decidido pela
// extensão, nunca pelo que o navegador mandou: HTML/SVG enviados como anexo
// sempre descem como download, para não rodar script no nosso domínio.
const VISUALIZAVEIS = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain; charset=utf-8",
};

export function tipoVisualizavel(nome) {
  const ext = String(nome || "")
    .split(".")
    .pop()
    .toLowerCase();
  return VISUALIZAVEIS[ext] || null;
}

// "AAAA-MM-DD" de um dia que existe no calendário (recusa 2026-02-30).
export function dataValida(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(valor ?? ""));
  if (!m) return false;
  const [ano, mes, dia] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return (
    ano >= 1900 &&
    ano <= 2200 &&
    d.getUTCFullYear() === ano &&
    d.getUTCMonth() === mes - 1 &&
    d.getUTCDate() === dia
  );
}

// "AAAA-MM" -> { inicio: "AAAA-MM-01", fim: primeiro dia do mês seguinte }
export function intervaloDoMes(mes) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(mes ?? ""));
  if (!m) throw new ErroHttp(400, "Mês inválido (use AAAA-MM)");
  const ano = Number(m[1]);
  const num = Number(m[2]);
  const prox = num === 12 ? [ano + 1, 1] : [ano, num + 1];
  return {
    inicio: `${m[1]}-${m[2]}-01`,
    fim: `${prox[0]}-${String(prox[1]).padStart(2, "0")}-01`,
  };
}

// Valida e normaliza os campos do evento (criação e edição).
export function validarEvento(entrada = {}) {
  const titulo = String(entrada.titulo ?? "").trim();
  const descricao = String(entrada.descricao ?? "").trim();
  const data = String(entrada.data ?? "").trim();
  const erros = {};
  if (!dataValida(data)) erros.data = "Data inválida";
  if (!titulo) erros.titulo = "Informe o título do evento";
  else if (titulo.length > TITULO_MAX)
    erros.titulo = `Título com mais de ${TITULO_MAX} caracteres`;
  if (descricao.length > DESCRICAO_MAX)
    erros.descricao = `Descrição com mais de ${DESCRICAO_MAX} caracteres`;
  if (Object.keys(erros).length)
    throw new ErroHttp(400, Object.values(erros)[0], erros);
  return { data, titulo, descricao: descricao || null };
}

const COLUNAS_EVENTO = `e.id, to_char(e.data, 'YYYY-MM-DD') AS data, e.titulo, e.descricao,
  e.criado_em, e.atualizado_em, u.nome AS criado_por_nome`;

export async function listarEventosDoMes(db, mes) {
  const { inicio, fim } = intervaloDoMes(mes);
  const { rows } = await db.query(
    `SELECT ${COLUNAS_EVENTO},
            (SELECT count(*)::int FROM evento_anexo a WHERE a.evento_id = e.id) AS total_anexos
       FROM evento e LEFT JOIN usuario u ON u.id = e.criado_por
      WHERE e.data >= $1 AND e.data < $2
      ORDER BY e.data, e.id`,
    [inicio, fim],
  );
  return rows;
}

export async function carregarEvento(db, id) {
  const { rows } = await db.query(
    `SELECT ${COLUNAS_EVENTO} FROM evento e LEFT JOIN usuario u ON u.id = e.criado_por
      WHERE e.id = $1`,
    [id],
  );
  if (!rows[0]) throw new ErroHttp(404, "Evento não encontrado");
  const { rows: anexos } = await db.query(
    `SELECT id, nome, tamanho, data FROM evento_anexo WHERE evento_id = $1 ORDER BY data, id`,
    [id],
  );
  return {
    ...rows[0],
    anexos: anexos.map((a) => ({
      ...a,
      visualizavel: Boolean(tipoVisualizavel(a.nome)),
    })),
  };
}

export async function criarEvento(db, entrada, usuario) {
  const ev = validarEvento(entrada);
  const { rows } = await db.query(
    `INSERT INTO evento (data, titulo, descricao, criado_por) VALUES ($1, $2, $3, $4) RETURNING id`,
    [ev.data, ev.titulo, ev.descricao, usuario.id],
  );
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "criar",
    tabela: "evento",
    registro_id: rows[0].id,
    depois: ev,
  });
  return rows[0].id;
}

export async function atualizarEvento(db, id, entrada, usuario) {
  const antes = await carregarEvento(db, id);
  const ev = validarEvento(entrada);
  await db.query(
    `UPDATE evento SET data = $2, titulo = $3, descricao = $4, atualizado_em = now() WHERE id = $1`,
    [id, ev.data, ev.titulo, ev.descricao],
  );
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "editar",
    tabela: "evento",
    registro_id: id,
    antes: {
      data: antes.data,
      titulo: antes.titulo,
      descricao: antes.descricao,
    },
    depois: ev,
  });
}

// Apaga o evento e os anexos dele (no banco, por cascata). Devolve os caminhos
// dos anexos em disco para apagar depois que a transação confirmar.
export async function excluirEvento(db, id, usuario) {
  const antes = await carregarEvento(db, id);
  const { rows } = await db.query(
    "SELECT arquivo FROM evento_anexo WHERE evento_id = $1 AND arquivo IS NOT NULL",
    [id],
  );
  await db.query("DELETE FROM evento WHERE id = $1", [id]);
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "excluir",
    tabela: "evento",
    registro_id: id,
    antes: {
      data: antes.data,
      titulo: antes.titulo,
      descricao: antes.descricao,
      anexos: antes.anexos.map((a) => a.nome),
    },
  });
  return rows.map((r) => r.arquivo);
}

// anexo = { nome, conteudo_base64 } — um arquivo por requisição (limite da Vercel).
export async function salvarAnexoEvento(db, eventoId, anexo, usuario) {
  const nome = String(anexo?.nome ?? "")
    .trim()
    .replace(/[\\/\0]/g, "_")
    .slice(-NOME_ARQUIVO_MAX);
  if (!nome || !anexo?.conteudo_base64)
    throw new ErroHttp(400, "Arquivo não informado");
  const buf = Buffer.from(String(anexo.conteudo_base64), "base64");
  if (!buf.length) throw new ErroHttp(400, "Arquivo vazio");
  const limite = limiteAnexoMb();
  if (buf.length > limite * 1024 * 1024)
    throw new ErroHttp(413, `Anexo maior que ${limite} MB`);
  await carregarEvento(db, eventoId);

  let id;
  if (anexosNoBanco()) {
    const { rows } = await db.query(
      `INSERT INTO evento_anexo (evento_id, conteudo, nome, tamanho, enviado_por)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [eventoId, buf, nome, buf.length, usuario.id],
    );
    id = rows[0].id;
  } else {
    const nomeSeguro = nome.replace(/[^\w.\-]+/g, "_").slice(-80);
    const rel = path.join(
      "agenda",
      String(eventoId),
      `${crypto.randomBytes(4).toString("hex")}_${nomeSeguro}`,
    );
    const destino = path.join(PASTA_ANEXOS(), rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, buf);
    const { rows } = await db.query(
      `INSERT INTO evento_anexo (evento_id, arquivo, nome, tamanho, enviado_por)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [eventoId, rel, nome, buf.length, usuario.id],
    );
    id = rows[0].id;
  }
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "anexar",
    tabela: "evento",
    registro_id: eventoId,
    depois: { anexo_id: id, nome, tamanho: buf.length },
  });
  return id;
}

// Anexo com o conteúdo (do banco ou do disco), para o download.
export async function lerAnexoEvento(db, id) {
  const { rows } = await db.query("SELECT * FROM evento_anexo WHERE id = $1", [
    id,
  ]);
  const anexo = rows[0];
  if (!anexo) throw new ErroHttp(404, "Anexo não encontrado");
  if (anexo.conteudo) return anexo;
  const arquivo = caminhoNoDisco(anexo.arquivo);
  if (!arquivo || !fs.existsSync(arquivo))
    throw new ErroHttp(404, "Arquivo não está no armazenamento");
  return { ...anexo, conteudo: fs.readFileSync(arquivo) };
}

// Remove um anexo. Devolve o caminho em disco (se houver) para apagar depois.
export async function removerAnexoEvento(db, id, usuario) {
  const { rows } = await db.query(
    "DELETE FROM evento_anexo WHERE id = $1 RETURNING evento_id, nome, arquivo",
    [id],
  );
  if (!rows[0]) throw new ErroHttp(404, "Anexo não encontrado");
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "remover_anexo",
    tabela: "evento",
    registro_id: rows[0].evento_id,
    antes: { anexo_id: id, nome: rows[0].nome },
  });
  return rows[0].arquivo;
}

// Caminho absoluto dentro de PASTA_ANEXOS (null se tentar sair dela).
function caminhoNoDisco(rel) {
  if (!rel) return null;
  const raiz = path.resolve(PASTA_ANEXOS());
  const arquivo = path.resolve(raiz, rel);
  return arquivo.startsWith(raiz + path.sep) ? arquivo : null;
}

// Apaga do disco os arquivos de anexos já removidos do banco (melhor esforço).
export function apagarArquivos(caminhos) {
  for (const rel of caminhos) {
    const arquivo = caminhoNoDisco(rel);
    if (!arquivo) continue;
    try {
      fs.rmSync(arquivo, { force: true });
      // A pasta do evento some quando fica vazia (rmdir falha se não estiver).
      fs.rmdirSync(path.dirname(arquivo));
    } catch (erro) {
      if (!["ENOTEMPTY", "ENOENT"].includes(erro.code))
        console.error("Não foi possível apagar anexo da agenda:", erro.message);
    }
  }
}

// Cabeçalho Content-Disposition com nome acentuado (RFC 6266/5987).
export function disposicao(nome, inline) {
  const ascii =
    String(nome)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7e]/g, "_")
      .replace(/["\\]/g, "") || "arquivo";
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}
