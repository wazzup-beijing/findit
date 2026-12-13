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
p('ДЗ3 | 13 декабря 2026 | Семин Роман, Якель Александр, Ивлев Андрей', small)
p('Техническая часть работает. Пользовательское исследование пока не проведено.', heading)
p('<b>Изменение продукта.</b> Вопрос по загруженным файлам проходит через локальные эмбеддинги BGE-M3, гибридный поиск и соседние фрагменты, затем Qwen3 4B формирует ответ с цитатами. Код проверяет дословность цитат, время и явно указанные даты. При отсутствии подтверждения - отказ. Исходный TF-IDF доступен для сравнения.')
p('<b>Внешняя интеграция.</b> Найденный фрагмент → операция SQLite → Telegram Bot API → сообщение и статус. Реальный прогон: неверный секрет дал отказ; после исправления та же операция создала сообщение №%s; повтор вернул тот же номер без дубля. После неопределенного сетевого исхода отправка блокируется. Токен хранится только на сервере.' % telegram['sent']['messageId'])
p('Фактические технические результаты', heading)
rows = [[Paragraph('<b>Проверка</b>', small), Paragraph('<b>Факт</b>', small)],
        [Paragraph('Локальные модели, 5 вопросов', body), Paragraph(f"{rag['summary']['ragPassed']}/5 проверок; исходный TF-IDF содержит ожидаемый факт/условие отказа в 1/5", body)],
        [Paragraph('Скорость после прогрева', body), Paragraph(f"Медиана {median(r['rag']['durationMs'] for r in rag['results']):.0f} мс; 4 файла, 7 фрагментов", body)],
        [Paragraph('Ошибки, повторы, интерфейс', body), Paragraph(f'{test_count} тестов, ошибок {failures}; реальный отказ Ollama и восстановление; мобильный экран 375 px', body)]]
table = Table(rows, colWidths=[180, 343], hAlign='LEFT')
table.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#edf2f7')), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('GRID', (0, 0), (-1, -1), .4, colors.HexColor('#d9dfe5')), ('LEFTPADDING', (0, 0), (-1, -1), 7), ('RIGHTPADDING', (0, 0), (-1, -1), 7), ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5)]))
flow.append(table)
flow.append(Spacer(1, 6))
p('Технический набор использовался при отладке и не доказывает общую точность. Обнаруженные отказы, вывод даты события из даты сообщения и пропуск адреса исправлены. Промежуточные ошибки и исправления сохранены в Git и JSON.', small)
p('Гипотеза и реальная аудитория', heading)
p('<b>Гипотеза:</b> RAG повышает долю правильных актуальных ответов с файлом и цитатой за 120 секунд на ≥25 п.п. против TF-IDF, при успешности RAG ≥75%. План: 4-6 студентов/молодых специалистов, две задачи, парные условия A/B, чередование AB/BA. Дополнительно измеряется время; ошибки и подсказки не исключаются.')
p(f"<b>Факт:</b> участников {study['summary']['participants']}, полных пар {study['summary']['completePairs']}. Гипотеза не проверена. Подготовлены инструкция, таймер, CSV/JSON и расчет критерия. Автотесты и синтетический P99 не считаются людьми.")
p('Ограничения, затраты и следующий шаг', heading)
p('Маленький учебный корпус, возможны неполные и смыслово неверные ответы даже с настоящей цитатой; PDF/DOCX пока не поддерживаются. Доступ новой версии - локальный. Платные API и хостинг: <b>0 руб.</b>; модели около 3.7 ГБ, электричество/интернет отдельно не измерялись. Следующий шаг: 4-6 реальных прогонов, независимый набор вопросов, подтверждение личного вклада и доступ проверяющему.')
p('<b>Вклад и ИИ.</b> Представитель команды передал материалы, уточнил RAG, выбрал бесплатную Ollama и предоставил тестовые доступы. Codex реализовал код, тесты, запуск и материалы. Личный вклад трех участников именно в ДЗ3 пока не подтвержден; исторические роли ДЗ1 не приписаны повторно.', small)
published = (OUT / 'evidence/deployment.json').exists()
deployment_note = 'Публичная версия и кнопка бота обновлены; см. evidence/deployment.json.' if published else 'Исходники опубликованы в main. Облачный backend подготовлен, развертывание ожидает доступов Cloudflare.'
p('Проверка: <link href="http://127.0.0.1:3001/" color="#176a94">http://127.0.0.1:3001/</link>; docs/hw3/SUBMISSION.md, RESULTS.md и evidence/*.json. ' + deployment_note, small)

doc = SimpleDocTemplate(str(OUT / 'SUMMARY.pdf'), pagesize=A4, rightMargin=36, leftMargin=36, topMargin=30, bottomMargin=28, title='FindIT - ДЗ3: фактический итог', author='Команда FindIT; подготовлено с Codex')
doc.build(flow)
pages = len(PdfReader(OUT / 'SUMMARY.pdf').pages)
if pages != 1:
    raise RuntimeError(f'Expected one page, got {pages}')
print(f'Summary built: {pages} page')
