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

  useEffect(() => {
    if (router.pathname === "/login") {
      setCarregando(false);
      return;
    }
    recarregar();
  }, [router.pathname, recarregar]);

  return (
    <Contexto.Provider value={{ sessao, carregando, recarregar }}>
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
