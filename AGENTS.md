<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# projeto-cmb — Base Territorial

App de gestão política de um gabinete parlamentar em Belém (PA): cadastros de pessoas, demandas do gabinete, mapa eleitoral por bairro/seção e coleta de campo pelo KoboToolbox. Substitui uma ferramenta anterior (Base44), cujos dados são migrados.

Esta seção descreve **o que é estável** no projeto. Estado atual, pendências, números e prazos mudam: consulte sempre as fontes abaixo em vez de confiar em memória ou em resumos antigos.

## Onde está a verdade

- `README.md` — como rodar, usuários de teste, telas, comandos (`package.json` → `scripts` é a lista definitiva).
- `docs/` — arquitetura, API, operação, integração Kobo, roteiro de demo, decisões e estimativas (estado atual do projeto).
- `direcionamento_tecnico/` — o pedido original (requisitos). `referencia_imagens/` — wireframes das telas.
- `git log` — histórico do que foi feito.

## Estrutura

- `pages/` — telas (Next.js **Pages Router**). `pages/api/v1/` — API REST versionada.
- `lib/` — regras de negócio e validação (as rotas da API e os scripts chamam daqui). `lib/auth/` — sessão, papéis/permissões, senha, TOTP. `lib/importacao/` — cargas (CSV, TSE, migração, bairros). `lib/dados/` — dados de referência (bairros, malha geográfica).
- `components/` — componentes React compartilhados.
- `infra/` — Docker Compose (dev e homologação), conexão ao banco, migrações SQL numeradas em `infra/migrations/`, backup, Caddy.
- `scripts/` — comandos de linha (seed, cargas, jobs diários), chamados pelos `npm run`.
- `kobo/` — formulários XLSForm e o gerador deles.
- `tests/unit` e `tests/integration` — Jest; a integração exige o app rodando (`npm run dev`).
- `data/` — arquivos de entrada (fora do git); o seed gera dados **fictícios** em `data/exemplo/` quando não há os reais.

## Regras de arquitetura

- **Nenhuma tela acessa o banco direto**: tudo passa por `/api/v1/*`.
- **Nenhum dado entra sem a validação comum** de `lib/` (CPF, telefone, bairro pela tabela única de bairros com nomes alternativos, duplicidade, fila de correção) — vale para tela, planilha, migração e Kobo. Não duplique regras de validação em outro lugar.
- Mudança de esquema = nova migração SQL numerada em `infra/migrations/` (não editar migrações já aplicadas).
- Cargas e seed são **reexecutáveis** (idempotentes); mantenha assim.
- Permissões por papel ficam em `lib/auth/`; toda rota nova deve checar sessão e papel.

## Stack e convenções

- Next.js + React, PostgreSQL + PostGIS (Docker), MapLibre GL + OpenStreetMap, Node (ESM, `"type": "module"`), Jest, Prettier, ESLint. Versões: veja `package.json`, `.nvmrc` e `infra/compose.yaml`.
- JavaScript puro (sem TypeScript); 2 espaços de indentação. Formatação: Prettier (`npm run lint:check` / `lint:fix`). Lint: ESLint com `eslint-config-next` em `eslint.config.mjs` (`npm run lint:eslint:check` / `lint:eslint:fix`); o `next lint` não existe mais e o `next build` não roda lint.
- Código, nomes, mensagens de commit e documentação em **português**.
- Os dados de pessoas são pessoais (LGPD): não exponha dados reais em logs, testes, exemplos ou serviços externos.
