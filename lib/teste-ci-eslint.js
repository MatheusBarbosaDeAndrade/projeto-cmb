// Arquivo de teste do CI: erro do ESLint corrigido (não mesclar).
import { useState } from "react";

export function useTesteCi(ativo) {
  const [valor] = useState(0);
  return ativo ? valor : null;
}
