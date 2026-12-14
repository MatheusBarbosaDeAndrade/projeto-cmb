// Cliente da API usado pelas telas (nenhuma tela fala direto com o banco).
export class ErroApi extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export async function api(caminho, { metodo = "GET", corpo, ...resto } = {}) {
  const resp = await fetch(`/api/v1${caminho}`, {
    method: metodo,
    headers:
      corpo !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    credentials: "same-origin",
    ...resto,
  });
  const tipo = resp.headers.get("content-type") || "";
  const dados = tipo.includes("application/json")
    ? await resp.json()
    : await resp.text();
  if (!resp.ok) {
    if (
      resp.status === 401 &&
      typeof window !== "undefined" &&
      !caminho.startsWith("/auth")
    ) {
      // Fora do React (sem router); a recarga completa descarta a sessão expirada.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
    const padrao =
      resp.status === 413
        ? "Arquivo grande demais para enviar. Tente um arquivo menor."
        : `Erro ${resp.status}`;
    throw new ErroApi(resp.status, dados?.erro || padrao);
  }
  return dados;
}

export function arquivoParaBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(",")[1]);
    leitor.onerror = reject;
    leitor.readAsDataURL(arquivo);
  });
}

export const fmt = {
  num: (n) =>
    n === null || n === undefined ? "—" : Number(n).toLocaleString("pt-BR"),
  data: (d) =>
    d
      ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Belem" })
      : "—",
  diaMes: (d) =>
    d
      ? new Date(d).toLocaleDateString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          timeZone: "America/Belem",
        })
      : "—",
  mesAno: (d) =>
    d
      ? new Date(d).toLocaleDateString("pt-BR", {
          month: "2-digit",
          year: "numeric",
          timeZone: "America/Belem",
        })
      : "—",
  dataHora: (d) =>
    d
      ? new Date(d).toLocaleString("pt-BR", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "America/Belem",
        })
      : "—",
  cpf: (c) =>
    c && c.length === 11
      ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`
      : c || "",
  // RG só para exibição (guardado sem pontuação). Não há formato nacional:
  // 12.345.678-9 (8 ou mais dígitos), 1.234.567 (até 7) ou MG-12.345.678 (com UF).
  rg: (v) => {
    if (!v) return "";
    const m = /^([A-Z]{2})?(\d+)([\dX])$/.exec(String(v));
    if (!m) return String(v);
    const [, uf, corpo, ultimo] = m;
    const pontos = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    if (uf) return `${uf}-${pontos(corpo + ultimo)}`;
    if (corpo.length + 1 >= 8) return `${pontos(corpo)}-${ultimo}`;
    return pontos(corpo + ultimo);
  },
  // Data "AAAA-MM-DD" sem fuso (prazo)
  prazo: (s) =>
    s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}` : "—",
};

// Validação de CPF no navegador (o servidor valida de novo)
export function cpfValido(valor) {
  const cpf = String(valor ?? "").replace(/\D/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (base) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++)
      soma += Number(base[i]) * (base.length + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return (
    dv(cpf.slice(0, 9)) === Number(cpf[9]) &&
    dv(cpf.slice(0, 10)) === Number(cpf[10])
  );
}
