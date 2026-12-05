// Arquivo de teste do CI: erro proposital no ESLint (não mesclar).
import { useState } from "react";

export function useTesteCi(ativo) {
  if (ativo) {
    const [valor] = useState(0);
    return valor;
  }
  return null;
}
