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
