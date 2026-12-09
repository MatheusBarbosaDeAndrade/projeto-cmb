-- 1) Serviço, vínculo e polo da demanda
-- Algumas demandas chegam por um serviço/programa (hoje, o Instituto Moving),
-- que atende em polos espalhados pela cidade. Para essas, registra-se o
-- vínculo do solicitante com o serviço (aluno ou participante/outros) e o polo
-- onde ele é atendido — que não é o bairro onde mora. Demanda sem serviço
-- continua como antes (os três campos vazios).
-- Os valores iniciais são os mesmos de lib/dados/referencia.js (SERVICOS).
CREATE TABLE servico (
  id    serial PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE polo (
  id          serial PRIMARY KEY,
  servico_id  integer NOT NULL REFERENCES servico (id),
  nome        text NOT NULL,
  ativo       boolean NOT NULL DEFAULT true,
  UNIQUE (servico_id, nome)
);

INSERT INTO servico (nome) VALUES ('Instituto Moving') ON CONFLICT (nome) DO NOTHING;
INSERT INTO polo (servico_id, nome)
SELECT s.id, p.nome
  FROM servico s,
       unnest(ARRAY['Jurunas', 'Pedreira', 'Condor', 'Catalina', 'Cabanagem', 'Icoaraci', 'Pratinha']) AS p (nome)
 WHERE s.nome = 'Instituto Moving'
ON CONFLICT (servico_id, nome) DO NOTHING;

ALTER TABLE demanda
  ADD COLUMN servico_id      integer REFERENCES servico (id),
  ADD COLUMN servico_vinculo text CHECK (servico_vinculo IN ('aluno', 'participante')),
  ADD COLUMN polo_id         integer REFERENCES polo (id),
  ADD COLUMN polo_outro      text,   -- polo fora da lista ("Outro: ____")
  ADD CONSTRAINT demanda_servico_completo CHECK (
    (servico_id IS NULL AND servico_vinculo IS NULL AND polo_id IS NULL AND polo_outro IS NULL)
    OR (servico_id IS NOT NULL AND servico_vinculo IS NOT NULL
        AND ((polo_id IS NOT NULL AND polo_outro IS NULL)
             OR (polo_id IS NULL AND length(trim(polo_outro)) > 0)))
  );
CREATE INDEX demanda_servico_idx ON demanda (servico_id) WHERE servico_id IS NOT NULL;

-- 2) Reabertura de demanda encerrada e reincidência
-- Reabrir é um passo novo no histórico (o encerramento continua registrado):
-- a demanda volta para "Em análise" com prazo novo. Só a coordenação reabre,
-- com justificativa e dentro do prazo de reabertura (lib/demandas.js). Depois
-- dele, abre-se uma demanda nova que aponta para a antiga (reincidência).
ALTER TABLE demanda
  ADD COLUMN reaberturas     integer NOT NULL DEFAULT 0,
  ADD COLUMN reincidencia_de integer REFERENCES demanda (id);
CREATE INDEX demanda_reincidencia_idx ON demanda (reincidencia_de) WHERE reincidencia_de IS NOT NULL;

ALTER TABLE demanda_andamento
  ADD COLUMN reabertura boolean NOT NULL DEFAULT false;
