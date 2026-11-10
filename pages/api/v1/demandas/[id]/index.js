import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { escopoDemanda } from "lib/auth/permissoes.js";
import { PAPEIS } from "lib/auth/permissoes.js";

export async function carregarDemanda(id, usuario) {
  const params = [id];
  const escopo = escopoDemanda(usuario, params);
  const { rows } = await database.query(
    `SELECT d.*, ST_Y(d.geom) AS lat, ST_X(d.geom) AS lon, to_char(d.prazo, 'YYYY-MM-DD') AS prazo,
            c.nome AS categoria, b.nome_oficial AS bairro, p.nome AS solicitante, p.telefone AS solicitante_telefone,
            r.nome AS responsavel, r.papel AS responsavel_papel, o.nome AS orgao, o.esfera AS orgao_esfera,
            (d.prazo - current_date) AS dias_para_prazo
       FROM demanda d
       JOIN pessoa p ON p.id = d.pessoa_id JOIN categoria c ON c.id = d.categoria_id
       JOIN bairro b ON b.id = d.bairro_id JOIN usuario r ON r.id = d.responsavel_id
       LEFT JOIN orgao o ON o.id = d.orgao_id
      WHERE d.id = $1 AND ${escopo}`,
    params,
  );
  if (!rows[0]) throw new ErroHttp(404, "Demanda não encontrada");
  return rows[0];
}

export default rota({
  GET: {
    capacidade: "verDemandas",
    fn: async (req, res, { usuario }) => {
      const id = inteiro(req.query.id);
      const demanda = await carregarDemanda(id, usuario);
      const { rows: andamentos } = await database.query(
        `SELECT a.id, a.status_anterior, a.status_novo, a.anotacao, a.data, u.nome AS usuario, u.papel, u.apelido
           FROM demanda_andamento a LEFT JOIN usuario u ON u.id = a.usuario_id
          WHERE a.demanda_id = $1 ORDER BY a.data DESC, a.id DESC`,
        [id],
      );
      const { rows: anexos } = await database.query(
        "SELECT id, andamento_id, nome, tipo, data FROM demanda_anexo WHERE demanda_id = $1 ORDER BY data",
        [id],
      );
      return {
        demanda,
        andamentos: andamentos.map((a) => ({
          ...a,
          papel_nome: PAPEIS[a.papel],
          anexos: anexos.filter((x) => x.andamento_id === a.id),
        })),
        anexos,
      };
    },
  },
});
