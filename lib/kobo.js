import fs from "node:fs";
import path from "node:path";
import { padronizarPessoa, gravarPessoa } from "./pessoas.js";
import { carregarReconhecedor } from "./bairros.js";
import { criarDemanda, anexosNoBanco, PASTA_ANEXOS } from "./demandas.js";
import { normalizarTexto } from "./validacao.js";

// Integração Kobo -> nosso banco.
//  - Webhook (REST Service do Kobo) chama POST /api/v1/kobo/webhook a cada envio novo
//  - Reconciliação diária puxa /api/v2/assets/{uid}/data/ e atualiza o que mudou
//    (edição e validação no Kobo não disparam o webhook)
//  - meta/instanceID é a chave: o mesmo envio nunca entra duas vezes
//  - CPF, telefone e bairro passam pela MESMA validação de qualquer outra fonte
//
// Nomes dos campos do formulário: o Kobo manda "grupo/campo"; procuramos pelo nome
// final do campo, com alternativas, para aceitar o XLSForm existente
// (cadastro_familias_guerreiros_wanderlan.xlsx) e o nosso (kobo/).

const CAMPOS = {
  nome: ["nome", "nome_completo", "nome_responsavel", "nome_pessoa"],
  cpf: ["cpf", "cpf_responsavel"],
  telefone: ["telefone", "celular", "whatsapp", "telefone_contato"],
  data_nascimento: ["data_nascimento", "nascimento"],
  email: ["email"],
  endereco: ["endereco", "logradouro", "endereco_completo"],
  cep: ["cep"],
  bairro: ["bairro", "bairro_belem", "bairro_moradia"],
  zona: ["zona", "zona_eleitoral"],
  secao: ["secao", "secao_eleitoral"],
  gps: ["gps", "localizacao", "geopoint", "local"],
  consentimento: ["consentimento", "aceite", "lgpd"],
  tem_demanda: ["tem_demanda", "demanda_gabinete"],
  demanda_categoria: ["demanda_categoria", "categoria_demanda"],
  demanda_descricao: ["demanda_descricao", "descricao_demanda"],
};

function campo(payload, nome) {
  const alternativas = CAMPOS[nome] || [nome];
  for (const [k, v] of Object.entries(payload)) {
    const final = k.split("/").pop();
    if (
      alternativas.includes(final) &&
      v !== "" &&
      v !== null &&
      v !== undefined
    )
      return v;
  }
  return null;
}

const STATUS_VALIDACAO = {
  validation_status_approved: "aprovado",
  validation_status_not_approved: "nao_aprovado",
  validation_status_on_hold: "em_espera",
};

export function extrairEnvio(payload) {
  const instanceId =
    payload["meta/instanceID"] ||
    payload.instanceID ||
    (payload._uuid ? `uuid:${payload._uuid}` : null);
  let lat = null;
  let lon = null;
  const geo = payload._geolocation;
  if (Array.isArray(geo) && geo[0] != null && geo[1] != null)
    [lat, lon] = geo.map(Number);
  else {
    const g = campo(payload, "gps");
    if (g) [lat, lon] = String(g).split(/\s+/).map(Number);
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) lat = lon = null;
  const vs = payload._validation_status;
  const status = STATUS_VALIDACAO[vs?.uid] || "em_espera";
  return {
    instanceId,
    koboId: payload._id ?? null,
    coletor: payload._submitted_by || payload.username || null,
    inicio: payload.start || null,
    fim: payload.end || null,
    enviadoEm: payload._submission_time
      ? `${payload._submission_time}Z`.replace(/ZZ$/, "Z")
      : null,
    lat,
    lon,
    status,
    anexos: (payload._attachments || []).map((a) => ({
      nome: a.filename?.split("/").pop(),
      url: a.download_url || a.download_large_url,
      tipo: a.mimetype,
    })),
    pessoa: {
      nome: campo(payload, "nome"),
      cpf: campo(payload, "cpf"),
      telefone: campo(payload, "telefone"),
      data_nascimento: campo(payload, "data_nascimento"),
      email: campo(payload, "email"),
      endereco: campo(payload, "endereco"),
      cep: campo(payload, "cep"),
      zona: campo(payload, "zona"),
      secao: campo(payload, "secao"),
    },
    bairroTexto: campo(payload, "bairro"),
    consentimento: campo(payload, "consentimento"),
    temDemanda: normalizarTexto(campo(payload, "tem_demanda")) === "sim",
    demandaCategoria: campo(payload, "demanda_categoria"),
    demandaDescricao: campo(payload, "demanda_descricao"),
  };
}

// Baixa os anexos (fotos) pela API do Kobo para o nosso armazenamento.
// Sem disco persistente (anexos no banco, ex.: Vercel) as fotos ficam no Kobo
// e guardamos só a URL de cada uma.
async function baixarAnexos(envio) {
  const token = process.env.KOBO_TOKEN;
  if (!token || !envio.anexos.length || anexosNoBanco()) return envio.anexos;
  const pasta = path.join(
    PASTA_ANEXOS(),
    "kobo",
    envio.instanceId.replace(/[^\w-]/g, "_"),
  );
  fs.mkdirSync(pasta, { recursive: true });
  const saida = [];
  for (const a of envio.anexos) {
    try {
      const resp = await fetch(a.url, {
        headers: { Authorization: `Token ${token}` },
      });
      if (!resp.ok) throw new Error(String(resp.status));
      const arquivo = path.join(pasta, a.nome.replace(/[^\w.\-]+/g, "_"));
      fs.writeFileSync(arquivo, Buffer.from(await resp.arrayBuffer()));
      saida.push({ ...a, local: path.relative(process.cwd(), arquivo) });
    } catch (e) {
      saida.push({ ...a, erro: `download falhou: ${e.message}` });
    }
  }
  return saida;
}

const exigirAprovacao = () => process.env.KOBO_EXIGIR_APROVACAO === "1";

// Processa um envio (webhook ou reconciliação). Idempotente por meta/instanceID.
export async function processarEnvio(
  db,
  payload,
  { via = "webhook", formulario = "cadastro", assetUid = null } = {},
) {
  const envio = extrairEnvio(payload);
  if (!envio.instanceId) throw new Error("Envio sem meta/instanceID");
  envio.anexos = await baixarAnexos(envio);

  return db.transaction(async (tx) => {
    const { rows: us } = await tx.query(
      `SELECT u.id, u.equipe_id, e.guerreiro_id FROM usuario u LEFT JOIN equipe e ON e.id = u.equipe_id WHERE u.kobo_username = $1`,
      [envio.coletor],
    );
    const coletor = us[0] || null;
    const { rows: antes } = await tx.query(
      "SELECT * FROM kobo_envio WHERE instance_id = $1 FOR UPDATE",
      [envio.instanceId],
    );
    const anterior = antes[0];
    const { rows } = await tx.query(
      `INSERT INTO kobo_envio (instance_id, asset_uid, formulario, kobo_id, coletor, usuario_id, equipe_id, inicio, fim, enviado_em,
                               geom, status_validacao, dados, anexos, recebido_via)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
               CASE WHEN $11::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($12, $11), 4326) END, $13, $14, $15, $16)
       ON CONFLICT (instance_id) DO UPDATE SET
         dados = EXCLUDED.dados, status_validacao = EXCLUDED.status_validacao, geom = coalesce(EXCLUDED.geom, kobo_envio.geom),
         anexos = CASE WHEN jsonb_array_length(EXCLUDED.anexos) > 0 THEN EXCLUDED.anexos ELSE kobo_envio.anexos END,
         atualizado_em = now()
       RETURNING *`,
      [
        envio.instanceId,
        assetUid,
        formulario,
        envio.koboId,
        envio.coletor,
        coletor?.id ?? null,
        coletor?.equipe_id ?? null,
        envio.inicio,
        envio.fim,
        envio.enviadoEm,
        envio.lat,
        envio.lon,
        envio.status,
        payload,
        JSON.stringify(envio.anexos),
        via,
      ],
    );
    const registro = rows[0];
    const resultado = {
      instanceId: envio.instanceId,
      novo: !anterior,
      status: envio.status,
      pessoaId: registro.pessoa_id,
      fila: false,
      demandaId: null,
    };

    // Não aprovado no Kobo: retira o cadastro que o envio gerou
    if (envio.status === "nao_aprovado") {
      if (registro.pessoa_id) {
        await tx.query(
          "DELETE FROM cadastro WHERE id_externo = $1 AND lote = 'kobo'",
          [envio.instanceId],
        );
        await tx.query(
          `DELETE FROM pessoa p WHERE p.id = $1 AND NOT EXISTS (SELECT 1 FROM cadastro c WHERE c.pessoa_id = p.id)
             AND NOT EXISTS (SELECT 1 FROM demanda d WHERE d.pessoa_id = p.id)`,
          [registro.pessoa_id],
        );
        await tx.query("UPDATE kobo_envio SET pessoa_id = NULL WHERE id = $1", [
          registro.id,
        ]);
        resultado.pessoaId = null;
      }
      return resultado;
    }
    if (registro.pessoa_id) return resultado; // já processado
    if (exigirAprovacao() && envio.status !== "aprovado") return resultado;
    if (normalizarTexto(envio.consentimento) === "nao") return resultado;

    const { dados } = padronizarPessoa(envio.pessoa);
    if (!dados.nome) return resultado; // visita sem cadastro (só trabalho de rua)
    const origemNome = formulario === "moving" ? "Moving" : "Kobo";
    const { rows: org } = await tx.query(
      "SELECT id FROM origem WHERE nome = $1",
      [origemNome],
    );
    const reconhecedor = await carregarReconhecedor(tx);
    const rec = reconhecedor.reconhecer(envio.bairroTexto);
    let bairroId = rec.bairro?.id;
    if (!bairroId && envio.lat != null) {
      const { rows: b } = await tx.query(
        "SELECT id FROM bairro WHERE ST_Contains(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326))",
        [envio.lon, envio.lat],
      );
      bairroId = b[0]?.id;
    }
    const geom = envio.lat != null ? { lat: envio.lat, lon: envio.lon } : null;
    if (!bairroId) {
      await tx.query(
        `INSERT INTO fila_correcao (texto_original, texto_normal, fonte, lote, registro, bairro_id) VALUES ($1, $2, 'kobo', 'kobo', $3, $4)`,
        [
          String(envio.bairroTexto || "(vazio)"),
          rec.chave || "(vazio)",
          {
            dados,
            origem: origemNome,
            data: envio.enviadoEm || new Date(),
            lote: "kobo",
            id_externo: envio.instanceId,
            usuario_id: coletor?.id ?? null,
            geom,
          },
          rec.sugestao?.id ?? null,
        ],
      );
      resultado.fila = true;
      return resultado;
    }
    const { pessoaId } = await gravarPessoa(
      tx,
      { ...dados, bairro_id: bairroId },
      {
        origem_id: org[0].id,
        data_cadastro: envio.enviadoEm || new Date(),
        usuario_id: coletor?.id ?? null,
        guerreiro_id: coletor?.guerreiro_id ?? null,
        lote: "kobo",
        id_externo: envio.instanceId,
        observacao: `Kobo (${formulario}) via ${via}`,
        modo: "completar",
        geom,
        geocodificacao: "kobo_gps",
      },
    );
    if (coletor?.guerreiro_id)
      await tx.query(
        "UPDATE pessoa SET guerreiro_id = coalesce(guerreiro_id, $2) WHERE id = $1",
        [pessoaId, coletor.guerreiro_id],
      );
    await tx.query("UPDATE kobo_envio SET pessoa_id = $2 WHERE id = $1", [
      registro.id,
      pessoaId,
    ]);
    resultado.pessoaId = pessoaId;

    if (formulario === "moving") {
      await tx.query(
        `INSERT INTO diagnostico_social (kobo_envio_id, pessoa_id, bairro_id, respostas) VALUES ($1, $2, $3, $4)
         ON CONFLICT (kobo_envio_id) DO UPDATE SET respostas = EXCLUDED.respostas`,
        [registro.id, pessoaId, bairroId, payload],
      );
    }

    // "Tem alguma demanda para o gabinete?" -> demanda aberta no app
    if (envio.temDemanda && envio.demandaDescricao) {
      const { rows: cat } = await tx.query(
        "SELECT id FROM categoria WHERE unaccent(lower(nome)) = unaccent(lower($1)) UNION ALL SELECT id FROM categoria WHERE nome = 'Outros' LIMIT 1",
        [String(envio.demandaCategoria || "Outros").replace(/_/g, " ")],
      );
      const { rows: resp } = await tx.query(
        "SELECT id FROM usuario WHERE papel = 'assessor' AND ativo ORDER BY id LIMIT 1",
      );
      const { rows: existe } = await tx.query(
        "SELECT id FROM demanda WHERE kobo_instance_id = $1",
        [envio.instanceId],
      );
      if (!existe[0] && resp[0]) {
        const prazo = new Date(Date.now() + 15 * 86400000)
          .toISOString()
          .slice(0, 10);
        const d = await criarDemanda(
          tx,
          {
            titulo: String(envio.demandaDescricao).slice(0, 80),
            descricao: envio.demandaDescricao,
            pessoa_id: pessoaId,
            categoria_id: cat[0].id,
            bairro_id: bairroId,
            endereco: dados.endereco,
            lat: envio.lat,
            lon: envio.lon,
            canal_entrada: "trabalho_de_rua",
            responsavel_id: resp[0].id,
            prazo,
            kobo_instance_id: envio.instanceId,
            anotacao: `Registrada no trabalho de rua${envio.coletor ? ` por ${envio.coletor}` : ""}`,
          },
          coletor ? { id: coletor.id } : null,
        );
        resultado.demandaId = d.id;
      }
    }
    return resultado;
  });
}

// Reconciliação diária pela API v2 (paginada). Devolve contagens para o relatório.
export async function reconciliar(db, { assets, log = console.log } = {}) {
  const base = (process.env.KOBO_URL || "https://kf.kobotoolbox.org").replace(
    /\/$/,
    "",
  );
  const token = process.env.KOBO_TOKEN;
  if (!token) throw new Error("KOBO_TOKEN não configurado");
  const lista =
    assets ||
    [
      process.env.KOBO_ASSET_CADASTRO && {
        uid: process.env.KOBO_ASSET_CADASTRO,
        formulario: "cadastro",
      },
      process.env.KOBO_ASSET_MOVING && {
        uid: process.env.KOBO_ASSET_MOVING,
        formulario: "moving",
      },
    ].filter(Boolean);
  const total = { lidos: 0, novos: 0, atualizados: 0, erros: 0 };
  for (const asset of lista) {
    let url = `${base}/api/v2/assets/${asset.uid}/data/?format=json&limit=500`;
    while (url) {
      const resp = await fetch(url, {
        headers: {
          Authorization: `Token ${token}`,
          Accept: "application/json",
        },
      });
      if (!resp.ok) throw new Error(`Kobo respondeu ${resp.status} em ${url}`);
      const pagina = await resp.json();
      for (const envio of pagina.results || []) {
        total.lidos++;
        try {
          const r = await processarEnvio(db, envio, {
            via: "reconciliacao",
            formulario: asset.formulario,
            assetUid: asset.uid,
          });
          r.novo ? total.novos++ : total.atualizados++;
        } catch (e) {
          total.erros++;
          log(`erro no envio ${envio._id}: ${e.message}`);
        }
      }
      url = pagina.next;
    }
  }
  return total;
}
