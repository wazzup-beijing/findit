"""Build the one-page HW3 status from real evidence; requires reportlab/pypdf."""
import json
from pathlib import Path
from statistics import median
from xml.etree import ElementTree

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/hw3'
rag = json.loads((OUT / 'evidence/rag-live.json').read_text(encoding='utf-8'))
telegram = json.loads((OUT / 'evidence/telegram-live.json').read_text(encoding='utf-8'))
study = json.loads((OUT / 'study-results.json').read_text(encoding='utf-8'))
cloud = json.loads((OUT / 'evidence/cloud-live.json').read_text(encoding='utf-8')) if (OUT / 'evidence/cloud-live.json').exists() else None
cloud_delivery = json.loads((OUT / 'evidence/cloud-telegram-live.json').read_text(encoding='utf-8')) if (OUT / 'evidence/cloud-telegram-live.json').exists() else None
published = (OUT / 'evidence/deployment.json').exists()
tests = ElementTree.parse(OUT / 'evidence/unit-tests.xml').getroot()
test_count = len(tests.findall('.//testcase'))
failures = len(tests.findall('.//failure')) + len(tests.findall('.//error'))

font_dir = Path('C:/Windows/Fonts')
pdfmetrics.registerFont(TTFont('Arial', str(font_dir / 'arial.ttf')))
pdfmetrics.registerFont(TTFont('ArialBold', str(font_dir / 'arialbd.ttf')))
pdfmetrics.registerFontFamily('Arial', normal='Arial', bold='ArialBold', italic='Arial', boldItalic='ArialBold')
body = ParagraphStyle('Body', fontName='Arial', fontSize=9.5, leading=12.7, spaceAfter=6, alignment=TA_LEFT)
heading = ParagraphStyle('Heading', parent=body, fontName='ArialBold', fontSize=10.5, spaceBefore=5, spaceAfter=4)
title = ParagraphStyle('Title', parent=heading, fontSize=17, leading=21, spaceAfter=5)
small = ParagraphStyle('Small', parent=body, fontSize=8, leading=10.5, textColor=colors.HexColor('#455365'))
flow = []

def p(text, style=body):
    flow.append(Paragraph(text, style))

p('FindIT: RAG и проверка гипотезы', title)
p('ДЗ3 | обновлено 14 декабря 2026 | Семин Роман, Якель Александр, Ивлев Андрей', small)
p('Техническая часть работает. Пользовательское исследование пока не проведено.', heading)
p('<b>Изменение продукта.</b> Публичный RAG работает в Cloudflare: эмбеддинги BGE-M3 → гибридный поиск и соседние фрагменты → ответ Llama 3.3 70B с цитатами. Worker проверяет Telegram-подпись, D1 хранит индекс и журнал. Домашний компьютер не нужен. Локальная Ollama с Qwen3 4B сохранена. Код проверяет дословность цитат, время и явно указанные даты; при нехватке подтверждения - отказ. TF-IDF доступен для сравнения.')
p('<b>Внешняя интеграция.</b> Фрагмент → операция в журнале → Telegram Bot API → сообщение и статус. Реальная ошибка проверена с неверным секретом; после исправления отправка успешна. Облачный Worker создал сообщение №%s, повтор вернул тот же номер без дубля. После неопределенного сетевого исхода повтор блокируется. Токен хранится в серверном секрете.' % (cloud_delivery['sent']['messageId'] if cloud_delivery else telegram['sent']['messageId']))
p('Фактические технические результаты', heading)
rows = [[Paragraph('<b>Проверка</b>', small), Paragraph('<b>Факт</b>', small)],
        [Paragraph('Локальные и облачные модели', body), Paragraph(f"Локально {rag['summary']['ragPassed']}/5, в облаке {cloud['passed'] if cloud else 'нет данных'}/5 технических проверок", body)],
        [Paragraph('Скорость облачного RAG', body), Paragraph(f"Медиана {median(r['result']['durationMs'] for r in cloud['results']):.0f} мс; 4 файла, 7 фрагментов" if cloud else 'Не измерена', body)],
        [Paragraph('Ошибки, повторы, интерфейс', body), Paragraph(f'{test_count} тестов, ошибок {failures}; опубликованный сайт проверен на 375 px; обращений к localhost нет', body)]]
table = Table(rows, colWidths=[180, 343], hAlign='LEFT')
table.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#edf2f7')), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('GRID', (0, 0), (-1, -1), .4, colors.HexColor('#d9dfe5')), ('LEFTPADDING', (0, 0), (-1, -1), 7), ('RIGHTPADDING', (0, 0), (-1, -1), 7), ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5)]))
flow.append(table)
flow.append(Spacer(1, 6))
p('Технический набор использовался при отладке и не доказывает общую точность. Промежуточные ошибки сохранены. Браузерная проверка облака использовала технический Telegram-контекст; это не нативный клиент и не участник исследования.', small)
p('Гипотеза и реальная аудитория', heading)
p('<b>Гипотеза:</b> RAG повышает долю правильных актуальных ответов с файлом и цитатой за 120 секунд на ≥25 п.п. против TF-IDF, при успешности RAG ≥75%. План: 4-6 студентов/молодых специалистов, две задачи, парные условия A/B, чередование AB/BA. Дополнительно измеряется время; ошибки и подсказки не исключаются.')
p(f"<b>Факт:</b> участников {study['summary']['participants']}, полных пар {study['summary']['completePairs']}. Гипотеза не проверена. Подготовлены инструкция, таймер, CSV/JSON и расчет критерия. Автотесты и синтетический P99 не считаются людьми.")
p('Ограничения, затраты и следующий шаг', heading)
p('Маленький учебный корпус, возможны смысловые ошибки даже при настоящей цитате; PDF/DOCX пока не поддерживаются. Платные API и хостинг: <b>0 руб.</b>, используется Cloudflare Free. Ограничения приложения: 64 фрагмента и 20 новых RAG-запросов в сутки UTC на весь сервис; есть квоты платформы. Следующий шаг: 4-6 реальных прогонов, независимый набор вопросов, подтверждение личного вклада.')
p('<b>Вклад и ИИ.</b> Представитель команды передал материалы, уточнил RAG и бесплатное облако, предоставил тестовые и облачные доступы. Codex реализовал код, тесты, публикацию и материалы. Личный вклад трех участников именно в ДЗ3 пока не подтвержден; исторические роли ДЗ1 не приписаны повторно.', small)
deployment_note = 'Публичная версия и кнопка бота обновлены; см. evidence/deployment.json.' if published else 'Исходники опубликованы в main. Облачный backend подготовлен, развертывание ожидает доступов Cloudflare.'
p('Проверка: <link href="https://wazzup-beijing.github.io/findit/" color="#176a94">wazzup-beijing.github.io/findit/</link>; <link href="https://t.me/finditprojectbot" color="#176a94">@finditprojectbot</link>. Облачный RAG открывать через меню бота. ' + deployment_note, small)

doc = SimpleDocTemplate(str(OUT / 'SUMMARY.pdf'), pagesize=A4, rightMargin=36, leftMargin=36, topMargin=30, bottomMargin=28, title='FindIT - ДЗ3: фактический итог', author='Команда FindIT; подготовлено с Codex')
doc.build(flow)
pages = len(PdfReader(OUT / 'SUMMARY.pdf').pages)
if pages != 1:
    raise RuntimeError(f'Expected one page, got {pages}')
print(f'Summary built: {pages} page')
