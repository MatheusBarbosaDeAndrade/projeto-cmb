import {
  dataValida,
  intervaloDoMes,
  validarEvento,
  tipoVisualizavel,
  disposicao,
} from "lib/agenda.js";

describe("Agenda: datas", () => {
  test("aceita dia que existe e recusa o que não existe", () => {
    expect(dataValida("2026-12-28")).toBe(true);
    expect(dataValida("2028-02-29")).toBe(true);
    expect(dataValida("2026-02-29")).toBe(false);
    expect(dataValida("2026-13-01")).toBe(false);
    expect(dataValida("28/12/2026")).toBe(false);
    expect(dataValida("")).toBe(false);
  });

  test("intervalo do mês vai até o primeiro dia do mês seguinte", () => {
    expect(intervaloDoMes("2026-12")).toEqual({
      inicio: "2026-12-01",
      fim: "2027-01-01",
    });
    expect(intervaloDoMes("2026-02")).toEqual({
      inicio: "2026-02-01",
      fim: "2026-03-01",
    });
    expect(() => intervaloDoMes("2026-13")).toThrow("Mês inválido");
    expect(() => intervaloDoMes(undefined)).toThrow("Mês inválido");
  });
});

describe("Agenda: validação do evento", () => {
  test("normaliza os campos", () => {
    expect(
      validarEvento({
        data: "2026-12-28",
        titulo: "  Reunião  ",
        descricao: " ",
      }),
    ).toEqual({ data: "2026-12-28", titulo: "Reunião", descricao: null });
  });

  test("exige data e título", () => {
    expect(() => validarEvento({ titulo: "X" })).toThrow("Data inválida");
    expect(() => validarEvento({ data: "2026-12-28" })).toThrow(
      "Informe o título",
    );
    expect(() =>
      validarEvento({ data: "2026-12-28", titulo: "x".repeat(201) }),
    ).toThrow("Título com mais de");
  });
});

describe("Agenda: anexos", () => {
  test("só PDF, imagem e texto abrem na aba", () => {
    expect(tipoVisualizavel("ata.PDF")).toBe("application/pdf");
    expect(tipoVisualizavel("foto.jpeg")).toBe("image/jpeg");
    expect(tipoVisualizavel("pagina.html")).toBeNull();
    expect(tipoVisualizavel("desenho.svg")).toBeNull();
    expect(tipoVisualizavel("sem-extensao")).toBeNull();
  });

  test("nome acentuado no Content-Disposition", () => {
    const h = disposicao('Ofício "nº 3".pdf', true);
    expect(h).toMatch(
      /^inline; filename="Oficio n_ 3.pdf"; filename\*=UTF-8''/,
    );
    expect(h).toContain(encodeURIComponent('Ofício "nº 3".pdf'));
    expect(disposicao("a.docx", false)).toMatch(/^attachment;/);
  });
});
