# Arquitetura

Um banco geográfico único, uma API e as telas (gestão e mapa). **Nenhuma tela fala direto com o banco** (todas usam `/api/v1/*`), e **nenhum dado entra sem passar pela validação** (`lib/validacao.js`, `lib/pessoas.js`, `lib/bairros.js`), seja ele digitado no app, importado de planilha, migrado do Base44/SendPulse ou vindo do Kobo.

```
 Fontes                    Validação (mesmas regras)        Banco                API              Telas
 ─────────                 ─────────────────────────        ─────                ───              ─────
 App (tela)        ──┐     CPF (dígito verificador)        PostgreSQL 17      /api/v1/*        Gestão (cadastros,
 Planilha/CSV      ──┤     Telefone +55 DDD                + PostGIS          (Next.js API     demandas, importação,
 Base44/SendPulse  ──┼──►  Bairro → tabela única     ──►   cadastros    ──►   routes, sessão   usuários)
 Kobo (webhook +   ──┤     Duplicidade CPF / tel+nome      eleição (TSE)      + 2FA + papéis)  Mapa (MapLibre/OSM)
   API v2 diária)  ──┘     Fila de correção                views do mapa                       PWA no celular
 TSE (CSV latin-1) ─────►  filtro Belém, ano, geocod.
```

## Stack

| Camada         | Direcionamento             | O que usamos                                                                  | Por quê                                                                                                                                                                                                                                                                           |
| -------------- | -------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banco          | PostgreSQL 16 + PostGIS    | **PostgreSQL 17 + PostGIS 3.5**                                               | Mesma escolha, versão atual estável                                                                                                                                                                                                                                               |
| Carga de dados | Python (pandas, geopandas) | **Node** (`lib/importacao/*`)                                                 | **Troca proposta:** o mesmo código de validação serve o app, a migração, a planilha e o Kobo — uma regra só, sem duas implementações divergentes. Reexecutável igual. Python continua possível para análises.                                                                     |
| Backend        | FastAPI ou NestJS          | **Next.js API routes (Node)**                                                 | É o que o time já tinha começado e domina; um único deploy. Rotas REST versionadas em `/api/v1`, documentadas em `docs/api.md`. Migrar para NestJS depois é mecânico (a lógica está em `lib/`).                                                                                   |
| Frontend       | React / Next.js como PWA   | **Next.js 16 (React 19) como PWA**                                            | Igual. Manifest + service worker, instalável no celular sem loja                                                                                                                                                                                                                  |
| Mapa           | MapLibre GL + OSM          | **MapLibre GL 5 + OpenStreetMap**                                             | Igual                                                                                                                                                                                                                                                                             |
| Geocodificação | Nominatim ou API paga      | **Nominatim (opcional) + aproximação**                                        | Com `NOMINATIM_URL`, geocodifica de verdade; sem ele, ponto aproximado dentro do bairro, **marcado** como `aprox_bairro`                                                                                                                                                          |
| Infra          | Docker, região Brasil      | **Docker Compose** (`infra/compose.homologacao.yaml`)                         | App + PostGIS + Caddy (HTTPS) + jobs diários + backup diário                                                                                                                                                                                                                      |
| Autenticação   | —                          | Sessão em cookie HttpOnly + **TOTP** (RFC 6238) ou código por e-mail (Resend) | Segundo fator com qualquer app autenticador, sem dependência externa (padrão); ou, por usuário, código de 6 dígitos por e-mail, mais simples e menos seguro. QR code no 1º acesso; "lembrar este aparelho" pede o código só uma vez a cada 30 dias por aparelho (a senha, sempre) |

## Papéis

Definidos em `lib/auth/permissoes.js` e aplicados **na API** (o menu só esconde o que já é bloqueado no servidor):

| Papel       | Vê                                              | Faz                                                                                          |
| ----------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Coordenação | Toda a base, todas as demandas, mapa completo   | Importa, exporta (auditado), edita qualquer registro, gerencia usuários, listas e fila       |
| Assessor    | Todos os cadastros e todas as demandas          | Registra, encaminha e atualiza demandas; dá o retorno ao cidadão; edita cadastros            |
| Guerreiro   | Só a própria equipe (cadastros e demandas dela) | Cadastra, abre demandas, edita os da equipe, vê o mapa **agregado** (sem pontos individuais) |
| Formiguinha | Só o que ela mesma cadastrou                    | Cadastra                                                                                     |

**Agenda** (`/agenda`): a coordenação cria eventos num dia do calendário e anexa documentos; assessor e guerreiro consultam (capacidades `verAgenda` e `gerenciarAgenda`). Formiguinha não vê.

"Equipe" = pessoas com `guerreiro_id` do Guerreiro da equipe, ou cadastradas por alguém da equipe. O vínculo pessoa → Guerreiro é feito pelo território da equipe (`equipe.bairros_ids`, editável em `/usuarios`) e pode ser ajustado à mão no cadastro.

## Regras de cadastro (`lib/pessoas.js`)

- CPF com dígito verificador; **CPF repetido não cria registro novo, atualiza o existente**.
- Telefone normalizado para `+55 91 9XXXX-XXXX`; segunda chave de duplicidade (telefone **+ nome parecido**, similaridade ≥ 0,75).
- Bairro sempre da **tabela única** (71 bairros + nomes alternativos). Não reconhecido → **fila de correção** (`fila_correcao`), nunca texto livre.
- Zona e seção opcionais (a tela incentiva).
- Todo registro guarda **origem, data e quem cadastrou** (tabela `cadastro`: uma pessoa pode ter vários cadastros).
- Toda escrita e exportação vai para `auditoria` (antes/depois) → histórico da tela de cadastros.

## Modelo de dados

Arquivos: `infra/migrations/*.sql` (aplicados por `npm run migrate`, também no início do container).

- **Cadastros:** `pessoa`, `cadastro`, `origem` (com `peso`), `equipe`, `usuario` (login separado da pessoa; `mfa_ativo`), `auditoria`, `sessao`
- **Demandas:** `demanda` (protocolo `AAAA-NNNNN`), `demanda_andamento` (**trigger impede alterar/apagar**), `demanda_anexo`, `categoria`, `orgao`, `alerta`
- **Território e eleição:** `bairro` (polígono, nomes alternativos, região, classificação do Raio-X), `local_votacao`, `secao`, `votacao_secao` (sempre com o **ano**), `candidato_acompanhado`
- **Importação e Kobo:** `importacao_execucao` (relatórios), `fila_correcao`, `kobo_envio` (`instance_id` único), `diagnostico_social`
- **Views materializadas** (atualizadas a cada importação): `mv_bairro_resumo` (por bairro e ano: votos do candidato, válidos, variação, cadastros, por mil eleitores, idade média, por origem) e `mv_secao_resumo` (o mesmo por seção, com o ponto do local de votação).

O bairro do TSE é o do **local de votação**; o do cadastro é o de **moradia**. As camadas do mapa usam cada um no seu lugar.

## Mapa

- **Camadas:** Votos (variação A→B, vermelho/laranja = perda, azul = ganho), Seções (pontos nos locais de votação, tamanho = votos), Cadastros (bairros por cadastros/mil eleitores + mapa de calor para coordenação/assessor), Trabalho de rua (envios do Kobo, cor por formiguinha), Demandas (abertas/resolvidas/atrasadas, filtro de status e categoria), Prioridade (contorno pela classificação).
- **Filtros:** período do cadastro (3 m, 6 m, 1 ano, mais antigos, intervalo livre), origem (marcar/desmarcar, **isolar Moving**, ponderar pelo peso da origem), eleição e candidato (pares 2018–2026), Guerreiro/equipe.
- **Ficha do bairro:** votos nas duas eleições e variação, seções com votos e aptos, cadastros totais/por origem/por período, por mil eleitores, idade média da base (dias desde o último cadastro de cada pessoa), classificação, demandas abertas e resolvidas, visitas de rua em 30 dias.
- **Lista de prioridades:** `índice = perda de votos A→B × (1 − cobertura recente)`, com cobertura recente = cadastros com último cadastro nos últimos 12 meses por mil eleitores, relativa ao bairro de maior cobertura (0–1). Fórmula em `lib/mapa.js`, fácil de trocar.
- **Polígonos:** enquanto a malha oficial não é carregada, os bairros são **esquemáticos** (Voronoi a partir do centro aproximado de cada bairro). `npm run bairros:geojson -- malha.geojson` troca pelos reais.
