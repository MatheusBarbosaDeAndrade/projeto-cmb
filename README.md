# projeto-cmb — Base Territorial

App de gestão dos **cadastros** e das **demandas políticas do gabinete**, com **mapa de Belém** que cruza os cadastros com o voto por bairro e seção, e integração com o **KoboToolbox** (trabalho de rua). Substitui o Base44.

Feito a partir do _Direcionamento técnico — app de cadastros e mapa eleitoral_ (`direcionamento_tecnico/`) e dos wireframes (`referencia_imagens/`).

## Rodar localmente

Requisitos: Docker e Node ≥ 22.22.1 para desenvolver (o hook de pre-commit usa o lint-staged, que exige essa versão; `nvm use` pega a do `.nvmrc`). O app em si roda com Node ≥ 20.9.

```bash
npm install
npm run services:up      # PostgreSQL 17 + PostGIS (porta 5435)
npm run seed             # migrações, 71 bairros, TSE, migração Base44/SendPulse, usuários e dados de demo
npm run dev              # http://localhost:3000
```

Usuários de teste (senha `homolog2026`), um por papel:

| Papel       | E-mail                                               |
| ----------- | ---------------------------------------------------- |
| Coordenação | coordenacao@exemplo.org                              |
| Assessor    | ana@exemplo.org, bruno@exemplo.org                   |
| Guerreiro   | joao@exemplo.org (Equipe Jurunas), maria.guerreira@… |
| Formiguinha | f07@exemplo.org (F-07), f03@…, f12@…, f21@…          |

O login tem **dois fatores**: depois da senha, o código de 6 dígitos do app autenticador. Para os usuários de teste: `npm run totp -- coordenacao@exemplo.org` (mostra o código atual e o link `otpauth://` para cadastrar no Google Authenticator/Authy). Em `/usuarios` dá para passar um usuário para **código por e-mail** (Resend); em desenvolvimento, sem `RESEND_API_KEY`, o código aparece no console do `npm run dev`. Ver [docs/operacao.md](docs/operacao.md#código-por-e-mail-resend).

> **Dados de exemplo.** Sem os exports reais, o `seed` gera arquivos FICTÍCIOS nos mesmos formatos das fontes (TSE em latin-1 com `;`, export do Base44, listas do SendPulse) em `data/exemplo/`, e o pipeline roda de ponta a ponta sobre eles. Os totais do Dr. Wanderlan batem com o Raio-X (16.531 em 2022, 12.841 em 2026; Pedreira + Jurunas + Terra Firme + Cabanagem = −1.737). **Todo o resto é inventado.** Para usar os dados reais veja [docs/operacao.md](docs/operacao.md).

## Telas

| Tela                                      | Rota          | Wireframe |
| ----------------------------------------- | ------------- | --------- |
| Login com 2 fatores                       | `/login`      | 1         |
| Cadastros: busca, edição e histórico      | `/cadastros`  | 2         |
| Mapa de Belém + ficha do bairro           | `/mapa`       | 3         |
| Demandas do gabinete                      | `/demandas`   | 4         |
| Relatório da migração                     | `/importacao` | 5         |
| Celular do Guerreiro (PWA)                | `/inicio`     | 6         |
| Agenda do gabinete (eventos e documentos) | `/agenda`     | —         |
| Equipes, usuários, categorias, órgãos     | `/usuarios`   | —         |

## Comandos

| Comando                          | O que faz                                                                  |
| -------------------------------- | -------------------------------------------------------------------------- |
| `npm run seed`                   | Prepara o ambiente do zero (reexecutável)                                  |
| `npm run migracao [-- pasta]`    | Migração Base44 + SendPulse (reexecutável, gera relatório)                 |
| `npm run tse -- <pasta> [ano…]`  | Carga do TSE + conferência com o Raio-X                                    |
| `npm run bairros:geojson -- arq` | Troca os polígonos esquemáticos pela malha oficial de bairros              |
| `npm run raiox -- [arq.csv]`     | Classificação do Raio-X dos bairros (colunas bairro, classificacao)        |
| `npm run kobo:reconciliar`       | Job diário: puxa envios pela API v2 do Kobo                                |
| `npm run kobo:simular -- [url]`  | Manda um envio de teste para o webhook (ensaio sem celular)                |
| `npm run alertas`                | Job diário: alertas de demandas paradas além do prazo                      |
| `npm run remoto:migrate`         | Migrações no banco remoto (Vercel), lendo `.env.remoto.local`              |
| `npm run remoto:backup`          | Backup do banco remoto em `backups/` (fora do Git); ver `docs/operacao.md` |
| `npm test`                       | Testes (unidade + integração; a integração exige `npm run dev` e o seed)   |

### Hook de pre-commit

O `npm install` ativa o hook (Husky, via script `prepare`). A cada `git commit`, o lint-staged ([.lintstagedrc.json](.lintstagedrc.json)) verifica **só os arquivos staged**: ESLint sem nenhum aviso (`--max-warnings=0`) nos `.js/.jsx/.mjs/.cjs` e `prettier --check` em todos os arquivos que o Prettier reconhece. Ele só verifica, não corrige: se o commit for barrado, rode `npm run lint:fix` / `npm run lint:eslint:fix`, faça `git add` de novo e repita o commit. Alterações não staged são ignoradas e preservadas.

Se o hook falhar com `util.styleText is not a function`, o Git está usando um Node antigo. Ajuste o padrão do nvm (`nvm alias default lts/krypton`). Para clientes Git gráficos, carregue o nvm em `~/.config/husky/init.sh`. Para pular o hook uma vez: `git commit -n`. Em CI: `HUSKY=0`.

## Documentação

- [docs/arquitetura.md](docs/arquitetura.md) — arquitetura, stack (e por que trocamos itens), modelo de dados, regras
- [docs/api.md](docs/api.md) — API REST
- [docs/roteiro-demo.md](docs/roteiro-demo.md) — os 7 passos da demo de 11/11
- [docs/kobo.md](docs/kobo.md) — integração, configuração e Kobo hospedado × servidor próprio
- [docs/operacao.md](docs/operacao.md) — dados reais, servidor de homologação, Vercel, backup
- [docs/decisoes-e-estimativas.md](docs/decisoes-e-estimativas.md) — prazo/esforço até produção, custo mensal, problemas de dados, decisões para o Philipe
