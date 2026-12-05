import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import Layout from "components/Layout.js";
import Carregando from "components/Carregando.js";
import { useSessao } from "components/Sessao.js";
import { api, fmt } from "components/cliente.js";

const CAMADAS = [
  ["votos", "Votos"],
  ["secoes", "Seções"],
  ["cadastros", "Cadastros"],
  ["trabalho_rua", "Trabalho de rua"],
  ["demandas", "Demandas"],
  ["prioridade", "Prioridade"],
];
const PERIODOS = [
  ["todos", "Todo o período"],
  ["3m", "Últimos 3 meses"],
  ["6m", "Últimos 6 meses"],
  ["1a", "Último ano"],
  ["antigos", "Mais antigos (> 1 ano)"],
  ["intervalo", "Intervalo livre…"],
];
const COR_CLASSIF = {
  Reduto: "#1f5fae",
  Recuperar: "#c2410c",
  Base: "#15803d",
  Expandir: "#7c3aed",
  Manter: "#64748b",
};
const PALETA_COLETORES = [
  "#e11d48",
  "#2563eb",
  "#16a34a",
  "#9333ea",
  "#ea580c",
  "#0891b2",
  "#ca8a04",
  "#4f46e5",
];

// Tela 3 · Mapa de Belém (71 bairros) + ficha do bairro + lista de prioridades.
// Pergunta que o mapa responde: onde a perda de voto coincide com base cadastrada
// fraca ou envelhecida.
export default function Mapa() {
  const { sessao } = useSessao() || {};
  const pode = sessao?.pode || {};
  const [listas, setListas] = useState(null);
  const [f, setF] = useState({
    eleicao: "2022|2026|7|15615",
    periodo: "todos",
    de: "",
    ate: "",
    equipe: "",
    origens: null,
    ponderar: false,
    dem_status: "",
    dem_categoria: "",
    dias: "30",
  });
  const [camadas, setCamadas] = useState({
    votos: true,
    secoes: false,
    cadastros: false,
    trabalho_rua: false,
    demandas: false,
    prioridade: true,
  });
  const [dados, setDados] = useState(null);
  const [bairroSel, setBairroSel] = useState(null);
  const [ficha, setFicha] = useState(null);
  // Qual consulta já respondeu: enquanto não for a atual, está carregando.
  const [respostaMapa, setRespostaMapa] = useState({ qs: null, erro: "" });
  const [fichaRespondida, setFichaRespondida] = useState(null);
  const mapaRef = useRef(null);
  const divRef = useRef(null);
  const [mapaPronto, setMapaPronto] = useState(false);

  useEffect(() => {
    if (sessao)
      api("/listas").then((l) => {
        setListas(l);
        setF((x) => ({ ...x, origens: l.origens.map((o) => o.id) }));
      });
  }, [sessao]);

  const eleicoes = useMemo(() => {
    if (!listas) return [];
    // Pares de eleições do mesmo cargo para comparar (candidatos acompanhados)
    const out = [];
    const porCand = {};
    for (const c of listas.candidatos)
      (porCand[`${c.numero}|${c.cargo}`] ||= []).push(c);
    for (const lista of Object.values(porCand)) {
      const anos = lista.map((c) => c.ano).sort();
      for (let i = 0; i < anos.length; i++)
        for (let j = i + 1; j < anos.length; j++) {
          const c = lista[0];
          out.push({
            valor: `${anos[i]}|${anos[j]}|${c.cargo}|${c.numero}`,
            rotulo: `${anos[i]} × ${anos[j]} · ${listas.cargos[c.cargo]} · ${c.nome}`,
          });
        }
    }
    return out.sort((a, b) => b.valor.localeCompare(a.valor));
  }, [listas]);

  const qs = useMemo(() => {
    const [anoA, anoB, cargo, candidato] = f.eleicao.split("|");
    const p = {
      anoA,
      anoB,
      cargo,
      candidato,
      periodo: f.periodo,
      equipe: f.equipe,
      dem_status: f.dem_status,
      dem_categoria: f.dem_categoria,
      dias: f.dias,
    };
    if (f.periodo === "intervalo") Object.assign(p, { de: f.de, ate: f.ate });
    if (f.origens && listas && f.origens.length !== listas.origens.length)
      p.origens = f.origens.join(",") || "0";
    if (f.ponderar) p.ponderar = "1";
    return new URLSearchParams(
      Object.entries(p).filter(([, v]) => v),
    ).toString();
  }, [f, listas]);

  const carregandoMapa = respostaMapa.qs !== qs;
  const erro = carregandoMapa ? "" : respostaMapa.erro;
  const consultaFicha = bairroSel ? `${bairroSel}?${qs}` : null;
  const carregandoFicha =
    consultaFicha !== null && fichaRespondida !== consultaFicha;

  // Carrega os bairros com os filtros
  useEffect(() => {
    if (!sessao || !f.origens) return;
    let atual = true; // vira false quando os filtros mudam de novo
    api(`/mapa/bairros?${qs}`)
      .then((d) => {
        if (!atual) return;
        setDados(d);
        setRespostaMapa({ qs, erro: "" });
      })
      .catch((e) => atual && setRespostaMapa({ qs, erro: e.message }));
    return () => {
      atual = false;
    };
  }, [qs, sessao, f.origens]);

  // Ficha do bairro
  useEffect(() => {
    if (!consultaFicha) return;
    let atual = true;
    api(`/mapa/bairros/${consultaFicha}`)
      .then((d) => atual && setFicha(d))
      .catch(() => {})
      .finally(() => atual && setFichaRespondida(consultaFicha));
    return () => {
      atual = false;
    };
  }, [consultaFicha]);

  // Inicializa o MapLibre (OpenStreetMap)
  useEffect(() => {
    if (!divRef.current || mapaRef.current) return;
    let cancelado = false;
    import("maplibre-gl").then(({ default: maplibregl }) => {
      if (cancelado) return;
      const mapa = new maplibregl.Map({
        container: divRef.current,
        style: {
          version: 8,
          glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap",
            },
          },
          layers: [
            {
              id: "osm",
              type: "raster",
              source: "osm",
              paint: { "raster-saturation": -0.6, "raster-opacity": 0.85 },
            },
          ],
        },
        center: [-48.47, -1.4],
        zoom: 10.6,
      });
      mapa.addControl(
        new maplibregl.NavigationControl({ showCompass: false }),
        "top-right",
      );
      mapa.__maplibregl = maplibregl;
      mapa.on("load", () => {
        mapaRef.current = mapa;
        setMapaPronto(true);
      });
    });
    return () => {
      cancelado = true;
    };
  }, [sessao]);

  // Desenha as camadas de bairro
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapaPronto || !dados) return;
    const fonte = mapa.getSource("bairros");
    const fc = { type: "FeatureCollection", features: dados.features };
    const centros = {
      type: "FeatureCollection",
      features: dados.features.map((x) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [x.properties.cx, x.properties.cy],
        },
        properties: x.properties,
      })),
    };
    if (fonte) {
      fonte.setData(fc);
      mapa.getSource("centros").setData(centros);
      return;
    }
    mapa.addSource("bairros", { type: "geojson", data: fc, promoteId: "id" });
    mapa.addSource("centros", { type: "geojson", data: centros });
    mapa.addLayer({
      id: "bairros-fill",
      type: "fill",
      source: "bairros",
      paint: { "fill-color": "#e8ecf1", "fill-opacity": 0.78 },
    });
    mapa.addLayer({
      id: "bairros-linha",
      type: "line",
      source: "bairros",
      paint: { "line-color": "#ffffff", "line-width": 1 },
    });
    mapa.addLayer({
      id: "bairros-prioridade",
      type: "line",
      source: "bairros",
      paint: {
        "line-color": [
          "match",
          ["get", "classificacao"],
          ...Object.entries(COR_CLASSIF).flat(),
          "#64748b",
        ],
        "line-width": ["match", ["get", "classificacao"], "Recuperar", 3, 1.6],
        "line-dasharray": [2, 1.2],
      },
    });
    mapa.addLayer({
      id: "bairros-sel",
      type: "line",
      source: "bairros",
      paint: {
        "line-color": "#141820",
        "line-width": [
          "case",
          ["boolean", ["feature-state", "sel"], false],
          3.5,
          0,
        ],
      },
    });
    mapa.addLayer({
      id: "demandas-bairro",
      type: "circle",
      source: "centros",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["+", ["get", "demandas_abertas"], ["get", "demandas_resolvidas"]],
          0,
          0,
          1,
          6,
          20,
          20,
        ],
        "circle-color": [
          "case",
          [">", ["get", "demandas_atrasadas"], 0],
          "#c2410c",
          [">", ["get", "demandas_abertas"], ["get", "demandas_resolvidas"]],
          "#f59e0b",
          "#15803d",
        ],
        "circle-opacity": 0.8,
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 1.5,
      },
    });
    mapa.addLayer({
      id: "rotulos",
      type: "symbol",
      source: "centros",
      minzoom: 11.5,
      layout: {
        "text-field": ["get", "nome"],
        "text-size": 11,
        "text-font": ["Open Sans Regular"],
      },
      paint: {
        "text-color": "#16191f",
        "text-halo-color": "#fff",
        "text-halo-width": 1.2,
      },
    });

    const popup = new mapa.__maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
    });
    mapa.on("mousemove", "bairros-fill", (e) => {
      mapa.getCanvas().style.cursor = "pointer";
      const p = e.features[0].properties;
      popup
        .setLngLat(e.lngLat)
        .setHTML(
          `<b>${p.nome}</b><br/>Votos ${p.votos_a} → ${p.votos_b} (${p.variacao > 0 ? "+" : ""}${p.variacao})<br/>Cadastros: ${p.cadastros} · ${p.cadastros_por_mil}/mil<br/>Demandas: ${p.demandas_abertas} abertas · ${p.demandas_resolvidas} resolvidas`,
        )
        .addTo(mapa);
    });
    mapa.on("mouseleave", "bairros-fill", () => {
      mapa.getCanvas().style.cursor = "";
      popup.remove();
    });
    mapa.on("click", "bairros-fill", (e) =>
      setBairroSel(e.features[0].properties.id),
    );
  }, [dados, mapaPronto]);

  // Estilo da camada de bairros conforme a camada ativa (Votos ou Cadastros)
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapaPronto || !mapa.getLayer("bairros-fill") || !dados) return;
    if (camadas.cadastros && !camadas.votos) {
      const max = Math.max(
        ...dados.features.map((x) => x.properties.cadastros_por_mil),
        1,
      );
      mapa.setPaintProperty("bairros-fill", "fill-color", [
        "interpolate",
        ["linear"],
        ["get", "cadastros_por_mil"],
        0,
        "#f1f5f9",
        max * 0.25,
        "#c7d9ef",
        max * 0.6,
        "#5b8fd1",
        max,
        "#1f4f8f",
      ]);
    } else if (camadas.votos) {
      mapa.setPaintProperty("bairros-fill", "fill-color", [
        "case",
        ["==", ["get", "variacao_pct"], null],
        "#e8ecf1",
        [
          "interpolate",
          ["linear"],
          ["get", "variacao_pct"],
          -45,
          "#e57a3c",
          -25,
          "#f4a774",
          -12,
          "#fbd7bf",
          -4,
          "#e8ecf1",
          4,
          "#e8ecf1",
          15,
          "#c7d9ef",
          35,
          "#8db2e2",
        ],
      ]);
    } else mapa.setPaintProperty("bairros-fill", "fill-color", "#e8ecf1");
    mapa.setLayoutProperty(
      "bairros-prioridade",
      "visibility",
      camadas.prioridade ? "visible" : "none",
    );
    mapa.setLayoutProperty(
      "demandas-bairro",
      "visibility",
      camadas.demandas ? "visible" : "none",
    );
  }, [camadas, dados, mapaPronto]);

  // Seleção do bairro
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapaPronto || !mapa.getSource("bairros")) return;
    mapa.removeFeatureState({ source: "bairros" });
    if (bairroSel)
      mapa.setFeatureState({ source: "bairros", id: bairroSel }, { sel: true });
  }, [bairroSel, mapaPronto, dados]);

  // Camadas de pontos
  const carregarPontos = useCallback(
    async (camada, id, desenhar) => {
      const mapa = mapaRef.current;
      if (!mapaPronto) return;
      const ativa = camadas[camada === "cadastros_pts" ? "cadastros" : camada];
      if (!ativa) {
        if (mapa.getLayer(id)) mapa.setLayoutProperty(id, "visibility", "none");
        if (mapa.getLayer(`${id}-calor`))
          mapa.setLayoutProperty(`${id}-calor`, "visibility", "none");
        return;
      }
      try {
        const dadosPts = await api(
          `/mapa/pontos?camada=${camada === "cadastros_pts" ? "cadastros" : camada}&${qs}`,
        );
        if (mapa.getSource(id)) mapa.getSource(id).setData(dadosPts);
        else {
          mapa.addSource(id, { type: "geojson", data: dadosPts });
          desenhar(mapa, id);
        }
        if (mapa.getLayer(id))
          mapa.setLayoutProperty(id, "visibility", "visible");
        if (mapa.getLayer(`${id}-calor`))
          mapa.setLayoutProperty(`${id}-calor`, "visibility", "visible");
      } catch {
        /* perfil sem acesso a pontos individuais */
      }
    },
    [camadas, qs, mapaPronto],
  );

  useEffect(() => {
    carregarPontos("secoes", "pt-secoes", (m, id) => {
      m.addLayer({
        id,
        type: "circle",
        source: id,
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["get", "votos"],
            0,
            2,
            50,
            6,
            200,
            14,
            500,
            22,
          ],
          "circle-color": "#1f5fae",
          "circle-opacity": 0.55,
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 1,
        },
      });
      popupPontos(
        m,
        id,
        (p) =>
          `<b>${p.nome}</b><br/>Zona ${p.zona} · ${p.secoes} seções<br/>Votos: ${p.votos} · aptos: ${p.aptos}<br/>Cadastros com seção: ${p.cadastros}`,
      );
    });
    carregarPontos("trabalho_rua", "pt-rua", (m, id) => {
      m.addLayer({
        id,
        type: "circle",
        source: id,
        paint: {
          "circle-radius": 5,
          "circle-color": [
            "match",
            ["get", "coletor"],
            "F-07",
            PALETA_COLETORES[0],
            "F-03",
            PALETA_COLETORES[1],
            "F-12",
            PALETA_COLETORES[2],
            "F-21",
            PALETA_COLETORES[3],
            PALETA_COLETORES[4],
          ],
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 1.2,
          "circle-opacity": [
            "match",
            ["get", "status_validacao"],
            "nao_aprovado",
            0.3,
            0.9,
          ],
        },
      });
      popupPontos(
        m,
        id,
        (p) =>
          `<b>Visita ${p.quando}</b><br/>Formiguinha ${p.coletor} · ${p.equipe || "sem equipe"}<br/>Guerreiro: ${p.guerreiro || "—"}<br/>Kobo: ${p.status_validacao.replace("_", " ")}${p.gerou_cadastro ? " · gerou cadastro" : ""}`,
      );
    });
    carregarPontos("demandas", "pt-demandas", (m, id) => {
      m.addLayer({
        id,
        type: "circle",
        source: id,
        paint: {
          "circle-radius": 4.5,
          "circle-color": [
            "case",
            ["get", "atrasada"],
            "#c2410c",
            [
              "in",
              ["get", "status"],
              ["literal", ["resolvida", "nao_atendida"]],
            ],
            "#15803d",
            "#f59e0b",
          ],
          "circle-stroke-color": "#141820",
          "circle-stroke-width": 0.8,
        },
      });
      popupPontos(
        m,
        id,
        (p) =>
          `<b>#${p.protocolo}</b> · ${p.categoria}<br/>${p.titulo}<br/>${p.status.replace("_", " ")}${p.atrasada ? " · <b>atrasada</b>" : ""}`,
      );
    });
    if (pode.mapaCompleto)
      carregarPontos("cadastros_pts", "pt-cadastros", (m, id) => {
        m.addLayer(
          {
            id: `${id}-calor`,
            type: "heatmap",
            source: id,
            maxzoom: 15,
            paint: {
              "heatmap-weight": ["coalesce", ["get", "peso"], 1],
              "heatmap-radius": 14,
              "heatmap-opacity": 0.65,
            },
          },
          "rotulos",
        );
      });
  }, [carregarPontos, pode.mapaCompleto]);

  const toggleOrigem = (id) =>
    setF((x) => ({
      ...x,
      origens: x.origens.includes(id)
        ? x.origens.filter((o) => o !== id)
        : [...x.origens, id],
    }));
  const moving = listas?.origens.find((o) => o.nome === "Moving");
  const isolado =
    moving && f.origens?.length === 1 && f.origens[0] === moving.id;
  const [anoA, anoB] = f.eleicao.split("|");
  const conferencia =
    dados &&
    (() => {
      const nomes = ["Pedreira", "Jurunas", "Terra Firme", "Cabanagem"];
      const soma = dados.features
        .filter((x) => nomes.includes(x.properties.nome))
        .reduce((s, x) => s + x.properties.variacao, 0);
      return {
        soma,
        totalA: dados.totais.votos_a,
        totalB: dados.totais.votos_b,
      };
    })();

  return (
    <Layout titulo="Mapa" exige="verMapa">
      <div className="cabecalho">
        <h1>Mapa de Belém · {dados?.features.length ?? 71} bairros</h1>
        <div className="acoes" style={{ alignItems: "flex-end" }}>
          <label className="campo">
            <span>Eleição</span>
            <select
              className="entrada"
              value={f.eleicao}
              onChange={(e) => setF({ ...f, eleicao: e.target.value })}
            >
              {eleicoes.map((e) => (
                <option key={e.valor} value={e.valor}>
                  {e.rotulo}
                </option>
              ))}
            </select>
          </label>
          <label className="campo">
            <span>Período do cadastro</span>
            <select
              className="entrada"
              value={f.periodo}
              onChange={(e) => setF({ ...f, periodo: e.target.value })}
            >
              {PERIODOS.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          {f.periodo === "intervalo" && (
            <>
              <label className="campo">
                <span>De</span>
                <input
                  className="entrada"
                  type="date"
                  value={f.de}
                  onChange={(e) => setF({ ...f, de: e.target.value })}
                />
              </label>
              <label className="campo">
                <span>Até</span>
                <input
                  className="entrada"
                  type="date"
                  value={f.ate}
                  onChange={(e) => setF({ ...f, ate: e.target.value })}
                />
              </label>
            </>
          )}
          <label className="campo">
            <span>Equipe</span>
            <select
              className="entrada"
              value={f.equipe}
              onChange={(e) => setF({ ...f, equipe: e.target.value })}
              disabled={!pode.mapaCompleto}
            >
              {pode.mapaCompleto && <option value="">Todas as equipes</option>}
              {listas?.equipes.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="chips" style={{ marginBottom: 14 }}>
        <span className="muted">Origem:</span>
        {listas?.origens.map((o) => (
          <button
            key={o.id}
            className={`chip ${f.origens?.includes(o.id) ? (o.nome === "Moving" ? "forte" : "marcado") : ""}`}
            onClick={() => toggleOrigem(o.id)}
            title={`peso ${o.peso}`}
          >
            {o.nome}
            {o.nome === "Moving" ? " ★" : ""}
          </button>
        ))}
        {moving && (
          <button
            className="chip"
            onClick={() =>
              setF({
                ...f,
                origens: isolado
                  ? listas.origens.map((o) => o.id)
                  : [moving.id],
              })
            }
          >
            {isolado ? "Mostrar todas" : "Isolar Moving"}
          </button>
        )}
        <label
          className="chip"
          style={{ display: "inline-flex", gap: 6, alignItems: "center" }}
          title="Cadastros por mil ponderados pelo peso de cada origem (Moving = peso próprio)"
        >
          <input
            type="checkbox"
            checked={f.ponderar}
            onChange={(e) => setF({ ...f, ponderar: e.target.checked })}
          />{" "}
          ponderar por peso
        </label>
        <span className="separador-v" />
        <span className="muted">Camadas:</span>
        {CAMADAS.map(([k, v]) => (
          <button
            key={k}
            className={`chip camada ${camadas[k] ? "marcado" : ""}`}
            onClick={() =>
              setCamadas((c) => ({
                ...c,
                [k]: !c[k],
                ...(k === "votos" && !c.votos ? { cadastros: false } : {}),
                ...(k === "cadastros" && !c.cadastros ? { votos: false } : {}),
              }))
            }
          >
            {v}
          </button>
        ))}
      </div>
      {camadas.demandas && (
        <div className="chips" style={{ marginBottom: 14 }}>
          <span className="muted">Demandas:</span>
          <select
            className="entrada"
            style={{ maxWidth: 180 }}
            value={f.dem_status}
            onChange={(e) => setF({ ...f, dem_status: e.target.value })}
          >
            <option value="">Abertas e resolvidas</option>
            <option value="abertas">Só abertas</option>
            <option value="resolvidas">Só encerradas</option>
            {listas &&
              Object.entries(listas.status).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
          <select
            className="entrada"
            style={{ maxWidth: 180 }}
            value={f.dem_categoria}
            onChange={(e) => setF({ ...f, dem_categoria: e.target.value })}
          >
            <option value="">Todas as categorias</option>
            {listas?.categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
      )}
      {camadas.trabalho_rua && (
        <div className="chips" style={{ marginBottom: 14 }}>
          <span className="muted">Trabalho de rua:</span>
          <select
            className="entrada"
            style={{ maxWidth: 180 }}
            value={f.dias}
            onChange={(e) => setF({ ...f, dias: e.target.value })}
          >
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
          </select>
          <span className="fraco">
            cor = formiguinha · transparente = não aprovado no Kobo
          </span>
        </div>
      )}
      {erro && (
        <div className="erro-msg" style={{ marginBottom: 12 }}>
          {erro}
        </div>
      )}

      <div
        className="grade"
        style={{
          gridTemplateColumns: "minmax(0, 2.1fr) minmax(300px, 1fr)",
          alignItems: "start",
        }}
        id="grade-mapa"
      >
        <div className="mapa-area">
          {carregandoMapa && (
            <div className="mapa-carregando">
              <Carregando texto="Carregando dados do mapa…" />
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
            className="muted"
          >
            <span>
              {camadas.cadastros && !camadas.votos
                ? `Cadastros por mil eleitores${f.ponderar ? " (ponderado)" : ""}`
                : `Variação de votos ${anoA} → ${anoB} por bairro`}
            </span>
            <span className="fraco">
              MapLibre · OpenStreetMap · polígonos{" "}
              {dados?.features
                ? "esquemáticos até carregar a malha oficial"
                : ""}
            </span>
          </div>
          <div ref={divRef} className="mapa-canvas" />
          <div className="legenda">
            {camadas.cadastros && !camadas.votos ? (
              <>
                <span>
                  <i
                    style={{
                      background: "#f1f5f9",
                      border: "1px solid #d5dae2",
                    }}
                  />
                  Poucos
                </span>
                <span>
                  <i style={{ background: "#c7d9ef" }} />
                </span>
                <span>
                  <i style={{ background: "#5b8fd1" }} />
                </span>
                <span>
                  <i style={{ background: "#1f4f8f" }} />
                  Muitos cadastros/mil
                </span>
              </>
            ) : (
              <>
                <span>
                  <i style={{ background: "#e57a3c" }} />
                  Perda forte
                </span>
                <span>
                  <i style={{ background: "#fbd7bf" }} />
                  Perda leve
                </span>
                <span>
                  <i
                    style={{
                      background: "#e8ecf1",
                      border: "1px solid #d5dae2",
                    }}
                  />
                  Estável
                </span>
                <span>
                  <i style={{ background: "#8db2e2" }} />
                  Ganho
                </span>
              </>
            )}
            {camadas.prioridade && (
              <span>
                <i
                  style={{
                    border: "2px dashed #c2410c",
                    background: "transparent",
                  }}
                />
                Classificação &quot;Recuperar&quot; (contorno = classificação)
              </span>
            )}
            {camadas.secoes && (
              <span>
                <i
                  style={{
                    background: "#1f5fae",
                    borderRadius: 99,
                    opacity: 0.6,
                  }}
                />
                Local de votação (tamanho = votos {anoB})
              </span>
            )}
            {camadas.demandas && (
              <span>
                <i style={{ background: "#c2410c", borderRadius: 99 }} />
                Atrasada{" "}
                <i
                  style={{
                    background: "#f59e0b",
                    borderRadius: 99,
                    marginLeft: 8,
                  }}
                />
                Aberta{" "}
                <i
                  style={{
                    background: "#15803d",
                    borderRadius: 99,
                    marginLeft: 8,
                  }}
                />
                Resolvida
              </span>
            )}
          </div>
        </div>

        <Ficha ficha={ficha} pode={pode} carregando={carregandoFicha} />
      </div>

      <div className="card" style={{ marginTop: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <h2>Lista de prioridades</h2>
          <span
            className="fraco"
            title="Cobertura recente = cadastros com último cadastro nos últimos 12 meses por mil eleitores, relativa ao bairro de maior cobertura"
          >
            Índice = perda de votos {anoA}→{anoB} × (1 − cobertura de cadastros
            recentes)
          </span>
        </div>
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>#</th>
                <th>Bairro</th>
                <th>Perda de votos</th>
                <th>Cobertura recente</th>
                <th className="so-largo">Idade média da base</th>
                <th>Demandas abertas</th>
                <th style={{ width: "22%" }}>Índice</th>
              </tr>
            </thead>
            <tbody>
              {dados?.prioridades.map((p, i) => (
                <tr
                  key={p.id}
                  onClick={() => setBairroSel(p.id)}
                  style={{
                    cursor: "pointer",
                    background:
                      p.id === bairroSel ? "var(--primaria-suave)" : undefined,
                  }}
                >
                  <td>{i + 1}</td>
                  <td>
                    <b>{p.nome}</b>{" "}
                    {p.classificacao && (
                      <span className="fraco">· {p.classificacao}</span>
                    )}
                  </td>
                  <td style={{ color: "var(--perigo)" }}>
                    {fmt.num(p.variacao)}
                  </td>
                  <td>{p.cobertura_recente}%</td>
                  <td className="so-largo">{p.idade_media_dias ?? "—"} dias</td>
                  <td>{p.demandas_abertas}</td>
                  <td>
                    <div className="barra" style={{ maxWidth: 180 }}>
                      <div
                        style={{
                          width: `${(p.indice / dados.prioridades[0].indice) * 100}%`,
                          background: "var(--perda-forte)",
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {conferencia && f.eleicao.startsWith("2022|2026|7|15615") && (
          <p className="fraco">
            Conferência: Pedreira + Jurunas + Terra Firme + Cabanagem ={" "}
            {fmt.num(conferencia.soma)} votos · Belém total:{" "}
            {fmt.num(conferencia.totalA)} ({anoA}) →{" "}
            {fmt.num(conferencia.totalB)} ({anoB})
          </p>
        )}
      </div>
      <style jsx>{`
        @media (max-width: 1100px) {
          :global(#grade-mapa) {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </Layout>
  );
}

function popupPontos(mapa, id, html) {
  const popup = new mapa.__maplibregl.Popup({ closeButton: false });
  mapa.on("mouseenter", id, (e) => {
    mapa.getCanvas().style.cursor = "pointer";
    popup
      .setLngLat(e.features[0].geometry.coordinates)
      .setHTML(html(e.features[0].properties))
      .addTo(mapa);
  });
  mapa.on("mouseleave", id, () => {
    mapa.getCanvas().style.cursor = "";
    popup.remove();
  });
}

function Ficha({ ficha, pode, carregando }) {
  if (carregando && !ficha)
    return (
      <div className="card ficha">
        <Carregando texto="Carregando ficha do bairro…" />
      </div>
    );
  if (!ficha)
    return (
      <div className="card ficha">
        <div className="fraco">Ficha do bairro</div>
        <p className="muted">
          Clique num bairro no mapa ou na lista de prioridades.
        </p>
      </div>
    );
  const totalOrigem =
    ficha.cadastros_por_origem.reduce((s, o) => s + o.n, 0) || 1;
  const c = ficha.cadastros;
  return (
    <div className="card ficha" aria-busy={carregando || undefined}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
        }}
      >
        <div>
          <div className="fraco">Ficha do bairro</div>
          <h2 style={{ fontSize: 26, margin: 0 }}>{ficha.bairro.nome}</h2>
          <div className="fraco">{ficha.bairro.regiao}</div>
        </div>
        {ficha.bairro.classificacao && (
          <span
            className={`etiqueta ${ficha.bairro.classificacao === "Recuperar" ? "laranja" : ""}`}
          >
            {ficha.bairro.classificacao}
          </span>
        )}
      </div>
      <div
        className="grade"
        style={{ gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}
      >
        <div className="kpi">
          <div className="rotulo">Votos {ficha.eleicao.anoA}</div>
          <div className="numero">{fmt.num(ficha.votos_a)}</div>
        </div>
        <div className="kpi">
          <div className="rotulo">Votos {ficha.eleicao.anoB}</div>
          <div className="numero">
            {fmt.num(ficha.votos_b)}{" "}
            {ficha.variacao_pct !== null && (
              <span
                style={{
                  fontSize: 14,
                  color: ficha.variacao < 0 ? "var(--perigo)" : "var(--ok)",
                }}
              >
                {ficha.variacao < 0 ? "▼" : "▲"} {Math.abs(ficha.variacao_pct)}%
              </span>
            )}
          </div>
        </div>
        <div className="kpi">
          <div className="rotulo">Cadastros</div>
          <div className="numero">{fmt.num(c.total)}</div>
        </div>
        <div className="kpi">
          <div className="rotulo">Cadastros / mil eleitores</div>
          <div className="numero">
            {String(ficha.cadastros_por_mil).replace(".", ",")}
          </div>
        </div>
        <div className="kpi">
          <div className="rotulo">Idade média da base</div>
          <div className="numero">{c.idade_media_dias ?? "—"} dias</div>
        </div>
        <div className="kpi">
          <div className="rotulo">Demandas</div>
          <div>
            <span className="numero">{ficha.demandas.abertas}</span> abertas ·{" "}
            {ficha.demandas.resolvidas} resolvidas
            {ficha.demandas.atrasadas > 0 && (
              <div style={{ color: "var(--perigo)", fontSize: 13 }}>
                {ficha.demandas.atrasadas} atrasadas
              </div>
            )}
          </div>
        </div>
      </div>

      <h3 style={{ marginTop: 18 }}>Cadastros por origem</h3>
      <div className="pilha-origem">
        {ficha.cadastros_por_origem.map((o) => (
          <div
            key={o.nome}
            title={`${o.nome}: ${o.n}`}
            style={{
              width: `${(o.n / totalOrigem) * 100}%`,
              background: o.cor || "#94a3b8",
            }}
          />
        ))}
      </div>
      <div className="chips" style={{ marginTop: 8, fontSize: 13, gap: 12 }}>
        {ficha.cadastros_por_origem.map((o) => (
          <span key={o.nome}>
            <span style={{ color: o.cor }}>■</span> {o.nome} {o.n}
          </span>
        ))}
      </div>

      <h3 style={{ marginTop: 18 }}>Cadastros por período</h3>
      <div
        className="grade"
        style={{ gridTemplateColumns: "repeat(4, 1fr)", gap: 6, fontSize: 13 }}
      >
        <div className="kpi" style={{ padding: 8 }}>
          3 meses
          <br />
          <b>{c.p3m}</b>
        </div>
        <div className="kpi" style={{ padding: 8 }}>
          6 meses
          <br />
          <b>{c.p6m}</b>
        </div>
        <div className="kpi" style={{ padding: 8 }}>
          1 ano
          <br />
          <b>{c.p1a}</b>
        </div>
        <div className="kpi" style={{ padding: 8 }}>
          Antigos
          <br />
          <b>{c.antigos}</b>
        </div>
      </div>
      <div className="fraco" style={{ marginTop: 6 }}>
        Visitas do trabalho de rua (30 dias): {ficha.visitas_30_dias}
      </div>

      <h3 style={{ marginTop: 18 }}>
        Seções do bairro ({ficha.secoes.length})
      </h3>
      <div style={{ maxHeight: 260, overflowY: "auto" }}>
        <table className="tabela" style={{ fontSize: 13.5 }}>
          <thead>
            <tr>
              <th>Zona/Seção</th>
              <th>Local</th>
              <th className="num">Votos</th>
              <th className="num">Aptos</th>
            </tr>
          </thead>
          <tbody>
            {ficha.secoes.map((s) => (
              <tr key={`${s.zona}-${s.secao}`}>
                <td>
                  {s.zona}/{s.secao}
                </td>
                <td style={{ fontSize: 12.5 }}>{s.local}</td>
                <td className="num">{s.votos}</td>
                <td className="num">{s.aptos}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!pode.mapaCompleto && (
        <p className="fraco">Você vê os cadastros agregados da sua equipe.</p>
      )}
    </div>
  );
}
