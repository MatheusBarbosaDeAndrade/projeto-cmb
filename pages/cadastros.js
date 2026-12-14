import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import { useRouter } from "next/router";
import Layout from "components/Layout.js";
import { useSessao } from "components/Sessao.js";
import { api, fmt, cpfValido } from "components/cliente.js";
import Carregando from "components/Carregando.js";

const VAZIO = {
  nome: "",
  cpf: "",
  rg: "",
  telefone: "",
  telefone2: "",
  data_nascimento: "",
  email: "",
  endereco: "",
  cep: "",
  bairro_id: "",
  zona: "",
  secao: "",
  guerreiro_id: "",
  origem_id: "",
};

function paraForm(p) {
  return {
    nome: p.nome || "",
    cpf: p.cpf ? fmt.cpf(p.cpf) : "",
    rg: fmt.rg(p.rg),
    telefone: p.telefone || "",
    telefone2: p.telefone2 || "",
    data_nascimento: p.data_nascimento || "",
    email: p.email || "",
    endereco: p.endereco || "",
    cep: p.cep || "",
    bairro_id: p.bairro_id || "",
    zona: p.zona || "",
    secao: p.secao || "",
    guerreiro_id: p.guerreiro_id || "",
  };
}

// Valor no histórico de edição (RG formatado como na ficha)
function valorHistorico(campo, v) {
  if (v === null || v === undefined || v === "") return "vazio";
  return campo === "rg" ? fmt.rg(String(v)) : String(v);
}

// Telefone mostrado na lista: o telefone 2 quando foi ele que bateu com a busca.
function telefoneDaLista(r, busca) {
  const digitos = busca.replace(/\D/g, "");
  const bateuNo2 =
    digitos.length >= 3 &&
    r.telefone2 &&
    r.telefone2.replace(/\D/g, "").includes(digitos) &&
    !(r.telefone || "").replace(/\D/g, "").includes(digitos);
  const tel = bateuNo2 ? r.telefone2 : r.telefone || r.telefone2;
  if (!tel) return "sem telefone";
  const curto = tel.replace("+55 ", "(").replace(/^\((\d\d) /, "($1) ");
  return bateuNo2 ? `${curto} (tel. 2)` : curto;
}

// Tela 2 · Cadastros: busca por nome, CPF ou telefone; edição e histórico da edição.
export default function Cadastros() {
  const { sessao } = useSessao() || {};
  const router = useRouter();
  const [listas, setListas] = useState(null);
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState([]);
  const [total, setTotal] = useState(null);
  const [buscando, setBuscando] = useState(true);
  const ultimaBusca = useRef(0); // só a busca mais recente atualiza a lista
  const [selecionado, setSelecionado] = useState(null); // {pessoa, historico, cadastros, demandas}
  const [form, setForm] = useState(null);
  const [novo, setNovo] = useState(false);
  const rolagemLista = useRef(0);
  const voltarRolagem = useRef(false);
  const [msg, setMsg] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const pode = sessao?.pode || {};

  useEffect(() => {
    if (sessao) api("/listas").then(setListas);
  }, [sessao]);

  const buscar = useCallback(async (q) => {
    const esta = ++ultimaBusca.current;
    setBuscando(true);
    try {
      const r = await api(`/pessoas?q=${encodeURIComponent(q)}&limite=50`);
      if (esta !== ultimaBusca.current) return; // chegou depois de uma busca mais nova
      setResultados(r.resultados);
      setTotal(r.total_visivel);
    } finally {
      if (esta === ultimaBusca.current) setBuscando(false);
    }
  }, []);

  useEffect(() => {
    if (!sessao) return;
    const t = setTimeout(() => buscar(busca).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [busca, sessao, buscar]);

  const mostrar = useCallback((r) => {
    // Telas estreitas: a lista some e a ficha aparece no topo; guarda onde a
    // lista estava para voltar ao mesmo ponto em "Voltar para a lista".
    if (telaEstreita()) {
      rolagemLista.current = window.scrollY;
      window.scrollTo(0, 0);
    }
    setMsg(null);
    setSelecionado(r);
    setForm(paraForm(r.pessoa));
    setNovo(false);
  }, []);

  const abrir = useCallback(
    async (id) => mostrar(await api(`/pessoas/${id}`)),
    [mostrar],
  );

  useEffect(() => {
    if (sessao && router.query.id)
      api(`/pessoas/${router.query.id}`)
        .then(mostrar)
        .catch((e) => setMsg({ erro: e.message }));
    if (sessao && router.query.novo) iniciarNovo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao, router.query.id, router.query.novo]);

  // Celular: fecha a ficha e volta para a lista onde ela estava
  function voltarParaLista() {
    voltarRolagem.current = true;
    setSelecionado(null);
    setForm(null);
    setNovo(false);
    setMsg(null);
  }
  // Depois que a lista reaparece (antes de pintar a tela), volta ao ponto dela
  useLayoutEffect(() => {
    if (selecionado || !voltarRolagem.current) return;
    voltarRolagem.current = false;
    window.scrollTo(0, rolagemLista.current);
  }, [selecionado]);

  function iniciarNovo() {
    setSelecionado(null);
    setNovo(true);
    setMsg(null);
    setForm({ ...VAZIO, nome: busca && !/\d/.test(busca) ? busca : "" });
  }

  const set = (campo) => (e) =>
    setForm((f) => ({ ...f, [campo]: e.target.value }));

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    setMsg(null);
    try {
      if (novo) {
        const r = await api("/pessoas", { metodo: "POST", corpo: form });
        await abrir(r.id);
        setMsg({
          ok: r.unido
            ? "CPF/telefone já existia: o cadastro existente foi atualizado (sem duplicar)."
            : "Cadastro criado.",
        });
      } else {
        const r = await api(`/pessoas/${selecionado.pessoa.id}`, {
          metodo: "PUT",
          corpo: form,
        });
        await abrir(selecionado.pessoa.id);
        setMsg({
          ok: r.mudou?.length
            ? "Alterações salvas e registradas no histórico."
            : "Nada mudou.",
        });
      }
      buscar(busca);
    } catch (e2) {
      setMsg({ erro: e2.message });
    } finally {
      setSalvando(false);
    }
  }

  const cpfDigitos = (form?.cpf || "").replace(/\D/g, "");
  const cpfStatus = !cpfDigitos
    ? null
    : cpfValido(cpfDigitos)
      ? "ok"
      : cpfDigitos.length === 11
        ? "erro"
        : null;
  const somenteLeitura = !novo && !pode.editarCadastro;
  const origensDoSelecionado = selecionado
    ? agruparOrigens(selecionado.cadastros)
    : [];

  // O mesmo formulário serve à ficha (no card) e ao novo cadastro (no modal).
  const formulario = form && (
    <form onSubmit={salvar}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 10,
          alignItems: "center",
          marginBottom: 16,
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ margin: 0 }}>
          {novo ? "Novo cadastro" : tituloNome(selecionado.pessoa.nome)}
        </h2>
        <div className="chips">
          {origensDoSelecionado.map((o) => (
            <span className="etiqueta" key={o.chave}>
              {o.origem} · {fmt.mesAno(o.data)}
            </span>
          ))}
        </div>
      </div>
      <div className="form-grade">
        {novo && (
          <label className="campo inteira">
            <span>Nome completo</span>
            <input value={form.nome} onChange={set("nome")} required />
          </label>
        )}
        {!novo && pode.editarCadastro && (
          <label className="campo inteira">
            <span>Nome</span>
            <input
              value={form.nome}
              onChange={set("nome")}
              required
              disabled={somenteLeitura}
            />
          </label>
        )}
        <label className="campo">
          <span>CPF</span>
          <input
            value={form.cpf}
            onChange={set("cpf")}
            placeholder="000.000.000-00"
            disabled={somenteLeitura}
          />
          {cpfStatus === "ok" && (
            <small className="ok">✓ Dígito verificador válido</small>
          )}
          {cpfStatus === "erro" && (
            <small className="erro">Dígito verificador inválido</small>
          )}
          {!cpfStatus && (
            <small>CPF repetido atualiza o cadastro existente</small>
          )}
        </label>
        <label className="campo">
          <span>Telefone 1</span>
          <input
            value={form.telefone}
            onChange={set("telefone")}
            placeholder="+55 91 9XXXX-XXXX"
            disabled={somenteLeitura}
          />
          <small>Normalizado automaticamente</small>
        </label>
        <label className="campo">
          <span>RG</span>
          <input
            value={form.rg}
            onChange={set("rg")}
            placeholder="Somente números e letras"
            disabled={somenteLeitura}
          />
        </label>
        <label className="campo">
          <span>Telefone 2 (celular ou fixo)</span>
          <input
            value={form.telefone2}
            onChange={set("telefone2")}
            placeholder="+55 91 3XXX-XXXX"
            disabled={somenteLeitura}
          />
          <small>Normalizado automaticamente</small>
        </label>
        <label className="campo">
          <span>Bairro (lista oficial)</span>
          <select
            value={form.bairro_id}
            onChange={set("bairro_id")}
            required
            disabled={somenteLeitura}
          >
            <option value="">Escolha…</option>
            {listas?.bairros.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Data de nascimento</span>
          <input
            type="date"
            value={form.data_nascimento}
            onChange={set("data_nascimento")}
            disabled={somenteLeitura}
          />
        </label>
        <label className="campo">
          <span>Zona</span>
          <input
            inputMode="numeric"
            value={form.zona}
            onChange={set("zona")}
            placeholder="ZZ"
            disabled={somenteLeitura}
          />
        </label>
        <label className="campo">
          <span>Seção</span>
          <input
            inputMode="numeric"
            value={form.secao}
            onChange={set("secao")}
            placeholder="SSS"
            disabled={somenteLeitura}
          />
          {!form.zona && (
            <small>Opcional, mas é a chave mais precisa do mapa</small>
          )}
        </label>
        <label className="campo">
          <span>Endereço</span>
          <input
            value={form.endereco}
            onChange={set("endereco")}
            disabled={somenteLeitura}
          />
        </label>
        <label className="campo">
          <span>Guerreiro responsável</span>
          <select
            value={form.guerreiro_id}
            onChange={set("guerreiro_id")}
            disabled={
              somenteLeitura ||
              !["coordenacao", "assessor"].includes(sessao?.usuario.papel)
            }
          >
            <option value="">—</option>
            {listas?.equipes
              .filter((e) => e.guerreiro_id)
              .map((e) => (
                <option key={e.id} value={e.guerreiro_id}>
                  {e.nome} · {e.guerreiro_nome}
                </option>
              ))}
          </select>
        </label>
        <label className="campo">
          <span>CEP</span>
          <input
            value={form.cep}
            onChange={set("cep")}
            placeholder="66000-000"
            disabled={somenteLeitura}
          />
        </label>
        <label className="campo">
          <span>E-mail</span>
          <input
            type="email"
            value={form.email}
            onChange={set("email")}
            disabled={somenteLeitura}
          />
        </label>
        {novo && (
          <label className="campo">
            <span>Origem do cadastro</span>
            <select value={form.origem_id} onChange={set("origem_id")} required>
              <option value="">Escolha…</option>
              {listas?.origens
                .filter(
                  (o) => !["Base44", "SendPulse", "Kobo"].includes(o.nome),
                )
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>
      {msg?.erro && (
        <div className="erro-msg" style={{ marginTop: 14 }}>
          {msg.erro}
        </div>
      )}
      {msg?.ok && (
        <div className="ok-msg" style={{ marginTop: 14 }}>
          {msg.ok}
        </div>
      )}
      <div className="acoes" style={{ marginTop: 18 }}>
        {(novo || pode.editarCadastro) && (
          <button className="btn primario" disabled={salvando}>
            {novo ? "Salvar cadastro" : "Salvar alterações"}
          </button>
        )}
        {!novo && pode.abrirDemanda && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              router.push(`/demandas?nova=1&pessoa=${selecionado.pessoa.id}`)
            }
          >
            Abrir demanda para esta pessoa
          </button>
        )}
        {novo && (
          <button type="button" className="btn" onClick={() => setForm(null)}>
            Cancelar
          </button>
        )}
      </div>
      {!novo && selecionado.demandas?.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Demandas desta pessoa</h3>
          {selecionado.demandas.map((d) => (
            <div key={d.id} className="fraco">
              <a href={`/demandas?id=${d.id}`}>#{d.protocolo}</a> · {d.titulo} ·{" "}
              {listas?.status[d.status]}
            </div>
          ))}
        </div>
      )}
    </form>
  );

  return (
    <Layout titulo="Cadastros" exige="verCadastros">
      <div className="cabecalho">
        <h1>
          Cadastros <span className="sub">· {fmt.num(total)} pessoas</span>
        </h1>
        <div className="acoes">
          {pode.exportar && (
            // Download da API: precisa de navegação comum, não de <Link />.
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a className="btn" href="/api/v1/pessoas/exportar">
              Exportar CSV
            </a>
          )}
          {pode.criarCadastro && (
            <button className="btn primario" onClick={iniciarNovo}>
              + Novo cadastro
            </button>
          )}
        </div>
      </div>

      <label className="campo" style={{ marginBottom: 18 }}>
        <span style={{ color: "var(--texto)", fontWeight: 500 }}>
          Buscar por nome, CPF ou telefone
        </span>
        <input
          className="entrada"
          style={{ padding: "15px 18px", fontSize: 17 }}
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Ex.: Maria Silva, 000.000.000-00 ou 91 9XXXX-XXXX"
          autoFocus
        />
      </label>

      <div
        className={`grade${form && !novo ? " com-ficha" : ""}`}
        style={{
          // Sem ficha aberta, a coluna do meio some.
          gridTemplateColumns:
            form && !novo
              ? "minmax(240px, 1fr) minmax(320px, 1.9fr) minmax(220px, 0.95fr)"
              : "minmax(240px, 1fr) minmax(220px, 0.95fr)",
          alignItems: "start",
        }}
        id="grade-cadastros"
      >
        <div className="lista-itens">
          <div className="topo">
            {buscando
              ? "Buscando…"
              : resultados.length === 50
                ? "50+ resultados (refine a busca)"
                : resultados.length === 1
                  ? "1 resultado"
                  : `${resultados.length} resultados`}
          </div>
          {resultados.map((r) => (
            <button
              key={r.id}
              className={`item ${selecionado?.pessoa.id === r.id ? "selecionado" : ""}`}
              onClick={() => abrir(r.id)}
            >
              <div className="t">{tituloNome(r.nome)}</div>
              <div className="d">
                {r.bairro} · {telefoneDaLista(r, busca)} ·{" "}
                {(r.origens || []).join(", ")}
              </div>
            </button>
          ))}
          {buscando && !resultados.length && (
            <Carregando texto="Buscando cadastros…" />
          )}
          {!buscando && !resultados.length && (
            <div className="vazio">Nenhum cadastro encontrado.</div>
          )}
        </div>

        {form && !novo && (
          <div className="card">
            <button
              type="button"
              className="btn pequeno voltar-lista"
              onClick={voltarParaLista}
            >
              ← Voltar para a lista
            </button>
            {formulario}
          </div>
        )}

        <div className="card card-historico">
          <h2>Histórico</h2>
          {!selecionado ? (
            <div className="fraco">
              Escolha um cadastro para ver as alterações.
            </div>
          ) : (
            <div className="linha-tempo">
              {selecionado.historico.map((ev, i) => (
                <div className="ev" key={i}>
                  <div className="t">{ev.titulo}</div>
                  <div className="d">
                    {fmt.dataHora(ev.data)}
                    {ev.autor ? ` · ${ev.autor}` : ""}
                    {ev.detalhe && !ev.autor ? ` · ${ev.detalhe}` : ""}
                  </div>
                  {ev.tipo === "edicao" && (
                    <div className="d">
                      <span className="riscado">
                        {valorHistorico(ev.campo, ev.antes)}
                      </span>{" "}
                      → {valorHistorico(ev.campo, ev.depois)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {novo && form && (
        <div
          className="modal-fundo"
          onClick={(e) => e.target === e.currentTarget && setForm(null)}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            style={{ margin: "auto" }} // centraliza e ainda rola se for alto
          >
            {formulario}
          </div>
        </div>
      )}
      <style jsx>{`
        :global(.voltar-lista) {
          display: none;
        }
        @media (max-width: 1100px) {
          :global(#grade-cadastros) {
            grid-template-columns: 1fr !important;
          }
          /* Com uma ficha aberta: some a lista, aparecem a ficha e o histórico */
          :global(#grade-cadastros.com-ficha .lista-itens) {
            display: none;
          }
          /* Sem ficha: o histórico vazio só ocuparia espaço */
          :global(#grade-cadastros:not(.com-ficha) .card-historico) {
            display: none;
          }
          :global(.voltar-lista) {
            display: inline-flex;
            margin-bottom: 14px;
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
    window.matchMedia("(max-width: 1100px)").matches
  );
}

function tituloNome(nome) {
  return String(nome || "")
    .toLocaleLowerCase("pt-BR")
    .replace(/(^|\s)(\p{L})/gu, (m, s, l) => s + l.toLocaleUpperCase("pt-BR"))
    .replace(/\s(Da|De|Do|Das|Dos|E)\s/g, (m) => m.toLowerCase());
}

// Etiquetas "Moving · 03/2026", "Kobo · 10/2026": a data mais recente de cada origem
function agruparOrigens(cadastros = []) {
  const m = new Map();
  for (const c of cadastros)
    if (
      !m.has(c.origem) ||
      new Date(c.data_cadastro) > new Date(m.get(c.origem).data)
    )
      m.set(c.origem, {
        origem: c.origem,
        data: c.data_cadastro,
        chave: c.origem,
      });
  return [...m.values()].sort((a, b) => new Date(a.data) - new Date(b.data));
}
