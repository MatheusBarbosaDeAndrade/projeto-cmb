import Link from "next/link";
import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect } from "react";
import { useSessao } from "./Sessao.js";
import { api } from "./cliente.js";

const ITENS = [
  {
    href: "/inicio",
    rotulo: "Início",
    pode: "verCadastros",
    celular: true,
    soCampo: true,
  },
  {
    href: "/cadastros",
    rotulo: "Cadastros",
    pode: "verCadastros",
    celular: true,
  },
  { href: "/demandas", rotulo: "Demandas", pode: "verDemandas", celular: true },
  { href: "/mapa", rotulo: "Mapa", pode: "verMapa", celular: true },
  { href: "/importacao", rotulo: "Importação", pode: "importar" },
  {
    href: "/usuarios",
    rotulo: "Equipes e usuários",
    pode: "gerenciarUsuarios",
  },
];

// Moldura das telas logadas: menu lateral (computador) e barra inferior (celular).
// Cada perfil só vê no menu o que pode acessar.
export default function Layout({ titulo, exige, children }) {
  const { sessao, carregando } = useSessao();
  const router = useRouter();

  useEffect(() => {
    if (!carregando && !sessao) router.replace("/login");
  }, [carregando, sessao, router]);

  if (carregando || !sessao) return <div className="vazio">Carregando…</div>;
  const pode = sessao.pode;
  const campo = ["guerreiro", "formiguinha"].includes(sessao.usuario.papel);
  const itens = ITENS.filter((i) => pode[i.pode] && (!i.soCampo || campo));

  async function sair() {
    await api("/auth/sair", { metodo: "POST" });
    window.location.href = "/login";
  }

  return (
    <>
      <Head>
        <title>
          {titulo ? `${titulo} · Base Territorial` : "Base Territorial"}
        </title>
      </Head>
      <div className="app">
        <aside className="sidebar">
          <div className="marca">Base Territorial</div>
          <nav>
            {itens.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                className={router.pathname === i.href ? "ativo" : ""}
              >
                {i.rotulo}
                {i.href === "/demandas" && sessao.alertas_nao_lidos > 0 && (
                  <span className="contador" title="Alertas de prazo">
                    {sessao.alertas_nao_lidos}
                  </span>
                )}
              </Link>
            ))}
          </nav>
          <div className="rodape">
            Perfil: <b>{sessao.usuario.papel_nome}</b>
            <br />
            {sessao.usuario.nome}
            {sessao.usuario.equipe_nome
              ? ` · ${sessao.usuario.equipe_nome}`
              : ""}
            <br />
            {sessao.ambiente}
            <br />
            <button onClick={sair}>Sair</button>
          </div>
        </aside>
        <main className="conteudo">
          {exige && !pode[exige] ? (
            <div className="card vazio">
              Seu perfil ({sessao.usuario.papel_nome}) não tem acesso a esta
              tela.
            </div>
          ) : (
            children
          )}
        </main>
        <nav className="barra-inferior">
          {itens
            .filter((i) => i.celular)
            .map((i) => (
              <Link
                key={i.href}
                href={i.href}
                className={router.pathname === i.href ? "ativo" : ""}
              >
                {i.rotulo}
              </Link>
            ))}
        </nav>
      </div>
    </>
  );
}
