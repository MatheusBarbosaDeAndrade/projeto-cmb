import database from "infra/database.js";
import { rota, ErroHttp, inteiro } from "lib/api.js";
import { escopoDemanda, escopoPessoa } from "lib/auth/permissoes.js";
import { criarDemanda, verificarAlertas } from "lib/demandas.js";
import { padronizarPessoa, gravarPessoa } from "lib/pessoas.js";

export const config = { api: { bodyParser: { sizeLimit: "15mb" } } };

export default rota({
  // Lista + painel (totais por status, categoria, bairro e responsável; tempo médio)
  GET: {
    capacidade: "verDemandas",
    fn: async (req, res, { usuario }) => {
      await verificarAlertas(database);
      const params = [];
      const escopo = escopoDemanda(usuario, params);
      let filtro = "TRUE";
      const add = (sql, v) => {
        params.push(v);
        filtro += ` AND ${sql.replace("?", `$${params.length}`)}`;
      };
      if (req.query.status === "abertas")
        filtro += " AND d.status NOT IN ('resolvida', 'nao_atendida')";
      else if (req.query.status === "atrasadas")
        filtro +=
          " AND d.status NOT IN ('resolvida', 'nao_atendida') AND d.prazo < current_date";
      else if (req.query.status) add("d.status = ?", req.query.status);
      if (req.query.categoria_id)
        add("d.categoria_id = ?", inteiro(req.query.categoria_id));
      if (req.query.bairro_id)
        add("d.bairro_id = ?", inteiro(req.query.bairro_id));
      if (req.query.responsavel_id)
        add("d.responsavel_id = ?", inteiro(req.query.responsavel_id));
      if (req.query.pessoa_id)
        add("d.pessoa_id = ?", inteiro(req.query.pessoa_id));
      if (req.query.servico_id)
        add("d.servico_id = ?", inteiro(req.query.servico_id));
      if (req.query.polo_id) add("d.polo_id = ?", inteiro(req.query.polo_id));
      if (req.query.q) {
        params.push(`%${req.query.q}%`);
        const n = params.length;
        filtro += ` AND (d.protocolo ILIKE $${n} OR unaccent(d.titulo) ILIKE unaccent($${n}) OR unaccent(p.nome) ILIKE unaccent($${n}))`;
      }

      const { rows: demandas } = await database.query(
        `SELECT d.id, d.protocolo, d.titulo, d.status, d.prazo, d.data_abertura, d.data_encerramento,
                c.nome AS categoria, b.nome_oficial AS bairro, p.nome AS solicitante, r.nome AS responsavel,
                s.nome AS servico, coalesce(pl.nome, d.polo_outro) AS polo, d.reaberturas,
                (d.prazo - current_date) AS dias_para_prazo
           FROM demanda d
           JOIN pessoa p ON p.id = d.pessoa_id JOIN categoria c ON c.id = d.categoria_id
           JOIN bairro b ON b.id = d.bairro_id JOIN usuario r ON r.id = d.responsavel_id
           LEFT JOIN servico s ON s.id = d.servico_id LEFT JOIN polo pl ON pl.id = d.polo_id
          WHERE ${escopo} AND ${filtro}
          ORDER BY (d.status IN ('resolvida', 'nao_atendida')), d.prazo ASC, d.id DESC
          LIMIT 300`,
        params,
      );

      const pp = [];
      const esc = escopoDemanda(usuario, pp);
      const base = `FROM demanda d WHERE ${esc}`;
      const q = async (sql) => (await database.query(sql, pp)).rows;
      const [
        porStatus,
        porCategoria,
        porBairro,
        porResponsavel,
        tempo,
        atrasadas,
        porPolo,
        reabertas,
      ] = await Promise.all([
        q(`SELECT d.status, count(*)::int AS n ${base} GROUP BY 1`),
        q(
          `SELECT c.nome, count(*)::int AS n, count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida'))::int AS abertas FROM demanda d JOIN categoria c ON c.id = d.categoria_id WHERE ${esc} GROUP BY 1 ORDER BY 2 DESC`,
        ),
        q(
          `SELECT b.nome_oficial AS nome, count(*)::int AS n, count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida'))::int AS abertas FROM demanda d JOIN bairro b ON b.id = d.bairro_id WHERE ${esc} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
        ),
        q(
          `SELECT u.nome, count(*)::int AS n, count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida'))::int AS abertas, count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida') AND d.prazo < current_date)::int AS atrasadas FROM demanda d JOIN usuario u ON u.id = d.responsavel_id WHERE ${esc} GROUP BY 1 ORDER BY 2 DESC`,
        ),
        q(
          `SELECT round(avg(extract(epoch FROM d.data_encerramento - d.data_abertura) / 86400))::int AS dias ${base} AND d.status = 'resolvida'`,
        ),
        q(
          `SELECT count(*)::int AS n ${base} AND d.status NOT IN ('resolvida','nao_atendida') AND d.prazo < current_date`,
        ),
        q(
          `SELECT s.nome AS servico, coalesce(pl.nome, 'Outro') AS polo, count(*)::int AS n,
                  count(*) FILTER (WHERE d.servico_vinculo = 'aluno')::int AS alunos,
                  count(*) FILTER (WHERE d.status NOT IN ('resolvida','nao_atendida'))::int AS abertas
             FROM demanda d JOIN servico s ON s.id = d.servico_id LEFT JOIN polo pl ON pl.id = d.polo_id
            WHERE ${esc} GROUP BY 1, 2 ORDER BY 3 DESC`,
        ),
        q(
          `SELECT count(*) FILTER (WHERE d.reaberturas > 0)::int AS demandas, coalesce(sum(d.reaberturas), 0)::int AS vezes ${base}`,
        ),
      ]);
      return {
        demandas,
        painel: {
          por_status: Object.fromEntries(porStatus.map((r) => [r.status, r.n])),
          por_categoria: porCategoria,
          por_bairro: porBairro,
          por_responsavel: porResponsavel,
          tempo_medio_resolucao_dias: tempo[0]?.dias ?? null,
          atrasadas: atrasadas[0].n,
          por_polo: porPolo,
          reabertas: reabertas[0],
        },
      };
    },
  },

  // Nova demanda. Se o solicitante ainda não existe, o cadastro é criado na hora.
  POST: {
    capacidade: "abrirDemanda",
    fn: async (req, res, { usuario }) => {
      const corpo = req.body || {};
      return database.transaction(async (tx) => {
        let pessoaId = inteiro(corpo.pessoa_id);
        if (pessoaId) {
          const pp = [pessoaId];
          const { rows } = await tx.query(
            `SELECT id FROM pessoa p WHERE p.id = $1 AND ${escopoPessoa(usuario, pp)}`,
            pp,
          );
          if (!rows[0]) throw new ErroHttp(404, "Solicitante não encontrado");
        } else if (corpo.nova_pessoa) {
          const { dados, problemas } = padronizarPessoa({
            ...corpo.nova_pessoa,
            bairro_id: corpo.nova_pessoa.bairro_id || corpo.bairro_id,
          });
          if (problemas.includes("cpf_invalido"))
            throw new ErroHttp(400, "CPF do solicitante inválido");
          if (problemas.includes("telefone_invalido"))
            throw new ErroHttp(400, "Telefone do solicitante inválido");
          const { rows: org } = await tx.query(
            "SELECT id FROM origem WHERE nome = 'Gabinete'",
          );
          const r = await gravarPessoa(tx, dados, {
            origem_id: org[0].id,
            usuario_id: usuario.id,
            lote: "app",
            observacao: "Criado ao abrir demanda",
            modo: "completar",
          });
          pessoaId = r.pessoaId;
        } else
          throw new ErroHttp(
            400,
            "Informe o solicitante (pessoa da base ou novo cadastro)",
          );

        // Reincidência: a demanda anterior precisa estar no escopo de quem abre
        const reincidenciaDe = inteiro(corpo.reincidencia_de);
        if (reincidenciaDe) {
          const pr = [reincidenciaDe];
          const { rows } = await tx.query(
            `SELECT d.id FROM demanda d WHERE d.id = $1 AND ${escopoDemanda(usuario, pr)}`,
            pr,
          );
          if (!rows[0])
            throw new ErroHttp(404, "Demanda anterior não encontrada");
        }

        // Guerreiro abre; o responsável no gabinete é sempre um assessor/coordenação
        const { rows: resp } = await tx.query(
          "SELECT id FROM usuario WHERE id = $1 AND papel IN ('assessor','coordenacao') AND ativo",
          [inteiro(corpo.responsavel_id)],
        );
        let responsavel = resp[0]?.id;
        if (!responsavel) {
          const { rows } = await tx.query(
            "SELECT id FROM usuario WHERE papel = 'assessor' AND ativo ORDER BY id LIMIT 1",
          );
          responsavel = rows[0]?.id;
        }
        const demanda = await criarDemanda(
          tx,
          {
            ...corpo,
            pessoa_id: pessoaId,
            responsavel_id: responsavel,
            canal_entrada:
              corpo.canal_entrada ||
              (usuario.papel === "guerreiro" ? "trabalho_de_rua" : "gabinete"),
          },
          usuario,
        );
        return { id: demanda.id, protocolo: demanda.protocolo };
      });
    },
  },
});
