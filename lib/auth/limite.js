// Limite de tentativas de login/2FA (em memória, por chave): 5 erros em 15 minutos
// bloqueiam a chave até a janela expirar. Suficiente para um único servidor;
// com várias instâncias, mover para o banco ou Redis.
const JANELA_MS = 15 * 60 * 1000;
const MAX = 5;
const falhas =
  globalThis.__falhasLogin || (globalThis.__falhasLogin = new Map());

export function bloqueado(chave) {
  const f = falhas.get(chave);
  if (!f) return false;
  if (Date.now() - f.inicio > JANELA_MS) {
    falhas.delete(chave);
    return false;
  }
  return f.n >= MAX;
}

export function registrarFalha(chave) {
  const f = falhas.get(chave);
  if (!f || Date.now() - f.inicio > JANELA_MS)
    falhas.set(chave, { n: 1, inicio: Date.now() });
  else f.n++;
}

export function limpar(chave) {
  falhas.delete(chave);
}
