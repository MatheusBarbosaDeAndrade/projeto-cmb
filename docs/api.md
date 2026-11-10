# API REST (`/api/v1`)

JSON. Autenticação por cookie de sessão (`bt_sessao`, HttpOnly) **com segundo fator concluído**; sem isso, `401`. Sem permissão do papel, `403`. Erros: `{ "erro": "mensagem" }`.

## Autenticação

| Método | Rota              | Corpo              | Resposta                                                                   |
| ------ | ----------------- | ------------------ | -------------------------------------------------------------------------- |
| POST   | `/auth/login`     | `{ email, senha }` | `{ etapa: 2, configurar }` — `configurar` traz o segredo TOTP no 1º acesso |
| POST   | `/auth/verificar` | `{ codigo }`       | `{ ok, papel }` — libera a sessão                                          |
| POST   | `/auth/sair`      | —                  |                                                                            |
| GET    | `/me`             | —                  | usuário, capacidades do papel, alertas não lidos                           |

## Cadastros

| Método | Rota                | Papel                                | Descrição                                                                                  |
| ------ | ------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| GET    | `/pessoas?q=`       | todos (escopo do papel)              | Busca por nome, CPF ou telefone, do mais recente ao mais antigo                            |
| POST   | `/pessoas`          | todos                                | Novo cadastro (`origem_id` obrigatório). CPF/telefone existente → atualiza (`unido: true`) |
| GET    | `/pessoas/:id`      | todos (escopo)                       | Pessoa + cadastros (origens/datas) + histórico + demandas                                  |
| PUT    | `/pessoas/:id`      | coord., assessor, guerreiro (equipe) | Edição; grava antes/depois na auditoria                                                    |
| GET    | `/pessoas/exportar` | coordenação                          | CSV da base (exportação auditada)                                                          |
| GET    | `/listas`           | todos                                | Bairros (tabela única), origens, categorias, órgãos, equipes, candidatos…                  |

## Demandas

| Método   | Rota                      | Papel                       | Descrição                                                                                                                                                                          |
| -------- | ------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET      | `/demandas`               | coord., assessor, guerreiro | Lista (filtros `status`=…/`abertas`/`atrasadas`, `categoria_id`, `bairro_id`, `responsavel_id`, `q`) + painel (por status, categoria, bairro, responsável, tempo médio, atrasadas) |
| POST     | `/demandas`               | coord., assessor, guerreiro | Nova demanda: `pessoa_id` **ou** `nova_pessoa` (cadastro criado na hora), `titulo`, `categoria_id`, `bairro_id`, `prazo`, `canal_entrada`, `responsavel_id`, `anexos[]`            |
| GET      | `/demandas/:id`           | idem (escopo)               | Detalhe + histórico (nunca apagado) + anexos                                                                                                                                       |
| POST     | `/demandas/:id/andamento` | coord., assessor            | `{ status, anotacao, orgao_id, instrumento, anexos[] }`. Encaminhar exige órgão e instrumento; encerrar exige retorno                                                              |
| GET      | `/demandas/anexo/:id`     | idem (escopo)               | Download do anexo                                                                                                                                                                  |
| GET/POST | `/alertas`                | coord., assessor, guerreiro | Alertas de prazo do usuário / marcar como lidos                                                                                                                                    |

Anexos: `{ nome, tipo, conteudo_base64 }` (até 10 MB cada).

## Mapa

Parâmetros comuns: `anoA`, `anoB`, `cargo`, `candidato`, `periodo` (`3m|6m|1a|antigos|intervalo|todos`), `de`, `ate`, `origens` (ids), `ponderar=1`, `equipe`, `dem_status`, `dem_categoria`.

| Método | Rota                   | Descrição                                                                                                                        |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/mapa/bairros`        | GeoJSON dos 64 bairros com votos, variação, cadastros, por mil, cobertura recente, idade média, demandas, índice + `prioridades` |
| GET    | `/mapa/bairros/:id`    | Ficha do bairro                                                                                                                  |
| GET    | `/mapa/pontos?camada=` | `secoes`, `trabalho_rua` (`dias`), `demandas`, `cadastros` (só coordenação/assessor)                                             |

## Importação e Kobo

| Método       | Rota                                               | Papel       | Descrição                                                               |
| ------------ | -------------------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| GET          | `/importacao`                                      | coordenação | Último relatório da migração, fila de correção, Kobo, conferência TSE   |
| POST         | `/importacao`                                      | coordenação | Roda a migração de novo                                                 |
| POST         | `/importacao/fila`                                 | coordenação | `{ texto_normal, bairro_id, virar_apelido }`                            |
| POST         | `/importacao/planilha`                             | coordenação | `{ nome_arquivo, origem_id, conteudo_base64 }` (CSV)                    |
| GET          | `/importacao/relatorio-csv`                        | coordenação | Relatório da migração em CSV                                            |
| POST         | `/kobo/webhook?formulario=cadastro\|moving&token=` | token       | REST Service do Kobo (JSON do envio). Idempotente por `meta/instanceID` |
| GET          | `/inicio`                                          | todos       | Painel do celular                                                       |
| GET/POST/PUT | `/usuarios`                                        | coordenação | Usuários, equipes (território), categorias, órgãos                      |
| GET          | `/status`                                          | público     | Saúde do serviço e do banco                                             |
