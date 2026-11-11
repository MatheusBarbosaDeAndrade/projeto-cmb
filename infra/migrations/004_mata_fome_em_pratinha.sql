-- Malha oficial de bairros (IBGE, Censo 2022): "Mata Fome" não é bairro oficial,
-- fica dentro de Pratinha. Tudo o que apontava para Mata Fome passa para Pratinha
-- e "Mata Fome" vira nome alternativo (cadastros novos com esse texto caem em Pratinha).
-- Em banco novo (sem Mata Fome) não faz nada.
DO $$
DECLARE
  mf integer;
  pr integer;
BEGIN
  SELECT id INTO mf FROM bairro WHERE nome_oficial = 'Mata Fome';
  SELECT id INTO pr FROM bairro WHERE nome_oficial = 'Pratinha';
  IF mf IS NULL OR pr IS NULL THEN
    RETURN;
  END IF;

  UPDATE pessoa SET bairro_id = pr WHERE bairro_id = mf;
  UPDATE demanda SET bairro_id = pr WHERE bairro_id = mf;
  UPDATE local_votacao SET bairro_id = pr WHERE bairro_id = mf;
  UPDATE fila_correcao SET bairro_id = pr WHERE bairro_id = mf;
  UPDATE diagnostico_social SET bairro_id = pr WHERE bairro_id = mf;
  UPDATE equipe
     SET bairros_ids = ARRAY(SELECT DISTINCT unnest(array_replace(bairros_ids, mf, pr)))
   WHERE mf = ANY (bairros_ids);

  UPDATE bairro
     SET nomes_alternativos = ARRAY(
           SELECT DISTINCT x FROM unnest(
             nomes_alternativos || ARRAY['Mata Fome']
             || (SELECT nomes_alternativos FROM bairro WHERE id = mf)) x)
   WHERE id = pr;

  DELETE FROM bairro WHERE id = mf;
END $$;
