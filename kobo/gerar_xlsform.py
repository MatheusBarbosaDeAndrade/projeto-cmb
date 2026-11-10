"""Gera os dois XLSForms do Kobo (um projeto para cada):

  kobo/cadastro_visita_rua.xlsx       1. Cadastro e visita de rua (origem "Kobo")
  kobo/diagnostico_social_moving.xlsx 2. Diagnóstico social do Moving (RASCUNHO, origem "Moving")

Ponto de partida: o formulário existente cadastro_familias_guerreiros_wanderlan.xlsx
(validação de CPF, município e bairro em cascata, GPS, foto e consentimento). Os
NOMES DOS CAMPOS aqui são os que a API reconhece (lib/kobo.js -> CAMPOS); se o
formulário existente usar outros nomes, basta acrescentá-los lá.

Uso: pip install openpyxl && python kobo/gerar_xlsform.py
"""

import json
import pathlib
import re
import subprocess
import unicodedata

from openpyxl import Workbook

AQUI = pathlib.Path(__file__).parent
RAIZ = AQUI.parent

# Bairros e categorias saem da mesma fonte do app (tabela única)
BAIRROS = json.loads(
    subprocess.check_output(
        ["node", "-e", 'import("./lib/dados/bairros-belem.js").then(m => console.log(JSON.stringify(m.BAIRROS.map(b => b.nome))))'],
        cwd=RAIZ,
        stderr=subprocess.DEVNULL,
    )
)
CATEGORIAS = ["Iluminação", "Pavimentação", "Saneamento", "Saúde", "Educação", "Documentação", "Assistência social", "Segurança", "Transporte", "Outros"]


def slug(texto):
    s = unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


# Validação do dígito verificador do CPF em XPath (sem pontos/traço: 11 dígitos)
def d(i):
    return f"number(substr(${{cpf}}, {i}, 1))"


SOMA1 = " + ".join(f"{d(i + 1)} * {10 - i}" for i in range(9))
SOMA2 = " + ".join(f"{d(i + 1)} * {11 - i}" for i in range(10))
DV1 = f"(({SOMA1}) * 10) mod 11 mod 10"
DV2 = f"(({SOMA2}) * 10) mod 11 mod 10"
CPF_OK = f"regex(., '^[0-9]{{11}}$') and {DV1} = {d(10)} and {DV2} = {d(11)}"


def planilha(wb, nome, colunas, linhas):
    ws = wb.create_sheet(nome)
    ws.append(colunas)
    for linha in linhas:
        ws.append([linha.get(c, "") for c in colunas])
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 28


SURVEY_COLS = ["type", "name", "label", "hint", "required", "relevant", "constraint", "constraint_message", "choice_filter", "appearance", "calculation", "default"]

COMUNS_INICIO = [
    {"type": "start", "name": "start"},
    {"type": "end", "name": "end"},
    {"type": "today", "name": "today"},
    {"type": "username", "name": "username"},
    {"type": "deviceid", "name": "deviceid"},
    {"type": "select_one sim_nao", "name": "consentimento", "label": "A pessoa autoriza o cadastro e o uso dos dados pelo gabinete (LGPD)?", "required": "yes"},
]

ENDERECO = [
    {"type": "begin_group", "name": "endereco", "label": "Endereço", "relevant": "${consentimento} = 'sim'"},
    {"type": "select_one municipio", "name": "municipio", "label": "Município", "required": "yes", "default": "belem"},
    {"type": "select_one bairro", "name": "bairro", "label": "Bairro", "required": "yes", "choice_filter": "municipio = ${municipio}", "appearance": "search"},
    {"type": "text", "name": "endereco", "label": "Endereço (rua, número)", "required": "yes"},
    {"type": "text", "name": "cep", "label": "CEP", "constraint": "regex(., '^[0-9]{8}$')", "constraint_message": "8 dígitos, sem traço"},
    {"type": "integer", "name": "zona", "label": "Zona eleitoral", "hint": "Opcional, mas é a chave mais precisa do mapa (título de eleitor / e-Título)"},
    {"type": "integer", "name": "secao", "label": "Seção eleitoral", "relevant": "${zona} != ''"},
    {"type": "end_group", "name": "endereco_fim"},
]

LOCAL = [
    {"type": "geopoint", "name": "gps", "label": "Localização da visita (GPS)", "required": "yes", "hint": "Prova de onde e quando a visita aconteceu"},
    {"type": "image", "name": "foto", "label": "Foto da visita", "hint": "Evidência da visita (fachada, sem rosto se a pessoa preferir)"},
]

CHOICES_COLS = ["list_name", "name", "label", "municipio"]


def choices_comuns():
    linhas = [
        {"list_name": "sim_nao", "name": "sim", "label": "Sim"},
        {"list_name": "sim_nao", "name": "nao", "label": "Não"},
        {"list_name": "municipio", "name": "belem", "label": "Belém"},
        {"list_name": "municipio", "name": "ananindeua", "label": "Ananindeua"},
        {"list_name": "municipio", "name": "marituba", "label": "Marituba"},
    ]
    linhas += [{"list_name": "bairro", "name": slug(b), "label": b, "municipio": "belem"} for b in BAIRROS]
    linhas += [{"list_name": "bairro", "name": "outro_" + m, "label": "Outro (fora de Belém)", "municipio": m} for m in ("ananindeua", "marituba")]
    return linhas


def cadastro():
    wb = Workbook()
    wb.remove(wb.active)
    survey = COMUNS_INICIO + [
        {"type": "begin_group", "name": "pessoa", "label": "Pessoa e contato", "relevant": "${consentimento} = 'sim'"},
        {"type": "text", "name": "nome", "label": "Nome completo", "required": "yes"},
        {"type": "text", "name": "cpf", "label": "CPF (só números)", "hint": "Se o CPF já existir, o cadastro é atualizado, não duplicado", "constraint": CPF_OK, "constraint_message": "CPF inválido (dígito verificador)", "appearance": "numbers"},
        {"type": "text", "name": "telefone", "label": "Telefone / WhatsApp com DDD", "required": "yes", "constraint": "regex(., '^[0-9]{10,11}$')", "constraint_message": "DDD + número, só dígitos", "appearance": "numbers"},
        {"type": "date", "name": "data_nascimento", "label": "Data de nascimento"},
        {"type": "end_group", "name": "pessoa_fim"},
    ] + ENDERECO + LOCAL + [
        {"type": "select_one sim_nao", "name": "tem_demanda", "label": "Tem alguma demanda para o gabinete?", "required": "yes", "relevant": "${consentimento} = 'sim'"},
        {"type": "select_one categoria", "name": "demanda_categoria", "label": "Categoria da demanda", "required": "yes", "relevant": "${tem_demanda} = 'sim'"},
        {"type": "text", "name": "demanda_descricao", "label": "Descreva a demanda", "required": "yes", "relevant": "${tem_demanda} = 'sim'", "appearance": "multiline"},
        {"type": "text", "name": "observacao", "label": "Observações da visita"},
    ]
    planilha(wb, "survey", SURVEY_COLS, survey)
    choices = choices_comuns() + [{"list_name": "categoria", "name": slug(c), "label": c} for c in CATEGORIAS]
    planilha(wb, "choices", CHOICES_COLS, choices)
    planilha(wb, "settings", ["form_title", "form_id", "version", "default_language"], [{"form_title": "Cadastro e visita de rua", "form_id": "cadastro_visita_rua", "version": "2026111001", "default_language": "Portuguese (pt)"}])
    wb.save(AQUI / "cadastro_visita_rua.xlsx")


def moving():
    wb = Workbook()
    wb.remove(wb.active)
    survey = COMUNS_INICIO + [
        {"type": "note", "name": "aviso", "label": "Diagnóstico social do Moving — RASCUNHO para validação com a equipe do Moving"},
        {"type": "begin_group", "name": "pessoa", "label": "Responsável pelo domicílio (opcional)", "relevant": "${consentimento} = 'sim'"},
        {"type": "text", "name": "nome", "label": "Nome do responsável"},
        {"type": "text", "name": "cpf", "label": "CPF (só números)", "constraint": CPF_OK, "constraint_message": "CPF inválido (dígito verificador)", "appearance": "numbers"},
        {"type": "text", "name": "telefone", "label": "Telefone com DDD", "constraint": "regex(., '^[0-9]{10,11}$')", "appearance": "numbers"},
        {"type": "end_group", "name": "pessoa_fim"},
    ] + ENDERECO + [
        {"type": "begin_group", "name": "domicilio", "label": "Condições do domicílio", "relevant": "${consentimento} = 'sim'"},
        {"type": "integer", "name": "moradores", "label": "Quantas pessoas moram no domicílio?", "required": "yes", "constraint": ". > 0 and . < 30"},
        {"type": "integer", "name": "criancas", "label": "Quantas têm até 12 anos?", "constraint": ". <= ${moradores}"},
        {"type": "integer", "name": "idosos", "label": "Quantas têm 60 anos ou mais?", "constraint": ". <= ${moradores}"},
        {"type": "select_one material", "name": "material", "label": "Material predominante da casa"},
        {"type": "select_one sim_nao", "name": "agua_encanada", "label": "Tem água encanada?"},
        {"type": "select_one esgoto", "name": "esgoto", "label": "Destino do esgoto"},
        {"type": "select_one sim_nao", "name": "coleta_lixo", "label": "Tem coleta de lixo regular?"},
        {"type": "select_one sim_nao", "name": "alagamento", "label": "A casa alaga na chuva?"},
        {"type": "end_group", "name": "domicilio_fim"},
        {"type": "begin_group", "name": "saude", "label": "Saúde", "relevant": "${consentimento} = 'sim'"},
        {"type": "select_multiple saude", "name": "demandas_saude", "label": "Alguém no domicílio tem…"},
        {"type": "select_one sim_nao", "name": "acesso_ubs", "label": "Consegue atendimento na UBS do bairro?"},
        {"type": "text", "name": "saude_detalhe", "label": "Alguma demanda de saúde urgente?"},
        {"type": "end_group", "name": "saude_fim"},
        {"type": "begin_group", "name": "renda", "label": "Renda e benefícios", "relevant": "${consentimento} = 'sim'"},
        {"type": "select_one faixa_renda", "name": "faixa_renda", "label": "Renda total do domicílio"},
        {"type": "select_multiple beneficio", "name": "beneficios", "label": "Recebe algum benefício?"},
        {"type": "end_group", "name": "renda_fim"},
        {"type": "select_multiple servico", "name": "servicos_faltam", "label": "Que serviços faltam no bairro?", "relevant": "${consentimento} = 'sim'"},
        {"type": "text", "name": "servicos_outro", "label": "Outro serviço que falta", "relevant": "selected(${servicos_faltam}, 'outro')"},
    ] + LOCAL
    planilha(wb, "survey", SURVEY_COLS, survey)
    extras = {
        "material": ["Alvenaria", "Madeira", "Misto", "Palafita", "Outro"],
        "esgoto": ["Rede de esgoto", "Fossa", "Vala / céu aberto", "Rio / igarapé", "Não sabe"],
        "saude": ["Hipertensão", "Diabetes", "Deficiência", "Gestante", "Acamado", "Saúde mental", "Nenhuma"],
        "faixa_renda": ["Até 1/2 salário mínimo", "1/2 a 1 salário", "1 a 2 salários", "2 a 3 salários", "Mais de 3 salários", "Prefere não informar"],
        "beneficio": ["Bolsa Família", "BPC", "Aposentadoria/pensão", "Auxílio estadual", "Nenhum"],
        "servico": ["Posto de saúde", "Creche", "Escola", "Iluminação", "Asfalto", "Saneamento", "Transporte", "Segurança", "Lazer/praça", "Outro"],
    }
    choices = choices_comuns()
    for lista, itens in extras.items():
        choices += [{"list_name": lista, "name": slug(i) if i != "Outro" else "outro", "label": i} for i in itens]
    planilha(wb, "choices", CHOICES_COLS, choices)
    planilha(wb, "settings", ["form_title", "form_id", "version", "default_language"], [{"form_title": "Diagnóstico social — Moving (rascunho)", "form_id": "diagnostico_social_moving", "version": "2026111001", "default_language": "Portuguese (pt)"}])
    wb.save(AQUI / "diagnostico_social_moving.xlsx")


if __name__ == "__main__":
    cadastro()
    moving()
    print("XLSForms gerados em", AQUI)
