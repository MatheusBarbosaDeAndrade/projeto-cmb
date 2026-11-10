# Roteiro da demo — 11/11 (15 minutos)

Antes: `npm run totp` para os códigos do segundo fator (ou os apps autenticadores já configurados), dois navegadores (ou uma janela anônima) e o celular com o KoboCollect.

## 1. Login com dois perfis (2 min)

1. Janela A: `coordenacao@exemplo.org` → senha → código de 6 dígitos. Menu: Cadastros, Demandas, Mapa, Importação, Equipes e usuários. Cadastros: ~19 mil pessoas.
2. Janela B (celular ou janela estreita): `joao@exemplo.org` (Guerreiro, Equipe Jurunas). Cai em **Início** (tela 6): "Você vê só a sua equipe". Em Cadastros, só ~2 mil pessoas. Sem Importação. No mapa, o filtro de equipe vem travado e não há pontos individuais.
3. (Opcional) `f07@exemplo.org`: vê só o que ela cadastrou; não vê demandas.

## 2. Busca, edição e histórico (2 min)

Coordenação → Cadastros → buscar **"Maria Silva"** (ou o CPF, ou "99123-1234"). Na ficha de Maria Silva Exemplo: etiquetas **Moving · 03/2026** e **Kobo · 10/2026**, CPF com "✓ Dígito verificador válido" e telefone normalizado. Trocar o endereço → **Salvar alterações** → o histórico mostra "Endereço alterado" com o valor antigo riscado. O histórico também mostra "Telefone alterado · Ana (Assessor)", "Duplicado unido (mesmo CPF)", "Novo cadastro via Kobo · formiguinha F-07" e "Cadastro original · origem Moving".

## 3. Demanda do começo ao fim (3 min)

1. Na ficha da Maria: **Abrir demanda para esta pessoa** → título, categoria, prazo → protocolo `2026-NNNNN` gerado.
2. Entrar como **Ana** (assessor) → Demandas: os cartões por status, a faixa "⚠ N demandas paradas além do prazo · responsáveis e coordenação foram avisados" e o contador no menu.
3. Na demanda: Em análise → **Encaminhada** (o sistema exige órgão e instrumento; anexar o ofício em PDF) → Em andamento → **Resolvida**. Sem anotação, o sistema recusa: "Ao encerrar, o retorno ao solicitante é obrigatório". O histórico "nunca apagado" mostra cada passo com data, autor, anotação e anexos.

## 4. Relatório da migração (2 min)

Coordenação → Importação (tela 5): registros lidos, pessoas únicas, duplicados unidos, corrigidos, pendentes; qualidade (CPF inválido, sem telefone, bairro não reconhecido, com zona/seção, geocodificados); por origem e por ano. Na fila de correção, **"TERRA FIRMI" → Aceitar e virar apelido**: os registros entram na base e o texto passa a ser reconhecido. **Rodar de novo** dá o mesmo resultado. **Exportar CSV** gera o relatório para conferência.

## 5. Kobo no celular → banco → mapa (2 min)

1. No KoboCollect, preencher o formulário "Cadastro e visita de rua" com o usuário `f07_jurunas` (GPS + foto + "tem demanda? sim") e enviar.
2. O REST Service chama `/api/v1/kobo/webhook`. Em Importação → Kobo, o contador "Envios recebidos" sobe.
3. Mapa → camada **Trabalho de rua** (últimos 7 dias): o ponto aparece. A pessoa entra em Cadastros com origem **Kobo**, e a demanda entra em Demandas com canal "Trabalho de rua (Kobo)".

- Plano B sem celular/sinal: `npm run kobo:simular -- https://<homologacao>`.

## 6. Mapa de Belém (2 min)

Mapa → eleição **2022 × 2026 · Dep. Estadual · Dr. Wanderlan**, camada Votos (laranja = perda) + Prioridade (contorno tracejado "Recuperar"). Mostrar Pedreira, Jurunas, Terra Firme e Cabanagem. A conferência no rodapé confirma **−1.737 votos** e o total de Belém 16.531 → 12.841. Depois:

- Período "Últimos 6 meses" e **Isolar Moving**
- Camadas Cadastros (por mil eleitores), Seções, Demandas (filtro de status/categoria) e Trabalho de rua

## 7. Ficha do bairro (2 min)

Clicar em **Jurunas**: votos 2022/2026 e variação, cadastros, cadastros por mil eleitores, idade média da base, demandas abertas · resolvidas, cadastros por origem e por período, e a tabela de seções com votos e aptos. Na **Lista de prioridades**, o índice coloca os bairros com mais perda e menos base recente no topo.
