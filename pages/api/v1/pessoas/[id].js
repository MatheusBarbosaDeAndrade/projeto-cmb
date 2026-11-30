import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { escopoPessoa, pode } from "lib/auth/permissoes.js";
import { editarPessoa } from "lib/pessoas.js";
import { PAPEIS } from "lib/auth/permissoes.js";

async function carregar(id, usuario) {
  const params = [id];
  const escopo = escopoPessoa(usuario, params);
  const { rows } = await database.query(
    `SELECT p.id, p.nome, p.cpf, to_char(p.data_nascimento, 'YYYY-MM-DD') AS data_nascimento, p.telefone, p.telefone2, p.rg, p.email, p.endereco, p.cep,
            p.bairro_id, b.nome_oficial AS bairro, p.zona, p.secao, p.guerreiro_id, p.geocodificacao,
            ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon, p.criado_em, p.atualizado_em
       FROM pessoa p JOIN bairro b ON b.id = p.bairro_id
      WHERE p.id = $1 AND ${escopo}`,
    params,
  );
  if (!rows[0])
    throw new ErroHttp(404, "Cadastro não encontrado ou fora do seu alcance");
  return rows[0];
}

// Histórico: cadastros (origem, data, quem) + auditoria (edições, uniões de duplicado)
async function historico(id) {
  const { rows: cadastros } = await database.query(
    `SELECT c.id, o.nome AS origem, c.data_cadastro, c.lote, c.observacao, u.nome AS cadastrado_por, u.apelido, u.papel
       FROM cadastro c JOIN origem o ON o.id = c.origem_id LEFT JOIN usuario u ON u.id = c.cadastrado_por
      WHERE c.pessoa_id = $1 ORDER BY c.data_cadastro`,
    [id],
  );
  const { rows: auditoria } = await database.query(
    `SELECT a.id, a.acao, a.antes, a.depois, a.descricao, a.data, u.nome AS usuario, u.papel
       FROM auditoria a LEFT JOIN usuario u ON u.id = a.usuario_id
      WHERE a.tabela = 'pessoa' AND a.registro_id = $1 AND a.acao IN ('editar', 'unir_duplicado')
      ORDER BY a.data DESC`,
    [id],
  );
  const eventos = [];
  for (const a of auditoria) {
    if (a.acao === "editar") {
      for (const campo of Object.keys(a.depois || {})) {
        eventos.push({
          tipo: "edicao",
          campo,
          titulo: `${rotulo(campo)} alterado`,
          data: a.data,
          autor: a.usuario ? `${a.usuario} (${PAPEIS[a.papel]})` : "sistema",
          antes: a.antes?.[campo],
          depois: a.depois?.[campo],
        });
      }
    } else {
      eventos.push({
        tipo: "uniao",
        titulo: (a.descricao || "Duplicado unido").replace(/^Migração: d/, "D"),
        data: a.data,
        autor: a.usuario ? `${a.usuario}` : "script de migração",
        detalhe: a.depois?.origem ? `origem ${a.depois.origem}` : null,
      });
    }
  }
  cadastros.forEach((c, i) => {
    const quem = c.apelido
      ? `formiguinha ${c.apelido}`
      : c.cadastrado_por
        ? `${c.cadastrado_por} (${PAPEIS[c.papel]})`
        : null;
    eventos.push({
      tipo: "cadastro",
      titulo: i === 0 ? "Cadastro original" : `Novo cadastro via ${c.origem}`,
      data: c.data_cadastro,
      autor: quem,
      detalhe: `origem ${c.origem}${c.lote?.startsWith("migracao:") ? " · migração " + c.lote.slice(9) : ""}`,
    });
  });
  eventos.sort((x, y) => new Date(y.data) - new Date(x.data));
  return { cadastros, eventos };
}

const ROTULOS = {
  nome: "Nome",
  cpf: "CPF",
  rg: "RG",
  data_nascimento: "Data de nascimento",
  telefone: "Telefone 1",
  telefone2: "Telefone 2",
  email: "E-mail",
  endereco: "Endereço",
  cep: "CEP",
  bairro_id: "Bairro",
  zona: "Zona",
  secao: "Seção",
  guerreiro_id: "Guerreiro responsável",
};
const rotulo = (c) => ROTULOS[c] || c;

export default rota({
  GET: {
    capacidade: "verCadastros",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      const pessoa = await carregar(id, usuario);
      const { cadastros, eventos } = await historico(id);
      const { rows: demandas } = await database.query(
        "SELECT id, protocolo, titulo, status, prazo FROM demanda WHERE pessoa_id = $1 ORDER BY data_abertura DESC",
        [id],
      );
      // Valores legíveis no histórico (bairro e guerreiro são ids)
      const ids = (campo) =>
        eventos
          .filter((e) => e.titulo.startsWith(rotulo(campo)))
          .flatMap((e) => [e.antes, e.depois])
          .filter(Boolean);
      const bairros = ids("bairro_id");
      if (bairros.length) {
        const { rows } = await database.query(
          "SELECT id, nome_oficial FROM bairro WHERE id = ANY($1::int[])",
          [bairros],
        );
        const m = new Map(rows.map((r) => [r.id, r.nome_oficial]));
        for (const e of eventos)
          if (e.titulo.startsWith("Bairro"))
            Object.assign(e, {
              antes: m.get(e.antes) ?? e.antes,
              depois: m.get(e.depois) ?? e.depois,
            });
      }
      return {
        pessoa,
        cadastros,
        historico: eventos,
        demandas: pode(usuario, "verDemandas") ? demandas : [],
      };
    },
  },
  PUT: {
    capacidade: "editarCadastro",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      await carregar(id, usuario); // garante o escopo (Guerreiro só edita os da equipe)
      const entrada = { ...req.body };
      if (usuario.papel === "guerreiro") delete entrada.guerreiro_id;
      const r = await database.transaction((tx) =>
        editarPessoa(tx, id, entrada, usuario),
      );
      return r;
    },
  },
});
