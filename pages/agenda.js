import { useEffect, useState } from "react";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api, arquivoParaBase64 } from "components/cliente.js";

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FORM_VAZIO = { id: null, data: "", titulo: "", descricao: "" };

// "AAAA-MM-DD" de hoje no fuso de Belém.
const hoje = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Belem" });

// Datas "AAAA-MM-DD" tratadas sempre em UTC, para não pular dia com o fuso.
const paraData = (s) => new Date(`${s}T12:00:00Z`);
const textoData = (s, opcoes) =>
  paraData(s).toLocaleDateString("pt-BR", { timeZone: "UTC", ...opcoes });

function nomeDoMes(mes) {
  const t = textoData(`${mes}-01`, { month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function somarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

// Semanas do mês (domingo a sábado); dias de fora do mês ficam null.
function semanasDoMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  const primeiro = new Date(Date.UTC(a, m - 1, 1)).getUTCDay();
  const total = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const dias = [
    ...Array(primeiro).fill(null),
    ...Array.from(
      { length: total },
      (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`,
    ),
  ];
  while (dias.length % 7) dias.push(null);
  const semanas = [];
  for (let i = 0; i < dias.length; i += 7) semanas.push(dias.slice(i, i + 7));
  return semanas;
}

function tamanho(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

// Envia os arquivos um por vez (limite de tamanho por requisição na Vercel).
// Devolve os nomes que falharam, com o motivo.
async function enviarArquivos(eventoId, arquivos) {
  const falhas = [];
  for (const arquivo of arquivos) {
    try {
      await api(`/agenda/${eventoId}/anexos`, {
        metodo: "POST",
        corpo: {
          nome: arquivo.name,
          conteudo_base64: await arquivoParaBase64(arquivo),
        },
      });
    } catch (e) {
      falhas.push(`${arquivo.name}: ${e.message}`);
    }
  }
  return falhas;
}

// Eventos do mês; o estado só muda quando a API responde.
function buscarEventos(mes, setEventos, setErro) {
  return api(`/agenda?mes=${mes}`).then(
    (r) => {
      setErro(null);
      setEventos(r.eventos);
    },
    (e) => {
      setErro(e.message);
      setEventos([]);
    },
  );
}

// Agenda do gabinete: calendário do mês com os eventos; ao clicar no dia,
// aparecem os eventos dele e os documentos anexados. A coordenação cria,
// edita e exclui eventos e anexa documentos.
export default function Agenda() {
  const { sessao } = useSessao() || {};
  const podeVer = Boolean(sessao?.pode.verAgenda);
  const gerencia = Boolean(sessao?.pode.gerenciarAgenda);

  const [mes, setMes] = useState(() => hoje().slice(0, 7));
  const [diaSel, setDiaSel] = useState(hoje);
  const [eventos, setEventos] = useState(null);
  const [detalhes, setDetalhes] = useState({}); // id -> evento com anexos
  const [erro, setErro] = useState(null);
  const [msg, setMsg] = useState(null);
  const [form, setForm] = useState(null); // null = fechado
  const [arquivos, setArquivos] = useState([]);
  const [salvando, setSalvando] = useState(false);

  // Recarrega os eventos do mês (depois de criar, editar ou excluir).
  const carregarMes = (m) => buscarEventos(m, setEventos, setErro);
  useEffect(() => {
    if (podeVer) buscarEventos(mes, setEventos, setErro);
  }, [podeVer, mes]);

  const doDia = (eventos || []).filter((e) => e.data === diaSel);
  const idsDoDia = doDia.map((e) => e.id).join(",");

  // Detalhes (anexos) dos eventos do dia selecionado.
  useEffect(() => {
    if (!idsDoDia) return;
    let ativo = true;
    Promise.all(
      idsDoDia.split(",").map((id) =>
        api(`/agenda/${id}`).then(
          (r) => r.evento,
          () => null,
        ),
      ),
    ).then((lista) => {
      if (!ativo) return;
      setDetalhes((d) => {
        const novo = { ...d };
        for (const ev of lista) if (ev) novo[ev.id] = ev;
        return novo;
      });
    });
    return () => {
      ativo = false;
    };
  }, [idsDoDia]);

  async function atualizarEvento(id) {
    const { evento } = await api(`/agenda/${id}`);
    setDetalhes((d) => ({ ...d, [id]: evento }));
  }

  function escolherDia(dia) {
    setDiaSel(dia);
    setMsg(null);
    setForm(null);
  }

  function irParaMes(n) {
    const novo = n === 0 ? hoje().slice(0, 7) : somarMeses(mes, n);
    if (novo !== mes) setEventos(null);
    setMes(novo);
    if (n === 0) escolherDia(hoje());
  }

  function novoEvento() {
    setMsg(null);
    setArquivos([]);
    setForm({ ...FORM_VAZIO, data: diaSel });
  }

  function editarEvento(ev) {
    setMsg(null);
    setArquivos([]);
    setForm({
      id: ev.id,
      data: ev.data,
      titulo: ev.titulo,
      descricao: ev.descricao || "",
    });
  }

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    setMsg(null);
    try {
      const corpo = {
        data: form.data,
        titulo: form.titulo,
        descricao: form.descricao,
      };
      const { evento } = form.id
        ? await api(`/agenda/${form.id}`, { metodo: "PUT", corpo })
        : await api("/agenda", { metodo: "POST", corpo });
      const falhas = arquivos.length
        ? await enviarArquivos(evento.id, arquivos)
        : [];
      await atualizarEvento(evento.id);
      setForm(null);
      setArquivos([]);
      // Se a data mudou, leva o calendário para o dia do evento.
      if (evento.data.slice(0, 7) !== mes) setMes(evento.data.slice(0, 7));
      else await carregarMes(mes);
      setDiaSel(evento.data);
      setMsg(
        falhas.length
          ? {
              erro: `Evento salvo, mas alguns arquivos não foram anexados — ${falhas.join("; ")}`,
            }
          : { ok: form.id ? "Evento atualizado" : "Evento criado" },
      );
    } catch (erro) {
      setMsg({ erro: erro.message });
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(ev) {
    if (
      !confirm(
        `Excluir o evento "${ev.titulo}"${ev.total_anexos ? " e os documentos anexados" : ""}? Não dá para desfazer.`,
      )
    )
      return;
    setMsg(null);
    try {
      await api(`/agenda/${ev.id}`, { metodo: "DELETE" });
      await carregarMes(mes);
      setMsg({ ok: "Evento excluído" });
    } catch (e) {
      setMsg({ erro: e.message });
    }
  }

  async function anexar(ev, lista) {
    if (!lista.length) return;
    setMsg(null);
    setSalvando(true);
    const falhas = await enviarArquivos(ev.id, lista);
    setSalvando(false);
    await Promise.all([atualizarEvento(ev.id), carregarMes(mes)]);
    setMsg(
      falhas.length
        ? { erro: `Não foi possível anexar — ${falhas.join("; ")}` }
        : {
            ok: lista.length > 1 ? "Documentos anexados" : "Documento anexado",
          },
    );
  }

  async function removerAnexo(ev, anexo) {
    if (!confirm(`Remover o documento "${anexo.nome}" deste evento?`)) return;
    setMsg(null);
    try {
      await api(`/agenda/anexo/${anexo.id}`, { metodo: "DELETE" });
      await Promise.all([atualizarEvento(ev.id), carregarMes(mes)]);
      setMsg({ ok: "Documento removido" });
    } catch (e) {
      setMsg({ erro: e.message });
    }
  }

  const porDia = {};
  for (const ev of eventos || []) (porDia[ev.data] ||= []).push(ev);
  const diaHoje = hoje();

  return (
    <Layout titulo="Agenda" exige="verAgenda">
      <div className="cabecalho">
        <div>
          <h1>Agenda</h1>
          <div className="sub">
            Eventos do gabinete e documentos de cada dia
          </div>
        </div>
        {gerencia && (
          <button className="btn primario" onClick={novoEvento}>
            + Novo evento
          </button>
        )}
      </div>
      {erro && (
        <div className="erro-msg" style={{ marginBottom: 14 }}>
          {erro}
        </div>
      )}

      <div className="agenda">
        <section className="card agenda-calendario" aria-label="Calendário">
          <div className="agenda-navegacao">
            <button
              className="btn pequeno"
              onClick={() => irParaMes(-1)}
              aria-label="Mês anterior"
            >
              ‹
            </button>
            <h2 aria-live="polite">{nomeDoMes(mes)}</h2>
            <button
              className="btn pequeno"
              onClick={() => irParaMes(1)}
              aria-label="Próximo mês"
            >
              ›
            </button>
            <button className="btn pequeno" onClick={() => irParaMes(0)}>
              Hoje
            </button>
          </div>
          {!eventos ? (
            <Carregando texto="Carregando agenda…" />
          ) : (
            <table className="agenda-grade">
              <thead>
                <tr>
                  {DIAS_SEMANA.map((d) => (
                    <th key={d} scope="col">
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {semanasDoMes(mes).map((semana, i) => (
                  <tr key={i}>
                    {semana.map((dia, j) => {
                      if (!dia) return <td key={j} className="fora" />;
                      const evs = porDia[dia] || [];
                      const classes = [
                        dia === diaSel && "selecionado",
                        dia === diaHoje && "hoje",
                        evs.length && "com-evento",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <td key={j}>
                          <button
                            type="button"
                            className={classes}
                            onClick={() => escolherDia(dia)}
                            aria-pressed={dia === diaSel}
                            aria-label={`${textoData(dia, { day: "numeric", month: "long" })}${
                              evs.length
                                ? `, ${evs.length} ${evs.length > 1 ? "eventos" : "evento"}`
                                : ""
                            }`}
                          >
                            <span className="agenda-dia">
                              {Number(dia.slice(8))}
                            </span>
                            {evs.slice(0, 2).map((ev) => (
                              <span key={ev.id} className="agenda-chip">
                                {ev.titulo}
                              </span>
                            ))}
                            {evs.length > 2 && (
                              <span className="agenda-mais">
                                +{evs.length - 2}
                              </span>
                            )}
                            {evs.length > 0 && (
                              <span className="agenda-ponto" aria-hidden />
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card agenda-dia-painel" aria-live="polite">
          <h2>
            {textoData(diaSel, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </h2>
          {msg?.erro && <div className="erro-msg">{msg.erro}</div>}
          {msg?.ok && <div className="ok-msg">{msg.ok}</div>}

          {form && (
            <form className="agenda-form" onSubmit={salvar}>
              <h3>{form.id ? "Editar evento" : "Novo evento"}</h3>
              <label className="campo">
                <span>Data</span>
                <input
                  type="date"
                  required
                  value={form.data}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, data: e.target.value }))
                  }
                />
              </label>
              <label className="campo">
                <span>Título</span>
                <input
                  required
                  maxLength={200}
                  value={form.titulo}
                  placeholder="Ex.: Reunião com moradores do Jurunas"
                  onChange={(e) =>
                    setForm((f) => ({ ...f, titulo: e.target.value }))
                  }
                />
              </label>
              <label className="campo">
                <span>Descrição — opcional</span>
                <textarea
                  maxLength={5000}
                  value={form.descricao}
                  placeholder="Local, horário, quem participou, encaminhamentos…"
                  onChange={(e) =>
                    setForm((f) => ({ ...f, descricao: e.target.value }))
                  }
                />
              </label>
              <label className="campo">
                <span>
                  {form.id ? "Anexar mais documentos" : "Documentos"} — opcional
                </span>
                <input
                  type="file"
                  multiple
                  onChange={(e) => setArquivos([...e.target.files])}
                />
                <small>PDF, fotos, planilhas… um ou vários arquivos.</small>
              </label>
              <div className="acoes">
                <button className="btn primario" disabled={salvando}>
                  {salvando ? "Salvando…" : "Salvar"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setForm(null)}
                  disabled={salvando}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}

          {!form && eventos && !doDia.length && (
            <div className="vazio">
              Nenhum evento neste dia.
              {gerencia && (
                <div style={{ marginTop: 10 }}>
                  <button className="btn contorno pequeno" onClick={novoEvento}>
                    + Criar evento neste dia
                  </button>
                </div>
              )}
            </div>
          )}

          {!form &&
            doDia.map((resumo) => {
              const ev = detalhes[resumo.id] || resumo;
              return (
                <article key={ev.id} className="agenda-evento">
                  <h3>{ev.titulo}</h3>
                  {ev.descricao && (
                    <p className="texto-livre">{ev.descricao}</p>
                  )}
                  <div className="agenda-anexos">
                    <div className="fraco">
                      Documentos
                      {ev.anexos ? ` (${ev.anexos.length})` : ""}
                    </div>
                    {!ev.anexos ? (
                      resumo.total_anexos > 0 && (
                        <Carregando texto="Carregando documentos…" />
                      )
                    ) : ev.anexos.length ? (
                      <ul>
                        {ev.anexos.map((a) => (
                          <li key={a.id}>
                            <a
                              href={`/api/v1/agenda/anexo/${a.id}`}
                              target={a.visualizavel ? "_blank" : undefined}
                              rel="noopener"
                              className="agenda-anexo-nome"
                            >
                              {a.nome}
                            </a>
                            <span className="fraco">{tamanho(a.tamanho)}</span>
                            <span className="acoes">
                              {a.visualizavel && (
                                <a
                                  className="btn pequeno"
                                  href={`/api/v1/agenda/anexo/${a.id}?baixar=1`}
                                >
                                  Baixar
                                </a>
                              )}
                              {gerencia && (
                                <button
                                  className="btn pequeno"
                                  onClick={() => removerAnexo(ev, a)}
                                  aria-label={`Remover ${a.nome}`}
                                >
                                  Remover
                                </button>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="fraco">Nenhum documento anexado.</div>
                    )}
                  </div>
                  {gerencia && (
                    <div className="acoes agenda-evento-acoes">
                      <label className="btn pequeno">
                        {salvando ? "Enviando…" : "Anexar documento"}
                        <input
                          type="file"
                          multiple
                          hidden
                          disabled={salvando}
                          onChange={(e) => {
                            const lista = [...e.target.files];
                            e.target.value = "";
                            anexar(ev, lista);
                          }}
                        />
                      </label>
                      <button
                        className="btn pequeno"
                        onClick={() => editarEvento(ev)}
                      >
                        Editar
                      </button>
                      <button
                        className="btn pequeno"
                        onClick={() =>
                          excluir({ ...ev, total_anexos: resumo.total_anexos })
                        }
                      >
                        Excluir
                      </button>
                    </div>
                  )}
                  {ev.criado_por_nome && (
                    <div className="fraco" style={{ marginTop: 8 }}>
                      Criado por {ev.criado_por_nome}
                    </div>
                  )}
                </article>
              );
            })}
        </section>
      </div>
    </Layout>
  );
}
