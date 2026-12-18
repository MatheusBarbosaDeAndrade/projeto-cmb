# API REST (`/api/v1`)

JSON. Autenticação por cookie de sessão (`bt_sessao`, HttpOnly) **com segundo fator concluído**; sem isso, `401`. Sem permissão do papel, `403`. Erros: `{ "erro": "mensagem" }`.

## Autenticação

| Método | Rota              | Corpo                  | Resposta                                                                                                                                                                                                                                                                                                                                                                              |
| ------ | ----------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/login`     | `{ email, senha }`     | App autenticador: `{ etapa: 2, metodo: "totp", configurar, dias_lembrar }` — `configurar` traz o segredo TOTP, a URI `otpauth://` e o QR code (SVG) no 1º acesso. Código por e-mail: envia o código e responde `{ etapa: 2, metodo: "email", email (mascarado), aguardar, validade_min, dias_lembrar }`. Em aparelho lembrado: `{ etapa: "pronto", papel }`, com a sessão já liberada |
| POST   | `/auth/verificar` | `{ codigo, lembrar? }` | `{ ok, papel }` — libera a sessão. Com `lembrar: true`, grava o cookie `bt_dispositivo` (aparelho confiável por `dias_lembrar` dias)                                                                                                                                                                                                                                                  |
| POST   | `/auth/reenviar`  | —                      | Só para quem usa código por e-mail, entre as duas etapas: envia outro código, `{ ok, aguardar }`. `429` antes de `aguardar` segundos ou depois de 5 códigos na hora                                                                                                                                                                                                                   |
| POST   | `/auth/sair`      | —                      |                                                                                                                                                                                                                                                                                                                                                                                       |
| GET    | `/me`             | —                      | usuário, capacidades do papel, alertas não lidos                                                                                                                                                                                                                                                                                                                                      |

## Cadastros

| Método | Rota                | Papel                                | Descrição                                                                                                         |
| ------ | ------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| GET    | `/pessoas?q=`       | todos (escopo do papel)              | Busca por nome, CPF ou telefone, do mais recente ao mais antigo                                                   |
| POST   | `/pessoas`          | todos                                | Novo cadastro (`origem_id` obrigatório). CPF/telefone existente → atualiza (`unido: true`)                        |
| GET    | `/pessoas/:id`      | todos (escopo)                       | Pessoa + cadastros (origens/datas) + histórico + demandas                                                         |
| PUT    | `/pessoas/:id`      | coord., assessor, guerreiro (equipe) | Edição; grava antes/depois na auditoria                                                                           |
| GET    | `/pessoas/exportar` | coordenação                          | CSV da base (exportação auditada)                                                                                 |
| GET    | `/listas`           | todos                                | Bairros (tabela única), origens, categorias, órgãos, serviços com polos, origens no serviço, equipes, candidatos… |

## Demandas

| Método   | Rota                      | Papel                       | Descrição                                                                                                                                                                                                                                                                                                                                              |
| -------- | ------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET      | `/demandas`               | coord., assessor, guerreiro | Lista (filtros `status`=…/`abertas`/`atrasadas`, `categoria_id`, `bairro_id`, `responsavel_id`, `servico_id`, `polo_id`, `q`) + painel (por status, categoria, bairro, responsável, serviço/polo, tempo médio, atrasadas, reabertas)                                                                                                                   |
| POST     | `/demandas`               | coord., assessor, guerreiro | Nova demanda: `pessoa_id` **ou** `nova_pessoa` (cadastro criado na hora), `titulo`, `categoria_id`, `bairro_id`, `prazo`, `canal_entrada`, `responsavel_id`, `anexos[]`. Opcionais: `servico_id` (com ele, `servico_vinculo` = `aluno`\|`participante` e `polo_id` **ou** `polo_outro` são obrigatórios) e `reincidencia_de` (id de demanda encerrada) |
| GET      | `/demandas/:id`           | idem (escopo)               | Detalhe + histórico (nunca apagado) + anexos + reincidências + `reabertura` (`ate`, `no_prazo`, `pode`)                                                                                                                                                                                                                                                |
| POST     | `/demandas/:id/andamento` | coord., assessor            | `{ status, anotacao, orgao_id, instrumento, anexos[] }`. Encaminhar exige órgão e instrumento; encerrar exige retorno                                                                                                                                                                                                                                  |
| POST     | `/demandas/:id/reabrir`   | coordenação                 | `{ motivo, prazo }`. Só demanda encerrada, até 60 dias após o encerramento; motivo (10+ caracteres) e prazo novo obrigatórios. Volta para Em análise; a reabertura entra no histórico                                                                                                                                                                  |
| GET      | `/demandas/anexo/:id`     | idem (escopo)               | Download do anexo                                                                                                                                                                                                                                                                                                                                      |
| GET/POST | `/alertas`                | coord., assessor, guerreiro | Alertas de prazo do usuário / marcar como lidos                                                                                                                                                                                                                                                                                                        |

Anexos: `{ nome, tipo, conteudo_base64 }` (até 10 MB cada).

## Agenda

| Método | Rota                  | Papel                       | Descrição                                                                                                     |
| ------ | --------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| GET    | `/agenda?mes=AAAA-MM` | coord., assessor, guerreiro | Eventos do mês (`id, data, titulo, descricao, total_anexos`)                                                  |
| POST   | `/agenda`             | coordenação                 | `{ data, titulo, descricao? }` → `{ evento }`                                                                 |
| GET    | `/agenda/:id`         | coord., assessor, guerreiro | Evento + anexos (`id, nome, tamanho, visualizavel`)                                                           |
| PUT    | `/agenda/:id`         | coordenação                 | `{ data, titulo, descricao? }`                                                                                |
| DELETE | `/agenda/:id`         | coordenação                 | Exclui o evento e os anexos                                                                                   |
| POST   | `/agenda/:id/anexos`  | coordenação                 | `{ nome, conteudo_base64 }` — um arquivo por requisição (mesmo limite e armazenamento dos anexos de demandas) |
| GET    | `/agenda/anexo/:id`   | coord., assessor, guerreiro | PDF, imagem e texto abrem na aba (tipo pela extensão); o resto, ou com `?baixar=1`, é download                |
| DELETE | `/agenda/anexo/:id`   | coordenação                 | Remove o anexo                                                                                                |

Criação, edição, exclusão e anexos ficam na auditoria (`tabela = 'evento'`).

## Mapa

Parâmetros comuns: `anoA`, `anoB`, `cargo`, `candidato`, `periodo` (`3m|6m|1a|antigos|intervalo|todos`), `de`, `ate`, `origens` (ids), `ponderar=1`, `equipe`, `dem_status`, `dem_categoria`.

| Método | Rota                   | Descrição                                                                                                                        |
| ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/mapa/bairros`        | GeoJSON dos 71 bairros com votos, variação, cadastros, por mil, cobertura recente, idade média, demandas, índice + `prioridades` |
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
