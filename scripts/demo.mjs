// Dados de demonstração para o roteiro da demo (fictícios, idempotentes):
// pessoas citadas nas telas, demandas em todos os status (algumas atrasadas) e
// envios do Kobo (trabalho de rua) processados pelo MESMO código do webhook.

import { gravarPessoa, registrarAuditoria } from "../lib/pessoas.js";
import { criarDemanda } from "../lib/demandas.js";
import { processarEnvio } from "../lib/kobo.js";
import { geocodificarPessoasPendentes } from "../lib/geocodificacao.js";
import { BAIRROS } from "../lib/dados/bairros-belem.js";

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(1111);
const entre = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const escolher = (arr) => arr[Math.floor(rnd() * arr.length)];
const DIA = 86400000;
const hoje = () => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d;
};
const diasAtras = (n) => new Date(hoje().getTime() - n * DIA);
const isoDia = (d) => d.toISOString().slice(0, 10);

function cpfValido() {
  const d = Array.from({ length: 9 }, () => entre(0, 9));
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += d[i] * (n + 1 - i);
    const r = (s * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  return d.join("");
}

export async function semearDemo(db) {
  const um = async (sql, p) => (await db.query(sql, p)).rows[0];
  const bairro = async (nome) =>
    (await um("SELECT id FROM bairro WHERE nome_oficial = $1", [nome])).id;
  const origem = async (nome) =>
    (await um("SELECT id FROM origem WHERE nome = $1", [nome])).id;
  const usuario = async (email) =>
    um(
      "SELECT u.*, e.guerreiro_id AS guerreiro_equipe FROM usuario u LEFT JOIN equipe e ON e.id = u.equipe_id WHERE email = $1",
      [email],
    );
  const categoria = async (nome) =>
    (await um("SELECT id FROM categoria WHERE nome = $1", [nome])).id;
  const orgao = async (prefixo) =>
    (await um("SELECT id FROM orgao WHERE nome LIKE $1 || '%'", [prefixo])).id;

  const jaExiste = await um(
    "SELECT id FROM demanda WHERE protocolo = '2026-00142'",
  );
  const ana = await usuario("ana@exemplo.org");
  const bruno = await usuario("bruno@exemplo.org");
  const joao = await usuario("joao@exemplo.org");
  const f07 = await usuario("f07@exemplo.org");
  const coord = await usuario("coordenacao@exemplo.org");

  if (!jaExiste) {
    // ---- Pessoas do roteiro ----
    const pessoa = async (dados, opcoes) =>
      (await gravarPessoa(db, dados, { modo: "completar", ...opcoes }))
        .pessoaId;
    const cpfMaria = cpfValido();
    const maria = await pessoa(
      {
        nome: "MARIA SILVA EXEMPLO",
        cpf: cpfMaria,
        telefone: "+55 91 98888-0000",
        data_nascimento: "1979-04-12",
        endereco: "Rua Exemplo, 100",
        bairro_id: await bairro("Jurunas"),
        guerreiro_id: joao.id,
      },
      {
        origem_id: await origem("Moving"),
        data_cadastro: new Date("2026-03-14T10:00:00-03:00"),
        lote: "demo",
      },
    );
    await pessoa(
      {
        nome: "MARIA SILVA EXEMPLO",
        cpf: cpfMaria,
        bairro_id: await bairro("Jurunas"),
      },
      {
        origem_id: await origem("Kobo"),
        data_cadastro: new Date("2026-10-22T09:40:00-03:00"),
        usuario_id: f07.id,
        guerreiro_id: joao.id,
        lote: "demo",
        observacao: "Novo cadastro via Kobo · formiguinha F-07",
      },
    );
    // Edição pela Ana (histórico de edição)
    await db.query(
      "UPDATE pessoa SET telefone = '+55 91 99123-1234' WHERE id = $1",
      [maria],
    );
    await registrarAuditoria(db, {
      usuario_id: ana.id,
      acao: "editar",
      tabela: "pessoa",
      registro_id: maria,
      antes: { telefone: "+55 91 98888-0000" },
      depois: { telefone: "+55 91 99123-1234" },
    });
    await db.query(
      "UPDATE auditoria SET data = $2 WHERE tabela = 'pessoa' AND registro_id = $1 AND acao = 'editar'",
      [maria, new Date(hoje().getTime() + 2 * 3600000)],
    );

    const mariaTeste = await pessoa(
      {
        nome: "MARIA DA SILVA TESTE",
        cpf: cpfValido(),
        telefone: "91 99234-5678",
        endereco: "Tv. Barão de Mamoré, 45",
        bairro_id: await bairro("Guamá"),
      },
      {
        origem_id: await origem("Gabinete"),
        data_cadastro: diasAtras(120),
        lote: "demo",
      },
    );
    await pessoa(
      {
        nome: "MARIA S. FICTÍCIA",
        endereco: "Pass. Santa Rita, 12",
        bairro_id: await bairro("Pedreira"),
      },
      {
        origem_id: await origem("Base44"),
        data_cadastro: new Date("2023-05-02T12:00:00-03:00"),
        lote: "demo",
      },
    );
    const jose = await pessoa(
      {
        nome: "JOSÉ TESTE",
        cpf: cpfValido(),
        telefone: "91 98111-2222",
        endereco: "Rua Augusto Corrêa, 1",
        bairro_id: await bairro("Guamá"),
      },
      {
        origem_id: await origem("Gabinete"),
        data_cadastro: diasAtras(40),
        lote: "demo",
      },
    );
    const lideranca = await pessoa(
      {
        nome: "LIDERANÇA EXEMPLO",
        telefone: "91 98333-4444",
        endereco: "Pass. Mirandinha, 300",
        bairro_id: await bairro("Terra Firme"),
      },
      {
        origem_id: await origem("Campanha 2026"),
        data_cadastro: diasAtras(200),
        lote: "demo",
      },
    );
    const anaF = await pessoa(
      {
        nome: "ANA FICTÍCIA",
        telefone: "91 98555-6666",
        endereco: "Tv. Humaitá, 900",
        bairro_id: await bairro("Pedreira"),
      },
      {
        origem_id: await origem("Moving"),
        data_cadastro: diasAtras(300),
        lote: "demo",
      },
    );
    await geocodificarPessoasPendentes(db);

    // ---- Demandas do roteiro (tela 4) ----
    const andamento = (id, de, para, quando, quem, anotacao) =>
      db.query(
        "INSERT INTO demanda_andamento (demanda_id, status_anterior, status_novo, anotacao, usuario_id, data) VALUES ($1, $2, $3, $4, $5, $6)",
        [id, de, para, anotacao, quem, quando],
      );

    const d142 = await criarDemanda(
      db,
      {
        protocolo: "2026-00142",
        titulo: "Poste apagado na Rua Exemplo",
        descricao: "Poste em frente ao nº 100 apagado há duas semanas.",
        pessoa_id: maria,
        categoria_id: await categoria("Iluminação"),
        bairro_id: await bairro("Jurunas"),
        endereco: "Rua Exemplo, 100",
        canal_entrada: "trabalho_de_rua",
        responsavel_id: ana.id,
        prazo: isoDia(hoje()),
        data_abertura: diasAtras(7),
        anotacao:
          "Registrada no trabalho de rua por formiguinha F-07 · foto.jpg",
      },
      f07,
    );
    await andamento(
      d142.id,
      "recebida",
      "em_analise",
      diasAtras(6),
      ana.id,
      null,
    );
    await andamento(
      d142.id,
      "em_analise",
      "encaminhada",
      diasAtras(4),
      ana.id,
      "Ofício enviado",
    );
    await db.query(
      "UPDATE demanda SET status = 'encaminhada', orgao_id = $2, instrumento = 'oficio' WHERE id = $1",
      [d142.id, await orgao("Equatorial")],
    );

    const d139 = await criarDemanda(
      db,
      {
        protocolo: "2026-00139",
        titulo: "Consulta com especialista",
        descricao: "Cardiologista — fila da UBS há 3 meses.",
        pessoa_id: jose,
        categoria_id: await categoria("Saúde"),
        bairro_id: await bairro("Guamá"),
        canal_entrada: "gabinete",
        responsavel_id: ana.id,
        prazo: isoDia(new Date(hoje().getTime() + 6 * DIA)),
        data_abertura: diasAtras(5),
      },
      ana,
    );
    await andamento(
      d139.id,
      "recebida",
      "em_analise",
      diasAtras(3),
      ana.id,
      "Verificando com a SESMA a fila de regulação",
    );
    await db.query("UPDATE demanda SET status = 'em_analise' WHERE id = $1", [
      d139.id,
    ]);

    const d131 = await criarDemanda(
      db,
      {
        protocolo: "2026-00131",
        titulo: "Buraco em frente à escola",
        descricao: "Cratera na entrada da escola, risco para as crianças.",
        pessoa_id: lideranca,
        categoria_id: await categoria("Pavimentação"),
        bairro_id: await bairro("Terra Firme"),
        canal_entrada: "lideranca",
        responsavel_id: bruno.id,
        prazo: isoDia(diasAtras(6)),
        data_abertura: diasAtras(25),
      },
      bruno,
    );
    await andamento(
      d131.id,
      "recebida",
      "em_analise",
      diasAtras(23),
      bruno.id,
      null,
    );
    await andamento(
      d131.id,
      "em_analise",
      "encaminhada",
      diasAtras(20),
      bruno.id,
      "Indicação protocolada na Câmara",
    );
    await andamento(
      d131.id,
      "encaminhada",
      "em_andamento",
      diasAtras(12),
      bruno.id,
      "SEURB incluiu na programação",
    );
    await db.query(
      "UPDATE demanda SET status = 'em_andamento', orgao_id = $2, instrumento = 'indicacao' WHERE id = $1",
      [d131.id, await orgao("SEURB")],
    );

    const d118 = await criarDemanda(
      db,
      {
        protocolo: "2026-00118",
        titulo: "Vaga em creche",
        descricao: "Vaga para criança de 2 anos.",
        pessoa_id: anaF,
        categoria_id: await categoria("Educação"),
        bairro_id: await bairro("Pedreira"),
        canal_entrada: "whatsapp",
        responsavel_id: ana.id,
        prazo: isoDia(diasAtras(10)),
        data_abertura: diasAtras(40),
      },
      ana,
    );
    await andamento(
      d118.id,
      "recebida",
      "em_analise",
      diasAtras(38),
      ana.id,
      null,
    );
    await andamento(
      d118.id,
      "em_analise",
      "encaminhada",
      diasAtras(35),
      ana.id,
      "Contato direto com a SEMEC",
    );
    await andamento(
      d118.id,
      "encaminhada",
      "em_andamento",
      diasAtras(30),
      ana.id,
      null,
    );
    await andamento(
      d118.id,
      "em_andamento",
      "resolvida",
      diasAtras(18),
      ana.id,
      "Vaga confirmada na UEI do bairro; mãe avisada por telefone.",
    );
    await db.query(
      "UPDATE demanda SET status = 'resolvida', orgao_id = $2, instrumento = 'contato', data_encerramento = $3, retorno_dado = 'Vaga confirmada na UEI do bairro; mãe avisada por telefone.' WHERE id = $1",
      [d118.id, await orgao("SEMEC"), diasAtras(18)],
    );

    // ---- Demandas variadas para o painel e o mapa ----
    const cats = (await db.query("SELECT id, nome FROM categoria")).rows;
    const orgs = (await db.query("SELECT id FROM orgao")).rows;
    const responsaveis = [ana.id, bruno.id];
    const { rows: amostra } = await db.query(
      `SELECT p.id, p.bairro_id FROM pessoa p WHERE p.geom IS NOT NULL ORDER BY md5(p.id::text) LIMIT 60`,
    );
    const titulos = {
      Iluminação: "Poste apagado",
      Pavimentação: "Rua esburacada",
      Saneamento: "Esgoto a céu aberto",
      Saúde: "Exame pendente",
      Educação: "Transferência escolar",
      Documentação: "2ª via de RG",
      "Assistência social": "Cadastro no CadÚnico",
      Segurança: "Ronda policial",
      Transporte: "Linha de ônibus",
      Outros: "Pedido diverso",
    };
    let protocolo = 100;
    const usados = new Set([118, 131, 139, 142]);
    for (const p of amostra) {
      while (usados.has(protocolo)) protocolo++;
      const cat = escolher(cats);
      const abertura = diasAtras(entre(1, 120));
      const prazo = new Date(abertura.getTime() + entre(7, 30) * DIA);
      const resp = escolher(responsaveis);
      const d = await criarDemanda(
        db,
        {
          protocolo: `2026-${String(protocolo++).padStart(5, "0")}`,
          titulo: titulos[cat.nome],
          pessoa_id: p.id,
          categoria_id: cat.id,
          bairro_id: p.bairro_id,
          canal_entrada: escolher([
            "gabinete",
            "whatsapp",
            "lideranca",
            "trabalho_de_rua",
          ]),
          responsavel_id: resp,
          prazo: isoDia(prazo),
          data_abertura: abertura,
        },
        { id: resp },
      );
      const alvo = escolher([
        "recebida",
        "em_analise",
        "encaminhada",
        "em_andamento",
        "resolvida",
        "resolvida",
        "nao_atendida",
      ]);
      const etapas = [
        "recebida",
        "em_analise",
        "encaminhada",
        "em_andamento",
        alvo === "nao_atendida" ? "nao_atendida" : "resolvida",
      ];
      const fim = alvo === "nao_atendida" ? 4 : etapas.indexOf(alvo);
      let quando = abertura.getTime();
      for (let i = 1; i <= fim; i++) {
        quando = Math.min(quando + entre(1, 8) * DIA, Date.now() - 3600000);
        const enc = i === 4;
        await andamento(
          d.id,
          etapas[i - 1],
          etapas[i],
          new Date(quando),
          resp,
          enc
            ? etapas[i] === "resolvida"
              ? "Serviço realizado; solicitante avisado."
              : "Órgão informou que não há previsão; solicitante avisado."
            : null,
        );
      }
      const status = etapas[fim];
      const encerrada = ["resolvida", "nao_atendida"].includes(status);
      await db.query(
        `UPDATE demanda SET status = $2, orgao_id = CASE WHEN $3 THEN $4::int END, instrumento = CASE WHEN $3 THEN $5 END,
                data_encerramento = CASE WHEN $6 THEN $7::timestamptz END, retorno_dado = CASE WHEN $6 THEN $8 END WHERE id = $1`,
        [
          d.id,
          status,
          fim >= 2,
          escolher(orgs).id,
          escolher(["oficio", "indicacao", "requerimento", "contato"]),
          encerrada,
          new Date(quando),
          status === "resolvida"
            ? "Serviço realizado; solicitante avisado."
            : "Órgão informou que não há previsão; solicitante avisado.",
        ],
      );
    }
    void mariaTeste;
    void coord;
  }
  await db.query(
    "SELECT setval('protocolo_seq', (SELECT max(split_part(protocolo, '-', 2)::int) FROM demanda))",
  );

  // ---- Envios do Kobo (trabalho de rua) pelo mesmo código do webhook ----
  const formiguinhas = [
    { kobo: "f07_jurunas", bairros: ["Jurunas", "Condor", "Cidade Velha"] },
    { kobo: "f03_jurunas", bairros: ["Jurunas", "Batista Campos", "Cremação"] },
    { kobo: "f12_guama", bairros: ["Guamá", "Terra Firme", "Universitário"] },
    { kobo: "f21_pedreira", bairros: ["Pedreira", "Sacramenta", "Telégrafo"] },
  ];
  const ruas = [
    "Rua Exemplo",
    "Trav. Teste",
    "Pass. Modelo",
    "Rua dos Timbiras",
    "Tv. Monte Alegre",
    "Pass. Liberdade",
  ];
  const nomes = [
    "RAIMUNDA",
    "JOSIANE",
    "EDILSON",
    "MARCELO",
    "KEILA",
    "VALDIR",
    "SUELY",
    "ROSIVALDO",
  ];
  const sobren = ["COSTA", "PINHEIRO", "MORAES", "BRAGA", "FARIAS", "MACIEL"];
  let n = 0;
  for (let i = 0; i < 160; i++) {
    const f = escolher(formiguinhas);
    const nomeB = escolher(f.bairros);
    const b = BAIRROS.find((x) => x.nome === nomeB);
    const quando = new Date(
      Date.now() - entre(0, 30) * DIA - entre(0, 8) * 3600000,
    );
    const temDemanda = rnd() < 0.12;
    const payload = {
      _id: 900000 + i,
      "meta/instanceID": `uuid:demo-${String(i).padStart(5, "0")}`,
      _submitted_by: f.kobo,
      _submission_time: quando.toISOString().replace("Z", ""),
      start: new Date(quando.getTime() - 9 * 60000).toISOString(),
      end: quando.toISOString(),
      _geolocation: [
        b.lat + (rnd() - 0.5) * 0.004,
        b.lon + (rnd() - 0.5) * 0.004,
      ],
      _validation_status: {
        uid: escolher([
          "validation_status_approved",
          "validation_status_approved",
          "validation_status_on_hold",
          "",
        ]),
      },
      _attachments: [
        {
          filename: `${f.kobo}/foto_${i}.jpg`,
          download_url: `https://kc.kobotoolbox.org/media/demo/foto_${i}.jpg`,
          mimetype: "image/jpeg",
        },
      ],
      "pessoa/nome": `${escolher(nomes)} ${escolher(sobren)} ${escolher(sobren)}`,
      "pessoa/cpf": rnd() < 0.7 ? cpfValido() : "",
      "pessoa/telefone": `91 9${entre(8000, 9999)}-${entre(1000, 9999)}`,
      "endereco/endereco": `${escolher(ruas)}, ${entre(1, 900)}`,
      "endereco/municipio": "belem",
      "endereco/bairro": rnd() < 0.05 ? "perto da feira" : nomeB,
      "endereco/zona": "",
      "endereco/secao": "",
      consentimento: "sim",
      tem_demanda: temDemanda ? "sim" : "nao",
      demanda_categoria: temDemanda
        ? escolher(["iluminacao", "pavimentacao", "saude", "saneamento"])
        : "",
      demanda_descricao: temDemanda
        ? escolher([
            "Poste apagado na esquina",
            "Buraco na passagem",
            "Falta remédio no posto",
            "Vala entupida",
          ])
        : "",
    };
    await processarEnvio(db, payload, {
      via: "webhook",
      formulario: "cadastro",
      assetUid: "demo",
    });
    n++;
  }
  console.log(
    `demo: pessoas do roteiro, demandas e ${n} envios do Kobo processados`,
  );
}
