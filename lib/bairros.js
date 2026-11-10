import { normalizarTexto, levenshtein } from "./validacao.js";

// Tabela única de bairros: todo texto de bairro passa por aqui antes de gravar.
// Reconhece o nome oficial e os nomes alternativos (sem acento/caixa/pontuação).
// O que não for reconhecido vai para a fila de correção, com uma sugestão.

const PREFIXOS = /^(bairro|bairo|br|b)( (do|da|de|dos|das))? /;

function chave(texto) {
  return normalizarTexto(texto).replace(PREFIXOS, "").trim();
}

export function criarReconhecedor(bairros) {
  const indice = new Map();
  for (const b of bairros) {
    indice.set(chave(b.nome_oficial), b);
    for (const alt of b.nomes_alternativos || []) indice.set(chave(alt), b);
  }
  const chaves = [...indice.keys()];

  function reconhecer(texto) {
    const k = chave(texto);
    if (!k) return { bairro: null, sugestao: null, chave: k };
    const exato = indice.get(k);
    if (exato) return { bairro: exato, sugestao: null, chave: k };
    // Sugestão: menor distância de edição, aceita se for pequena em relação ao tamanho.
    let melhor = null;
    let dist = Infinity;
    for (const c of chaves) {
      const d = levenshtein(k, c);
      if (d < dist) {
        dist = d;
        melhor = c;
      }
    }
    const limite = Math.max(1, Math.floor(k.length * 0.25));
    return {
      bairro: null,
      sugestao: dist <= limite ? indice.get(melhor) : null,
      chave: k,
    };
  }

  return { reconhecer };
}

export async function carregarReconhecedor(db) {
  const { rows } = await db.query(
    "SELECT id, nome_oficial, nomes_alternativos FROM bairro",
  );
  return criarReconhecedor(rows);
}

export { chave as chaveBairro };
