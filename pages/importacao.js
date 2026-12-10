import { useEffect, useState, useCallback } from "react";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api, fmt, arquivoParaBase64 } from "components/cliente.js";

// Tela 5 · Relatório da migração Base44 + SendPulse, fila de correção de bairros,
// importação de planilha avulsa e acompanhamento do Kobo/TSE.
export default function Importacao() {
  const { sessao } = useSessao() || {};
  const [dados, setDados] = useState(null);
  const [listas, setListas] = useState(null);
  const [rodando, setRodando] = useState(false);
  const [msg, setMsg] = useState(null);
  const [escolhendo, setEscolhendo] = useState(null); // texto_normal
  const [bairroEscolhido, setBairroEscolhido] = useState("");
  const [planilha, setPlanilha] = useState({ arquivo: null, origem_id: "" });

  const carregar = useCallback(
    async () => setDados(await api("/importacao")),
    [],
  );
  useEffect(() => {
    if (sessao?.pode.importar) {
      api("/importacao").then(setDados);
      api("/listas").then(setListas);
    }
  }, [sessao]);

  async function rodar() {
    if (
      !confirm(
        "Rodar a migração do zero? O resultado anterior da migração é refeito (edições feitas no app sobre registros migrados podem ser perdidas).",
      )
    )
      return;
    setRodando(true);
    setMsg(null);
    try {
      await api("/importacao", { metodo: "POST" });
      await carregar();
      setMsg({ ok: "Migração executada de novo." });
    } catch (e) {
      setMsg({ erro: e.message });
    } finally {
      setRodando(false);
    }
  }

  async function resolver(item, bairroId, apelido) {
    setMsg(null);
    try {
      const r = await api("/importacao/fila", {
        metodo: "POST",
        corpo: {
          texto_normal: item.texto_normal,
          bairro_id: bairroId,
          virar_apelido: apelido,
        },
      });
      setMsg({
        ok: `${r.gravados} registro(s) entraram na base com o bairro ${r.bairro}${apelido ? ` — "${item.texto_original}" virou apelido` : ""}.`,
      });
      setEscolhendo(null);
      await carregar();
    } catch (e) {
      setMsg({ erro: e.message });
    }
  }

  async function importarPlanilha(e) {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api("/importacao/planilha", {
        metodo: "POST",
        corpo: {
          nome_arquivo: planilha.arquivo.name,
          origem_id: planilha.origem_id,
          conteudo_base64: await arquivoParaBase64(planilha.arquivo),
        },
      });
      setMsg({
        ok: `Planilha importada: ${r.registros_lidos} lidos, ${r.novos} novos, ${r.unidos} unidos a cadastros existentes, ${r.pendentes_na_fila} na fila de correção.`,
      });
      await carregar();
    } catch (e2) {
      setMsg({ erro: e2.message });
    }
  }

  const ex = dados?.execucao;
  const r = ex?.relatorio;
  const maxOrigem = r ? Math.max(...r.por_origem.map((o) => o.pessoas), 1) : 1;

  return (
    <Layout titulo="Importação" exige="importar">
      <div className="cabecalho">
        <div>
          <h1>Relatório da migração Base44 + SendPulse</h1>
          <div className="muted">
            {ex
              ? `Execução #${ex.id} · ${new Date(ex.concluida_em).toLocaleString("pt-BR", { timeZone: "America/Belem" })}${ex.usuario ? ` · ${ex.usuario}` : " · script"}`
              : dados
                ? "Nenhuma execução ainda"
                : "Carregando…"}{" "}
            · script reexecutável: mesmo resultado a cada rodada
            {r?.fonte_dos_dados === "exemplo (fictício)" && (
              <span className="etiqueta laranja" style={{ marginLeft: 8 }}>
                dados de exemplo — trocar pelos exports reais
              </span>
            )}
          </div>
        </div>
        <div className="acoes">
          {/* Download da API: precisa de navegação comum, não de <Link /> */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="btn" href="/api/v1/importacao/relatorio-csv">
            Exportar CSV
          </a>
          <button className="btn primario" onClick={rodar} disabled={rodando}>
            {rodando ? "Rodando…" : "Rodar de novo"}
          </button>
        </div>
      </div>
      {msg?.erro && (
        <div className="erro-msg" style={{ marginBottom: 14 }}>
          {msg.erro}
        </div>
      )}
      {msg?.ok && (
        <div className="ok-msg" style={{ marginBottom: 14 }}>
          {msg.ok}
        </div>
      )}

      {!dados && <Carregando texto="Carregando relatório da migração…" />}
      {r && (
        <>
          <div
            className="grade"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              marginBottom: 18,
            }}
          >
            <Stat rotulo="Registros lidos" valor={fmt.num(r.registros_lidos)} />
            <Stat rotulo="Pessoas únicas" valor={fmt.num(r.pessoas_unicas)} />
            <Stat
              rotulo="Duplicados unidos"
              valor={fmt.num(r.duplicados_unidos)}
            />
            <Stat
              rotulo="Corrigidos (padronização)"
              valor={fmt.num(r.corrigidos)}
            />
            <Stat
              rotulo="Pendentes na fila"
              valor={fmt.num(dados.fila.reduce((s, f) => s + f.ocorrencias, 0))}
              cor="var(--perigo)"
            />
          </div>

          <div
            className="grade"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              marginBottom: 18,
              alignItems: "start",
            }}
          >
            <div className="card">
              <h2>Qualidade dos dados</h2>
              <table className="tabela">
                <tbody>
                  <Linha
                    rotulo="CPF inválido"
                    valor={fmt.num(r.cpf_invalido)}
                  />
                  <Linha
                    rotulo="Sem telefone válido"
                    valor={fmt.num(r.sem_telefone_valido)}
                  />
                  <Linha
                    rotulo="Bairro não reconhecido → fila de correção"
                    valor={fmt.num(r.bairro_nao_reconhecido)}
                  />
                  <Linha
                    rotulo="Bairro reconhecido por nome alternativo"
                    valor={fmt.num(r.bairro_por_apelido)}
                  />
                  <Linha
                    rotulo="Com zona e seção"
                    valor={`${String(r.com_zona_secao_pct).replace(".", ",")}%`}
                  />
                  <Linha
                    rotulo={`Geocodificados (ponto no mapa) · ${r.geocodificacao_metodo}`}
                    valor={`${String(r.geocodificados_pct).replace(".", ",")}%`}
                  />
                  {Object.entries(r.problemas || {}).map(([k, v]) => (
                    <Linha
                      key={k}
                      rotulo={`Problema: ${k.replace(/_/g, " ")}`}
                      valor={fmt.num(v)}
                      fraco
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h2>Por origem</h2>
              {r.por_origem.map((o) => (
                <div key={o.origem} style={{ marginBottom: 12 }}>
                  <div
                    style={{ display: "flex", justifyContent: "space-between" }}
                  >
                    <span>{o.origem}</span>
                    <b>{fmt.num(o.pessoas)}</b>
                  </div>
                  <div className="barra">
                    <div
                      style={{
                        width: `${(o.pessoas / maxOrigem) * 100}%`,
                        background: ["Outros", "SendPulse", "Base44"].includes(
                          o.origem,
                        )
                          ? "#6b7280"
                          : undefined,
                      }}
                    />
                  </div>
                </div>
              ))}
              <h3 style={{ marginTop: 18 }}>Por ano de cadastro</h3>
              <div className="chips">
                {r.por_ano.map((a) => (
                  <span key={a.ano} className="etiqueta cinza">
                    {a.ano}: {fmt.num(a.cadastros)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Fila de correção · bairro não reconhecido</h2>
        <div className="tabela-rolagem">
          <table className="tabela tabela-cartoes">
            <thead>
              <tr>
                <th>Texto original</th>
                <th>Ocorrências</th>
                <th>Fonte</th>
                <th>Sugestão</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {dados?.fila.map((item) => (
                <tr key={item.texto_normal}>
                  <td className="cartao-titulo">
                    &quot;{item.texto_original}&quot;
                  </td>
                  <td data-rotulo="Ocorrências">{item.ocorrencias}</td>
                  <td className="fraco" data-rotulo="Fonte">
                    {item.fontes.join(", ")}
                  </td>
                  <td data-rotulo="Sugestão">{item.sugestao || "—"}</td>
                  <td className="cartao-acao">
                    {escolhendo === item.texto_normal ? (
                      <span className="acoes">
                        <select
                          className="entrada"
                          style={{ maxWidth: 200, padding: "6px 8px" }}
                          value={bairroEscolhido}
                          onChange={(e) => setBairroEscolhido(e.target.value)}
                        >
                          <option value="">Bairro…</option>
                          {listas?.bairros.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.nome}
                            </option>
                          ))}
                        </select>
                        <button
                          className="btn pequeno primario"
                          disabled={!bairroEscolhido}
                          onClick={() => resolver(item, bairroEscolhido, false)}
                        >
                          Aplicar
                        </button>
                        <button
                          className="btn pequeno"
                          disabled={!bairroEscolhido}
                          onClick={() => resolver(item, bairroEscolhido, true)}
                          title="Também passa a reconhecer este texto nas próximas cargas"
                        >
                          + apelido
                        </button>
                        <button
                          className="btn pequeno"
                          onClick={() => setEscolhendo(null)}
                          aria-label="Cancelar"
                          title="Cancelar"
                        >
                          ×
                        </button>
                      </span>
                    ) : item.sugestao_id ? (
                      <span className="acoes">
                        <button
                          className="btn pequeno contorno"
                          onClick={() => resolver(item, item.sugestao_id, true)}
                        >
                          Aceitar e virar apelido
                        </button>
                        <button
                          className="btn pequeno"
                          onClick={() => {
                            setEscolhendo(item.texto_normal);
                            setBairroEscolhido("");
                          }}
                        >
                          Outro bairro
                        </button>
                      </span>
                    ) : (
                      <button
                        className="btn pequeno"
                        onClick={() => {
                          setEscolhendo(item.texto_normal);
                          setBairroEscolhido("");
                        }}
                      >
                        Escolher bairro
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {dados && !dados.fila.length && (
            <div className="vazio">
              Fila vazia: todos os bairros reconhecidos.
            </div>
          )}
        </div>
      </div>

      <div
        className="grade"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          alignItems: "start",
        }}
      >
        <div className="card">
          <h2>Kobo → banco</h2>
          {dados?.kobo && (
            <table className="tabela">
              <tbody>
                <Linha
                  rotulo="Envios recebidos"
                  valor={fmt.num(dados.kobo.envios)}
                />
                <Linha
                  rotulo="… pelo webhook (REST Service)"
                  valor={fmt.num(dados.kobo.via_webhook)}
                  fraco
                />
                <Linha
                  rotulo="… pela reconciliação diária (API v2)"
                  valor={fmt.num(dados.kobo.via_reconciliacao)}
                  fraco
                />
                <Linha
                  rotulo="Aprovados / em espera / não aprovados"
                  valor={`${dados.kobo.aprovados} / ${dados.kobo.em_espera} / ${dados.kobo.nao_aprovados}`}
                />
                <Linha
                  rotulo="Viraram cadastro"
                  valor={fmt.num(dados.kobo.viraram_cadastro)}
                />
                <Linha
                  rotulo="Último envio recebido"
                  valor={fmt.dataHora(dados.kobo.ultimo)}
                />
                <Linha
                  rotulo="Última reconciliação"
                  valor={
                    dados.kobo.ultima_reconciliacao
                      ? fmt.dataHora(
                          dados.kobo.ultima_reconciliacao.concluida_em,
                        )
                      : "ainda não rodou"
                  }
                />
              </tbody>
            </table>
          )}
          <p className="fraco">
            Webhook:{" "}
            <code>/api/v1/kobo/webhook?formulario=cadastro&amp;token=…</code> ·
            reconciliação: <code>npm run kobo:reconciliar</code> (cron diário)
          </p>
        </div>
        <div className="card">
          <h2>TSE · conferência com o Raio-X</h2>
          <table className="tabela">
            <thead>
              <tr>
                <th>Ano</th>
                <th className="num">Raio-X</th>
                <th className="num">Carregado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {dados?.tse.map((t) => (
                <tr key={t.ano}>
                  <td>{t.ano} · Dr. Wanderlan em Belém</td>
                  <td className="num">{fmt.num(t.esperado)}</td>
                  <td className="num">{fmt.num(t.obtido)}</td>
                  <td>
                    {t.confere ? (
                      <span className="etiqueta verde">confere</span>
                    ) : (
                      <span className="etiqueta laranja">divergente</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="card" onSubmit={importarPlanilha}>
          <h2>Importar planilha / CSV</h2>
          <p className="fraco" style={{ marginTop: 0 }}>
            Colunas: nome, cpf, telefone, email, endereco, cep, bairro, zona,
            secao, data_nascimento, data_cadastro. Passa pelas mesmas regras;
            CPF repetido atualiza o existente.
          </p>
          <div className="grade" style={{ gap: 12 }}>
            <label className="campo">
              <span>Origem do lote</span>
              <select
                value={planilha.origem_id}
                onChange={(e) =>
                  setPlanilha({ ...planilha, origem_id: e.target.value })
                }
                required
              >
                <option value="">Escolha…</option>
                {listas?.origens.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nome}
                  </option>
                ))}
              </select>
            </label>
            <label className="campo">
              <span>Arquivo CSV</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) =>
                  setPlanilha({
                    ...planilha,
                    arquivo: e.target.files[0] || null,
                  })
                }
                required
              />
            </label>
            <div>
              <button className="btn primario" disabled={!planilha.arquivo}>
                Importar
              </button>
            </div>
          </div>
        </form>
      </div>
    </Layout>
  );
}

function Stat({ rotulo, valor, cor }) {
  return (
    <div className="card stat">
      <div className="rotulo">{rotulo}</div>
      <div className="numero" style={{ color: cor }}>
        {valor}
      </div>
    </div>
  );
}

function Linha({ rotulo, valor, fraco }) {
  return (
    <tr>
      <td className={fraco ? "fraco" : ""}>{rotulo}</td>
      <td className="num">
        <b>{valor}</b>
      </td>
    </tr>
  );
}
