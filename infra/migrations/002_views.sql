-- Visões prontas para o mapa (atualizadas a cada importação: REFRESH em lib/views.js)

-- Votos de cada candidato acompanhado por bairro (bairro do LOCAL DE VOTAÇÃO) e ano,
-- com votos válidos, eleitores aptos e variação em relação à eleição anterior do mesmo cargo.
-- Cadastros contam pelo bairro de MORADIA. Os dois aparecem como camadas diferentes.
CREATE MATERIALIZED VIEW mv_bairro_resumo AS
WITH votos AS (
  SELECT lv.bairro_id, v.ano, v.cargo, v.candidato_numero, sum(v.votos)::int AS votos
  FROM votacao_secao v
  JOIN secao s ON s.ano = v.ano AND s.zona = v.zona AND s.secao = v.secao
  JOIN local_votacao lv ON lv.id = s.local_votacao_id
  JOIN candidato_acompanhado c ON c.numero = v.candidato_numero AND c.ano = v.ano AND c.cargo = v.cargo
  GROUP BY 1, 2, 3, 4
),
validos AS (
  SELECT lv.bairro_id, v.ano, v.cargo, sum(v.votos)::int AS votos_validos
  FROM votacao_secao v
  JOIN secao s ON s.ano = v.ano AND s.zona = v.zona AND s.secao = v.secao
  JOIN local_votacao lv ON lv.id = s.local_votacao_id
  WHERE v.candidato_numero NOT IN ('95', '96') -- brancos e nulos
  GROUP BY 1, 2, 3
),
aptos AS (
  SELECT lv.bairro_id, s.ano, sum(s.eleitores_aptos)::int AS eleitores_aptos
  FROM secao s JOIN local_votacao lv ON lv.id = s.local_votacao_id
  GROUP BY 1, 2
),
ultimo_cadastro AS (
  SELECT p.id AS pessoa_id, p.bairro_id, max(c.data_cadastro) AS ultimo
  FROM pessoa p JOIN cadastro c ON c.pessoa_id = p.id
  GROUP BY p.id, p.bairro_id
),
cad AS (
  SELECT bairro_id, count(*)::int AS cadastros,
         round(avg(extract(epoch FROM now() - ultimo) / 86400))::int AS idade_media_dias
  FROM ultimo_cadastro GROUP BY bairro_id
),
cad_origem AS (
  SELECT x.bairro_id, jsonb_object_agg(x.origem, x.n) AS por_origem
  FROM (
    SELECT p.bairro_id, o.nome AS origem, count(DISTINCT p.id)::int AS n
    FROM pessoa p JOIN cadastro c ON c.pessoa_id = p.id JOIN origem o ON o.id = c.origem_id
    GROUP BY 1, 2
  ) x GROUP BY x.bairro_id
)
SELECT b.id AS bairro_id, b.nome_oficial, vt.ano, vt.cargo, vt.candidato_numero, vt.votos,
       va.votos_validos,
       ap.eleitores_aptos,
       vt.votos - lag(vt.votos) OVER w AS variacao_votos,
       lag(vt.ano) OVER w AS ano_anterior,
       coalesce(cd.cadastros, 0) AS cadastros,
       CASE WHEN ap.eleitores_aptos > 0 THEN round(coalesce(cd.cadastros, 0) * 1000.0 / ap.eleitores_aptos, 1) END AS cadastros_por_mil,
       cd.idade_media_dias,
       coalesce(co.por_origem, '{}'::jsonb) AS cadastros_por_origem
FROM bairro b
JOIN votos vt ON vt.bairro_id = b.id
LEFT JOIN validos va ON va.bairro_id = b.id AND va.ano = vt.ano AND va.cargo = vt.cargo
LEFT JOIN aptos ap ON ap.bairro_id = b.id AND ap.ano = vt.ano
LEFT JOIN cad cd ON cd.bairro_id = b.id
LEFT JOIN cad_origem co ON co.bairro_id = b.id
WINDOW w AS (PARTITION BY b.id, vt.cargo, vt.candidato_numero ORDER BY vt.ano);

CREATE UNIQUE INDEX mv_bairro_resumo_pk ON mv_bairro_resumo (bairro_id, ano, cargo, candidato_numero);

-- O mesmo por seção, ligado ao ponto do local de votação.
CREATE MATERIALIZED VIEW mv_secao_resumo AS
WITH validos AS (
  SELECT ano, cargo, zona, secao, sum(votos)::int AS votos_validos
  FROM votacao_secao WHERE candidato_numero NOT IN ('95', '96')
  GROUP BY 1, 2, 3, 4
),
cad AS (
  SELECT zona, secao, count(*)::int AS cadastros FROM pessoa
  WHERE zona IS NOT NULL AND secao IS NOT NULL GROUP BY 1, 2
)
SELECT v.ano, v.cargo, v.zona, v.secao, v.candidato_numero, v.votos,
       va.votos_validos, s.eleitores_aptos,
       lv.id AS local_votacao_id, lv.nome AS local_nome, lv.bairro_id, lv.geom,
       coalesce(cd.cadastros, 0) AS cadastros
FROM votacao_secao v
JOIN candidato_acompanhado c ON c.numero = v.candidato_numero AND c.ano = v.ano AND c.cargo = v.cargo
JOIN secao s ON s.ano = v.ano AND s.zona = v.zona AND s.secao = v.secao
JOIN local_votacao lv ON lv.id = s.local_votacao_id
LEFT JOIN validos va ON va.ano = v.ano AND va.cargo = v.cargo AND va.zona = v.zona AND va.secao = v.secao
LEFT JOIN cad cd ON cd.zona = v.zona AND cd.secao = v.secao;

CREATE UNIQUE INDEX mv_secao_resumo_pk ON mv_secao_resumo (ano, cargo, zona, secao, candidato_numero);
