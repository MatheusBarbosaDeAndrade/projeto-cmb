-- "Lembrar este aparelho": depois do código de 6 dígitos, o aparelho fica
-- confiável por um prazo e o login nele pede só a senha. Guardamos só o hash
-- do token (o token fica no cookie do aparelho).
CREATE TABLE dispositivo_confiavel (
  token_hash  text PRIMARY KEY,
  usuario_id  integer NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  descricao   text,            -- navegador/aparelho (User-Agent), para a coordenação
  criado_em   timestamptz NOT NULL DEFAULT now(),
  ultimo_uso  timestamptz,
  expira_em   timestamptz NOT NULL
);
CREATE INDEX dispositivo_confiavel_usuario ON dispositivo_confiavel (usuario_id);
