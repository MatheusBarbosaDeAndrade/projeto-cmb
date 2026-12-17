-- Segundo fator por e-mail (alternativa ao app autenticador, escolhida por
-- usuário). O código de 6 dígitos vai por e-mail (Resend) e guardamos só o hash.
ALTER TABLE usuario
  ADD COLUMN mfa_metodo text NOT NULL DEFAULT 'totp'
  CHECK (mfa_metodo IN ('totp', 'email'));

CREATE TABLE codigo_email (
  id           serial PRIMARY KEY,
  usuario_id   integer NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  codigo_hash  text NOT NULL,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  expira_em    timestamptz NOT NULL,
  tentativas   integer NOT NULL DEFAULT 0,
  usado_em     timestamptz
);
CREATE INDEX codigo_email_usuario ON codigo_email (usuario_id, criado_em DESC);
