// Papéis (direcionamento técnico, tabela "Papéis"):
//  coordenacao — vê toda a base, todas as demandas, mapa completo; importa, exporta,
//                edita qualquer registro, gerencia usuários, reabre demandas encerradas
//  assessor    — vê cadastros e todas as demandas; registra, encaminha, atualiza
//                demandas e dá o retorno ao cidadão
//  guerreiro   — vê só a própria equipe (cadastros e demandas dela); cadastra, abre
//                demandas, edita os da equipe, vê o mapa agregado
//  formiguinha — vê só o que ela mesma cadastrou; cadastra
// Agenda do gabinete: coordenação cria eventos e anexa documentos; assessor e
// guerreiro consultam o calendário e os documentos.

export const PAPEIS = {
  coordenacao: "Coordenação",
  assessor: "Assessor",
  guerreiro: "Guerreiro",
  formiguinha: "Formiguinha",
};

const CAPACIDADES = {
  verCadastros: ["coordenacao", "assessor", "guerreiro", "formiguinha"],
  criarCadastro: ["coordenacao", "assessor", "guerreiro", "formiguinha"],
  editarCadastro: ["coordenacao", "assessor", "guerreiro"],
  verDemandas: ["coordenacao", "assessor", "guerreiro"],
  abrirDemanda: ["coordenacao", "assessor", "guerreiro"],
  gerenciarDemandas: ["coordenacao", "assessor"], // encaminhar, mudar status, dar retorno
  reabrirDemanda: ["coordenacao"], // reabrir encerrada (com motivo, dentro do prazo)
  verMapa: ["coordenacao", "assessor", "guerreiro"],
  mapaCompleto: ["coordenacao", "assessor"], // pontos individuais de toda a base
  importar: ["coordenacao"],
  exportar: ["coordenacao"],
  gerenciarUsuarios: ["coordenacao"],
  editarListas: ["coordenacao"], // categorias, órgãos, apelidos de bairro
  verAgenda: ["coordenacao", "assessor", "guerreiro"], // calendário e documentos
  gerenciarAgenda: ["coordenacao"], // criar/editar/excluir eventos e anexos
};

export function pode(usuario, capacidade) {
  return Boolean(usuario && CAPACIDADES[capacidade]?.includes(usuario.papel));
}

export function capacidadesDe(usuario) {
  return Object.fromEntries(
    Object.keys(CAPACIDADES).map((c) => [c, pode(usuario, c)]),
  );
}

// Condição SQL que restringe as pessoas visíveis ao usuário.
// `params` é o array de parâmetros da query (os valores são acrescentados nele).
export function escopoPessoa(usuario, params, alias = "p") {
  switch (usuario.papel) {
    case "coordenacao":
    case "assessor":
      return "TRUE";
    case "guerreiro": {
      params.push(usuario.equipe_id ?? -1);
      const i = params.length;
      return `(${alias}.guerreiro_id IN (SELECT guerreiro_id FROM equipe WHERE id = $${i})
               OR EXISTS (SELECT 1 FROM cadastro cx JOIN usuario ux ON ux.id = cx.cadastrado_por
                           WHERE cx.pessoa_id = ${alias}.id AND ux.equipe_id = $${i}))`;
    }
    case "formiguinha": {
      params.push(usuario.id);
      return `EXISTS (SELECT 1 FROM cadastro cx WHERE cx.pessoa_id = ${alias}.id AND cx.cadastrado_por = $${params.length})`;
    }
    default:
      return "FALSE";
  }
}

// Condição SQL que restringe as demandas visíveis.
export function escopoDemanda(usuario, params, alias = "d") {
  switch (usuario.papel) {
    case "coordenacao":
    case "assessor":
      return "TRUE";
    case "guerreiro": {
      params.push(usuario.equipe_id ?? -1);
      const i = params.length;
      return `(${alias}.aberta_por IN (SELECT id FROM usuario WHERE equipe_id = $${i})
               OR ${alias}.pessoa_id IN (SELECT p.id FROM pessoa p WHERE ${escopoPessoa(usuario, params, "p")}))`;
    }
    default:
      return "FALSE";
  }
}
