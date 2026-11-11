# Operação: dados reais, homologação e backup

## Onde colocar os dados reais

Os arquivos brutos **nunca vão para o Git** (`data/brutos` está no `.gitignore`) e **não são editados**: a migração só lê e registra o sha256 de cada um no relatório. No servidor, guardá-los num bucket fechado e montar a pasta como somente leitura.

```
data/brutos/
  lotes.json                     origem de cada arquivo (passo 2 da migração)
  raiox_classificacao.csv        bairro,classificacao   (Reduto, Recuperar, Base, Expandir…)
  base44/<Entidade>.csv          export do Base44 (todas as tabelas, com created_date)
  sendpulse/<lista>.csv          listas do SendPulse
  tse/votacao_secao_<ano>_PA.csv           Portal de Dados Abertos do TSE (latin-1, ";")
  tse/eleitorado_local_votacao_<ano>.csv
  tse/consulta_cand_<ano>_PA.csv
```

Exemplo de `lotes.json`. Quando a origem não está no dado, ela é definida por lote; se faltar a informação, **perguntar ao Philipe por lote**:

```json
{
  "base44/Cadastro.csv": {
    "fonte": "base44",
    "origem_por_campo": "projeto",
    "origem_padrao": "Outros"
  },
  "sendpulse/lista_moving_2025.csv": {
    "fonte": "sendpulse",
    "origem": "Moving"
  },
  "sendpulse/lista_geral.csv": { "fonte": "sendpulse", "origem": "Outros" }
}
```

Os nomes de colunas aceitos estão em `lib/importacao/migracao.js` (`MAPEAMENTO`). Se o export real vier com outros nomes, basta ajustar ali. Os arquivos do TSE são reconhecidos pelos nomes e cabeçalhos padrão do portal (`NR_ZONA`, `NR_SECAO`, `NR_VOTAVEL`, `QT_VOTOS`, `CD_MUNICIPIO` e outros). O município de Belém é filtrado pelo código TSE `04278`.

Depois de colocar os arquivos:

```bash
npm run seed -- --sem-demo     # ou, por partes:
npm run tse -- data/brutos/tse # carga + conferência (16.531 / 12.841)
npm run raiox                  # classificação do Raio-X (data/brutos/raiox_classificacao.csv)
npm run migracao               # migração + relatório
npm run bairros:geojson -- data/brutos/bairros_belem.geojson nome   # malha oficial
```

`npm run seed` sempre começa gerando os dados fictícios em `data/exemplo/`, mas **usa `data/brutos` quando existir `data/brutos/lotes.json`**.

## Servidor de homologação

1. VM na região Brasil (AWS São Paulo, Azure Brazil South ou Magalu Cloud), com Docker. Para a homologação bastam 2 vCPU, 4 GB de RAM e 40 GB de disco.
2. DNS do domínio apontando para a VM (o Caddy emite o certificado HTTPS sozinho).
3. `cp infra/homologacao.env.exemplo infra/homologacao.env` e preencher **todas** as senhas e tokens.
4. `docker compose -p bt-homolog -f infra/compose.homologacao.yaml --env-file infra/homologacao.env up -d --build`
5. Carga: copiar os brutos para `data/brutos/` na VM e rodar `… exec app node scripts/seed.mjs --sem-demo`.
6. Cada usuário entra com a senha inicial e cadastra o segundo fator no primeiro login. Para criar os usuários reais, use `/usuarios`.

Containers: `app` (API + telas; aplica as migrações ao subir), `database` (PostGIS), `jobs` (cron: reconciliação do Kobo às 3h e alertas de prazo às 7h), `backup` (pg_dump diário às 2h30, guarda 14 dias) e `caddy` (HTTPS).

**Backup:** os dumps ficam no volume `backups`. Copie-os para fora do servidor (bucket) e teste a restauração: `pg_restore -d <banco> bt_AAAA-MM-DD.dump`.

## Produção

É a mesma imagem e o mesmo compose, com outro `.env`, outro banco e outro domínio. Homologação e produção ficam **separadas**.

## Depois da conferência da demo

O Base44 continua no ar, só leitura, até a conferência. Depois que a coordenação aprovar o relatório da migração, os dados de lá são apagados. Guarde antes o relatório (Importação → Exportar CSV) e os arquivos brutos no bucket fechado.
