import { useRef, useState } from "react";
import Head from "next/head";
import { api } from "components/cliente.js";
import { inicioDoPapel } from "components/Sessao.js";

// O selo de ambiente usa a mesma variável AMBIENTE do servidor que o menu
// lateral usa (ver /api/v1/me). Em produção, com AMBIENTE=Produção, o selo some.
export function getServerSideProps() {
  return { props: { ambiente: process.env.AMBIENTE || "Homologação" } };
}

// Login com dois fatores: e-mail + senha, depois o código de 6 dígitos do app autenticador.
export default function Login({ ambiente }) {
  const [etapa, setEtapa] = useState(1);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [digitos, setDigitos] = useState(["", "", "", "", "", ""]);
  const [configurar, setConfigurar] = useState(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [verSenha, setVerSenha] = useState(false);
  const refs = useRef([]);

  async function continuar(e) {
    e.preventDefault();
    setErro("");
    setEnviando(true);
    try {
      const r = await api("/auth/login", {
        metodo: "POST",
        corpo: { email, senha },
      });
      setConfigurar(r.configurar);
      setEtapa(2);
      setTimeout(() => refs.current[0]?.focus(), 50);
    } catch (e2) {
      setErro(e2.message);
    } finally {
      setEnviando(false);
    }
  }

  async function entrar(e) {
    e?.preventDefault();
    setErro("");
    setEnviando(true);
    try {
      const r = await api("/auth/verificar", {
        metodo: "POST",
        corpo: { codigo: digitos.join("") },
      });
      window.location.href = inicioDoPapel(r.papel);
    } catch (e2) {
      setErro(e2.message);
      setDigitos(["", "", "", "", "", ""]);
      refs.current[0]?.focus();
    } finally {
      setEnviando(false);
    }
  }

  function digitar(i, valor) {
    const limpo = valor.replace(/\D/g, "");
    const novo = [...digitos];
    if (limpo.length > 1) {
      // colou o código inteiro
      limpo
        .slice(0, 6)
        .split("")
        .forEach((d, k) => (novo[k] = d));
      setDigitos(novo);
      refs.current[Math.min(limpo.length, 5)]?.focus();
      return;
    }
    novo[i] = limpo;
    setDigitos(novo);
    if (limpo && i < 5) refs.current[i + 1]?.focus();
  }

  return (
    <>
      <Head>
        <title>Entrar · Base Territorial</title>
      </Head>
      <div className="login-pagina">
        {etapa === 1 ? (
          <form className="login-card" onSubmit={continuar}>
            <div className="login-marca">
              {/* SVG estático: não há o que otimizar com next/image */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icone.svg" alt="" width={40} height={40} />
              <div>
                <b>Base Territorial</b>
                <small className="muted">Acesso restrito à equipe</small>
              </div>
              {ambiente && ambiente !== "Produção" && (
                <span className="selo-ambiente">{ambiente}</span>
              )}
            </div>
            <div className="etapa">ETAPA 1 DE 2</div>
            <h1>Entrar</h1>
            <div className="grade" style={{ gap: 14 }}>
              <label className="campo">
                <span>E-mail</span>
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </label>
              <label className="campo">
                <span>Senha</span>
                <div className="senha-campo">
                  <input
                    type={verSenha ? "text" : "password"}
                    autoComplete="current-password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="btn pequeno"
                    onClick={() => setVerSenha((v) => !v)}
                    aria-label={verSenha ? "Esconder senha" : "Mostrar senha"}
                  >
                    {verSenha ? "Esconder" : "Mostrar"}
                  </button>
                </div>
              </label>
              {erro && <div className="erro-msg">{erro}</div>}
              <button className="btn primario grande" disabled={enviando}>
                {enviando ? "Verificando…" : "Continuar"}
              </button>
              <p className="muted ajuda">
                Problemas para entrar? Fale com a coordenação.
              </p>
            </div>
          </form>
        ) : (
          <form className="login-card" onSubmit={entrar}>
            <div className="etapa">ETAPA 2 DE 2</div>
            <h1>Código de verificação</h1>
            {configurar ? (
              <div className="muted" style={{ fontSize: 14 }}>
                <p style={{ marginTop: 0 }}>
                  Primeiro acesso: cadastre este segredo no seu app autenticador
                  (Google Authenticator, Authy…) e digite o código gerado.
                </p>
                <p>
                  <code
                    style={{
                      wordBreak: "break-all",
                      fontSize: 15,
                      color: "#16191f",
                    }}
                  >
                    {configurar.segredo}
                  </code>
                </p>
                <p>
                  <a href={configurar.uri}>Abrir no app autenticador</a>
                </p>
              </div>
            ) : (
              <p className="muted" style={{ marginTop: 0 }}>
                Digite o código de 6 dígitos do seu app autenticador.
              </p>
            )}
            <div className="digitos">
              {digitos.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => (refs.current[i] = el)}
                  inputMode="numeric"
                  autoComplete={i === 0 ? "one-time-code" : "off"}
                  maxLength={6}
                  value={d}
                  className={d ? "preenchido" : ""}
                  aria-label={`Dígito ${i + 1}`}
                  onChange={(e) => digitar(i, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Backspace" && !digitos[i] && i > 0)
                      refs.current[i - 1]?.focus();
                  }}
                />
              ))}
            </div>
            {erro && (
              <div className="erro-msg" style={{ marginBottom: 12 }}>
                {erro}
              </div>
            )}
            <button
              className="btn primario grande"
              disabled={enviando || digitos.join("").length !== 6}
            >
              Entrar
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "100%", marginTop: 10, border: 0 }}
              onClick={() => setEtapa(1)}
            >
              Voltar
            </button>
          </form>
        )}
      </div>
    </>
  );
}
