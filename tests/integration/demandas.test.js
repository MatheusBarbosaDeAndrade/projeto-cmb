// Serviço/origem/polo na nova demanda, reabertura de demanda encerrada e
// reincidência. Cria demandas de teste (título "[teste] ...") no banco de
// homologação — dados fictícios do seed.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import { entrar, obter, enviar, encerrar } from "tests/orquestrador.js";
import { PRAZO_REABERTURA_DIAS } from "lib/demandas.js";

let coord;
let assessor;
let base; // campos obrigatórios de uma demanda válida
let moving; // serviço Instituto Moving, com os polos

const daquiA = (dias) =>
  new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

async function criar(extra = {}) {
  const r = await enviar("/api/v1/demandas", coord, { ...base, ...extra });
  return { status: r.status, corpo: await r.json() };
}

async function detalhe(id) {
  return (await obter(`/api/v1/demandas/${id}`, coord)).json();
}

async function criarEncerrada() {
  const { corpo } = await criar({ titulo: "[teste] demanda a encerrar" });
  const r = await enviar(`/api/v1/demandas/${corpo.id}/andamento`, coord, {
    status: "resolvida",
    anotacao: "Solicitante avisado do conserto",
  });
  expect(r.status).toBe(200);
  return corpo.id;
}

beforeAll(async () => {
  [coord, assessor] = await Promise.all([
    entrar("coordenacao@exemplo.org"),
    entrar("ana@exemplo.org"),
  ]);
  const listas = await (await obter("/api/v1/listas", coord)).json();
  const pessoas = await (await obter("/api/v1/pessoas?limite=1", coord)).json();
  moving = listas.servicos.find((s) => s.nome === "Instituto Moving");
  base = {
    pessoa_id: pessoas.resultados[0].id,
    titulo: "[teste] demanda",
    categoria_id: listas.categorias[0].id,
    bairro_id: listas.bairros[0].id,
    prazo: daquiA(15),
    canal_entrada: "gabinete",
  };
});

afterAll(encerrar);

describe("Serviço, origem e polo", () => {
  test("listas trazem o Instituto Moving com os polos e as origens", async () => {
    expect(moving.polos.map((p) => p.nome)).toEqual([
      "Jurunas",
      "Pedreira",
      "Condor",
      "Catalina",
      "Cabanagem",
      "Icoaraci",
      "Pratinha",
    ]);
    const listas = await (await obter("/api/v1/listas", coord)).json();
    expect(listas.vinculos_servico).toEqual({
      aluno: "Aluno",
      participante: "Participante/Outros",
    });
  });

  test("demanda sem serviço continua como antes", async () => {
    const { status, corpo } = await criar();
    expect(status).toBe(200);
    const { demanda } = await detalhe(corpo.id);
    expect(demanda.servico_id).toBeNull();
    expect(demanda.polo).toBeNull();
  });

  test("com serviço, a origem é obrigatória", async () => {
    const { status, corpo } = await criar({
      servico_id: moving.id,
      polo_id: moving.polos[0].id,
    });
    expect(status).toBe(400);
    expect(corpo.erro).toMatch(/origem/);
  });

  test("com serviço, o polo é obrigatório", async () => {
    const { status, corpo } = await criar({
      servico_id: moving.id,
      servico_vinculo: "aluno",
    });
    expect(status).toBe(400);
    expect(corpo.erro).toMatch(/polo/);
  });

  test("polo da lista: gravado e filtrável", async () => {
    const polo = moving.polos.find((p) => p.nome === "Jurunas");
    const { status, corpo } = await criar({
      servico_id: moving.id,
      servico_vinculo: "aluno",
      polo_id: polo.id,
    });
    expect(status).toBe(200);
    const { demanda } = await detalhe(corpo.id);
    expect(demanda.servico).toBe("Instituto Moving");
    expect(demanda.servico_vinculo).toBe("aluno");
    expect(demanda.polo).toBe("Jurunas");

    const lista = await (
      await obter(`/api/v1/demandas?servico_id=${moving.id}`, coord)
    ).json();
    expect(lista.demandas.some((d) => d.id === corpo.id)).toBe(true);
    expect(lista.demandas.every((d) => d.servico === "Instituto Moving")).toBe(
      true,
    );
    expect(lista.painel.por_polo.length).toBeGreaterThan(0);
  });

  test('polo "Outro" com o nome digitado', async () => {
    const { status, corpo } = await criar({
      servico_id: moving.id,
      servico_vinculo: "participante",
      polo_outro: "  Terra Firme  ",
    });
    expect(status).toBe(200);
    const { demanda } = await detalhe(corpo.id);
    expect(demanda.polo_id).toBeNull();
    expect(demanda.polo).toBe("Terra Firme");
  });
});

describe("Reabertura de demanda encerrada", () => {
  test("assessor não reabre (só a coordenação)", async () => {
    const id = await criarEncerrada();
    const r = await enviar(`/api/v1/demandas/${id}/reabrir`, assessor, {
      motivo: "Problema voltou a acontecer",
      prazo: daquiA(10),
    });
    expect(r.status).toBe(403);
  });

  test("exige motivo e prazo novo não passado", async () => {
    const id = await criarEncerrada();
    let r = await enviar(`/api/v1/demandas/${id}/reabrir`, coord, {
      motivo: "curto",
      prazo: daquiA(10),
    });
    expect(r.status).toBe(400);
    r = await enviar(`/api/v1/demandas/${id}/reabrir`, coord, {
      motivo: "Problema voltou a acontecer",
      prazo: daquiA(-3),
    });
    expect(r.status).toBe(400);
    expect((await detalhe(id)).demanda.status).toBe("resolvida");
  });

  test("reabre: volta para Em análise e o histórico guarda o encerramento", async () => {
    const id = await criarEncerrada();
    const prazo = daquiA(10);
    const r = await enviar(`/api/v1/demandas/${id}/reabrir`, coord, {
      motivo: "Poste voltou a apagar dois dias depois",
      prazo,
    });
    expect(r.status).toBe(200);

    const { demanda, andamentos, reabertura } = await detalhe(id);
    expect(demanda.status).toBe("em_analise");
    expect(demanda.prazo).toBe(prazo);
    expect(demanda.reaberturas).toBe(1);
    expect(demanda.data_encerramento).toBeNull();
    expect(demanda.retorno_dado).toBeNull();
    expect(reabertura.ate).toBeNull();
    expect(andamentos[0]).toMatchObject({
      status_anterior: "resolvida",
      status_novo: "em_analise",
      reabertura: true,
      anotacao: "Poste voltou a apagar dois dias depois",
    });
    expect(andamentos[1]).toMatchObject({
      status_novo: "resolvida",
      anotacao: "Solicitante avisado do conserto",
    });

    // aberta de novo: não se reabre o que não está encerrado
    const r2 = await enviar(`/api/v1/demandas/${id}/reabrir`, coord, {
      motivo: "Tentativa de reabrir de novo",
      prazo,
    });
    expect(r2.status).toBe(400);
  });

  test(`depois de ${PRAZO_REABERTURA_DIAS} dias, só como reincidência`, async () => {
    const id = await criarEncerrada();
    await database.query(
      "UPDATE demanda SET data_encerramento = now() - make_interval(days => $2) WHERE id = $1",
      [id, PRAZO_REABERTURA_DIAS + 1],
    );
    expect((await detalhe(id)).reabertura.no_prazo).toBe(false);
    const r = await enviar(`/api/v1/demandas/${id}/reabrir`, coord, {
      motivo: "Problema voltou a acontecer",
      prazo: daquiA(10),
    });
    expect(r.status).toBe(400);
    expect((await r.json()).erro).toMatch(/reincidência/);

    const { status, corpo } = await criar({
      titulo: "[teste] reincidência",
      reincidencia_de: id,
    });
    expect(status).toBe(200);
    expect((await detalhe(corpo.id)).demanda.reincidencia_de).toBe(id);
    expect((await detalhe(id)).reincidencias.map((x) => x.id)).toContain(
      corpo.id,
    );
  });

  test("reincidência só de demanda encerrada", async () => {
    const { corpo: aberta } = await criar();
    const { status } = await criar({ reincidencia_de: aberta.id });
    expect(status).toBe(400);
  });
});

describe("Anexos", () => {
  test("anexo enviado com a demanda é baixado com o mesmo conteúdo", async () => {
    const conteudo = Buffer.from("ofício fictício de teste\n");
    const { status, corpo } = await criar({
      titulo: "[teste] demanda com anexo",
      anexos: [
        {
          nome: "oficio-teste.txt",
          tipo: "oficio",
          conteudo_base64: conteudo.toString("base64"),
        },
      ],
    });
    expect(status).toBe(200);
    const { anexos } = await detalhe(corpo.id);
    expect(anexos).toHaveLength(1);
    expect(anexos[0]).not.toHaveProperty("conteudo");
    const r = await obter(`/api/v1/demandas/anexo/${anexos[0].id}`, coord);
    expect(r.status).toBe(200);
    expect(Buffer.from(await r.arrayBuffer()).equals(conteudo)).toBe(true);
  });
});
