# KoboToolbox — a ferramenta de campo

O Kobo é onde o trabalho de rua acontece; o nosso app é onde esses dados chegam, são validados e viram mapa.

## Formulários (dois projetos no Kobo)

Gerados por `python kobo/gerar_xlsform.py` (requer `openpyxl`) a partir da mesma tabela de bairros do app:

| Arquivo                               | Projeto no Kobo             | Origem no banco | Status       |
| ------------------------------------- | --------------------------- | --------------- | ------------ |
| `kobo/cadastro_visita_rua.xlsx`       | Cadastro e visita de rua    | Kobo            | pronto       |
| `kobo/diagnostico_social_moving.xlsx` | Diagnóstico social (Moving) | Moving          | **rascunho** |

O **cadastro de rua** traz: consentimento (LGPD); nome; CPF com **validação do dígito verificador** em XPath; telefone; nascimento; município → **bairro em cascata** (64 bairros); endereço; CEP; zona/seção; **GPS**; **foto**; e "tem alguma demanda para o gabinete?" com categoria e descrição. A coleta registra início e fim, usuário e aparelho.

O **diagnóstico social do Moving** traz condições do domicílio (moradores, material, água, esgoto, lixo, alagamento), saúde (condições, acesso à UBS), renda e benefícios, e os serviços que faltam no bairro. Ele precisa ser validado com a equipe do Moving.

Ponto de partida: o formulário existente `cadastro_familias_guerreiros_wanderlan.xlsx`. Esse arquivo **não estava neste repositório**. Se os nomes dos campos dele forem diferentes, acrescente-os em `lib/kobo.js` (objeto `CAMPOS`), porque a API procura o campo pelo nome final (ignorando o grupo).

## Integração com o banco (implementada)

| Requisito                                    | Onde                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Envio automático (REST Service → webhook)    | `POST /api/v1/kobo/webhook?formulario=cadastro\|moving&token=…` (`pages/api/v1/kobo/webhook.js`)                                           |
| Reconciliação diária pela API v2             | `npm run kobo:reconciliar` → `/api/v2/assets/{uid}/data/` paginado (`lib/kobo.js#reconciliar`), agendado às 3h no container `jobs`         |
| Sem duplicidade (`meta/instanceID`)          | `kobo_envio.instance_id UNIQUE`; reenvio/reconciliação só atualiza                                                                         |
| Anexos baixados para o nosso armazenamento   | com `KOBO_TOKEN`, as fotos vão para `data/anexos/kobo/<instanceID>/`                                                                       |
| Mesmas regras de cadastro                    | `padronizarPessoa` + `gravarPessoa` (CPF, telefone, bairro → fila de correção)                                                             |
| Validação (aprovado / não aprovado / espera) | Guardada em `kobo_envio.status_validacao`. "Não aprovado" retira o cadastro gerado. `KOBO_EXIGIR_APROVACAO=1` faz só os aprovados entrarem |
| Quem coletou e de qual equipe                | `usuario.kobo_username` ↔ `_submitted_by`; a pessoa fica vinculada ao Guerreiro da equipe                                                  |
| Camada "Trabalho de rua"                     | pontos de `kobo_envio` por formiguinha, Guerreiro e dia (`/api/v1/mapa/pontos?camada=trabalho_rua`)                                        |
| Demanda vinda da rua                         | "tem demanda = sim" abre demanda com canal "Trabalho de rua (Kobo)"                                                                        |

## Passo a passo do estudo (checklist das duas semanas)

- [ ] Criar a conta da equipe e subir `kobo/cadastro_visita_rua.xlsx` (Deploy)
- [ ] Criar um usuário por coletor (ex.: `f07_jurunas`) e cadastrar o mesmo nome em `/usuarios` → "Usuário no Kobo"
- [ ] Permissões por Guerreiro: no projeto, compartilhar com o Guerreiro com "Ver envios" **restrito aos envios dos usuários da equipe** ("View submissions only from specific users")
- [ ] Testar a coleta **offline** no KoboCollect (Android): baixar o formulário, coletar sem sinal, enviar depois
- [ ] Testar no **Enketo** (iPhone, navegador): abrir o link do formulário, "Add to Home Screen", coletar offline
- [ ] **REST Service**: Projeto → Configurações → REST Services → URL `https://<homologacao>/api/v1/kobo/webhook?formulario=cadastro&token=<KOBO_WEBHOOK_TOKEN>`, tipo JSON
- [ ] Gerar o **token de API** (Conta → Segurança) → `KOBO_TOKEN`; copiar o `uid` do projeto (URL `…/forms/<uid>/`) → `KOBO_ASSET_CADASTRO`
- [ ] Puxar os mesmos envios pela API v2 (`npm run kobo:reconciliar`) e comparar com os que chegaram pelo webhook (Importação → Kobo: "pelo webhook" × "pela reconciliação")
- [ ] Subir o rascunho do Moving num **projeto separado**, com permissões próprias, e o webhook com `formulario=moving`

## Kobo hospedado × servidor próprio (para decidir na reunião)

> Os valores abaixo são **estimativas a confirmar**: os preços e limites dos planos do Kobo mudam, então é preciso conferir em kobotoolbox.org antes da reunião.

|                         | Servidor hospedado (KoboToolbox)                                                                            | Kobo no nosso servidor (`kobo-install`)                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Implantação             | Imediata                                                                                                    | 1–3 dias (Docker: kpi, kobocat, enketo, MongoDB, PostgreSQL, Redis, nginx)              |
| Manutenção              | Nenhuma                                                                                                     | Atualizações, backup, certificados, monitoramento: ~4–8 h/mês de dev                    |
| Custo de infraestrutura | Plano gratuito com limite mensal de envios e armazenamento; acima disso, planos pagos (conferir os valores) | VM 4 vCPU / 8 GB / 100 GB na região Brasil: ~R$ 400–900/mês, mais o tempo de manutenção |
| Dados                   | Servidores no exterior (EUA/UE); os dados pessoais saem do país                                             | Ficam no Brasil e sob nosso controle (LGPD)                                             |
| Termos de uso           | **Verificar se os termos do servidor público permitem uso político-partidário**                             | Sem restrição de terceiros                                                              |
| Escala                  | Limitada pelo plano                                                                                         | Limitada pela VM                                                                        |
| Risco                   | Mudança de plano ou de termos                                                                               | Indisponibilidade se a manutenção falhar                                                |

**Recomendação inicial:** usar o **hospedado** no piloto (já para a demo, sem custo de implantação). Se o volume ou os termos de uso exigirem, ou se a coordenação quiser os dados no Brasil, migrar para o **servidor próprio** antes da escala. A integração é a mesma nos dois casos: só mudam `KOBO_URL` e o token.
