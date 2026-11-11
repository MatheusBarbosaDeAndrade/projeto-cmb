import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCsv, decodificar, lerCsvEmPartes } from "lib/importacao/csv.js";

let pasta;
beforeAll(() => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), "csv-teste-"));
});
afterAll(() => fs.rmSync(pasta, { recursive: true, force: true }));

function gravar(nome, conteudo, codificacao = "utf8") {
  const f = path.join(pasta, nome);
  fs.writeFileSync(f, Buffer.from(conteudo, codificacao));
  return f;
}

async function lerTudo(arquivo, opcoes) {
  const out = [];
  for await (const r of lerCsvEmPartes(arquivo, opcoes)) out.push(r);
  return out;
}

// Casos difíceis para a leitura em blocos: aspas escapadas, separador e quebra
// de linha dentro de aspas, \r\n, acentos (multibyte em UTF-8) e BOM.
const CASOS = {
  simples: "nome,bairro\nMaria,Jurunas\nJosé,Guamá\n",
  "ponto e vírgula + aspas": `"NR_ZONA";"NM_LOCAL";"QT"\n1;"ESCOLA ""SÃO JOSÉ""";10\n2;"RUA A; Nº 5";20\n`,
  "quebra dentro de aspas": 'a,b\n"linha 1\nlinha 2",x\n"fim""",y\n',
  "crlf e linhas vazias": "a,b\r\n1,2\r\n\r\n3,4\r\n",
  "sem quebra no fim": "a;b\n1;2\n3;4",
  bom: "﻿nome,cpf\nAna,123\n",
};

describe("lerCsvEmPartes", () => {
  for (const [nome, texto] of Object.entries(CASOS)) {
    test(`igual ao parseCsv: ${nome}`, async () => {
      const f = gravar(`${nome}.csv`, texto);
      const esperado = parseCsv(decodificar(fs.readFileSync(f)));
      // blocos de 1 byte cortam no meio de tudo (inclusive de caracteres UTF-8)
      for (const tamanhoBloco of [1, 2, 3, 7, 1 << 20])
        expect(await lerTudo(f, { tamanhoBloco })).toEqual(esperado);
    });
  }

  test("latin-1 do TSE", async () => {
    const texto = `"CD_MUNICIPIO";"NM_MUNICIPIO"\n4278;"BELÉM"\n4308;"ANANINDEUA"\n`;
    const f = gravar("tse.csv", texto, "latin1");
    for (const tamanhoBloco of [1, 5, 1 << 20]) {
      const r = await lerTudo(f, {
        codificacao: "latin1",
        separador: ";",
        tamanhoBloco,
      });
      expect(r).toEqual([
        { CD_MUNICIPIO: "4278", NM_MUNICIPIO: "BELÉM" },
        { CD_MUNICIPIO: "4308", NM_MUNICIPIO: "ANANINDEUA" },
      ]);
    }
  });

  test("detecta latin-1 sozinho", async () => {
    const f = gravar("auto.csv", "nome;bairro\nJosé;Guamá\n", "latin1");
    expect(await lerTudo(f, { tamanhoBloco: 3 })).toEqual([
      { nome: "José", bairro: "Guamá" },
    ]);
  });
});
