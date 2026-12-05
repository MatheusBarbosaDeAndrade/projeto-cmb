import { useEffect, useState, useCallback } from "react";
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
  const [filtro, setFiltro] = useState({ status: "", categoria_id: "", q: "" });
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
  }, []);

  const abrir = useCallback(
    async (id) => mostrar(await api(`/demandas/${id}`)),
    [mostrar],
  );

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

  useEffect(() => {
    if (!sel && dados?.demandas?.length && !router.query.id)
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
        className="grade"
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

      <div className="acoes" style={{ marginBottom: 14 }}>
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
      </div>

      <div
        className="grade"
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
                onClick={() => abrir(x.id)}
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
                </div>
              </button>
            );
          })}
          {dados && !dados.demandas.length && (
            <div className="vazio">Nenhuma demanda.</div>
          )}
        </div>

        <div className="card">
          {!d ? (
            <div className="vazio">Escolha uma demanda.</div>
          ) : (
            <>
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
              </div>
              {d.descricao && <p className="muted">{d.descricao}</p>}
              {d.retorno_dado && (
                <div className="ok-msg" style={{ marginTop: 12 }}>
                  <b>Retorno ao solicitante:</b> {d.retorno_dado} (
                  {fmt.data(d.data_encerramento)})
                </div>
              )}
              <hr
                style={{
                  border: 0,
                  borderTop: "1px solid var(--borda-2)",
                  margin: "18px 0",
                }}
              />
              <h3>Histórico (nunca apagado)</h3>
              <div className="linha-tempo" style={{ gap: 10 }}>
                {sel.andamentos.map((a) => (
                  <div
                    className="ev"
                    key={a.id}
                    style={{
                      borderLeftColor:
                        a === sel.andamentos[0]
                          ? "var(--texto)"
                          : "var(--borda)",
                    }}
                  >
                    {a.status_anterior ? (
                      <>
                        {listas?.status[a.status_anterior]} →{" "}
                        <b>{listas?.status[a.status_novo]}</b>
                      </>
                    ) : (
                      listas?.status[a.status_novo]
                    )}{" "}
                    · {fmt.diaMes(a.data)} ·{" "}
                    {a.apelido
                      ? `formiguinha ${a.apelido}`
                      : a.usuario || "sistema"}
                    {a.anotacao && (
                      <span className="muted"> · {a.anotacao}</span>
                    )}
                    {a.anexos.map((x) => (
                      <span key={x.id}>
                        {" "}
                        ·{" "}
                        <a href={`/api/v1/demandas/anexo/${x.id}`}>{x.nome}</a>
                      </span>
                    ))}
                  </div>
                ))}
              </div>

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
              {!pode.gerenciarDemandas && (
                <p className="fraco" style={{ marginTop: 16 }}>
                  Você acompanha esta demanda; o andamento é registrado pela
                  equipe do gabinete.
                </p>
              )}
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
        @media (max-width: 1000px) {
          :global(#grade-demandas) {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </Layout>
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

function buscarDemandas(filtro) {
  const qs = new URLSearchParams(
    Object.entries(filtro).filter(([, v]) => v),
  ).toString();
  return api(`/demandas?${qs}`);
}

// Nova demanda: o solicitante é sempre uma pessoa da base; se não existir, é criada na hora.
function NovaDemanda({ listas, inicial, onFechar, onCriada }) {
  const [f, setF] = useState(() => ({
    titulo: "",
    descricao: "",
    categoria_id: "",
    bairro_id: "",
    endereco: "",
    canal_entrada: "gabinete",
    responsavel_id: "",
    prazo: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10),
    pessoa_id: inicial.pessoa_id || "",
  }));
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
          bairro_id: r.pessoa.bairro_id,
          endereco: r.pessoa.endereco || "",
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
      const corpo = {
        ...f,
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
