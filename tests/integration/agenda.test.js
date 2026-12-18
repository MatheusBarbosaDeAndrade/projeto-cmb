// Agenda do gabinete: eventos no calendário com documentos anexados.
// Coordenação cria/edita/exclui; assessor e guerreiro só consultam;
// formiguinha não acessa. Os eventos de teste são apagados no final.
// Requer o app rodando (npm run dev) e o seed (npm run seed).
import database from "infra/database.js";
import { entrar, obter, enviar, encerrar } from "tests/orquestrador.js";

const TITULO = "[teste] evento da agenda";
let coord, assessor, guerreiro, formiguinha;

const base64 = (texto) => Buffer.from(texto).toString("base64");

async function criarEvento(extra = {}) {
  const r = await enviar("/api/v1/agenda", coord, {
    data: "2026-12-28",
    titulo: TITULO,
    descricao: "Reunião com moradores",
    ...extra,
  });
  return { status: r.status, corpo: await r.json() };
}

beforeAll(async () => {
  [coord, assessor, guerreiro, formiguinha] = await Promise.all([
    entrar("coordenacao@exemplo.org"),
    entrar("ana@exemplo.org"),
    entrar("joao@exemplo.org"),
    entrar("f07@exemplo.org"),
  ]);
});

// Apaga pela API, que também remove os arquivos do disco.
afterAll(async () => {
  const { rows } = await database.query(
    "SELECT id FROM evento WHERE titulo LIKE '[teste]%'",
  );
  for (const { id } of rows)
    await enviar(`/api/v1/agenda/${id}`, coord, undefined, "DELETE");
  await database.query(
    "DELETE FROM auditoria WHERE tabela = 'evento' AND registro_id = ANY($1::int[])",
    [rows.map((r) => r.id)],
  );
  await encerrar();
});

describe("Coordenação monta a agenda", () => {
  test("cria evento, anexa documento e ele aparece no mês e no dia", async () => {
    const { status, corpo } = await criarEvento();
    expect(status).toBe(200);
    const id = corpo.evento.id;
    expect(corpo.evento).toMatchObject({
      data: "2026-12-28",
      titulo: TITULO,
      anexos: [],
    });

    const r = await enviar(`/api/v1/agenda/${id}/anexos`, coord, {
      nome: "Ata da reunião.pdf",
      conteudo_base64: base64("%PDF-1.4 conteudo de teste"),
    });
    expect(r.status).toBe(200);
    const { evento } = await r.json();
    expect(evento.anexos).toHaveLength(1);
    expect(evento.anexos[0]).toMatchObject({
      nome: "Ata da reunião.pdf",
      visualizavel: true,
    });

    const mes = await (
      await obter("/api/v1/agenda?mes=2026-12", assessor)
    ).json();
    const noMes = mes.eventos.find((e) => e.id === id);
    expect(noMes).toMatchObject({ data: "2026-12-28", total_anexos: 1 });
    // Evento de outro mês não aparece
    const nov = await (await obter("/api/v1/agenda?mes=2026-11", coord)).json();
    expect(nov.eventos.some((e) => e.id === id)).toBe(false);

    // Guerreiro abre o documento na aba; ?baixar=1 força o download
    const doc = await obter(
      `/api/v1/agenda/anexo/${evento.anexos[0].id}`,
      guerreiro,
    );
    expect(doc.status).toBe(200);
    expect(doc.headers.get("content-type")).toBe("application/pdf");
    expect(doc.headers.get("content-disposition")).toMatch(/^inline;/);
    expect(await doc.text()).toBe("%PDF-1.4 conteudo de teste");
    const baixar = await obter(
      `/api/v1/agenda/anexo/${evento.anexos[0].id}?baixar=1`,
      guerreiro,
    );
    expect(baixar.headers.get("content-disposition")).toMatch(/^attachment;/);
  });

  test("HTML anexado sempre desce como download", async () => {
    const { corpo } = await criarEvento();
    const r = await enviar(`/api/v1/agenda/${corpo.evento.id}/anexos`, coord, {
      nome: "pagina.html",
      conteudo_base64: base64("<script>alert(1)</script>"),
    });
    const { evento } = await r.json();
    const doc = await obter(
      `/api/v1/agenda/anexo/${evento.anexos[0].id}`,
      coord,
    );
    expect(doc.headers.get("content-type")).toBe("application/octet-stream");
    expect(doc.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(doc.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("edita, remove anexo e exclui o evento", async () => {
    const { corpo } = await criarEvento();
    const id = corpo.evento.id;
    const put = await enviar(
      `/api/v1/agenda/${id}`,
      coord,
      { data: "2026-12-29", titulo: `${TITULO} editado`, descricao: "" },
      "PUT",
    );
    expect(put.status).toBe(200);
    expect((await put.json()).evento).toMatchObject({
      data: "2026-12-29",
      descricao: null,
    });

    const an = await enviar(`/api/v1/agenda/${id}/anexos`, coord, {
      nome: "foto.png",
      conteudo_base64: base64("png"),
    });
    const anexoId = (await an.json()).evento.anexos[0].id;
    const rem = await enviar(
      `/api/v1/agenda/anexo/${anexoId}`,
      coord,
      undefined,
      "DELETE",
    );
    expect(rem.status).toBe(200);
    expect((await obter(`/api/v1/agenda/anexo/${anexoId}`, coord)).status).toBe(
      404,
    );

    const del = await enviar(
      `/api/v1/agenda/${id}`,
      coord,
      undefined,
      "DELETE",
    );
    expect(del.status).toBe(200);
    expect((await obter(`/api/v1/agenda/${id}`, coord)).status).toBe(404);
  });
});

describe("Validação", () => {
  test.each([
    [{ titulo: "" }, "Informe o título"],
    [{ data: "2026-02-30" }, "Data inválida"],
  ])("evento inválido (%j) não é gravado", async (extra, mensagem) => {
    const antes = await database.query("SELECT count(*)::int AS n FROM evento");
    const { status, corpo } = await criarEvento(extra);
    expect(status).toBe(400);
    expect(corpo.erro).toContain(mensagem);
    const depois = await database.query(
      "SELECT count(*)::int AS n FROM evento",
    );
    expect(depois.rows[0].n).toBe(antes.rows[0].n);
  });

  test("mês inválido e anexo vazio dão 400", async () => {
    expect((await obter("/api/v1/agenda?mes=2026-13", coord)).status).toBe(400);
    const { corpo } = await criarEvento();
    const r = await enviar(`/api/v1/agenda/${corpo.evento.id}/anexos`, coord, {
      nome: "vazio.pdf",
      conteudo_base64: "",
    });
    expect(r.status).toBe(400);
  });

  test("evento que não existe dá 404", async () => {
    expect((await obter("/api/v1/agenda/999999999", coord)).status).toBe(404);
  });
});

describe("Permissões", () => {
  test("assessor e guerreiro veem mas não criam nem editam", async () => {
    const { corpo } = await criarEvento();
    const id = corpo.evento.id;
    for (const quem of [assessor, guerreiro]) {
      expect((await obter("/api/v1/agenda?mes=2026-12", quem)).status).toBe(
        200,
      );
      expect((await obter(`/api/v1/agenda/${id}`, quem)).status).toBe(200);
      const post = await enviar("/api/v1/agenda", quem, {
        data: "2026-12-28",
        titulo: TITULO,
      });
      expect(post.status).toBe(403);
      expect(
        (await enviar(`/api/v1/agenda/${id}`, quem, { titulo: "x" }, "PUT"))
          .status,
      ).toBe(403);
      expect(
        (await enviar(`/api/v1/agenda/${id}`, quem, undefined, "DELETE"))
          .status,
      ).toBe(403);
      expect(
        (
          await enviar(`/api/v1/agenda/${id}/anexos`, quem, {
            nome: "a.pdf",
            conteudo_base64: base64("x"),
          })
        ).status,
      ).toBe(403);
    }
  });

  test("formiguinha e quem não está logado não acessam", async () => {
    expect(
      (await obter("/api/v1/agenda?mes=2026-12", formiguinha)).status,
    ).toBe(403);
    expect((await obter("/api/v1/agenda?mes=2026-12", "")).status).toBe(401);
  });
});
