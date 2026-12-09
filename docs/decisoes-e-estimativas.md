# O que os devs trazem além da demo

## 1. Estado atual (10/11)

| Item do plano                                                      | Situação                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Servidor de homologação (Docker, PostgreSQL + PostGIS)             | Compose pronto (`infra/compose.homologacao.yaml`); **falta subir na nuvem**    |
| Tabela única dos 71 bairros com nomes alternativos e polígonos     | Pronta; **contornos oficiais do IBGE (Censo 2022)** em `lib/dados`             |
| Carga do TSE 2018–2026 + locais de votação                         | Pipeline pronto e testado; **faltam os CSVs reais** do portal                  |
| Conferência contra o Raio-X                                        | Automática (tela de Importação e `npm run tse`)                                |
| Script de migração Base44/SendPulse + relatório                    | Pronto, reexecutável; **faltam os exports reais**                              |
| Kobo: conta, XLSForm, coleta offline                               | XLSForms gerados (`kobo/`); **falta criar a conta e testar no Android/iPhone** |
| Login com papéis e segundo fator                                   | Pronto (4 papéis, TOTP)                                                        |
| Busca, edição e histórico de cadastro                              | Pronto                                                                         |
| Demandas: protocolo, status, responsável, prazo, histórico, alerta | Pronto (anexos, painel, tempo médio, alerta diário)                            |
| Integração Kobo → API (REST Service + reconciliação v2)            | Pronta e testada com envios simulados; **falta testar com o Kobo real**        |
| Mapa: camadas, trabalho de rua, demandas, filtros                  | Pronto                                                                         |
| Ficha do bairro e lista de prioridades                             | Pronta                                                                         |
| Rascunho do diagnóstico social do Moving                           | `kobo/diagnostico_social_moving.xlsx`                                          |
| Ensaio da demo com os dados reais                                  | **Depende dos dados reais**; roteiro em `docs/roteiro-demo.md`                 |

## 2. Estimativa de prazo e esforço até produção

Estimativa para **1 dev em tempo integral** (com 2 devs, aproximadamente metade do prazo de calendário):

| Frente                                                                                                                  | Esforço               |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Migração com os dados reais: ajuste de colunas, rodadas, conferência com a coordenação, fila de correção                | 1–1,5 semana          |
| Malha oficial de bairros + geocodificação real (Nominatim próprio) + conferência dos locais do TSE                      | 1 semana              |
| Kobo real: contas, permissões, offline Android/iPhone, webhook, reconciliação, fotos                                    | 1 semana              |
| Segurança e LGPD: troca de senha pelo próprio usuário, política de retenção, termo de consentimento, revisão de acessos | 1 semana              |
| Ajustes de uso após o piloto com Guerreiros (telas no celular, desempenho com a base real)                              | 1–2 semanas           |
| Produção: ambiente separado, monitoramento, backup externo testado, documentação de operação                            | 0,5–1 semana          |
| **Total**                                                                                                               | **≈ 5,5–7,5 semanas** |

Fica de fora (o direcionamento já deixa para depois): fotos e anexos no cadastro, campos personalizados, envio automático de ofícios, portal do cidadão, rotas de visita, metas por equipe e hierarquia com mais de 3 níveis.

## 3. Custo mensal do servidor (estimativa a confirmar nas calculadoras de cada provedor)

| Item                                                  | Homologação                       | Produção              |
| ----------------------------------------------------- | --------------------------------- | --------------------- |
| VM app + banco (2 vCPU / 4 GB → 4 vCPU / 8 GB)        | R$ 150–350                        | R$ 350–800            |
| Disco + snapshots/backup externo (bucket)             | R$ 20–50                          | R$ 50–120             |
| Domínio / certificado (Let's Encrypt via Caddy)       | ~R$ 5                             | ~R$ 5                 |
| Nominatim próprio (opcional; ou só o lote dos 22 mil) | —                                 | R$ 0–300              |
| Kobo (ver `docs/kobo.md`)                             | hospedado: plano gratuito ou pago | próprio: + R$ 400–900 |
| **Total aproximado (Kobo hospedado gratuito)**        | **R$ 175–405/mês**                | **R$ 405–1.225/mês**  |
| **Total com Kobo em servidor próprio**                | —                                 | **R$ 805–2.125/mês**  |

Os valores mais baixos correspondem ao Magalu Cloud ou ao Azure B-series; os mais altos, à AWS São Paulo (sa-east-1). Todos os preços variam com o câmbio.

## 4. Problemas de dados encontrados na migração

> Com os **dados de exemplo**, o relatório já mostra os tipos de problema que o pipeline detecta e trata. As **quantidades reais** saem da primeira rodada com os exports verdadeiros (tela Importação → Exportar CSV).

| Problema                                                                                       | Tratamento                                                                                  |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| CPF com dígito verificador inválido                                                            | CPF descartado (registro entra sem CPF) e contado                                           |
| CPF formatado de jeitos diferentes (`000.000.000-00`, só dígitos)                              | Normalizado para 11 dígitos                                                                 |
| Telefone em vários formatos (`(91) 9…`, `5591…`, `091…`, sem o 9 inicial)                      | Normalizado para `+55 91 9XXXX-XXXX`                                                        |
| Telefone de preenchimento (`0000-0000`)                                                        | Recusado (conta como "sem telefone válido")                                                 |
| Bairro escrito de jeitos diferentes (caixa, acento, "Bairro do …")                             | Reconhecido pela tabela única e pelos nomes alternativos                                    |
| Bairro com erro de digitação ("TERRA FIRMI", "Jurunass")                                       | Fila de correção com sugestão → "Aceitar e virar apelido"                                   |
| Bairro que não é bairro ("perto da feira", "Cohab", "Estrada Nova", "Conj. Satélite") ou vazio | Fila de correção → escolher o bairro à mão (ou ligar ao CEP)                                |
| Mesma pessoa em várias origens/datas                                                           | Unida por CPF ou por telefone + nome parecido; todas as datas e origens ficam em `cadastro` |
| Registros sem origem no dado                                                                   | Origem definida por lote (`lotes.json`) → "Outros" até o Philipe responder                  |
| Locais de votação sem coordenada no TSE                                                        | Geocodificados; os que caem fora de Belém aparecem para conferência manual                  |
| Poucos cadastros com zona/seção (~35% no exemplo)                                              | Campo incentivado na tela e no Kobo                                                         |

## 5. Decisões técnicas que precisam do Philipe

1. **Kobo hospedado × servidor próprio** (prós, contras e custo em `docs/kobo.md`). Recomendação: hospedado no piloto. Antes, é preciso conferir se os termos de uso do servidor público permitem uso político.
2. **Origem dos lotes sem origem** (Base44 sem "projeto" e listas gerais do SendPulse): Moving, Gabinete, Campanha 2026 ou Outros?
3. **Classificação do Raio-X** dos 71 bairros (Reduto, Recuperar, Base, Expandir…): enviar a lista oficial (hoje ela é derivada dos dados de exemplo) e confirmar a **lista de bairros** (`lib/dados/bairros-belem.js`).
4. **Números de candidato** da vereadora (2020/2024) e dos concorrentes que queremos comparar.
5. **Peso das origens** no mapa (hoje Moving = 2, demais = 1).
6. **Fórmula do índice de prioridade**: manter `perda × (1 − cobertura recente)` com "recente" = 12 meses?
7. **Controle de qualidade do Kobo:** o cadastro entra na hora (e sai se for "não aprovado") ou **só depois de aprovado** (`KOBO_EXIGIR_APROVACAO=1`)?
8. **Prazo padrão** das demandas por categoria e **quem recebe** as demandas vindas da rua (hoje, o primeiro assessor ativo).
9. **Provedor da nuvem** (AWS São Paulo, Azure Brazil South ou Magalu) e **repositório Git privado da Amazônia Tech** (este projeto hoje está em `github.com/MatheusBarbosaDeAndrade/projeto-cmb`).
10. **Stack:** aprovar a troca do Python (carga) e do FastAPI/NestJS pelo Node/Next, com um código só para todas as validações (justificativa em `docs/arquitetura.md`).
11. **Serviço, origem e polo das demandas** (pedido da coordenação, dez/2026): confirmar o nome do polo "Catalina" e se o formulário Moving do Kobo deve passar a perguntar a origem (aluno/participante) e o polo, para que as demandas vindas dele já entrem com o serviço preenchido.
12. **Reabertura de demandas:** só a coordenação reabre, com motivo, até **60 dias** após o encerramento (`PRAZO_REABERTURA_DIAS` em `lib/demandas.js`); depois disso, abre-se uma demanda nova como reincidência. Confirmar o prazo.
