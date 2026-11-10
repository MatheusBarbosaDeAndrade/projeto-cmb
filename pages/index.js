import { useEffect } from "react";
import { useRouter } from "next/router";
import { useSessao, inicioDoPapel } from "components/Sessao.js";

// Encaminha cada perfil para a sua tela inicial.
function Home() {
  const { sessao, carregando } = useSessao();
  const router = useRouter();
  useEffect(() => {
    if (carregando) return;
    router.replace(sessao ? inicioDoPapel(sessao.usuario.papel) : "/login");
  }, [sessao, carregando, router]);
  return <div className="vazio">Carregando…</div>;
}

export default Home;
