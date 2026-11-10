-- Esquema da Base Territorial (direcionamento técnico, "Modelo de dados")
-- Cadastros (dados nossos) x dados eleitorais públicos (TSE), ligados por
-- seção eleitoral e bairro.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================
-- Território
-- ============================================================
CREATE TABLE bairro (
  id                 serial PRIMARY KEY,
  nome_oficial       text NOT NULL UNIQUE,
  nomes_alternativos text[] NOT NULL DEFAULT '{}',
  regiao             text NOT NULL CHECK (regiao IN ('continente', 'Icoaraci', 'Mosqueiro')),
  classificacao      text CHECK (classificacao IN ('Reduto', 'Recuperar', 'Base', 'Expandir', 'Manter')),
  geom               geometry(MultiPolygon, 4326),
  geom_fonte         text NOT NULL DEFAULT 'esquematico'
);
CREATE INDEX bairro_geom_idx ON bairro USING gist (geom);

-- ============================================================
-- Equipes, usuários e papéis
-- ============================================================
CREATE TABLE equipe (
  id           serial PRIMARY KEY,
  nome         text NOT NULL UNIQUE,
  regiao       text,
  guerreiro_id integer -- FK adicionada depois (usuario)
);

CREATE TABLE usuario (
  id             serial PRIMARY KEY,
  nome           text NOT NULL,
  email          text NOT NULL UNIQUE,
  senha_hash     text NOT NULL,
  papel          text NOT NULL CHECK (papel IN ('coordenacao', 'assessor', 'guerreiro', 'formiguinha')),
  equipe_id      integer REFERENCES equipe (id),
  apelido        text,            -- ex.: "F-07"
  kobo_username  text UNIQUE,     -- um usuário Kobo por coletor
  mfa_ativo      boolean NOT NULL DEFAULT false,
  mfa_segredo    text,
  ativo          boolean NOT NULL DEFAULT true,
  criado_em      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE equipe ADD CONSTRAINT equipe_guerreiro_fk FOREIGN KEY (guerreiro_id) REFERENCES usuario (id);

CREATE TABLE sessao (
  token_hash  text PRIMARY KEY,
  usuario_id  integer NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  mfa_ok      boolean NOT NULL DEFAULT false,
  criada_em   timestamptz NOT NULL DEFAULT now(),
  expira_em   timestamptz NOT NULL
);

-- ============================================================
-- Cadastros
-- ============================================================
CREATE TABLE origem (
  id    serial PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  peso  numeric NOT NULL DEFAULT 1,
  cor   text
);

CREATE TABLE pessoa (
  id                  serial PRIMARY KEY,
  nome                text NOT NULL,
  cpf                 char(11) UNIQUE,
  data_nascimento     date,
  telefone            text,               -- normalizado: +55 91 9XXXX-XXXX
  email               text,
  endereco            text,
  cep                 char(8),
  bairro_id           integer NOT NULL REFERENCES bairro (id),
  zona                integer,
  secao               integer,
  guerreiro_id        integer REFERENCES usuario (id), -- vínculo pessoa -> Guerreiro
  geom                geometry(Point, 4326),
  geocodificacao      text,               -- 'nominatim' | 'kobo_gps' | 'aprox_bairro'
  criado_em           timestamptz NOT NULL DEFAULT now(),
  atualizado_em       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pessoa_telefone_idx ON pessoa (telefone);
CREATE INDEX pessoa_bairro_idx ON pessoa (bairro_id);
CREATE INDEX pessoa_nome_trgm_idx ON pessoa USING gin (nome gin_trgm_ops);
CREATE INDEX pessoa_geom_idx ON pessoa USING gist (geom);

CREATE TABLE cadastro (
  id              serial PRIMARY KEY,
  pessoa_id       integer NOT NULL REFERENCES pessoa (id) ON DELETE CASCADE,
  origem_id       integer NOT NULL REFERENCES origem (id),
  data_cadastro   timestamptz NOT NULL,
  cadastrado_por  integer REFERENCES usuario (id),
  guerreiro_id    integer REFERENCES usuario (id),
  observacao      text,
  lote            text,      -- arquivo/lote de importação de onde veio
  id_externo      text       -- id no Base44/SendPulse ou meta/instanceID do Kobo
);
CREATE INDEX cadastro_pessoa_idx ON cadastro (pessoa_id);
CREATE INDEX cadastro_data_idx ON cadastro (data_cadastro);
CREATE INDEX cadastro_lote_idx ON cadastro (lote);

CREATE TABLE auditoria (
  id           bigserial PRIMARY KEY,
  usuario_id   integer REFERENCES usuario (id),
  acao         text NOT NULL,       -- criar | editar | unir_duplicado | exportar | ...
  tabela       text NOT NULL,
  registro_id  integer,
  antes        jsonb,
  depois       jsonb,
  descricao    text,
  data         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_registro_idx ON auditoria (tabela, registro_id);

-- ============================================================
-- Demandas do gabinete
-- ============================================================
CREATE TABLE categoria (
  id    serial PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  ativa boolean NOT NULL DEFAULT true
);

CREATE TABLE orgao (
  id      serial PRIMARY KEY,
  nome    text NOT NULL UNIQUE,
  esfera  text NOT NULL CHECK (esfera IN ('municipal', 'estadual', 'federal')),
  contato text
);

CREATE TABLE demanda (
  id                 serial PRIMARY KEY,
  protocolo          text NOT NULL UNIQUE,
  titulo             text NOT NULL,
  pessoa_id          integer NOT NULL REFERENCES pessoa (id),
  categoria_id       integer NOT NULL REFERENCES categoria (id),
  descricao          text,
  bairro_id          integer NOT NULL REFERENCES bairro (id),
  endereco           text,
  geom               geometry(Point, 4326),
  canal_entrada      text NOT NULL CHECK (canal_entrada IN ('gabinete', 'whatsapp', 'lideranca', 'trabalho_de_rua', 'outro')),
  responsavel_id     integer NOT NULL REFERENCES usuario (id),
  orgao_id           integer REFERENCES orgao (id),
  instrumento        text CHECK (instrumento IN ('oficio', 'indicacao', 'requerimento', 'contato')),
  prazo              date NOT NULL,
  status             text NOT NULL DEFAULT 'recebida'
                       CHECK (status IN ('recebida', 'em_analise', 'encaminhada', 'em_andamento', 'resolvida', 'nao_atendida')),
  aberta_por         integer REFERENCES usuario (id),
  data_abertura      timestamptz NOT NULL DEFAULT now(),
  data_encerramento  timestamptz,
  retorno_dado       text,
  kobo_instance_id   text UNIQUE,   -- demanda vinda do formulário de rua ("tem alguma demanda?")
  CHECK (status NOT IN ('resolvida', 'nao_atendida') OR (retorno_dado IS NOT NULL AND length(trim(retorno_dado)) > 0))
);
CREATE INDEX demanda_status_idx ON demanda (status);
CREATE INDEX demanda_bairro_idx ON demanda (bairro_id);

CREATE TABLE demanda_andamento (
  id               serial PRIMARY KEY,
  demanda_id       integer NOT NULL REFERENCES demanda (id),
  status_anterior  text,
  status_novo      text NOT NULL,
  anotacao         text,
  usuario_id       integer REFERENCES usuario (id),
  data             timestamptz NOT NULL DEFAULT now()
);

-- Histórico nunca apagado
CREATE FUNCTION bloqueia_alteracao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Histórico de demanda não pode ser alterado nem apagado';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER demanda_andamento_imutavel BEFORE UPDATE OR DELETE ON demanda_andamento
  FOR EACH ROW EXECUTE FUNCTION bloqueia_alteracao();

CREATE TABLE demanda_anexo (
  id          serial PRIMARY KEY,
  demanda_id  integer NOT NULL REFERENCES demanda (id),
  andamento_id integer REFERENCES demanda_andamento (id),
  arquivo     text NOT NULL,   -- caminho no armazenamento
  nome        text NOT NULL,
  tipo        text,            -- foto | oficio | resposta | outro
  data        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alerta (
  id          serial PRIMARY KEY,
  demanda_id  integer NOT NULL REFERENCES demanda (id),
  usuario_id  integer NOT NULL REFERENCES usuario (id),
  mensagem    text NOT NULL,
  criado_em   date NOT NULL DEFAULT current_date,
  lido        boolean NOT NULL DEFAULT false,
  UNIQUE (demanda_id, usuario_id, criado_em)
);

CREATE SEQUENCE protocolo_seq;

-- ============================================================
-- Eleição (TSE)
-- ============================================================
CREATE TABLE local_votacao (
  id         serial PRIMARY KEY,
  ano        integer NOT NULL,
  zona       integer NOT NULL,
  nr_local   integer NOT NULL,
  nome       text NOT NULL,
  endereco   text,
  bairro_tse text,
  bairro_id  integer REFERENCES bairro (id),
  geom       geometry(Point, 4326),
  UNIQUE (ano, zona, nr_local)
);
CREATE INDEX local_votacao_geom_idx ON local_votacao USING gist (geom);

CREATE TABLE secao (
  ano              integer NOT NULL,
  zona             integer NOT NULL,
  secao            integer NOT NULL,
  local_votacao_id integer REFERENCES local_votacao (id),
  eleitores_aptos  integer,
  PRIMARY KEY (ano, zona, secao)
);

CREATE TABLE votacao_secao (
  ano              integer NOT NULL,
  cargo            integer NOT NULL,
  zona             integer NOT NULL,
  secao            integer NOT NULL,
  candidato_numero text NOT NULL,
  candidato_nome   text,
  partido          text,
  votos            integer NOT NULL,
  PRIMARY KEY (ano, cargo, zona, secao, candidato_numero)
);

CREATE TABLE candidato_acompanhado (
  id      serial PRIMARY KEY,
  numero  text NOT NULL,
  nome    text NOT NULL,
  ano     integer NOT NULL,
  cargo   integer NOT NULL,
  principal boolean NOT NULL DEFAULT false,
  UNIQUE (numero, ano, cargo)
);

-- ============================================================
-- Importação / migração
-- ============================================================
CREATE TABLE importacao_execucao (
  id          serial PRIMARY KEY,
  tipo        text NOT NULL,          -- migracao_base44 | planilha | tse | kobo_reconciliacao
  iniciada_em timestamptz NOT NULL DEFAULT now(),
  concluida_em timestamptz,
  usuario_id  integer REFERENCES usuario (id),
  relatorio   jsonb,
  problemas   jsonb
);

-- Registros cujo bairro não foi reconhecido: não entram na base com texto livre
CREATE TABLE fila_correcao (
  id             serial PRIMARY KEY,
  texto_original text NOT NULL,
  texto_normal   text NOT NULL,
  fonte          text NOT NULL,    -- base44 | sendpulse | planilha | kobo
  lote           text,
  registro       jsonb NOT NULL,   -- registro já padronizado, aguardando bairro
  criado_em      timestamptz NOT NULL DEFAULT now(),
  resolvido_em   timestamptz,
  resolvido_por  integer REFERENCES usuario (id),
  bairro_id      integer REFERENCES bairro (id)
);
CREATE INDEX fila_correcao_texto_idx ON fila_correcao (texto_normal) WHERE resolvido_em IS NULL;

-- ============================================================
-- Kobo
-- ============================================================
CREATE TABLE kobo_envio (
  id                serial PRIMARY KEY,
  instance_id       text NOT NULL UNIQUE,   -- meta/instanceID: chave contra duplicidade
  asset_uid         text,
  formulario        text NOT NULL,          -- cadastro | moving
  kobo_id           bigint,
  coletor           text,                   -- _submitted_by
  usuario_id        integer REFERENCES usuario (id),
  equipe_id         integer REFERENCES equipe (id),
  inicio            timestamptz,
  fim               timestamptz,
  enviado_em        timestamptz,
  geom              geometry(Point, 4326),
  status_validacao  text NOT NULL DEFAULT 'em_espera' CHECK (status_validacao IN ('aprovado', 'nao_aprovado', 'em_espera')),
  pessoa_id         integer REFERENCES pessoa (id),
  dados             jsonb NOT NULL,
  anexos            jsonb NOT NULL DEFAULT '[]',
  recebido_via      text NOT NULL,          -- webhook | reconciliacao
  recebido_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kobo_envio_geom_idx ON kobo_envio USING gist (geom);

CREATE TABLE diagnostico_social (
  id             serial PRIMARY KEY,
  kobo_envio_id  integer NOT NULL UNIQUE REFERENCES kobo_envio (id),
  pessoa_id      integer REFERENCES pessoa (id),
  bairro_id      integer REFERENCES bairro (id),
  respostas      jsonb NOT NULL
);
