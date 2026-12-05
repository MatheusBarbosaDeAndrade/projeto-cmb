import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { useRouter } from "next/router";
import { api } from "./cliente.js";

const Contexto = createContext(null);

export function ProvedorSessao({ children }) {
  const [sessao, setSessao] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const router = useRouter();

  const recarregar = useCallback(async () => {
    try {
      setSessao(await api("/me"));
    } catch {
      setSessao(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  // Na tela de login a sessão não é consultada, então não há o que esperar.
  const naLogin = router.pathname === "/login";

  // Reconsulta a sessão a cada troca de página (exceto no login).
  useEffect(() => {
    if (router.pathname === "/login") return;
    api("/me")
      .then(setSessao, () => setSessao(null))
      .finally(() => setCarregando(false));
  }, [router.pathname]);

  return (
    <Contexto.Provider
      value={{ sessao, carregando: carregando && !naLogin, recarregar }}
    >
      {children}
    </Contexto.Provider>
  );
}

export function useSessao() {
  return useContext(Contexto);
}

// Página inicial de cada papel
export function inicioDoPapel(papel) {
  if (papel === "guerreiro" || papel === "formiguinha") return "/inicio";
  if (papel === "assessor") return "/demandas";
  return "/cadastros";
}
