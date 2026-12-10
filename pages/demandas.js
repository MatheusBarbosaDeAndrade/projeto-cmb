import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useRouter } from "next/router";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api, fmt, arquivoParaBase64 } from "components/cliente.js";

const PASSOS = [
  ["recebida", "Recebida"],
  ["em_analise", "Em análise"],
  ["encaminhada", "Encaminhada"],
  ["em_andamento", "Em andamento"],
  ["encerrada", "Encerrada"],
];
const ORDEM = [
  "recebida",
  "em_analise",
  "encaminhada",
  "em_andamento",
  "resolvida",
  "nao_atendida",
];
const ENCERRADOS = ["resolvida", "nao_atendida"];
const daquiA = (dias) =>
  new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

function prazoRotulo(d) {
  if (ENCERRADOS.includes(d.status))
    return { texto: "encerrada", classe: "fraco" };
  if (d.dias_para_prazo < 0)
    return {
      texto: `atrasada ${-d.dias_para_prazo} dia${d.dias_para_prazo === -1 ? "" : "s"}`,
      classe: "perigo",
    };
  if (d.dias_para_prazo === 0) return { texto: "vence hoje", classe: "perigo" };
  return { texto: `prazo ${fmt.prazo(d.prazo)}`, classe: "fraco" };
}

// Tela 4 · Demandas do gabinete: registrar, encaminhar e acompanhar até o retorno ao cidadão.
export default function Demandas() {
  const { sessao, recarregar } = useSessao() || {};
  const router = useRouter();
  const pode = sessao?.pode || {};
  const [listas, setListas] = useState(null);
  const [dados, setDados] = useState(null);
  const [filtro, setFiltro] = useState({
    status: "",
    categoria_id: "",
    servico_id: "",
    q: "",
  });
  const [sel, setSel] = useState(null);
  const [form, setForm] = useState({
    status: "",
    anotacao: "",
    orgao_id: "",
    instrumento: "",
    arquivo: null,
  });
  const [msg, setMsg] = useState(null);
  const [nova, setNova] = useState(null);
  const [reab, setReab] = useState({ motivo: "", prazo: "" });
  // Celular: onde a página estava antes de abrir uma demanda, e um aviso para
  // levar a tela até a ficha assim que ela aparecer
  const rolagemLista = useRef(0);
  const rolarParaFicha = useRef(false);
  const voltarRolagem = useRef(false);

  useEffect(() => {
    if (sessao) api("/listas").then(setListas);
  }, [sessao]);

  const carregar = useCallback(
    async () => setDados(await buscarDemandas(filtro)),
    [filtro],
  );

  useEffect(() => {
    if (!sessao) return;
    let atual = true; // vira false quando o filtro muda de novo
    buscarDemandas(filtro)
      .then((d) => atual && setDados(d))
      .catch(() => {});
    return () => {
      atual = false;
    };
  }, [sessao, filtro]);

  const mostrar = useCallback((r) => {
    setMsg(null);
    setSel(r);
    const prox = ORDEM[Math.min(ORDEM.indexOf(r.demanda.status) + 1, 4)];
    setForm({
      status: ENCERRADOS.includes(r.demanda.status) ? r.demanda.status : prox,
      anotacao: "",
      orgao_id: r.demanda.orgao_id || "",
      instrumento: r.demanda.instrumento || "",
      arquivo: null,
    });
    setReab({ motivo: "", prazo: daquiA(15) });
  }, []);

  const abrir = useCallback(
    async (id) => mostrar(await api(`/demandas/${id}`)),
    [mostrar],
  );

  // Clique na lista. No celular, guarda onde a lista estava e avisa para rolar
  // até a ficha (salvar um andamento também reabre a ficha, mas não deve rolar).
  function abrirDaLista(id) {
    if (telaEstreita()) {
      rolagemLista.current = window.scrollY;
      rolarParaFicha.current = true;
    }
    return abrir(id);
  }

  // Celular: com a ficha na tela, rola até ela (a lista some pelo CSS)
  useEffect(() => {
    if (!sel || !rolarParaFicha.current) return;
    rolarParaFicha.current = false;
    document
      .getElementById("ficha-demanda")
      ?.scrollIntoView({ block: "start" });
  }, [sel]);

  // Celular: fecha a ficha e volta para a lista onde ela estava
  function voltarParaLista() {
    voltarRolagem.current = true;
    setSel(null);
    setMsg(null);
  }
  // Depois que a lista reaparece (antes de pintar a tela), volta ao ponto dela
  useLayoutEffect(() => {
    if (sel || !voltarRolagem.current) return;
    voltarRolagem.current = false;
    window.scrollTo(0, rolagemLista.current);
  }, [sel]);

  useEffect(() => {
    if (!sessao) return;
    if (router.query.id)
      api(`/demandas/${router.query.id}`)
        .then(mostrar)
        .catch((e) => setMsg({ erro: e.message }));
  }, [sessao, router.query.id, mostrar]);

  // ?nova=1 (e ?pessoa=) na URL abre o formulário de nova demanda, uma vez por
  // mudança na URL. Ajuste de estado durante a renderização, como recomenda
  // https://react.dev/learn/you-might-not-need-an-effect
  const pedidoNova =
    sessao && router.query.nova
      ? `${router.query.nova}|${router.query.pessoa || ""}`
      : null;
  const [pedidoNovaAtendido, setPedidoNovaAtendido] = useState(null);
  if (pedidoNova !== pedidoNovaAtendido) {
    setPedidoNovaAtendido(pedidoNova);
    if (pedidoNova) setNova({ pessoa_id: router.query.pessoa || "" });
  }

  // Computador: abre a primeira demanda para a ficha não ficar vazia.
  // No celular não: a lista vem primeiro, e "Voltar" precisa deixar a ficha fechada.
  useEffect(() => {
    if (!sel && dados?.demandas?.length && !router.query.id && !telaEstreita())
      api(`/demandas/${dados.demandas[0].id}`)
        .then(mostrar)
        .catch(() => {});
  }, [dados, sel, mostrar, router.query.id]);

  async function registrar(e) {
    e.preventDefault();
    setMsg(null);
    try {
      const anexos = form.arquivo
        ? [
            {
              nome: form.arquivo.name,
              tipo: form.arquivo.type.startsWith("image/") ? "foto" : "oficio",
              conteudo_base64: await arquivoParaBase64(form.arquivo),
            },
          ]
        : [];
      await api(`/demandas/${sel.demanda.id}/andamento`, {
        metodo: "POST",
        corpo: { ...form, arquivo: undefined, anexos },
      });
      await abrir(sel.demanda.id);
      await carregar();
      recarregar?.();
      setMsg({ ok: "Andamento registrado no histórico." });
    } catch (e2) {
      setMsg({ erro: e2.message });
    }
  }

  async function reabrir(e) {
    e.preventDefault();
    setMsg(null);
    if (
      !window.confirm(
        `Reabrir a demanda #${sel.demanda.protocolo}? Ela volta para "Em análise" e a reabertura fica registrada no histórico.`,
      )
    )
      return;
    try {
      await api(`/demandas/${sel.demanda.id}/reabrir`, {
        metodo: "POST",
        corpo: reab,
      });
      await abrir(sel.demanda.id);
      await carregar();
      recarregar?.();
      setMsg({
        ok: "Demanda reaberta. Lembre-se de avisar o solicitante.",
      });
    } catch (e2) {
      setMsg({ erro: e2.message });
    }
  }

  const p = dados?.painel;
  const d = sel?.demanda;
  const indiceAtual = d
    ? ENCERRADOS.includes(d.status)
      ? 4
      : ORDEM.indexOf(d.status)
    : -1;
  const encerrando = ENCERRADOS.includes(form.status);
  const encaminhando = ["encaminhada", "em_andamento"].includes(form.status);

  return (
    <Layout titulo="Demandas" exige="verDemandas">
      <div className="cabecalho">
        <h1>Demandas do gabinete</h1>
        {pode.abrirDemanda && (
          <button
            className="btn primario"
            onClick={() => setNova({ pessoa_id: "" })}
          >
            + Nova demanda
          </button>
        )}
      </div>

      <div
        className="grade contadores"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          marginBottom: 18,
        }}
      >
        {[
          ["recebida", "Recebida"],
          ["em_analise", "Em análise"],
          ["encaminhada", "Encaminhada"],
          ["em_andamento", "Em andamento"],
          ["resolvida", "Resolvida"],
        ].map(([k, rot]) => (
          <button
            key={k}
            className="card stat"
            style={{
              textAlign: "left",
              border:
                filtro.status === k
                  ? "2px solid var(--primaria)"
                  : "2px solid transparent",
              cursor: "pointer",
            }}
            onClick={() =>
              setFiltro((f) => ({ ...f, status: f.status === k ? "" : k }))
            }
          >
            <div className="rotulo">{rot}</div>
            <div className="numero">
              {p ? fmt.num(p.por_status[k] ?? 0) : "—"}
            </div>
            {k === "resolvida" && (
              <div className="fraco">
                tempo médio {p?.tempo_medio_resolucao_dias ?? "—"} dias
                {p?.por_status.nao_atendida
                  ? ` · ${p.por_status.nao_atendida} não atendidas`
                  : ""}
                {p?.reabertas?.demandas
                  ? ` · ${p.reabertas.demandas} reaberta${p.reabertas.demandas > 1 ? "s" : ""}`
                  : ""}
              </div>
            )}
          </button>
        ))}
      </div>

      {p?.atrasadas > 0 && (
        <button
          className="alerta-faixa"
          style={{
            width: "100%",
            textAlign: "left",
            border: 0,
            cursor: "pointer",
          }}
          onClick={() => setFiltro((f) => ({ ...f, status: "atrasadas" }))}
        >
          ⚠ {p.atrasadas} demanda{p.atrasadas > 1 ? "s" : ""} parada
          {p.atrasadas > 1 ? "s" : ""} além do prazo · responsáveis e
          coordenação foram avisados
        </button>
      )}

      <div className="acoes" id="filtros-demandas" style={{ marginBottom: 14 }}>
        <input
          className="entrada"
          style={{ maxWidth: 280 }}
          placeholder="Buscar protocolo, título ou solicitante"
          value={filtro.q}
          onChange={(e) => setFiltro((f) => ({ ...f, q: e.target.value }))}
        />
        <select
          className="entrada"
          style={{ maxWidth: 200 }}
          value={filtro.status}
          onChange={(e) => setFiltro((f) => ({ ...f, status: e.target.value }))}
        >
          <option value="">Todos os status</option>
          <option value="abertas">Abertas</option>
          <option value="atrasadas">Atrasadas</option>
          {listas &&
            Object.entries(listas.status).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        <select
          className="entrada"
          style={{ maxWidth: 200 }}
          value={filtro.categoria_id}
          onChange={(e) =>
            setFiltro((f) => ({ ...f, categoria_id: e.target.value }))
          }
        >
          <option value="">Todas as categorias</option>
          {listas?.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
        {listas?.servicos.length > 0 && (
          <select
            className="entrada"
            style={{ maxWidth: 200 }}
            value={filtro.servico_id}
            onChange={(e) =>
              setFiltro((f) => ({ ...f, servico_id: e.target.value }))
            }
          >
            <option value="">Todos os serviços</option>
            {listas.servicos.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nome}
              </option>
            ))}
          </select>
        )}
      </div>

      <div
        className={`grade${d ? " com-ficha" : ""}`}
        style={{
          gridTemplateColumns: "minmax(260px, 0.9fr) minmax(340px, 2fr)",
          alignItems: "start",
        }}
        id="grade-demandas"
      >
        <div
          className="lista-itens"
          style={{ maxHeight: 760, overflowY: "auto" }}
        >
          {!dados && <Carregando texto="Carregando demandas…" />}
          {dados?.demandas.map((x) => {
            const pr = prazoRotulo(x);
            return (
              <button
                key={x.id}
                className={`item ${d?.id === x.id ? "selecionado" : ""}`}
                onClick={() => abrirDaLista(x.id)}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span className="fraco">
                    #{x.protocolo} · {x.categoria}
                  </span>
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: pr.classe === "perigo" ? 600 : 400,
                      color:
                        pr.classe === "perigo"
                          ? "var(--perigo)"
                          : "var(--texto-2)",
                    }}
                  >
                    {pr.texto}
                  </span>
                </div>
                <div className="t">{x.titulo}</div>
                <div className="d">
                  {x.solicitante} · {x.bairro} · {listas?.status[x.status]}
                  {x.reaberturas > 0 && " · reaberta"}
                  {x.servico && (
                    <span className="fraco">
                      {" "}
                      · {x.servico} ({x.polo})
                    </span>
                  )}
                </div>
              </button>
            );
          })}
          {dados && !dados.demandas.length && (
            <div className="vazio">Nenhuma demanda.</div>
          )}
        </div>

        <div
          className="card ficha-demanda"
          id="ficha-demanda"
          style={{ minWidth: 0 }}
        >
          {!d ? (
            <div className="vazio">Escolha uma demanda.</div>
          ) : (
            <>
              <button
                type="button"
                className="btn pequeno voltar-lista"
                onClick={voltarParaLista}
              >
                ← Voltar para a lista
              </button>
              <div className="fraco">Protocolo #{d.protocolo}</div>
              <h2 style={{ fontSize: 24, margin: "2px 0 0" }}>{d.titulo}</h2>
              <div className="passos">
                {PASSOS.map(([k, rot], i) => (
                  <div
                    key={k}
                    className={
                      i < indiceAtual
                        ? "feito"
                        : i === indiceAtual
                          ? "atual"
                          : ""
                    }
                  >
                    {i === 4 && ENCERRADOS.includes(d.status)
                      ? listas?.status[d.status]
                      : rot}
                  </div>
                ))}
              </div>
              <div
                className="grade"
                style={{
                  gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                  gap: 12,
                }}
              >
                <Info rotulo="Solicitante">
                  <a href={`/cadastros?id=${d.pessoa_id}`}>{d.solicitante}</a>
                  {d.solicitante_telefone && (
                    <div className="fraco">{d.solicitante_telefone}</div>
                  )}
                </Info>
                <Info rotulo="Bairro">{d.bairro}</Info>
                <Info rotulo="Canal">{listas?.canais[d.canal_entrada]}</Info>
                <Info rotulo="Responsável">
                  {d.responsavel} (
                  {d.responsavel_papel === "assessor"
                    ? "Assessor"
                    : "Coordenação"}
                  )
                </Info>
                <Info rotulo="Órgão">{d.orgao || "—"}</Info>
                <Info rotulo="Instrumento · Prazo">
                  {d.instrumento ? listas?.instrumentos[d.instrumento] : "—"} ·{" "}
                  {fmt.prazo(d.prazo)}
                </Info>
                <Info rotulo="Categoria">{d.categoria}</Info>
                {d.endereco && <Info rotulo="Endereço">{d.endereco}</Info>}
                {d.servico && (
                  <Info rotulo="Serviço · Origem">
                    {d.servico} · {listas?.vinculos_servico[d.servico_vinculo]}
                  </Info>
                )}
                {d.servico && <Info rotulo="Polo">{d.polo}</Info>}
                {d.reincidencia_de && (
                  <Info rotulo="Reincidência de">
                    <a href={`/demandas?id=${d.reincidencia_de}`}>
                      #{d.reincidencia_de_protocolo}
                    </a>
                  </Info>
                )}
                {sel.reincidencias.length > 0 && (
                  <Info rotulo="Reincidências">
                    {sel.reincidencias.map((r, i) => (
                      <span key={r.id}>
                        {i > 0 && ", "}
                        <a href={`/demandas?id=${r.id}`}>#{r.protocolo}</a>
                      </span>
                    ))}
                  </Info>
                )}
                {d.reaberturas > 0 && (
                  <Info rotulo="Reaberturas">
                    {d.reaberturas} vez{d.reaberturas > 1 ? "es" : ""}
                  </Info>
                )}
              </div>
              {d.descricao && (
                <p className="muted texto-livre">{d.descricao}</p>
              )}
              {d.retorno_dado && (
                <div className="ok-msg texto-livre" style={{ marginTop: 12 }}>
                  <b>Retorno ao solicitante:</b> {d.retorno_dado} (
                  {fmt.data(d.data_encerramento)})
                </div>
              )}
              {pode.gerenciarDemandas && !ENCERRADOS.includes(d.status) && (
                <form
                  onSubmit={registrar}
                  style={{
                    background: "#f3f5f8",
                    borderRadius: 12,
                    padding: 18,
                    marginTop: 20,
                  }}
                  className="grade"
                >
                  <label className="campo">
                    <span>Atualizar status</span>
                    <select
                      value={form.status}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, status: e.target.value }))
                      }
                    >
                      {ORDEM.filter(
                        (s) => ORDEM.indexOf(s) >= ORDEM.indexOf(d.status),
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s === d.status
                            ? `${listas?.status[s]} (manter, só anotação)`
                            : listas?.status[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {encaminhando && (
                    <div className="form-grade">
                      <label className="campo">
                        <span>Órgão responsável</span>
                        <select
                          value={form.orgao_id}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, orgao_id: e.target.value }))
                          }
                          required
                        >
                          <option value="">Escolha…</option>
                          {listas?.orgaos.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.nome} ({o.esfera})
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="campo">
                        <span>Instrumento</span>
                        <select
                          value={form.instrumento}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              instrumento: e.target.value,
                            }))
                          }
                          required
                        >
                          <option value="">Escolha…</option>
                          {listas &&
                            Object.entries(listas.instrumentos).map(
                              ([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ),
                            )}
                        </select>
                      </label>
                    </div>
                  )}
                  <label className="campo">
                    <span>
                      Anotação · retorno ao solicitante (obrigatório ao
                      encerrar)
                    </span>
                    <textarea
                      value={form.anotacao}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, anotacao: e.target.value }))
                      }
                      required={encerrando}
                      placeholder={
                        encerrando
                          ? "O que foi dito ao solicitante?"
                          : "Ex.: Órgão confirmou a troca da lâmpada para esta semana."
                      }
                    />
                  </label>
                  <label className="campo">
                    <span>
                      Anexo (foto, ofício, resposta do órgão) — opcional
                    </span>
                    <input
                      type="file"
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          arquivo: e.target.files[0] || null,
                        }))
                      }
                    />
                  </label>
                  {msg?.erro && <div className="erro-msg">{msg.erro}</div>}
                  {msg?.ok && <div className="ok-msg">{msg.ok}</div>}
                  <div>
                    <button className="btn primario">
                      Registrar andamento
                    </button>
                  </div>
                </form>
              )}
              {ENCERRADOS.includes(d.status) && (
                <Encerrada
                  sel={sel}
                  pode={pode}
                  reab={reab}
                  setReab={setReab}
                  onReabrir={reabrir}
                  onReincidencia={() =>
                    setNova({ pessoa_id: d.pessoa_id, reincidencia: d })
                  }
                  msg={msg}
                />
              )}
              {!pode.gerenciarDemandas && (
                <p className="fraco" style={{ marginTop: 16 }}>
                  Você acompanha esta demanda; o andamento é registrado pela
                  equipe do gabinete.
                </p>
              )}
              <Historico
                key={d.id}
                andamentos={sel.andamentos}
                listas={listas}
              />
            </>
          )}
        </div>
      </div>

      {nova && listas && (
        <NovaDemanda
          listas={listas}
          inicial={nova}
          onFechar={() => setNova(null)}
          onCriada={async (id) => {
            setNova(null);
            await carregar();
            await abrir(id);
            router.replace("/demandas", undefined, { shallow: true });
          }}
        />
      )}
      <style jsx>{`
        :global(.voltar-lista) {
          display: none;
        }
        @media (max-width: 1000px) {
          :global(#grade-demandas) {
            grid-template-columns: 1fr !important;
          }
          /* Uma coluna só: a lista rola com a página, sem caixa interna */
          :global(#grade-demandas .lista-itens) {
            max-height: none !important;
            overflow: visible !important;
          }
          /* Com uma demanda aberta: some a lista, fica a ficha */
          :global(#grade-demandas.com-ficha .lista-itens) {
            display: none;
          }
          /* Sem demanda aberta: o aviso "Escolha uma demanda" só ocuparia espaço */
          :global(#grade-demandas:not(.com-ficha) .ficha-demanda) {
            display: none;
          }
          :global(.voltar-lista) {
            display: inline-flex;
            margin-bottom: 14px;
          }
        }
        @media (max-width: 860px) {
          /* Contadores compactos: 3 por linha; "Resolvida", que tem o resumo
             embaixo, ocupa duas colunas na segunda linha */
          :global(.contadores) {
            grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
            gap: 8px !important;
            margin-bottom: 14px !important;
          }
          :global(.contadores .stat) {
            padding: 10px 12px;
            min-width: 0;
          }
          :global(.contadores .stat:last-child) {
            grid-column: span 2;
          }
          :global(.contadores .rotulo) {
            font-size: 12.5px;
            line-height: 1.25;
          }
          :global(.contadores .numero) {
            font-size: 22px;
            line-height: 1.2;
          }
          :global(.contadores .fraco) {
            font-size: 12px;
            line-height: 1.3;
          }
          /* Filtros: um por linha, na largura toda */
          :global(#filtros-demandas .entrada) {
            max-width: none !important;
            flex: 1 1 100%;
          }
        }
        @media (max-width: 360px) {
          /* Celulares pequenos: menos folga para "Encaminhada" caber inteira */
          :global(.contadores) {
            gap: 6px !important;
          }
          :global(.contadores .stat) {
            padding: 8px 6px 8px 8px;
          }
          :global(.contadores .rotulo) {
            font-size: 11.5px;
          }
        }
      `}</style>
    </Layout>
  );
}

// Mesmo limite do CSS desta tela (lista e ficha em uma coluna só)
function telaEstreita() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 1000px)").matches
  );
}

function Info({ rotulo, children }) {
  return (
    <div>
      <div className="fraco" style={{ fontSize: 14 }}>
        {rotulo}
      </div>
      <div>{children}</div>
    </div>
  );
}

// Histórico da demanda (nunca apagado), do mais recente para o mais antigo.
// Mostra só os últimos HISTORICO_RECENTES para o card não crescer sem limite;
// o restante aparece com "Ver histórico completo".
const HISTORICO_RECENTES = 5;

function Historico({ andamentos, listas }) {
  const [completo, setCompleto] = useState(false);
  const ocultos = andamentos.length - HISTORICO_RECENTES;
  const visiveis = completo
    ? andamentos
    : andamentos.slice(0, HISTORICO_RECENTES);
  return (
    <>
      <hr
        style={{
          border: 0,
          borderTop: "1px solid var(--borda-2)",
          margin: "18px 0",
        }}
      />
      <h3>Histórico (nunca apagado)</h3>
      <div className="linha-tempo" style={{ gap: 10 }}>
        {visiveis.map((a, i) => (
          <div
            className="ev"
            key={a.id}
            style={{
              borderLeftColor: i === 0 ? "var(--texto)" : "var(--borda)",
            }}
          >
            {a.reabertura && <b>↺ Reaberta · </b>}
            {a.status_anterior ? (
              <>
                {listas?.status[a.status_anterior]} →{" "}
                <b>{listas?.status[a.status_novo]}</b>
              </>
            ) : (
              listas?.status[a.status_novo]
            )}{" "}
            · {fmt.diaMes(a.data)} ·{" "}
            {a.apelido ? `formiguinha ${a.apelido}` : a.usuario || "sistema"}
            {a.anotacao && (
              <span className="muted texto-livre"> · {a.anotacao}</span>
            )}
            {a.anexos.map((x) => (
              <span key={x.id}>
                {" "}
                · <a href={`/api/v1/demandas/anexo/${x.id}`}>{x.nome}</a>
              </span>
            ))}
          </div>
        ))}
      </div>
      {ocultos > 0 && (
        <button
          type="button"
          className="btn pequeno"
          style={{ marginTop: 12 }}
          onClick={() => setCompleto((c) => !c)}
        >
          {completo
            ? "Mostrar só os mais recentes"
            : `Ver histórico completo (${andamentos.length})`}
        </button>
      )}
    </>
  );
}

// Demanda encerrada: a coordenação pode reabrir (com motivo e prazo novo) até
// alguns dias depois do encerramento; passado isso, ou para quem não pode
// reabrir, o caminho é abrir uma nova demanda como reincidência desta.
function Encerrada({
  sel,
  pode,
  reab,
  setReab,
  onReabrir,
  onReincidencia,
  msg,
}) {
  const r = sel.reabertura;
  const ate = fmt.data(r.ate);
  return (
    <div
      className="grade"
      style={{
        background: "#f3f5f8",
        borderRadius: 12,
        padding: 18,
        marginTop: 20,
      }}
    >
      <h3 style={{ margin: 0 }}>Demanda encerrada</h3>
      {r.pode && r.no_prazo ? (
        <form onSubmit={onReabrir} className="grade">
          <p className="fraco" style={{ margin: 0 }}>
            Se foi encerrada por engano ou o problema não foi resolvido, a
            coordenação pode reabri-la até {ate} ({r.prazo_dias} dias após o
            encerramento). Ela volta para “Em análise” com prazo novo; o
            encerramento e o retorno dado continuam no histórico.
          </p>
          <label className="campo">
            <span>Motivo da reabertura (obrigatório)</span>
            <textarea
              value={reab.motivo}
              onChange={(e) =>
                setReab((x) => ({ ...x, motivo: e.target.value }))
              }
              required
              minLength={10}
              placeholder="Ex.: Solicitante informou que o poste voltou a apagar dois dias depois do conserto."
            />
          </label>
          <label className="campo" style={{ maxWidth: 220 }}>
            <span>Novo prazo</span>
            <input
              type="date"
              value={reab.prazo}
              onChange={(e) =>
                setReab((x) => ({ ...x, prazo: e.target.value }))
              }
              required
            />
          </label>
          <div>
            <button className="btn primario">Reabrir demanda</button>
          </div>
        </form>
      ) : (
        <p className="fraco" style={{ margin: 0 }}>
          {r.no_prazo
            ? `Só a coordenação pode reabrir esta demanda (até ${ate}).`
            : `O prazo de reabertura terminou em ${ate}. Se o problema voltou, abra uma nova demanda como reincidência desta.`}
        </p>
      )}
      {pode.abrirDemanda && (
        <div>
          <button type="button" className="btn" onClick={onReincidencia}>
            Abrir nova demanda (reincidência)
          </button>
        </div>
      )}
      {msg?.erro && <div className="erro-msg">{msg.erro}</div>}
    </div>
  );
}

function buscarDemandas(filtro) {
  const qs = new URLSearchParams(
    Object.entries(filtro).filter(([, v]) => v),
  ).toString();
  return api(`/demandas?${qs}`);
}

// Nova demanda: o solicitante é sempre uma pessoa da base; se não existir, é criada na hora.
// Reincidência (inicial.reincidencia): a nova demanda aponta para a anterior,
// já encerrada, e começa com o mesmo solicitante, título, categoria e local.
function NovaDemanda({ listas, inicial, onFechar, onCriada }) {
  const ant = inicial.reincidencia;
  const [f, setF] = useState(() => ({
    titulo: ant?.titulo || "",
    descricao: "",
    categoria_id: ant?.categoria_id || "",
    bairro_id: ant?.bairro_id || "",
    endereco: ant?.endereco || "",
    canal_entrada: "gabinete",
    responsavel_id: "",
    prazo: daquiA(15),
    pessoa_id: inicial.pessoa_id || "",
    servico_id: ant?.servico_id || "",
    servico_vinculo: ant?.servico_vinculo || "",
    polo_id: ant ? ant.polo_id || (ant.polo_outro ? "outro" : "") : "",
    polo_outro: ant?.polo_outro || "",
  }));
  const servico = listas.servicos.find(
    (s) => String(s.id) === String(f.servico_id),
  );
  const [pessoa, setPessoa] = useState(null);
  const [busca, setBusca] = useState("");
  const [achados, setAchados] = useState([]);
  // Com menos de 3 letras não há busca; resultados antigos não aparecem.
  const sugestoes = busca.length < 3 ? [] : achados;
  const [criarPessoa, setCriarPessoa] = useState(false);
  const [np, setNp] = useState({
    nome: "",
    cpf: "",
    telefone: "",
    bairro_id: "",
    endereco: "",
  });
  const [arquivo, setArquivo] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (inicial.pessoa_id)
      api(`/pessoas/${inicial.pessoa_id}`).then((r) => {
        setPessoa(r.pessoa);
        setF((x) => ({
          ...x,
          bairro_id: x.bairro_id || r.pessoa.bairro_id,
          endereco: x.endereco || r.pessoa.endereco || "",
        }));
      });
  }, [inicial.pessoa_id]);

  useEffect(() => {
    if (busca.length < 3) return;
    const t = setTimeout(
      () =>
        api(`/pessoas?q=${encodeURIComponent(busca)}&limite=8`).then((r) =>
          setAchados(r.resultados),
        ),
      250,
    );
    return () => clearTimeout(t);
  }, [busca]);

  const set = (c) => (e) => setF((x) => ({ ...x, [c]: e.target.value }));
  async function salvar(e) {
    e.preventDefault();
    setErro("");
    try {
      const anexos = arquivo
        ? [
            {
              nome: arquivo.name,
              tipo: arquivo.type.startsWith("image/") ? "foto" : "outro",
              conteudo_base64: await arquivoParaBase64(arquivo),
            },
          ]
        : [];
      const comServico = Boolean(f.servico_id);
      const poloOutro = f.polo_id === "outro";
      const corpo = {
        ...f,
        servico_id: comServico ? f.servico_id : null,
        servico_vinculo: comServico ? f.servico_vinculo : null,
        polo_id: comServico && !poloOutro ? f.polo_id : null,
        polo_outro: comServico && poloOutro ? f.polo_outro : null,
        reincidencia_de: ant?.id,
        anexos,
        pessoa_id: pessoa?.id,
        nova_pessoa:
          !pessoa && criarPessoa
            ? { ...np, bairro_id: np.bairro_id || f.bairro_id }
            : undefined,
      };
      const r = await api("/demandas", { metodo: "POST", corpo });
      onCriada(r.id);
    } catch (e2) {
      setErro(e2.message);
    }
  }

  return (
    <div
      className="modal-fundo"
      onClick={(e) => e.target === e.currentTarget && onFechar()}
    >
      <form className="modal" onSubmit={salvar}>
        <h2>Nova demanda</h2>
        {ant && (
          <p className="fraco" style={{ marginTop: 0 }}>
            Reincidência da demanda #{ant.protocolo} (encerrada). As duas ficam
            ligadas no histórico.
          </p>
        )}
        <div className="grade" style={{ gap: 14 }}>
          <div className="campo">
            <span>Solicitante (pessoa da base)</span>
            {pessoa ? (
              <div className="acoes">
                <b>{pessoa.nome}</b>{" "}
                <span className="fraco">{pessoa.bairro}</span>
                <button
                  type="button"
                  className="btn pequeno"
                  onClick={() => setPessoa(null)}
                >
                  trocar
                </button>
              </div>
            ) : criarPessoa ? (
              <div
                className="form-grade"
                style={{ background: "#f3f5f8", padding: 12, borderRadius: 10 }}
              >
                <label className="campo inteira">
                  <span>Nome do solicitante (novo cadastro)</span>
                  <input
                    value={np.nome}
                    onChange={(e) => setNp({ ...np, nome: e.target.value })}
                    required
                  />
                </label>
                <label className="campo">
                  <span>CPF</span>
                  <input
                    value={np.cpf}
                    onChange={(e) => setNp({ ...np, cpf: e.target.value })}
                  />
                </label>
                <label className="campo">
                  <span>Telefone</span>
                  <input
                    value={np.telefone}
                    onChange={(e) => setNp({ ...np, telefone: e.target.value })}
                  />
                </label>
                <label className="campo">
                  <span>Endereço</span>
                  <input
                    value={np.endereco}
                    onChange={(e) => setNp({ ...np, endereco: e.target.value })}
                  />
                </label>
                <button
                  type="button"
                  className="btn pequeno"
                  onClick={() => setCriarPessoa(false)}
                >
                  buscar na base
                </button>
              </div>
            ) : (
              <>
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar por nome, CPF ou telefone"
                  autoFocus
                />
                {sugestoes.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    className="btn"
                    style={{ justifyContent: "flex-start" }}
                    onClick={() => {
                      setPessoa(a);
                      setF((x) => ({
                        ...x,
                        bairro_id:
                          x.bairro_id ||
                          listas.bairros.find((b) => b.nome === a.bairro)?.id ||
                          "",
                      }));
                    }}
                  >
                    {a.nome} · {a.bairro}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn pequeno contorno"
                  style={{ alignSelf: "flex-start" }}
                  onClick={() => setCriarPessoa(true)}
                >
                  Não está na base? Cadastrar agora
                </button>
              </>
            )}
          </div>
          <label className="campo">
            <span>Título</span>
            <input
              value={f.titulo}
              onChange={set("titulo")}
              required
              placeholder="Ex.: Poste apagado na Rua Exemplo"
            />
          </label>
          <div className="form-grade">
            <label className="campo">
              <span>Categoria</span>
              <select
                value={f.categoria_id}
                onChange={set("categoria_id")}
                required
              >
                <option value="">Escolha…</option>
                {listas.categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span>Bairro (lista oficial)</span>
              <select value={f.bairro_id} onChange={set("bairro_id")} required>
                <option value="">Escolha…</option>
                {listas.bairros.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span>Canal de entrada</span>
              <select value={f.canal_entrada} onChange={set("canal_entrada")}>
                {Object.entries(listas.canais).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span>Responsável no gabinete</span>
              <select value={f.responsavel_id} onChange={set("responsavel_id")}>
                <option value="">Distribuir automaticamente</option>
                {listas.responsaveis.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span>Prazo</span>
              <input
                type="date"
                value={f.prazo}
                onChange={set("prazo")}
                required
              />
            </label>
            <label className="campo">
              <span>Endereço da demanda (ponto no mapa)</span>
              <input value={f.endereco} onChange={set("endereco")} />
            </label>
          </div>
          {listas.servicos.length > 0 && (
            <div className="form-grade">
              <label className="campo">
                <span>Serviço</span>
                <select
                  value={f.servico_id}
                  onChange={(e) =>
                    setF((x) => ({
                      ...x,
                      servico_id: e.target.value,
                      polo_id: "",
                      polo_outro: "",
                    }))
                  }
                >
                  <option value="">Nenhum</option>
                  {listas.servicos.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                    </option>
                  ))}
                </select>
              </label>
              {servico && (
                <>
                  <label className="campo">
                    <span>Origem</span>
                    <select
                      value={f.servico_vinculo}
                      onChange={set("servico_vinculo")}
                      required
                    >
                      <option value="">Escolha…</option>
                      {Object.entries(listas.vinculos_servico).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="campo">
                    <span>Polo</span>
                    <select
                      value={f.polo_id}
                      onChange={set("polo_id")}
                      required
                    >
                      <option value="">Escolha…</option>
                      {servico.polos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                      <option value="outro">Outro</option>
                    </select>
                  </label>
                  {f.polo_id === "outro" && (
                    <label className="campo">
                      <span>Qual polo?</span>
                      <input
                        value={f.polo_outro}
                        onChange={set("polo_outro")}
                        required
                      />
                    </label>
                  )}
                </>
              )}
            </div>
          )}
          <label className="campo">
            <span>Descrição</span>
            <textarea value={f.descricao} onChange={set("descricao")} />
          </label>
          <label className="campo">
            <span>Anexo (foto, documento) — opcional</span>
            <input
              type="file"
              onChange={(e) => setArquivo(e.target.files[0] || null)}
            />
          </label>
          {erro && <div className="erro-msg">{erro}</div>}
        </div>
        <div className="rodape-modal">
          <button type="button" className="btn" onClick={onFechar}>
            Cancelar
          </button>
          <button className="btn primario">Registrar e gerar protocolo</button>
        </div>
      </form>
    </div>
  );
}
