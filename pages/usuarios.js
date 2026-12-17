import { useEffect, useState, useCallback } from "react";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api } from "components/cliente.js";

const METODOS_MFA = {
  totp: "App autenticador",
  email: "Código por e-mail",
};

// Coordenação: usuários (papel, equipe, segundo fator), equipes (vínculo Guerreiro),
// categorias de demanda e órgãos (listas editáveis).
export default function Usuarios() {
  const { sessao } = useSessao() || {};
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState(null);
  const [novo, setNovo] = useState({
    nome: "",
    email: "",
    senha: "",
    papel: "formiguinha",
    equipe_id: "",
    apelido: "",
    kobo_username: "",
    mfa_metodo: "totp",
  });
  const [eq, setEq] = useState({ nome: "", regiao: "", guerreiro_id: "" });
  const [cat, setCat] = useState("");
  const [org, setOrg] = useState({
    nome: "",
    esfera: "municipal",
    contato: "",
  });
  const [territorio, setTerritorio] = useState(null);
  const [bairros, setBairros] = useState([]);
  useEffect(() => {
    if (sessao?.pode.gerenciarUsuarios)
      api("/listas").then((l) => setBairros(l.bairros));
  }, [sessao]);

  const carregar = useCallback(async () => setD(await api("/usuarios")), []);
  useEffect(() => {
    if (sessao?.pode.gerenciarUsuarios) api("/usuarios").then(setD);
  }, [sessao]);

  async function enviar(metodo, corpo, ok) {
    setMsg(null);
    try {
      await api("/usuarios", { metodo, corpo });
      setMsg({ ok });
      await carregar();
      return true;
    } catch (e) {
      setMsg({ erro: e.message });
      return false;
    }
  }

  const guerreiros =
    d?.usuarios.filter((u) => u.papel === "guerreiro" && u.ativo) || [];

  return (
    <Layout titulo="Equipes e usuários" exige="gerenciarUsuarios">
      <div className="cabecalho">
        <h1>Equipes e usuários</h1>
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

      <div className="card" style={{ marginBottom: 18 }}>
        <h2>Usuários</h2>
        <div className="tabela-rolagem">
          <table className="tabela tabela-cartoes">
            <thead>
              <tr>
                <th>Nome</th>
                <th>E-mail</th>
                <th>Papel</th>
                <th>Equipe</th>
                <th>Kobo</th>
                <th>2º fator</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {!d && (
                <tr>
                  <td colSpan={7}>
                    <Carregando texto="Carregando usuários…" />
                  </td>
                </tr>
              )}
              {d?.usuarios.map((u) => (
                <tr key={u.id} style={{ opacity: u.ativo ? 1 : 0.5 }}>
                  <td className="cartao-titulo">
                    {u.nome}{" "}
                    {u.apelido && <span className="fraco">({u.apelido})</span>}
                  </td>
                  <td data-rotulo="E-mail" className="quebra">
                    {u.email}
                  </td>
                  <td data-rotulo="Papel">
                    <select
                      className="entrada"
                      style={{ padding: "5px 8px" }}
                      value={u.papel}
                      onChange={(e) =>
                        enviar(
                          "PUT",
                          { tipo: "usuario", id: u.id, papel: e.target.value },
                          "Papel alterado",
                        )
                      }
                    >
                      {Object.entries(d.papeis).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td data-rotulo="Equipe">
                    <select
                      className="entrada"
                      style={{ padding: "5px 8px" }}
                      value={u.equipe_id || ""}
                      onChange={(e) =>
                        enviar(
                          "PUT",
                          {
                            tipo: "usuario",
                            id: u.id,
                            equipe_id: e.target.value || null,
                          },
                          "Equipe alterada",
                        )
                      }
                    >
                      <option value="">—</option>
                      {d.equipes.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="fraco" data-rotulo="Kobo">
                    {u.kobo_username || "—"}
                  </td>
                  <td data-rotulo="2º fator">
                    <select
                      className="entrada"
                      style={{ padding: "5px 8px", marginBottom: 4 }}
                      value={u.mfa_metodo}
                      aria-label="Método do segundo fator"
                      onChange={(e) =>
                        confirm(
                          e.target.value === "email"
                            ? "Passar para código por e-mail? O código vai para o e-mail do usuário a cada login (fora dos aparelhos lembrados). É mais simples, mas menos seguro que o app."
                            : "Passar para o app autenticador? O usuário lê o QR code no próximo login.",
                        ) &&
                        enviar(
                          "PUT",
                          {
                            tipo: "usuario",
                            id: u.id,
                            mfa_metodo: e.target.value,
                          },
                          "Segundo fator alterado",
                        )
                      }
                    >
                      {Object.entries(METODOS_MFA).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>{" "}
                    {u.mfa_ativo ? (
                      <span className="etiqueta verde">ativo</span>
                    ) : (
                      <span className="etiqueta laranja">a configurar</span>
                    )}
                  </td>
                  <td className="acoes cartao-acao">
                    <button
                      className="btn pequeno"
                      onClick={() =>
                        confirm(
                          "Resetar o segundo fator? O usuário configura de novo no próximo login.",
                        ) &&
                        enviar(
                          "PUT",
                          { tipo: "usuario", id: u.id, resetar_mfa: true },
                          "Segundo fator resetado",
                        )
                      }
                    >
                      Resetar 2FA
                    </button>
                    <button
                      className="btn pequeno"
                      onClick={() =>
                        enviar(
                          "PUT",
                          { tipo: "usuario", id: u.id, ativo: !u.ativo },
                          u.ativo ? "Usuário desativado" : "Usuário reativado",
                        )
                      }
                    >
                      {u.ativo ? "Desativar" : "Reativar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form
          className="form-grade"
          style={{
            marginTop: 18,
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await enviar(
                "POST",
                { tipo: "usuario", ...novo },
                novo.mfa_metodo === "email"
                  ? "Usuário criado — o código chega no e-mail dele a cada login"
                  : "Usuário criado — ele configura o app autenticador no primeiro login",
              )
            )
              setNovo({
                ...novo,
                nome: "",
                email: "",
                senha: "",
                apelido: "",
                kobo_username: "",
              });
          }}
        >
          <label className="campo">
            <span>Nome</span>
            <input
              value={novo.nome}
              onChange={(e) => setNovo({ ...novo, nome: e.target.value })}
              required
            />
          </label>
          <label className="campo">
            <span>E-mail</span>
            <input
              type="email"
              value={novo.email}
              onChange={(e) => setNovo({ ...novo, email: e.target.value })}
              required
            />
          </label>
          <label className="campo">
            <span>Senha inicial</span>
            <input
              type="password"
              minLength={8}
              value={novo.senha}
              onChange={(e) => setNovo({ ...novo, senha: e.target.value })}
              required
            />
          </label>
          <label className="campo">
            <span>Papel</span>
            <select
              value={novo.papel}
              onChange={(e) => setNovo({ ...novo, papel: e.target.value })}
            >
              {d &&
                Object.entries(d.papeis).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          <label className="campo">
            <span>Equipe</span>
            <select
              value={novo.equipe_id}
              onChange={(e) => setNovo({ ...novo, equipe_id: e.target.value })}
            >
              <option value="">—</option>
              {d?.equipes.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="campo">
            <span>Apelido (ex.: F-07)</span>
            <input
              value={novo.apelido}
              onChange={(e) => setNovo({ ...novo, apelido: e.target.value })}
            />
          </label>
          <label className="campo">
            <span>Usuário no Kobo</span>
            <input
              value={novo.kobo_username}
              onChange={(e) =>
                setNovo({ ...novo, kobo_username: e.target.value })
              }
            />
          </label>
          <label className="campo">
            <span>Segundo fator</span>
            <select
              value={novo.mfa_metodo}
              onChange={(e) => setNovo({ ...novo, mfa_metodo: e.target.value })}
            >
              {Object.entries(METODOS_MFA).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <div className="campo" style={{ justifyContent: "flex-end" }}>
            <button className="btn primario">Criar usuário</button>
          </div>
        </form>
      </div>

      <div
        className="grade"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          alignItems: "start",
        }}
      >
        <div className="card">
          <h2>Equipes</h2>
          <table className="tabela tabela-cartoes">
            <thead>
              <tr>
                <th>Equipe</th>
                <th>Guerreiro</th>
                <th className="num">Formiguinhas</th>
                <th className="num">Pessoas</th>
              </tr>
            </thead>
            <tbody>
              {d?.equipes.map((e) => (
                <tr key={e.id}>
                  <td className="cartao-titulo">
                    {e.nome}
                    <div className="fraco">
                      Território:{" "}
                      {(e.bairros || []).join(", ") || "nenhum bairro"}
                    </div>
                    <button
                      className="btn pequeno"
                      style={{ marginTop: 4 }}
                      onClick={() =>
                        setTerritorio({
                          id: e.id,
                          nome: e.nome,
                          ids: e.bairros_ids || [],
                        })
                      }
                    >
                      Editar território
                    </button>
                  </td>
                  <td data-rotulo="Guerreiro">
                    <select
                      className="entrada"
                      style={{ padding: "5px 8px" }}
                      value={e.guerreiro_id || ""}
                      onChange={(ev) =>
                        enviar(
                          "PUT",
                          {
                            tipo: "equipe",
                            id: e.id,
                            guerreiro_id: ev.target.value || null,
                          },
                          "Guerreiro da equipe alterado",
                        )
                      }
                    >
                      <option value="">—</option>
                      {guerreiros.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="num" data-rotulo="Formiguinhas">
                    {e.formiguinhas}
                  </td>
                  <td className="num" data-rotulo="Pessoas">
                    {e.pessoas}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form
            className="acoes"
            style={{ marginTop: 12 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await enviar("POST", { tipo: "equipe", ...eq }, "Equipe criada")
              )
                setEq({ nome: "", regiao: "", guerreiro_id: "" });
            }}
          >
            <input
              className="entrada"
              style={{ maxWidth: 170 }}
              placeholder="Nova equipe"
              value={eq.nome}
              onChange={(e) => setEq({ ...eq, nome: e.target.value })}
              required
            />
            <input
              className="entrada"
              style={{ maxWidth: 170 }}
              placeholder="Região/bairros"
              value={eq.regiao}
              onChange={(e) => setEq({ ...eq, regiao: e.target.value })}
            />
            <button className="btn">Adicionar</button>
          </form>
          {territorio && (
            <div
              style={{
                background: "#f3f5f8",
                padding: 12,
                borderRadius: 10,
                marginTop: 12,
              }}
            >
              <b>Território da {territorio.nome}</b>
              <p className="fraco" style={{ margin: "4px 0 8px" }}>
                Pessoas desses bairros sem Guerreiro são vinculadas ao Guerreiro
                da equipe.
              </p>
              <div className="chips">
                {bairros.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`chip ${territorio.ids.includes(b.id) ? "marcado" : ""}`}
                    style={{ fontSize: 13, padding: "3px 10px" }}
                    onClick={() =>
                      setTerritorio((t) => ({
                        ...t,
                        ids: t.ids.includes(b.id)
                          ? t.ids.filter((x) => x !== b.id)
                          : [...t.ids, b.id],
                      }))
                    }
                  >
                    {b.nome}
                  </button>
                ))}
              </div>
              <div className="acoes" style={{ marginTop: 10 }}>
                <button
                  className="btn primario pequeno"
                  onClick={async () => {
                    if (
                      await enviar(
                        "PUT",
                        {
                          tipo: "equipe",
                          id: territorio.id,
                          bairros_ids: territorio.ids,
                        },
                        "Território salvo e pessoas vinculadas",
                      )
                    )
                      setTerritorio(null);
                  }}
                >
                  Salvar território
                </button>
                <button
                  className="btn pequeno"
                  onClick={() => setTerritorio(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
          <p className="fraco">
            Hierarquia do MVP: Coordenação → Guerreiro → formiguinha (até 3
            níveis).
          </p>
        </div>

        <div className="card">
          <h2>Categorias de demanda</h2>
          <div className="chips">
            {d?.categorias.map((c) => (
              <button
                key={c.id}
                className={`chip ${c.ativa ? "marcado" : ""}`}
                title={
                  c.ativa ? "Clique para desativar" : "Clique para reativar"
                }
                onClick={() =>
                  enviar(
                    "PUT",
                    { tipo: "categoria", id: c.id, ativa: !c.ativa },
                    "Categoria atualizada",
                  )
                }
              >
                {c.nome}
              </button>
            ))}
          </div>
          <form
            className="acoes"
            style={{ marginTop: 12 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await enviar(
                  "POST",
                  { tipo: "categoria", nome: cat },
                  "Categoria adicionada",
                )
              )
                setCat("");
            }}
          >
            <input
              className="entrada"
              style={{ maxWidth: 220 }}
              placeholder="Nova categoria"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
              required
            />
            <button className="btn">Adicionar</button>
          </form>

          <h2 style={{ marginTop: 22 }}>Órgãos</h2>
          {d?.orgaos.map((o) => (
            <div key={o.id} className="fraco">
              {o.nome} · {o.esfera}
            </div>
          ))}
          <form
            className="acoes"
            style={{ marginTop: 12 }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await enviar(
                  "POST",
                  { tipo: "orgao", ...org },
                  "Órgão adicionado",
                )
              )
                setOrg({ nome: "", esfera: "municipal", contato: "" });
            }}
          >
            <input
              className="entrada"
              style={{ maxWidth: 200 }}
              placeholder="Novo órgão"
              value={org.nome}
              onChange={(e) => setOrg({ ...org, nome: e.target.value })}
              required
            />
            <select
              className="entrada"
              style={{ maxWidth: 130 }}
              value={org.esfera}
              onChange={(e) => setOrg({ ...org, esfera: e.target.value })}
            >
              <option value="municipal">municipal</option>
              <option value="estadual">estadual</option>
              <option value="federal">federal</option>
            </select>
            <input
              className="entrada"
              style={{ maxWidth: 160 }}
              placeholder="Contato"
              value={org.contato}
              onChange={(e) => setOrg({ ...org, contato: e.target.value })}
            />
            <button className="btn">Adicionar</button>
          </form>
        </div>
      </div>
    </Layout>
  );
}
