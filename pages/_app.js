import { useEffect } from "react";
import "styles/globals.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { ProvedorSessao } from "components/Sessao.js";

export default function App({ Component, pageProps }) {
  // PWA: service worker para funcionar instalado no celular do Guerreiro
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return (
    <ProvedorSessao>
      <Component {...pageProps} />
    </ProvedorSessao>
  );
}
