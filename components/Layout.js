import Link from "next/link";
import Head from "next/head";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useSessao } from "./Sessao.js";
import { api } from "./cliente.js";
import Icone from "./Icone.js";

// grupo: "trabalho" (dia a dia) ou "gestao" (administração). O grupo some do
// menu quando o perfil não tem acesso a nenhum item dele.
const ITENS = [
  {
    href: "/inicio",
    rotulo: "Início",
    icone: "inicio",
    grupo: "trabalho",
    pode: "verCadastros",
    celular: true,
    soCampo: true,
  },
  {
    href: "/cadastros",
    rotulo: "Cadastros",
    icone: "cadastros",
    grupo: "trabalho",
    pode: "verCadastros",
    celular: true,
  },
  {
    href: "/demandas",
    rotulo: "Demandas",
    icone: "demandas",
    grupo: "trabalho",
    pode: "verDemandas",
    celular: true,
  },
  {
    href: "/mapa",
    rotulo: "Mapa",
    icone: "mapa",
    grupo: "trabalho",
    pode: "verMapa",
    celular: true,
  },
  {
    href: "/agenda",
    rotulo: "Agenda",
    icone: "agenda",
    grupo: "trabalho",
    pode: "verAgenda",
  },
  {
    href: "/importacao",
    rotulo: "Importação",
    icone: "importacao",
    grupo: "gestao",
    pode: "importar",
  },
  {
    href: "/usuarios",
    rotulo: "Equipes e usuários",
    icone: "equipes",
    grupo: "gestao",
    pode: "gerenciarUsuarios",
  },
];
const GRUPOS = [
  ["trabalho", "Trabalho"],
  ["gestao", "Gestão"],
];

function iniciais(nome = "") {
  const limpo = nome.trim().replace(/^Formiguinha\s+/i, "");
  // Código de campo (ex.: "F-07"): letra e número, sem o traço
  if (/^[A-Za-z]-?\d+$/.test(limpo))
    return limpo.replace("-", "").toUpperCase();
  const partes = limpo.split(/\s+/).filter(Boolean);
  const letras = [partes[0], partes.length > 1 ? partes.at(-1) : null]
    .filter(Boolean)
    .map((p) => p[0]);
  return letras.join("").toUpperCase() || "?";
}

// Moldura das telas logadas: menu lateral (computador) e barra inferior (celular).
// Cada perfil só vê no menu o que pode acessar.
export default function Layout({ titulo, exige, children }) {
  const { sessao, carregando } = useSessao();
  const router = useRouter();
  // Painel "Mais" do celular. Guarda em qual endereço foi aberto: ao trocar
  // de tela ele deixa de valer e o painel fecha sozinho.
  const [maisAbertoEm, setMaisAbertoEm] = useState(null);
  const maisAberto = maisAbertoEm === router.asPath;
  const fecharMais = () => setMaisAbertoEm(null);
  useEffect(() => {
    if (!maisAberto) return;
    const esc = (e) => e.key === "Escape" && setMaisAbertoEm(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [maisAberto]);

  useEffect(() => {
    if (!carregando && !sessao) router.replace("/login");
  }, [carregando, sessao, router]);

  if (carregando || !sessao) return <div className="vazio">Carregando…</div>;
  const pode = sessao.pode;
  const campo = ["guerreiro", "formiguinha"].includes(sessao.usuario.papel);
  const itens = ITENS.filter((i) => pode[i.pode] && (!i.soCampo || campo));

  async function sair() {
    await api("/auth/sair", { metodo: "POST" });
    // Recarga completa de propósito: descarta todo o estado da sessão encerrada.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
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
          <div className="sidebar-marca">
            {/* SVG estático: não há o que otimizar com next/image */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icone.svg" alt="" width={34} height={34} />
            <span>Base Territorial</span>
          </div>
          <nav aria-label="Menu principal">
            {GRUPOS.map(([grupo, nome]) => {
              const doGrupo = itens.filter((i) => i.grupo === grupo);
              if (!doGrupo.length) return null;
              return (
                <div className="menu-grupo" key={grupo}>
                  <div className="menu-grupo-nome">{nome}</div>
                  {doGrupo.map((i) => {
                    const ativo = router.pathname === i.href;
                    return (
                      <Link
                        key={i.href}
                        href={i.href}
                        className={ativo ? "ativo" : ""}
                        aria-current={ativo ? "page" : undefined}
                      >
                        <Icone nome={i.icone} />
                        <span className="menu-rotulo">{i.rotulo}</span>
                        {i.href === "/demandas" &&
                          sessao.alertas_nao_lidos > 0 && (
                            <span
                              className="contador"
                              title="Alertas de prazo não lidos"
                              aria-label={`${sessao.alertas_nao_lidos} alertas de prazo não lidos`}
                            >
                              {sessao.alertas_nao_lidos > 99
                                ? "99+"
                                : sessao.alertas_nao_lidos}
                            </span>
                          )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <div className="sidebar-usuario">
            <div className="usuario-linha">
              <span className="avatar" aria-hidden="true">
                {iniciais(sessao.usuario.nome)}
              </span>
              <div className="usuario-dados">
                <b title={sessao.usuario.nome}>{sessao.usuario.nome}</b>
                <span>
                  {sessao.usuario.papel_nome}
                  {sessao.usuario.equipe_nome
                    ? `, ${sessao.usuario.equipe_nome}`
                    : ""}
                </span>
              </div>
            </div>
            <div className="usuario-acoes">
              {sessao.ambiente && sessao.ambiente !== "Produção" && (
                <span className="selo-ambiente escuro">{sessao.ambiente}</span>
              )}
              <button className="botao-sair" onClick={sair}>
                <Icone nome="sair" tamanho={18} />
                Sair
              </button>
            </div>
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
        <nav className="barra-inferior" aria-label="Menu">
          {itens
            .filter((i) => i.celular)
            .map((i) => {
              const ativo = router.pathname === i.href;
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  className={ativo ? "ativo" : ""}
                  aria-current={ativo ? "page" : undefined}
                >
                  <Icone nome={i.icone} tamanho={22} />
                  {i.rotulo}
                </Link>
              );
            })}
          <button
            type="button"
            className={
              maisAberto ||
              itens.some((i) => !i.celular && router.pathname === i.href)
                ? "ativo"
                : ""
            }
            aria-expanded={maisAberto}
            aria-controls="painel-mais"
            onClick={() => setMaisAbertoEm(maisAberto ? null : router.asPath)}
          >
            <Icone nome="mais" tamanho={22} />
            Mais
          </button>
        </nav>
        {maisAberto && (
          <div
            className="mais-fundo"
            onClick={(e) => e.target === e.currentTarget && fecharMais()}
          >
            <div
              className="mais-painel"
              id="painel-mais"
              role="dialog"
              aria-modal="true"
              aria-label="Mais opções"
            >
              <div className="usuario-linha">
                <span className="avatar" aria-hidden="true">
                  {iniciais(sessao.usuario.nome)}
                </span>
                <div className="usuario-dados">
                  <b>{sessao.usuario.nome}</b>
                  <span>
                    {sessao.usuario.papel_nome}
                    {sessao.usuario.equipe_nome
                      ? `, ${sessao.usuario.equipe_nome}`
                      : ""}
                  </span>
                </div>
                {sessao.ambiente && sessao.ambiente !== "Produção" && (
                  <span className="selo-ambiente">{sessao.ambiente}</span>
                )}
              </div>
              {itens.some((i) => !i.celular) && (
                <nav className="mais-itens" aria-label="Outras telas">
                  {itens
                    .filter((i) => !i.celular)
                    .map((i) => (
                      <Link
                        key={i.href}
                        href={i.href}
                        className={router.pathname === i.href ? "ativo" : ""}
                        aria-current={
                          router.pathname === i.href ? "page" : undefined
                        }
                      >
                        <Icone nome={i.icone} />
                        {i.rotulo}
                      </Link>
                    ))}
                </nav>
              )}
              <button type="button" className="mais-sair" onClick={sair}>
                <Icone nome="sair" />
                Sair
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
