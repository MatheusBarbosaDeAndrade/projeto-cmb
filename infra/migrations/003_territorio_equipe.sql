-- Território de cada equipe (bairros): base do vínculo pessoa -> Guerreiro.
-- Pessoas sem Guerreiro que moram nesses bairros são vinculadas automaticamente
-- a cada importação (lib/equipes.js).
ALTER TABLE equipe ADD COLUMN bairros_ids integer[] NOT NULL DEFAULT '{}';
