import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ErroHttp } from "./api.js";
import { registrarAuditoria } from "./pessoas.js";
import { STATUS_DEMANDA, VINCULOS_SERVICO } from "./dados/referencia.js";
import { pode } from "./auth/permissoes.js";

// Ciclo de vida: Recebida -> Em análise -> Encaminhada -> Em andamento -> Resolvida | Não atendida
export const ORDEM_STATUS = [
  "recebida",
  "em_analise",
  "encaminhada",
  "em_andamento",
  "resolvida",
  "nao_atendida",
];
export const ENCERRADOS = ["resolvida", "nao_atendida"];

// Até quantos dias depois do encerramento a coordenação pode reabrir a demanda.
// Passado isso, abre-se uma demanda nova apontando para a antiga (reincidência),
// para não mexer nos números de períodos já fechados.
export const PRAZO_REABERTURA_DIAS = 60;
export const MOTIVO_REABERTURA_MIN = 10;

// Data-limite para reabrir uma demanda encerrada (null se ela está aberta).
export function limiteReabertura(demanda) {
  if (!ENCERRADOS.includes(demanda.status) || !demanda.data_encerramento)
    return null;
  return new Date(
    new Date(demanda.data_encerramento).getTime() +
      PRAZO_REABERTURA_DIAS * 86400000,
  );
}

const inteiroOuNulo = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

// Serviço pelo qual a demanda chegou (ex.: Instituto Moving), vínculo do
// solicitante com ele ("Origem": aluno ou participante/outros) e polo onde é
// atendido — da lista do serviço ou "Outro" com o nome digitado.
// Sem serviço, os três ficam vazios. Devolve os valores prontos para gravar.
export async function validarServico(db, entrada) {
  const servicoId = inteiroOuNulo(entrada.servico_id);
  if (!servicoId)
    return {
      servico_id: null,
      servico_vinculo: null,
      polo_id: null,
      polo_outro: null,
    };
  const { rows } = await db.query(
    "SELECT id FROM servico WHERE id = $1 AND ativo",
    [servicoId],
  );
  if (!rows[0]) throw new ErroHttp(400, "Serviço inválido");
  if (!VINCULOS_SERVICO[entrada.servico_vinculo])
    throw new ErroHttp(
      400,
      "Informe a origem do solicitante no serviço (aluno ou participante/outros)",
    );
  const poloOutro = String(entrada.polo_outro ?? "").trim();
  const poloId = inteiroOuNulo(entrada.polo_id);
  if (poloId) {
    const { rows: polo } = await db.query(
      "SELECT id FROM polo WHERE id = $1 AND servico_id = $2 AND ativo",
      [poloId, servicoId],
    );
    if (!polo[0]) throw new ErroHttp(400, "Polo inválido para este serviço");
    return {
      servico_id: servicoId,
      servico_vinculo: entrada.servico_vinculo,
      polo_id: poloId,
      polo_outro: null,
    };
  }
  if (!poloOutro)
    throw new ErroHttp(400, 'Informe o polo (ou escreva o nome em "Outro")');
  return {
    servico_id: servicoId,
    servico_vinculo: entrada.servico_vinculo,
    polo_id: null,
    polo_outro: poloOutro,
  };
}

export async function gerarProtocolo(db, data = new Date()) {
  const { rows } = await db.query("SELECT nextval('protocolo_seq') AS n");
  return `${data.getFullYear()}-${String(rows[0].n).padStart(5, "0")}`;
}

// Toda demanda está ligada a uma pessoa da base (se não existir, quem chama cria
// antes com gravarPessoa) e tem bairro, categoria, responsável e prazo.
export async function criarDemanda(db, entrada, usuario) {
  const obrig = {
    pessoa_id: "solicitante",
    titulo: "título",
    categoria_id: "categoria",
    bairro_id: "bairro",
    responsavel_id: "responsável",
    prazo: "prazo",
    canal_entrada: "canal de entrada",
  };
  for (const [c, nome] of Object.entries(obrig))
    if (!entrada[c]) throw new ErroHttp(400, `Informe ${nome}`);
  const servico = await validarServico(db, entrada);
  // Reincidência: problema que voltou depois que a demanda anterior foi encerrada
  const reincidenciaDe = inteiroOuNulo(entrada.reincidencia_de);
  if (reincidenciaDe) {
    const { rows: ant } = await db.query(
      "SELECT status FROM demanda WHERE id = $1",
      [reincidenciaDe],
    );
    if (!ant[0])
      throw new ErroHttp(400, "Demanda anterior (reincidência) não encontrada");
    if (!ENCERRADOS.includes(ant[0].status))
      throw new ErroHttp(
        400,
        "A demanda anterior ainda está aberta: registre o andamento nela",
      );
  }
  const abertura = entrada.data_abertura
    ? new Date(entrada.data_abertura)
    : new Date();
  const protocolo = entrada.protocolo || (await gerarProtocolo(db, abertura));
  const { rows } = await db.query(
    `INSERT INTO demanda (protocolo, titulo, pessoa_id, categoria_id, descricao, bairro_id, endereco, geom, canal_entrada,
                          responsavel_id, prazo, aberta_por, data_abertura, kobo_instance_id,
                          servico_id, servico_vinculo, polo_id, polo_outro, reincidencia_de)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             CASE WHEN $8::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($9, $8), 4326) END,
             $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
     RETURNING *`,
    [
      protocolo,
      entrada.titulo,
      entrada.pessoa_id,
      entrada.categoria_id,
      entrada.descricao || null,
      entrada.bairro_id,
      entrada.endereco || null,
      entrada.lat ?? null,
      entrada.lon ?? null,
      entrada.canal_entrada,
      entrada.responsavel_id,
      entrada.prazo,
      usuario?.id ?? null,
      abertura,
      entrada.kobo_instance_id ?? null,
      servico.servico_id,
      servico.servico_vinculo,
      servico.polo_id,
      servico.polo_outro,
      reincidenciaDe,
    ],
  );
  const demanda = rows[0];
  // Sem endereço próprio: ponto do solicitante, se houver
  if (entrada.lat == null) {
    await db.query(
      `UPDATE demanda d SET geom = p.geom FROM pessoa p WHERE d.id = $1 AND p.id = d.pessoa_id AND p.geom IS NOT NULL`,
      [demanda.id],
    );
  }
  const { rows: and } = await db.query(
    `INSERT INTO demanda_andamento (demanda_id, status_anterior, status_novo, anotacao, usuario_id, data)
     VALUES ($1, NULL, 'recebida', $2, $3, $4) RETURNING id`,
    [
      demanda.id,
      entrada.anotacao || `Protocolo ${protocolo} gerado`,
      usuario?.id ?? null,
      abertura,
    ],
  );
  for (const anexo of entrada.anexos || [])
    await salvarAnexo(db, demanda.id, and[0].id, anexo);
  await registrarAuditoria(db, {
    usuario_id: usuario?.id,
    acao: "criar",
    tabela: "demanda",
    registro_id: demanda.id,
    depois: {
      protocolo,
      titulo: entrada.titulo,
      ...(servico.servico_id ? servico : {}),
      ...(reincidenciaDe ? { reincidencia_de: reincidenciaDe } : {}),
    },
  });
  return demanda;
}

// Mudança de status: entra no histórico (nunca apagado) com data, autor e anotação.
export async function registrarAndamento(db, demandaId, entrada, usuario) {
  const { rows } = await db.query(
    "SELECT * FROM demanda WHERE id = $1 FOR UPDATE",
    [demandaId],
  );
  const d = rows[0];
  if (!d) throw new ErroHttp(404, "Demanda não encontrada");
  if (ENCERRADOS.includes(d.status))
    throw new ErroHttp(400, "Demanda já encerrada");
  const novo = entrada.status || d.status;
  if (!STATUS_DEMANDA[novo]) throw new ErroHttp(400, "Status inválido");
  if (ORDEM_STATUS.indexOf(novo) < ORDEM_STATUS.indexOf(d.status))
    throw new ErroHttp(400, "Status não pode voltar no ciclo");
  const anotacao = String(entrada.anotacao ?? "").trim();
  const orgao = entrada.orgao_id ?? d.orgao_id;
  const instrumento = entrada.instrumento ?? d.instrumento;
  if (
    ["encaminhada", "em_andamento"].includes(novo) &&
    (!orgao || !instrumento)
  ) {
    throw new ErroHttp(
      400,
      "Para encaminhar, informe o órgão e o instrumento (ofício, indicação, requerimento ou contato)",
    );
  }
  if (ENCERRADOS.includes(novo) && !anotacao) {
    throw new ErroHttp(
      400,
      "Ao encerrar, o retorno ao solicitante é obrigatório",
    );
  }
  if (novo === d.status && !anotacao && !(entrada.anexos || []).length)
    throw new ErroHttp(400, "Nada a registrar");

  await db.query(
    `UPDATE demanda SET status = $2, orgao_id = $3, instrumento = $4, prazo = coalesce($5, prazo),
            responsavel_id = coalesce($6, responsavel_id),
            data_encerramento = CASE WHEN $2 IN ('resolvida', 'nao_atendida') THEN now() ELSE NULL END,
            retorno_dado = CASE WHEN $2 IN ('resolvida', 'nao_atendida') THEN $7 ELSE retorno_dado END
      WHERE id = $1`,
    [
      demandaId,
      novo,
      orgao,
      instrumento,
      entrada.prazo || null,
      entrada.responsavel_id || null,
      anotacao,
    ],
  );
  const { rows: and } = await db.query(
    `INSERT INTO demanda_andamento (demanda_id, status_anterior, status_novo, anotacao, usuario_id)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [demandaId, d.status, novo, anotacao || null, usuario.id],
  );
  for (const anexo of entrada.anexos || [])
    await salvarAnexo(db, demandaId, and[0].id, anexo);
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "andamento",
    tabela: "demanda",
    registro_id: demandaId,
    antes: { status: d.status },
    depois: { status: novo, anotacao },
  });
  return { status: novo };
}

// Reabertura de demanda encerrada: só a coordenação, com motivo, dentro de
// PRAZO_REABERTURA_DIAS do encerramento e com prazo novo. A demanda volta para
// "Em análise"; o encerramento e o retorno dado continuam no histórico (que
// nunca é alterado) e a reabertura entra nele como um passo novo.
export async function reabrirDemanda(db, demandaId, entrada, usuario) {
  if (!pode(usuario, "reabrirDemanda"))
    throw new ErroHttp(403, "Só a coordenação pode reabrir demandas");
  const { rows } = await db.query(
    `SELECT *, data_encerramento + make_interval(days => $2) >= now() AS no_prazo
       FROM demanda WHERE id = $1 FOR UPDATE`,
    [demandaId, PRAZO_REABERTURA_DIAS],
  );
  const d = rows[0];
  if (!d) throw new ErroHttp(404, "Demanda não encontrada");
  if (!ENCERRADOS.includes(d.status))
    throw new ErroHttp(400, "Só uma demanda encerrada pode ser reaberta");
  if (!d.no_prazo)
    throw new ErroHttp(
      400,
      `O prazo de reabertura (${PRAZO_REABERTURA_DIAS} dias após o encerramento) já passou: abra uma nova demanda como reincidência`,
    );
  const motivo = String(entrada.motivo ?? "").trim();
  if (motivo.length < MOTIVO_REABERTURA_MIN)
    throw new ErroHttp(
      400,
      `Explique o motivo da reabertura (pelo menos ${MOTIVO_REABERTURA_MIN} caracteres)`,
    );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entrada.prazo ?? "")))
    throw new ErroHttp(400, "Informe o novo prazo");
  const { rows: pz } = await db.query("SELECT $1::date >= current_date AS ok", [
    entrada.prazo,
  ]);
  if (!pz[0].ok)
    throw new ErroHttp(400, "O novo prazo não pode ser uma data passada");

  const novo = "em_analise";
  await db.query(
    `UPDATE demanda SET status = $2, prazo = $3, data_encerramento = NULL, retorno_dado = NULL,
            reaberturas = reaberturas + 1
      WHERE id = $1`,
    [demandaId, novo, entrada.prazo],
  );
  const { rows: and } = await db.query(
    `INSERT INTO demanda_andamento (demanda_id, status_anterior, status_novo, anotacao, usuario_id, reabertura)
     VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
    [demandaId, d.status, novo, motivo, usuario.id],
  );
  await registrarAuditoria(db, {
    usuario_id: usuario.id,
    acao: "reabrir",
    tabela: "demanda",
    registro_id: demandaId,
    antes: {
      status: d.status,
      prazo: d.prazo,
      data_encerramento: d.data_encerramento,
      retorno_dado: d.retorno_dado,
    },
    depois: { status: novo, prazo: entrada.prazo, motivo },
  });
  return { status: novo, andamento_id: and[0].id };
}

export const PASTA_ANEXOS = () =>
  process.env.PASTA_ANEXOS || path.join(process.cwd(), "data", "anexos");

// Onde ficam os anexos: "disco" (PASTA_ANEXOS, servidor próprio) ou "banco"
// (coluna demanda_anexo.conteudo). Na Vercel não há disco persistente, então
// o padrão lá é "banco".
export const anexosNoBanco = () =>
  (process.env.ARMAZENAMENTO_ANEXOS ||
    (process.env.VERCEL ? "banco" : "disco")) === "banco";

// A Vercel recusa requisições acima de 4,5 MB, e o anexo viaja em base64 (+33%).
export const limiteAnexoMb = () => (process.env.VERCEL ? 3 : 10);

// anexo = { nome, tipo, conteudo_base64 } — guardado no nosso armazenamento.
export async function salvarAnexo(db, demandaId, andamentoId, anexo) {
  if (!anexo?.nome || !anexo?.conteudo_base64) return null;
  const buf = Buffer.from(anexo.conteudo_base64, "base64");
  const limite = limiteAnexoMb();
  if (buf.length > limite * 1024 * 1024)
    throw new ErroHttp(413, `Anexo maior que ${limite} MB`);
  if (anexosNoBanco()) {
    const { rows } = await db.query(
      "INSERT INTO demanda_anexo (demanda_id, andamento_id, conteudo, nome, tipo) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [demandaId, andamentoId, buf, anexo.nome, anexo.tipo || "outro"],
    );
    return rows[0].id;
  }
  const nomeSeguro = anexo.nome.replace(/[^\w.\-]+/g, "_").slice(-80);
  const rel = path.join(
    "demandas",
    String(demandaId),
    `${crypto.randomBytes(4).toString("hex")}_${nomeSeguro}`,
  );
  const destino = path.join(PASTA_ANEXOS(), rel);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, buf);
  const { rows } = await db.query(
    "INSERT INTO demanda_anexo (demanda_id, andamento_id, arquivo, nome, tipo) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [demandaId, andamentoId, rel, anexo.nome, anexo.tipo || "outro"],
  );
  return rows[0].id;
}

// Demanda parada além do prazo -> alerta para o responsável e para a coordenação
// (um alerta por pessoa por dia). Chamado pelo painel e pelo job diário.
export async function verificarAlertas(db) {
  const { rowCount } = await db.query(
    `INSERT INTO alerta (demanda_id, usuario_id, mensagem)
     SELECT d.id, u.id, 'Demanda ' || d.protocolo || ' parada além do prazo (' || to_char(d.prazo, 'DD/MM') || ')'
       FROM demanda d
       JOIN usuario u ON u.ativo AND (u.id = d.responsavel_id OR u.papel = 'coordenacao')
      WHERE d.status NOT IN ('resolvida', 'nao_atendida') AND d.prazo < current_date
     ON CONFLICT DO NOTHING`,
  );
  return rowCount;
}
