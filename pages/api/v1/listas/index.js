import database from "infra/database.js";
import { rota } from "lib/api.js";
import {
  STATUS_DEMANDA,
  CANAIS,
  INSTRUMENTOS,
  CARGOS,
} from "lib/dados/referencia.js";

// Listas usadas pelos formulários e filtros (bairro sempre da tabela única).
export default rota({
  GET: {
    fn: async (req, res, { usuario }) => {
      const q = async (sql, p) => (await database.query(sql, p)).rows;
      const [
        bairros,
        origens,
        categorias,
        orgaos,
        responsaveis,
        equipes,
        candidatos,
        anos,
      ] = await Promise.all([
        q(
          "SELECT id, nome_oficial AS nome, regiao, classificacao FROM bairro ORDER BY nome_oficial",
        ),
        q("SELECT id, nome, peso, cor FROM origem ORDER BY id"),
        q("SELECT id, nome FROM categoria WHERE ativa ORDER BY nome"),
        q("SELECT id, nome, esfera, contato FROM orgao ORDER BY esfera, nome"),
        q(
          "SELECT id, nome, papel FROM usuario WHERE ativo AND papel IN ('assessor', 'coordenacao') ORDER BY nome",
        ),
        q(
          `SELECT e.id, e.nome, e.regiao, e.guerreiro_id, u.nome AS guerreiro_nome FROM equipe e
             LEFT JOIN usuario u ON u.id = e.guerreiro_id
            WHERE $1::int IS NULL OR e.id = $1 ORDER BY e.nome`,
          [
            usuario.papel === "guerreiro" || usuario.papel === "formiguinha"
              ? usuario.equipe_id
              : null,
          ],
        ),
        q(
          "SELECT numero, nome, ano, cargo, principal FROM candidato_acompanhado ORDER BY ano, cargo, principal DESC",
        ),
        q("SELECT DISTINCT ano, cargo FROM votacao_secao ORDER BY ano"),
      ]);
      return {
        bairros,
        origens,
        categorias,
        orgaos,
        responsaveis,
        equipes,
        candidatos,
        eleicoes: anos,
        status: STATUS_DEMANDA,
        canais: CANAIS,
        instrumentos: INSTRUMENTOS,
        cargos: CARGOS,
      };
    },
  },
});
