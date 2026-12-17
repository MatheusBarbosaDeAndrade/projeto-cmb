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
6. Cada usuário entra com a senha inicial e cadastra o segundo fator no primeiro login, lendo o QR code da tela com o app autenticador (ou, no celular, pelo link "Abrir no app autenticador"). Marcando "Lembrar este aparelho", o código só é pedido de novo naquele aparelho depois de 30 dias. Para criar os usuários reais, use `/usuarios`. Aparelho perdido ou trocado: "Resetar 2FA" na linha do usuário, que também faz os aparelhos lembrados pedirem o código de novo. Quem não consegue usar o app pode receber o código **por e-mail** (coluna "2º fator" em `/usuarios`; ver "Código por e-mail" abaixo).

Containers: `app` (API + telas; aplica as migrações ao subir), `database` (PostGIS), `jobs` (cron: reconciliação do Kobo às 3h e alertas de prazo às 7h), `backup` (pg_dump diário às 2h30, guarda 14 dias) e `caddy` (HTTPS).

**Backup:** os dumps ficam no volume `backups`. Copie-os para fora do servidor (bucket) e teste a restauração: `pg_restore -d <banco> bt_AAAA-MM-DD.dump`.

## Produção

É a mesma imagem e o mesmo compose, com outro `.env`, outro banco e outro domínio. Homologação e produção ficam **separadas**.

## Vercel (alternativa ao servidor próprio)

O app também roda na Vercel, com um Postgres gerenciado. O que muda em relação ao servidor próprio:

| Item                 | Servidor próprio (compose)          | Vercel                                                                                         |
| -------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| Banco                | container PostGIS                   | Postgres gerenciado com `postgis`, `unaccent` e `pg_trgm` (Neon, Supabase), região São Paulo   |
| Migrações            | aplicadas ao subir o container      | `npm run remoto:migrate`, da sua máquina, **antes** de publicar a versão nova                  |
| Anexos de demandas   | disco (`PASTA_ANEXOS`)              | no banco (`demanda_anexo.conteudo`); fotos do Kobo ficam no Kobo (guardamos a URL)             |
| Tamanho dos envios   | anexo até 10 MB, planilha até 25 MB | a Vercel recusa requisições acima de 4,5 MB: anexo até 3 MB, planilha até ~3 MB                |
| Jobs diários         | container `jobs`                    | Vercel Cron (`vercel.json`) chamando `/api/v1/cron/<tarefa>` com `CRON_SECRET`                 |
| Migração Base44, TSE | pela tela ou linha de comando       | só pela linha de comando, da sua máquina (`.env.remoto.local`); o botão da tela fica desligado |
| Backup               | container `backup`                  | `npm run remoto:backup`, da sua máquina (ver abaixo); o do provedor só volta poucas horas      |

Passo a passo:

1. Crie o banco no provedor, **na região São Paulo** (dados pessoais, LGPD). Pegue a URL do _pooler_ e a URL direta.
2. `cp infra/vercel.env.exemplo .env.remoto.local` e preencha. Para os comandos da sua máquina use a URL **direta** em `DATABASE_URL`.
3. `npm run remoto:migrate` e, na primeira vez, a carga: `npm run remoto:seed -- --sem-demo` (com os brutos em `data/brutos/`).
4. Na Vercel: importe o repositório (framework Next.js, sem mudar build). Em _Environment Variables_ cadastre as de `infra/vercel.env.exemplo`, com a URL do **pooler** em `DATABASE_URL`. O `vercel.json` já fixa a região `gru1` (São Paulo) e os crons.
5. No Kobo, aponte o REST Service para `https://<domínio-na-vercel>/api/v1/kobo/webhook?formulario=cadastro&token=<KOBO_WEBHOOK_TOKEN>`.
6. Os _preview deployments_ usam as mesmas variáveis, a menos que você as separe por ambiente: não aponte preview para o banco de produção.

Os crons rodam em UTC: reconciliação do Kobo às 6h UTC (3h em Belém) e alertas às 10h UTC (7h em Belém). No plano Hobby a Vercel dispara cada cron uma vez por dia, em algum momento dentro da hora marcada.

### Backup na Vercel

O plano gratuito da Neon só permite voltar poucas horas no tempo. Faça um backup próprio **pelo menos uma vez por semana** (e antes de toda migração ou carga):

```sh
npm run remoto:backup                       # grava em backups/bt_remoto_AAAA-MM-DD_HHMM.dump
npm run remoto:backup -- --pasta /caminho   # outra pasta (ou a variável BACKUP_PASTA)
npm run remoto:backup -- --manter 30        # quantos arquivos guardar (padrão 14)
```

Precisa do `pg_dump`/`pg_restore` na máquina, de versão **igual ou maior** que a do banco (`sudo apt install postgresql-client`). O comando usa a conexão direta (troca o host do pooler sozinho), confere se o arquivo abre no `pg_restore` e se traz as tabelas principais, e apaga os mais antigos. O arquivo tem dados pessoais: fica com permissão só do seu usuário, a pasta `backups/` está no `.gitignore`, e a cópia para fora da máquina deve ir para um local protegido.

Para testar a restauração sem tocar em nada, use um container descartável:

```sh
docker run -d --rm --name bt-restauracao -e POSTGRES_PASSWORD=teste -p 55432:5432 postgis/postgis:18-3.6-alpine
PGPASSWORD=teste pg_restore --no-owner --no-acl -h localhost -p 55432 -U postgres -d postgres backups/bt_remoto_AAAA-MM-DD_HHMM.dump
PGPASSWORD=teste psql -h localhost -p 55432 -U postgres -c "SELECT count(*) FROM pessoa"
docker stop bt-restauracao
```

## Código por e-mail (Resend)

O segundo fator é escolhido por usuário em `/usuarios`: **app autenticador** (padrão, mais seguro) ou **código por e-mail** (mais simples: quem acessa o e-mail da pessoa recebe o código). Trocar o método recomeça o segundo fator, como o "Resetar 2FA". O código vale 10 minutos e uma vez; só o último enviado vale; 5 erros o invalidam; "Reenviar" só depois de 60 s e no máximo 5 por hora.

O envio usa o [Resend](https://resend.com) (plano gratuito: 3.000 e-mails/mês, 100/dia). Variáveis (na Vercel ou no `.env` do servidor):

- `RESEND_API_KEY` — Resend → _API Keys_.
- `EMAIL_REMETENTE` — ex.: `Base Territorial <nao-responda@seudominio.com.br>`, com o domínio verificado no Resend (_Domains_: registros SPF e DKIM no DNS). **Sem domínio próprio** (só o endereço `*.vercel.app`), deixe em branco: o remetente padrão `onboarding@resend.dev` só entrega no e-mail da própria conta Resend, o que serve para testar, não para a equipe.

Sem `RESEND_API_KEY`: em desenvolvimento o e-mail só aparece no console do `npm run dev` (o código vem no assunto); em produção o login de quem usa e-mail falha com uma mensagem clara. O CI roda o build de produção com `EMAIL_SIMULADO=1`, que libera esse modo "só console"; não use essa variável em homologação ou produção (na produção da Vercel ela é ignorada).

## Depois da conferência da demo

O Base44 continua no ar, só leitura, até a conferência. Depois que a coordenação aprovar o relatório da migração, os dados de lá são apagados. Guarde antes o relatório (Importação → Exportar CSV) e os arquivos brutos no bucket fechado.
