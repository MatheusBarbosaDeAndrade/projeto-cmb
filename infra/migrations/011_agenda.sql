-- Agenda do gabinete: a coordenação marca eventos num dia do calendário e
-- anexa documentos a eles (ata, ofício, fotos, lista de presença...).
-- Anexos seguem o mesmo armazenamento das demandas: `conteudo` no banco
-- (Vercel) ou `arquivo` no disco (PASTA_ANEXOS).
CREATE TABLE evento (
  id             serial PRIMARY KEY,
  data           date NOT NULL,
  titulo         text NOT NULL,
  descricao      text,
  criado_por     integer REFERENCES usuario (id),
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX evento_data ON evento (data);

CREATE TABLE evento_anexo (
  id          serial PRIMARY KEY,
  evento_id   integer NOT NULL REFERENCES evento (id) ON DELETE CASCADE,
  arquivo     text,    -- caminho no armazenamento (disco)
  conteudo    bytea,   -- ou o próprio arquivo (banco)
  nome        text NOT NULL,
  tamanho     integer NOT NULL DEFAULT 0,
  enviado_por integer REFERENCES usuario (id),
  data        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evento_anexo_tem_arquivo CHECK (arquivo IS NOT NULL OR conteudo IS NOT NULL)
);
CREATE INDEX evento_anexo_evento ON evento_anexo (evento_id);
