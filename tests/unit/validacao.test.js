import {
  cpfValido,
  normalizarTelefone,
  normalizarData,
  normalizarNome,
  similaridadeNome,
} from "lib/validacao.js";
import { criarReconhecedor } from "lib/bairros.js";
import { conferirTotp, codigoTotp, gerarSegredo } from "lib/auth/totp.js";
import { hashSenha, conferirSenha } from "lib/auth/senha.js";
import { deduplicar } from "lib/importacao/migracao.js";
import { indicePrioridade } from "lib/mapa.js";

describe("CPF", () => {
  test("aceita dígito verificador correto", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
  });
  test("recusa dígito errado e sequência repetida", () => {
    expect(cpfValido("529.982.247-24")).toBe(false);
    expect(cpfValido("111.111.111-11")).toBe(false);
  });
});

describe("telefone normalizado para +55 91 9XXXX-XXXX", () => {
  test.each([
    ["(91) 98888-1234", "+55 91 98888-1234"],
    ["91988881234", "+55 91 98888-1234"],
    ["+55 91 988881234", "+55 91 98888-1234"],
    ["98888-1234", "+55 91 98888-1234"],
    ["(91)88881234", "+55 91 98888-1234"],
    ["091 988881234", "+55 91 98888-1234"],
    ["5591988881234", "+55 91 98888-1234"],
    ["91 3222-1234", "+55 91 3222-1234"],
  ])("%s -> %s", (entrada, saida) => {
    expect(normalizarTelefone(entrada)).toBe(saida);
  });
  test("lixo vira nulo", () => {
    expect(normalizarTelefone("0000-0000")).toBeNull();
    expect(normalizarTelefone("123")).toBeNull();
  });
});

test("datas e nomes", () => {
  expect(normalizarData("12/04/1979")).toBe("1979-04-12");
  expect(normalizarData("31/02/1990")).toBeNull();
  expect(normalizarNome("  maria   da silva ")).toBe("MARIA DA SILVA");
  expect(
    similaridadeNome("MARIA DA SILVA", "Maria Silva"),
  ).toBeGreaterThanOrEqual(0.75);
});

describe("tabela única de bairros", () => {
  const r = criarReconhecedor([
    { id: 1, nome_oficial: "Jurunas", nomes_alternativos: [] },
    { id: 2, nome_oficial: "Terra Firme", nomes_alternativos: ["Montese"] },
  ]);
  test("variações reconhecidas", () => {
    for (const t of ["Jurunas", "JURUNAS", "Bairro do Jurunas", " jurunas "])
      expect(r.reconhecer(t).bairro?.id).toBe(1);
    expect(r.reconhecer("montese").bairro?.id).toBe(2);
  });
  test("erro de digitação vira sugestão (fila de correção), não texto livre", () => {
    const x = r.reconhecer("TERRA FIRMI");
    expect(x.bairro).toBeNull();
    expect(x.sugestao.id).toBe(2);
    expect(r.reconhecer("perto da feira").sugestao).toBeNull();
  });
});

test("segundo fator (TOTP) e senha", () => {
  const s = gerarSegredo();
  expect(conferirTotp(s, codigoTotp(s))).toBe(true);
  expect(conferirTotp(s, "000000") && codigoTotp(s) !== "000000").toBe(false);
  const h = hashSenha("homolog2026");
  expect(conferirSenha("homolog2026", h)).toBe(true);
  expect(conferirSenha("outra", h)).toBe(false);
});

test("deduplicação: CPF e telefone + nome parecido; guarda todas as origens", () => {
  const base = (d, origem, data) => ({
    dados: { bairro_id: 1, ...d },
    origem,
    data: new Date(data),
    lote: "l",
    id_externo: data,
  });
  const { grupos, duplicados } = deduplicar([
    base({ nome: "MARIA SILVA", cpf: "52998224725" }, "Moving", "2026-03-01"),
    base(
      { nome: "MARIA S", cpf: "52998224725", telefone: "+55 91 98888-1234" },
      "Kobo",
      "2026-10-01",
    ),
    base(
      { nome: "JOSE TESTE", telefone: "+55 91 97777-0000" },
      "Gabinete",
      "2025-01-01",
    ),
    base(
      { nome: "José Teste", telefone: "+55 91 97777-0000", endereco: "Rua A" },
      "Campanha 2026",
      "2026-01-01",
    ),
    base(
      { nome: "OUTRA PESSOA", telefone: "+55 91 97777-0000" },
      "Gabinete",
      "2026-02-01",
    ),
  ]);
  expect(duplicados).toBe(2);
  expect(grupos).toHaveLength(3);
  const maria = grupos.find((g) => g.dados.cpf === "52998224725");
  expect(maria.registros.map((r) => r.origem)).toEqual(["Moving", "Kobo"]);
  expect(maria.dados.telefone).toBe("+55 91 98888-1234"); // mantém o mais completo
});

test("índice de prioridade", () => {
  expect(indicePrioridade(500, 0.2)).toBe(400);
  expect(indicePrioridade(-100, 0)).toBe(0);
});
