-- Novos campos no cadastro: RG e segundo telefone
ALTER TABLE pessoa ADD COLUMN IF NOT EXISTS rg text;
ALTER TABLE pessoa ADD COLUMN IF NOT EXISTS telefone2 text;  -- normalizado como o telefone
