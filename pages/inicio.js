import { useEffect, useState } from "react";
import Link from "next/link";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api, fmt } from "components/cliente.js";

const STATUS_KOBO = {
  aprovado: ["aprovado", ""],
  em_espera: ["em espera", "laranja"],
  nao_aprovado: ["não aprovado", "cinza"],
};

// Tela 6 · Celular do Guerreiro (PWA): números da equipe, atalhos e últimos envios do Kobo.
export default function Inicio() {
  const { sessao } = useSessao() || {};
  const [d, setD] = useState(null);
  useEffect(() => {
    if (sessao) api("/inicio").then(setD);
  }, [sessao]);
  const u = sessao?.usuario;
  const pode = sessao?.pode || {};
  const primeiroNome = u?.nome.replace(/^Formiguinha /, "").split(" ")[0];

  return (
    <Layout titulo="Início" exige="verCadastros">
      <div className="celular inicio">
        <div className="celular-topo">
          <div className="sub">
            {u?.papel_nome}
            {u?.equipe_nome ? ` · ${u.equipe_nome}` : ""}
          </div>
          <h1 style={{ margin: "4px 0" }}>Olá, {primeiroNome}</h1>
          <div className="sub">
            {u?.papel === "formiguinha"
              ? "Você vê só o que cadastrou"
              : u?.papel === "guerreiro"
                ? "Você vê só a sua equipe"
                : "Visão geral"}
          </div>
        </div>

        <div
          className="grade inicio-numeros"
          style={{ gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}
        >
          <div className="card stat">
            <div className="rotulo">
              {u?.papel === "formiguinha"
                ? "Meus cadastros"
                : "Cadastros da equipe"}
            </div>
            <div className="numero">{fmt.num(d?.cadastros_equipe)}</div>
          </div>
          <div className="card stat">
            <div className="rotulo">Visitas esta semana</div>
            <div className="numero">{fmt.num(d?.visitas_semana)}</div>
          </div>
          {pode.verDemandas && (
            <div className="card stat">
              <div className="rotulo">Demandas abertas</div>
              <div className="numero">{fmt.num(d?.demandas_abertas)}</div>
            </div>
          )}
          <div className="card stat">
            <div className="rotulo">Formiguinhas ativas</div>
            <div className="numero">{fmt.num(d?.formiguinhas_ativas)}</div>
          </div>
        </div>

        <div
          className="grade inicio-acoes"
          style={{ gap: 12, marginBottom: 16 }}
        >
          <Link className="btn primario grande" href="/cadastros?novo=1">
            + Novo cadastro
          </Link>
          {pode.abrirDemanda && (
            <Link
              className="btn grande"
              href="/demandas?nova=1"
              style={{ fontWeight: 600 }}
            >
              Abrir demanda
            </Link>
          )}
        </div>

        <div className="card inicio-envios">
          <h2>Últimos envios do Kobo</h2>
          {!d && <Carregando texto="Carregando envios…" />}
          {d?.ultimos_envios.map((e) => (
            <div
              key={e.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "7px 0",
                gap: 8,
              }}
            >
              <span>
                {e.coletor} · {e.endereco || "sem endereço"}
                <div className="fraco">{fmt.dataHora(e.enviado_em)}</div>
              </span>
              <span
                className={`etiqueta ${STATUS_KOBO[e.status_validacao]?.[1] || ""}`}
              >
                {STATUS_KOBO[e.status_validacao]?.[0]}
              </span>
            </div>
          ))}
          {d && !d.ultimos_envios.length && (
            <div className="fraco">Nenhum envio ainda.</div>
          )}
          <p className="fraco" style={{ marginBottom: 0 }}>
            A coleta de rua é feita no KoboCollect (Android) ou Enketo (iPhone),
            mesmo sem internet. Os envios chegam aqui automaticamente.
          </p>
        </div>
      </div>
    </Layout>
  );
}
