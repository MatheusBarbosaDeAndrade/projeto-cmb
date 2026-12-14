// Apoio dos testes de contrato: confere se um objeto da resposta tem
// exatamente os campos do esquema (nem a mais, nem a menos), cada um no tipo
// esperado.
//
// Tipos: "string", "number", "boolean", "array", "objeto" e "data" (texto em
// ISO 8601, como os timestamptz e as datas YYYY-MM-DD). Para aceitar mais de
// um, separe com "|": "string|null".
//
// Ex.: conferirContrato(corpo, { id: "number", nome: "string", criado_em: "data" })
// Em caso de erro, o diff do Jest mostra o campo e o tipo que veio.

const DATA_ISO =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2}))?$/;

function tipoDe(valor) {
  if (valor === null) return "null";
  if (Array.isArray(valor)) return "array";
  if (typeof valor === "object") return "objeto";
  if (typeof valor === "string" && DATA_ISO.test(valor)) return "data";
  return typeof valor;
}

function aceita(tipoReal, esperado) {
  const aceitos = esperado.split("|");
  // Uma data também é texto: "string" aceita datas.
  return (
    aceitos.includes(tipoReal) ||
    (tipoReal === "data" && aceitos.includes("string"))
  );
}

export function conferirContrato(obj, esquema) {
  expect(tipoDe(obj)).toBe("objeto");
  const real = {};
  for (const [campo, valor] of Object.entries(obj)) {
    const tipo = tipoDe(valor);
    const esperado = esquema[campo];
    real[campo] = esperado && aceita(tipo, esperado) ? esperado : tipo;
  }
  expect(real).toEqual(esquema);
}
