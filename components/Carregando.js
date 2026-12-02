// Aviso de "carregando" usado nas telas enquanto a API ainda não respondeu.
export default function Carregando({ texto = "Carregando…" }) {
  return (
    <div className="vazio carregando" role="status" aria-live="polite">
      <span className="girando" aria-hidden="true" />
      {texto}
    </div>
  );
}
