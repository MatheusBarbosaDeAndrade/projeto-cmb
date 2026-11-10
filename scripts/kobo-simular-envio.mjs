// Simula o REST Service do Kobo: manda UM envio no mesmo formato JSON para o
// webhook da API (útil para ensaiar a demo sem celular).
// Uso: npm run kobo:simular -- [url-base] [bairro]
//   ex.: npm run kobo:simular -- http://localhost:3000 Jurunas

import crypto from "node:crypto";

const base = process.argv[2] || "http://localhost:3000";
const bairro = process.argv[3] || "Jurunas";
const token = process.env.KOBO_WEBHOOK_TOKEN || "";
const agora = new Date();

const payload = {
  _id: Math.floor(Math.random() * 1e9),
  "formhub/uuid": "simulado",
  "meta/instanceID": `uuid:${crypto.randomUUID()}`,
  _submitted_by: "f07_jurunas",
  _submission_time: agora.toISOString().replace("Z", ""),
  start: new Date(agora.getTime() - 7 * 60000).toISOString(),
  end: agora.toISOString(),
  _geolocation: [
    -1.4702 + (Math.random() - 0.5) * 0.003,
    -48.4951 + (Math.random() - 0.5) * 0.003,
  ],
  _attachments: [],
  _validation_status: {},
  "pessoa/nome": "Cidadão Demonstração Kobo",
  "pessoa/cpf": "",
  "pessoa/telefone": "(91) 99876-5432",
  "endereco/endereco": "Rua Exemplo, 250",
  "endereco/municipio": "belem",
  "endereco/bairro": bairro,
  consentimento: "sim",
  tem_demanda: "sim",
  demanda_categoria: "iluminacao",
  demanda_descricao: "Poste apagado em frente à casa",
};

const resp = await fetch(
  `${base}/api/v1/kobo/webhook?formulario=cadastro&token=${encodeURIComponent(token)}`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  },
);
console.log(resp.status, await resp.text());
