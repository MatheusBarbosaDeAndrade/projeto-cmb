-- Candidatos acompanhados conferidos nos arquivos de candidatos do TSE
-- (a mesma lista de lib/dados/referencia.js). Os números provisórios caíam em
-- outras pessoas: 15150 vereador 2020 era "MARILIA" e 45333 em 2022 era
-- "PROF. MARIZETE BARBOSA".
DELETE FROM candidato_acompanhado
 WHERE (numero = '15150' AND cargo = 13 AND ano IN (2020, 2024))
    OR (numero = '45333' AND cargo = 7 AND ano IN (2022, 2026));

INSERT INTO candidato_acompanhado (numero, nome, ano, cargo, principal) VALUES
  ('15615', 'Blenda Quaresma', 2020, 13, true),
  ('15615', 'Blenda Quaresma', 2024, 13, true),
  ('15150', 'Zeca Pirão', 2022, 7, false),
  ('15150', 'Zeca Pirão', 2026, 7, false),
  ('50123', 'Lívia Duarte', 2022, 7, false),
  ('50123', 'Lívia Duarte', 2026, 7, false),
  ('44444', 'Victor Dias', 2022, 7, false),
  ('44444', 'Victor Dias', 2026, 7, false)
ON CONFLICT (numero, ano, cargo) DO NOTHING;
