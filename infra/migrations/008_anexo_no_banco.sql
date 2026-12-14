-- Anexos de demandas guardados no próprio banco (hospedagem sem disco
-- persistente, como a Vercel). Anexos antigos continuam no disco: quem tem
-- `conteudo` é servido do banco, quem tem só `arquivo`, do armazenamento.
ALTER TABLE demanda_anexo ADD COLUMN conteudo bytea;
ALTER TABLE demanda_anexo ALTER COLUMN arquivo DROP NOT NULL;
ALTER TABLE demanda_anexo ADD CONSTRAINT demanda_anexo_tem_arquivo
  CHECK (arquivo IS NOT NULL OR conteudo IS NOT NULL);
