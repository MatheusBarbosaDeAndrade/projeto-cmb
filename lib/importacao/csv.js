import fs from "node:fs";

// Leitor/escritor de CSV sem dependências. Suporta aspas, separador configurável
// e arquivos em latin-1 (TSE) — convertidos para UTF-8 na entrada.

export function detectarCodificacao(buffer) {
  // UTF-8 válido? Se não decodificar limpo, assume latin-1.
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return "utf-8";
  } catch {
    return "latin1";
  }
}

export function decodificar(buffer, codificacao) {
  const cod = codificacao || detectarCodificacao(buffer);
  let texto = new TextDecoder(cod === "latin1" ? "latin1" : "utf-8").decode(
    buffer,
  );
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  return texto;
}

export function detectarSeparador(primeiraLinha) {
  const cont = (c) => primeiraLinha.split(c).length;
  return cont(";") > cont(",") ? ";" : ",";
}

export function parseCsv(texto, separador) {
  const sep =
    separador ||
    detectarSeparador(texto.slice(0, texto.indexOf("\n") >>> 0 || 2000));
  const linhas = [];
  let campo = "";
  let linha = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      linha.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      campo = "";
      if (linha.length > 1 || linha[0] !== "") linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  if (campo !== "" || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  const [cab, ...resto] = linhas;
  const cabecalho = (cab || []).map((h) => h.trim());
  return resto.map((l) =>
    Object.fromEntries(cabecalho.map((h, i) => [h, l[i] ?? ""])),
  );
}

export function lerCsv(caminho, { codificacao, separador } = {}) {
  const buffer = fs.readFileSync(caminho);
  return parseCsv(decodificar(buffer, codificacao), separador);
}

// Detecta a codificação só pelo começo do arquivo (para arquivos grandes).
function codificacaoDoInicio(caminho, bytes = 1 << 20) {
  const fd = fs.openSync(caminho, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    try {
      // stream: true tolera um caractere multibyte cortado no fim da amostra
      new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, n), {
        stream: true,
      });
      return "utf-8";
    } catch {
      return "latin1";
    }
  } finally {
    fs.closeSync(fd);
  }
}

// Mesmo resultado de lerCsv, mas lendo o arquivo em blocos e entregando um
// registro por vez: serve para os arquivos do TSE (600 MB+ por estado), que não
// cabem numa string só. Uso: for await (const r of lerCsvEmPartes(caminho)) …
export async function* lerCsvEmPartes(
  caminho,
  { codificacao, separador, tamanhoBloco = 1 << 20 } = {},
) {
  const cod = codificacao || codificacaoDoInicio(caminho);
  const decoder = new TextDecoder(cod === "latin1" ? "latin1" : "utf-8");
  let sep = separador;
  let inicio = ""; // acumula o começo até achar a 1ª quebra de linha (detecção do separador)
  let primeiroBloco = true;
  let cabecalho = null;
  let campo = "";
  let linha = [];
  let aspas = false;
  let pularLF = false; // "\r" no fim de um bloco e "\n" no começo do próximo
  let aspasNoFim = false; // '"' no fim de um bloco: só o próximo diz se é "" escapado
  let prontos = [];

  const fecharLinha = () => {
    linha.push(campo);
    campo = "";
    if (linha.length > 1 || linha[0] !== "") {
      if (!cabecalho) cabecalho = linha.map((h) => h.trim());
      else
        prontos.push(
          Object.fromEntries(cabecalho.map((h, i) => [h, linha[i] ?? ""])),
        );
    }
    linha = [];
  };

  const consumir = (texto) => {
    let i = 0;
    if (aspasNoFim && texto.length) {
      aspasNoFim = false;
      if (texto[0] === '"') {
        campo += '"';
        i = 1;
      } else aspas = false;
    }
    for (; i < texto.length; i++) {
      const c = texto[i];
      if (pularLF) {
        pularLF = false;
        if (c === "\n") continue;
      }
      if (aspas) {
        if (c === '"') {
          if (i + 1 === texto.length) aspasNoFim = true;
          else if (texto[i + 1] === '"') {
            campo += '"';
            i++;
          } else aspas = false;
        } else campo += c;
      } else if (c === '"') aspas = true;
      else if (c === sep) {
        linha.push(campo);
        campo = "";
      } else if (c === "\n") fecharLinha();
      else if (c === "\r") {
        fecharLinha();
        pularLF = true;
      } else campo += c;
    }
  };

  const processar = (texto) => {
    if (primeiroBloco) {
      if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
      primeiroBloco = false;
    }
    if (!sep) {
      inicio += texto;
      const fim = inicio.indexOf("\n");
      if (fim < 0 && inicio.length < 1 << 20) return;
      sep = detectarSeparador(inicio.slice(0, fim < 0 ? 2000 : fim));
      texto = inicio;
      inicio = "";
    }
    consumir(texto);
  };

  for await (const bloco of fs.createReadStream(caminho, {
    highWaterMark: tamanhoBloco,
  })) {
    processar(decoder.decode(bloco, { stream: true }));
    if (prontos.length) {
      yield* prontos;
      prontos = [];
    }
  }
  processar(decoder.decode());
  if (!sep && inicio) {
    sep = detectarSeparador(inicio.slice(0, 2000));
    consumir(inicio);
  }
  if (campo !== "" || linha.length) fecharLinha();
  yield* prontos;
}

function escapar(v, sep) {
  const s = v === null || v === undefined ? "" : String(v);
  return s.includes(sep) || s.includes('"') || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export function gerarCsv(
  registros,
  colunas,
  { separador = ",", aspasSempre = false } = {},
) {
  const cols = colunas || Object.keys(registros[0] || {});
  const fmt = (v) =>
    aspasSempre
      ? `"${String(v ?? "").replace(/"/g, '""')}"`
      : escapar(v, separador);
  const linhas = [cols.map(fmt).join(separador)];
  for (const r of registros)
    linhas.push(cols.map((c) => fmt(r[c])).join(separador));
  return linhas.join("\n") + "\n";
}
