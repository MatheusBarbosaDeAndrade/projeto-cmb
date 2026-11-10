// Regras de cadastro — aplicadas igualmente a toda fonte (app, planilha, Base44,
// SendPulse, Kobo). Funções puras, sem acesso ao banco.

export function somenteDigitos(valor) {
  return String(valor ?? "").replace(/\D/g, "");
}

// CPF com validação dos dois dígitos verificadores.
export function cpfValido(valor) {
  const cpf = somenteDigitos(valor);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (base) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++)
      soma += Number(base[i]) * (base.length + 1 - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  return (
    dv(cpf.slice(0, 9)) === Number(cpf[9]) &&
    dv(cpf.slice(0, 10)) === Number(cpf[10])
  );
}

export function normalizarCpf(valor) {
  const cpf = somenteDigitos(valor).padStart(11, "0");
  if (!somenteDigitos(valor)) return null;
  return cpfValido(cpf) ? cpf : null;
}

export function formatarCpf(cpf) {
  if (!cpf) return "";
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

// Telefone normalizado para +55 DD 9XXXX-XXXX (celular) ou +55 DD XXXX-XXXX (fixo).
// Sem DDD, assume 91 (Belém). Celular antigo de 8 dígitos começando com 6-9 ganha o 9.
export function normalizarTelefone(valor, dddPadrao = "91") {
  let d = somenteDigitos(valor);
  if (!d) return null;
  if (d.startsWith("55") && (d.length === 12 || d.length === 13))
    d = d.slice(2);
  if (d.startsWith("0") && (d.length === 11 || d.length === 12)) d = d.slice(1);
  if (d.length === 8 || d.length === 9) d = dddPadrao + d;
  if (d.length === 10 && /[6-9]/.test(d[2]))
    d = d.slice(0, 2) + "9" + d.slice(2);
  if (d.length === 11 && d[2] !== "9") return null;
  if (d.length !== 10 && d.length !== 11) return null;
  const ddd = d.slice(0, 2);
  if (Number(ddd) < 11) return null;
  const num = d.slice(2);
  // Número local começa com 2–5 (fixo) ou 9 (celular); sequência repetida é lixo
  if (
    !/^[2-59]/.test(num) ||
    /^(\d)\1+$/.test(num.slice(num.length === 9 ? 1 : 0))
  )
    return null;
  const meio = num.length - 4;
  return `+55 ${ddd} ${num.slice(0, meio)}-${num.slice(meio)}`;
}

export function normalizarCep(valor) {
  const d = somenteDigitos(valor);
  return d.length === 8 ? d : null;
}

// Nomes: maiúsculas, sem espaços duplicados.
export function normalizarNome(valor) {
  const s = String(valor ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s.toLocaleUpperCase("pt-BR") : null;
}

export function normalizarEmail(valor) {
  const s = String(valor ?? "")
    .trim()
    .toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
}

// Aceita dd/mm/aaaa, aaaa-mm-dd, dd-mm-aaaa e timestamps ISO. Devolve aaaa-mm-dd.
export function normalizarData(valor) {
  const s = String(valor ?? "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  let a, mes, dia;
  if (m) [, a, mes, dia] = m;
  else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)))
    [, dia, mes, a] = m;
  else return null;
  const dt = new Date(Date.UTC(+a, +mes - 1, +dia));
  if (
    dt.getUTCFullYear() !== +a ||
    dt.getUTCMonth() !== +mes - 1 ||
    dt.getUTCDate() !== +dia
  )
    return null;
  if (+a < 1900 || dt > new Date()) return null;
  return `${a}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

// Texto para comparação: sem acento, minúsculo, sem pontuação, espaços simples.
export function normalizarTexto(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

// Similaridade 0..1 entre dois nomes (usada para "telefone + nome parecido").
export function similaridadeNome(a, b) {
  const x = normalizarTexto(a);
  const y = normalizarTexto(b);
  if (!x || !y) return 0;
  const tx = new Set(x.split(" "));
  const ty = new Set(y.split(" "));
  const inter = [...tx].filter((t) => ty.has(t)).length;
  const jaccard = inter / new Set([...tx, ...ty]).size;
  const lev = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  return Math.max(jaccard, lev);
}
