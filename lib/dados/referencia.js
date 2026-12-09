// Listas iniciais (editáveis depois pela coordenação).

export const ORIGENS = [
  { nome: "Moving", peso: 2, cor: "#1f5fae" },
  { nome: "Gabinete", peso: 1, cor: "#4a86c8" },
  { nome: "Campanha 2026", peso: 1, cor: "#7fa8dc" },
  { nome: "Kobo", peso: 1, cor: "#b3cdec" },
  { nome: "Base44", peso: 1, cor: "#8b95a5" },
  { nome: "SendPulse", peso: 1, cor: "#a7b0bd" },
  { nome: "Outros", peso: 1, cor: "#c9ced6" },
];

export const CATEGORIAS = [
  "Iluminação",
  "Pavimentação",
  "Saneamento",
  "Saúde",
  "Educação",
  "Documentação",
  "Assistência social",
  "Segurança",
  "Transporte",
  "Outros",
];

export const ORGAOS = [
  { nome: "SEURB — Secretaria de Urbanismo", esfera: "municipal", contato: "" },
  {
    nome: "SESMA — Secretaria Municipal de Saúde",
    esfera: "municipal",
    contato: "",
  },
  {
    nome: "SEMEC — Secretaria Municipal de Educação",
    esfera: "municipal",
    contato: "",
  },
  { nome: "SESAN — Saneamento", esfera: "municipal", contato: "" },
  {
    nome: "Equatorial Pará (iluminação/energia)",
    esfera: "estadual",
    contato: "",
  },
  {
    nome: "SESPA — Secretaria de Estado de Saúde",
    esfera: "estadual",
    contato: "",
  },
  {
    nome: "SEDUC — Secretaria de Estado de Educação",
    esfera: "estadual",
    contato: "",
  },
  { nome: "COSANPA", esfera: "estadual", contato: "" },
  { nome: "Polícia Federal (documentação)", esfera: "federal", contato: "" },
];

// Serviços/programas pelos quais uma demanda pode chegar, com seus polos de
// atendimento (a migração 007 cria os mesmos valores). Na tela, o polo tem
// ainda a opção "Outro", com o nome digitado.
export const SERVICOS = [
  {
    nome: "Instituto Moving",
    polos: [
      "Jurunas",
      "Pedreira",
      "Condor",
      "Catalina",
      "Cabanagem",
      "Icoaraci",
      "Pratinha",
    ],
  },
];

// Vínculo do solicitante com o serviço ("Origem" na tela)
export const VINCULOS_SERVICO = {
  aluno: "Aluno",
  participante: "Participante/Outros",
};

// Candidatos acompanhados, conferidos nos arquivos de candidatos do TSE.
// Dr. Wanderlan = 15615 (dep. estadual, cargo 7); Blenda Quaresma = 15615
// (vereadora em Belém, cargo 13, MDB, eleita em 2020 e 2024).
// Concorrentes: deputados estaduais mais votados em Belém em 2026 que também
// concorreram em 2022 (o mapa compara duas eleições do mesmo candidato; por isso
// Mayky Vilaça, 3º em 2026 e estreante, ficou de fora). O mesmo número pode ser
// de outra pessoa em outra eleição (22000 era o Coronel Neil em 2022 e o Mayky
// Vilaça em 2026): confira o nome no TSE antes de acrescentar um ano.
export const CANDIDATOS = [
  {
    numero: "15615",
    nome: "Dr. Wanderlan",
    ano: 2018,
    cargo: 7,
    principal: true,
  },
  {
    numero: "15615",
    nome: "Dr. Wanderlan",
    ano: 2022,
    cargo: 7,
    principal: true,
  },
  {
    numero: "15615",
    nome: "Dr. Wanderlan",
    ano: 2026,
    cargo: 7,
    principal: true,
  },
  {
    numero: "15615",
    nome: "Blenda Quaresma",
    ano: 2020,
    cargo: 13,
    principal: true,
  },
  {
    numero: "15615",
    nome: "Blenda Quaresma",
    ano: 2024,
    cargo: 13,
    principal: true,
  },
  {
    numero: "15150",
    nome: "Zeca Pirão",
    ano: 2022,
    cargo: 7,
    principal: false,
  },
  {
    numero: "15150",
    nome: "Zeca Pirão",
    ano: 2026,
    cargo: 7,
    principal: false,
  },
  {
    numero: "50123",
    nome: "Lívia Duarte",
    ano: 2022,
    cargo: 7,
    principal: false,
  },
  {
    numero: "50123",
    nome: "Lívia Duarte",
    ano: 2026,
    cargo: 7,
    principal: false,
  },
  {
    numero: "44444",
    nome: "Victor Dias",
    ano: 2022,
    cargo: 7,
    principal: false,
  },
  {
    numero: "44444",
    nome: "Victor Dias",
    ano: 2026,
    cargo: 7,
    principal: false,
  },
];

export const CARGOS = {
  3: "Governador",
  5: "Senador",
  6: "Dep. Federal",
  7: "Dep. Estadual",
  11: "Prefeito",
  13: "Vereador",
};

export const STATUS_DEMANDA = {
  recebida: "Recebida",
  em_analise: "Em análise",
  encaminhada: "Encaminhada",
  em_andamento: "Em andamento",
  resolvida: "Resolvida",
  nao_atendida: "Não atendida",
};

export const CANAIS = {
  gabinete: "Atendimento no gabinete",
  whatsapp: "WhatsApp",
  lideranca: "Liderança",
  trabalho_de_rua: "Trabalho de rua (Kobo)",
  outro: "Outro",
};

export const INSTRUMENTOS = {
  oficio: "Ofício",
  indicacao: "Indicação",
  requerimento: "Requerimento",
  contato: "Contato direto",
};
