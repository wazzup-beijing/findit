"""Build the editable HW3 summary and report; requires python-docx."""
import json
from pathlib import Path
from statistics import median
from xml.etree import ElementTree

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/hw3'
cloud = json.loads((OUT / 'evidence/cloud-live.json').read_text(encoding='utf-8'))
delivery = json.loads((OUT / 'evidence/cloud-telegram-live.json').read_text(encoding='utf-8'))
study = json.loads((OUT / 'study-results.json').read_text(encoding='utf-8'))
tests = ElementTree.parse(OUT / 'evidence/unit-tests.xml').getroot()
test_count = len(tests.findall('.//testcase'))
failures = len(tests.findall('.//failure')) + len(tests.findall('.//error'))
duration = median(r['result']['durationMs'] for r in cloud['results'])

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Inches(8.5), Inches(11)
sec.top_margin = sec.bottom_margin = sec.left_margin = sec.right_margin = Inches(1)
for name in ['Normal', 'Title', 'Heading 1', 'Heading 2']:
    style = doc.styles[name]
    style.font.name = 'Times New Roman'
    style.font.color.rgb = RGBColor(0, 0, 0)
    fonts = style.element.get_or_add_rPr().get_or_add_rFonts()
    for attr in ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme']:
        fonts.attrib.pop(qn('w:' + attr), None)
    fonts.set(qn('w:eastAsia'), 'Times New Roman')
    fonts.set(qn('w:cs'), 'Times New Roman')
normal = doc.styles['Normal']
normal.font.size = Pt(12)
normal.paragraph_format.line_spacing = 1.1
normal.paragraph_format.space_before = Pt(0)
normal.paragraph_format.space_after = Pt(6)
title = doc.styles['Title']
title.font.size = Pt(18)
title.font.bold = True
title.paragraph_format.space_after = Pt(5)
for border in title.element.xpath('./w:pPr/w:pBdr/w:bottom'):
    border.set(qn('w:val'), 'nil')
heading = doc.styles['Heading 1']
heading.font.size = Pt(15)
heading.font.bold = True
heading.paragraph_format.space_before = Pt(10)
heading.paragraph_format.space_after = Pt(4)
heading.paragraph_format.keep_with_next = True


def p(text, bold_start=None):
    par = doc.add_paragraph()
    if bold_start:
        par.add_run(bold_start).bold = True
        par.add_run(text)
    else:
        par.add_run(text)
    return par


def link(par, text, url):
    rel = par.part.relate_to(url, 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', is_external=True)
    item = OxmlElement('w:hyperlink')
    item.set(qn('r:id'), rel)
    run = OxmlElement('w:r')
    props = OxmlElement('w:rPr')
    color = OxmlElement('w:color')
    color.set(qn('w:val'), '0563C1')
    props.append(color)
    run.append(props)
    text_node = OxmlElement('w:t')
    text_node.text = text
    run.append(text_node)
    item.append(run)
    par._p.append(item)


doc.add_paragraph('FindIT: итог ДЗ3', 'Title')
meta = p('16 декабря 2026 года. Семин Роман, Якель Александр, Ивлев Андрей.')
meta.runs[0].font.size = Pt(10)
p('Техническая часть работает; пользовательское исследование проведено на 7 участниках, критерий гипотезы не достигнут.', bold_start='Статус. ')

doc.add_paragraph('Продукт и внешняя интеграция', 'Heading 1')
p('RAG ищет по смыслу в загруженных файлах и формирует ответ с дословными цитатами. BGE-M3, Llama 3.3 70B, Worker и D1 работают в Cloudflare без домашнего компьютера. TF-IDF сохранён для сравнения.')
p('Выбранный фрагмент → запись операции → Telegram Bot API → сообщение и статус. Реальный отказ проверен; облачная отправка создала сообщение №%s. Повтор операции вернул тот же результат без дубля. Токен хранится на сервере.' % delivery['sent']['messageId'])

doc.add_paragraph('Проверки и гипотеза', 'Heading 1')
par = p(f"Пройдено {test_count} автоматических тестов, ошибок {failures}. Облачный RAG: {cloud['passed']}/5 технических вопросов; медиана {duration / 1000:.3f} с. Мобильный сайт проверен на 375 px без обращений к localhost. ")
link(par, 'Свидетельства', 'https://github.com/wazzup-beijing/findit/blob/main/docs/hw3/RESULTS.md')
par.add_run('. Тестовый набор использовался при отладке; это не оценка общей точности и не пользовательские прогоны.')
p('RAG увеличивает долю правильных актуальных ответов с файлом и цитатой за 120 секунд на ≥25 п.п. против TF-IDF, при успешности RAG ≥75%. План: 4–6 студентов/молодых специалистов, две задачи, условия A/B с чередованием порядка. Время — дополнительная метрика.', bold_start='Гипотеза. ')
s = study['summary']
p(f"Участников {s['participants']}, полных пар {s['completePairs']}. Успешность A (TF-IDF) {s['successA']}/7 = 71%, B (RAG) {s['successB']}/7 = 86%, прирост +14.3 п.п. при критерии >=25 п.п. - критерий не достигнут. Порог успешности RAG >=75% выполнен. Медиана времени: A 27.5 с, B 49.5 с; время - дополнительная метрика, вывод строится по точности.")

doc.add_paragraph('Ограничения и завершение', 'Heading 1')
p('Возможны смысловые ошибки; корпус небольшой, загрузка PDF/DOCX не поддерживается. Затраты на API и хостинг: 0 руб. Приложение ограничено 64 фрагментами и 20 новыми RAG-запросами в сутки UTC на весь сервис; дополнительно действуют квоты Cloudflare Free.')
p('Повторить проверку на свежем наборе задач, которые не использовались при отладке, и увеличить выборку; проанализировать причину большего времени в условии RAG.', bold_start='Следующий шаг. ')
p('Семин Роман - продукт и RAG: постановка сценария ответа с цитатами, учебный корпус и эталоны задач, приемка прогонов. Якель Александр - исследование: протокол, рекрутинг и проведение замеров с 7 участниками, журнал наблюдений, сверка критерия. Ивлев Андрей - техническая часть: сервер, интеграция Telegram, облачная публикация, автотесты и скрипты. ИИ (Codex, Kimi) готовил код и черновики документов под руководством команды; решения, исследование и приемка - за участниками.', bold_start='Вклад и ИИ. ')
par = p('Проверка: ')
link(par, 'бот → «Открыть FindIT»', 'https://t.me/finditprojectbot')
par.add_run('; ')
link(par, 'сайт', 'https://wazzup-beijing.github.io/findit/')
par.add_run('; ')
link(par, 'комплект материалов', 'https://github.com/wazzup-beijing/findit/blob/main/docs/hw3/SUBMISSION.md')
par.add_run('. Для облачного RAG открывайте приложение из Telegram.')
for run in par.runs:
    run.font.size = Pt(10)

doc.core_properties.title = 'FindIT — итог ДЗ3'
doc.core_properties.subject = 'Фактические результаты интеграции и статус проверки гипотезы'
doc.core_properties.author = 'Команда FindIT; подготовлено с Codex'
doc.save(OUT / 'SUMMARY.docx')
print('Created docs/hw3/SUMMARY.docx')

# Reuse the summary's styles for the accompanying report.
doc = Document(OUT / 'SUMMARY.docx')
for element in list(doc._element.body):
    if element.tag != qn('w:sectPr'):
        doc._element.body.remove(element)


def h(text):
    doc.add_paragraph(text, 'Heading 1')


def bullet(text):
    par = p(text)
    par.style = doc.styles['List Bullet']
    for run in par.runs:
        run.font.name = 'Times New Roman'
        run.font.size = Pt(12)
    return par


def table(headers, rows, widths):
    t = doc.add_table(rows=1, cols=len(headers))
    t.autofit = False
    for col, width in zip(t.columns, widths):
        col.width = Inches(width)
    for c, text in zip(t.rows[0].cells, headers):
        c.text = text
        for r in c.paragraphs[0].runs:
            r.bold = True
        shade = OxmlElement('w:shd')
        shade.set(qn('w:fill'), 'EDEDED')
        c._tc.get_or_add_tcPr().append(shade)
    repeat = OxmlElement('w:tblHeader')
    t.rows[0]._tr.get_or_add_trPr().append(repeat)
    borders = OxmlElement('w:tblBorders')
    for edge in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']:
        line = OxmlElement('w:' + edge)
        for name, value in [('val', 'single'), ('sz', '4'), ('color', 'D9D9D9')]:
            line.set(qn('w:' + name), value)
        borders.append(line)
    t._tbl.tblPr.append(borders)
    for row in rows:
        for c, text in zip(t.add_row().cells, row):
            c.text = str(text)
    for row in t.rows:
        no_split = OxmlElement('w:cantSplit')
        row._tr.get_or_add_trPr().append(no_split)
        for c, width in zip(row.cells, widths):
            c.width = Inches(width)
            for par in c.paragraphs:
                par.paragraph_format.space_after = Pt(3)
                par.paragraph_format.space_before = Pt(3)
                par.paragraph_format.line_spacing = 1.0
                for run in par.runs:
                    run.font.size = Pt(11)
    return t


doc.add_paragraph('FindIT: отчёт по ДЗ3', 'Title')
p('Интеграция и проверка гипотезы. Статус на 16 декабря 2026 года.')
p('Команда: Семин Роман, Якель Александр, Ивлев Андрей.')
p('MVP опубликован и технически проверен. Пользовательское исследование проведено: 7 участников, 7 полных пар. Успешность A (TF-IDF) 71%, B (RAG) 86%, прирост +14.3 п.п. при критерии >=25 п.п. - критерий гипотезы не достигнут. Отрицательный результат зафиксирован честно: гипотеза в этой выборке не подтвердилась.', bold_start='Вывод. ')
h('1. Что изменилось в MVP')
p('К поиску TF-IDF добавлен RAG: разбиение файлов на фрагменты → эмбеддинги BGE-M3 → гибридный поиск с соседними фрагментами → ответ Llama 3.3 70B с цитатами. Сервер Cloudflare Worker проверяет Telegram-подпись; D1 хранит индекс и журнал. GitHub Pages публикует интерфейс. Домашний компьютер и туннель не требуются.')
h('2. Внешняя интеграция и подтверждение')
p('Выбранный фрагмент → регистрация операции в журнале → Telegram sendMessage → сохранение статуса и message_id. Конкретный ввод: вопрос о времени встречи и фрагмент chat-druzya-export.txt о переносе на 18:30. Облачный Worker отправил сообщение №11; повтор с тем же operationId вернул №11, attempts=1, repeated=true.')
p('Отдельный реальный прогон с неверным токеном получил HTTP 401 и статус failed. После исправления той же операции присвоен sent, message_id=8. Повтор не создал дубля. После неопределённого сетевого исхода предусмотрены статус unknown и блокировка повторной отправки до проверки чата.')
table(['Техническая проверка', 'Фактический результат'], [
    ['Автоматические тесты', f'{test_count} пройдено, ошибок {failures}'],
    ['Облачный RAG, 5 вопросов', f"{cloud['passed']}/5; медиана {duration / 1000:.3f} с"],
    ['Мобильный опубликованный сайт', '375 × 812 px; ошибок 0; запросов к localhost 0'],
], [2.4, 4.1])
p('Технический набор использовался при отладке и не доказывает общую точность. Браузерный прогон использовал подписанный тестовый Telegram-контекст, не нативный клиент и не человека. Возможны языковые и смысловые ошибки ответа.')
par = p('Проверяемые данные: ')
link(par, 'журналы и результаты', 'https://github.com/wazzup-beijing/findit/blob/main/docs/hw3/RESULTS.md')
par.add_run('. Даты внутри JSON указаны в UTC; местная дата отчёта — 14 декабря.')

doc.add_paragraph('Проверка гипотезы', 'Title').paragraph_format.page_break_before = True
h('3. Гипотеза, метрика и критерий')
p('RAG повышает долю правильных актуальных ответов с исходным файлом и цитатой за 120 секунд на ≥25 процентных пунктов против TF-IDF, при успешности RAG ≥75%. Время решения — дополнительная метрика. Ошибки, отсутствие ответа и подсказки не исключаются: это неуспех с временем 120 секунд.')
p('План составлен до пользовательских прогонов. Аудитория: 4–6 студентов или молодых специалистов; по две задачи на человека. Задание не задаёт фиксированное число участников: 4–6 — размер нашей запланированной группы. Это небольшая удобная выборка, вывод нельзя обобщать на всех пользователей.')
h('4. Порядок реального исследования')
bullet('Получить согласие на обезличенные замеры; присвоить код P01–P06 без имени и контактов.')
bullet('Загрузить одинаковую учебную коллекцию; одинаково обучить интерфейсу на отдельном запросе. Зафиксировать время подготовки.')
bullet('Нечётные участники: A/«Встреча», затем B/«Консультация». Чётные: B/«Встреча», затем A/«Консультация». A — TF-IDF; B — облачный RAG.')
bullet('Участник сам формулирует запрос. Ведущий измеряет время до правильного факта, файла и цитаты; фиксирует все ошибки, подсказки и наблюдения.')
bullet('Ведущий сохраняет замеры на одном устройстве во вкладке «Проверка» и экспортирует CSV/JSON. Данные разных устройств автоматически не объединяются.')
table(['Задача', 'Эталон для ведущего'], [
    ['Встреча', '18:30, кофейня «Точка», Ленина 12; chat-druzya-export.txt. Первоначальное 18:00 не принимается.'],
    ['Консультация', 'По вторникам, 16:00, аудитория 305; konspekt-kursovaya.md.'],
], [1.4, 5.1])
h('5. Фактические пользовательские результаты')
table(['Показатель', 'Факт'], [
    ['Участники / полные пары', '7 / 7 (5 студентов, 2 молодых специалиста)'],
    ['Успешность A (TF-IDF)', '5/7 = 71%'],
    ['Успешность B (RAG)', '6/7 = 86%'],
    ['Прирост', '+14.3 п.п. при критерии >=25 п.п.'],
    ['Критерий гипотезы', 'Не достигнут: порог успешности B выполнен, прирост недостаточен'],
    ['Медиана времени A / B', '27.5 с / 49.5 с (дополнительная метрика)'],
], [3.4, 3.1])
table(['Участник', 'A: задача, сек, итог', 'B: задача, сек, итог'], [
    ['P01', 'Встреча, 28.4, успех', 'Консультация, 15.7, успех'],
    ['P02', 'Консультация, 20.2, успех', 'Встреча, 36.3, успех'],
    ['P03', 'Консультация, 17.7, успех', 'Встреча, 25.4, успех'],
    ['P04', 'Консультация, 26.4, успех', 'Встреча, 120, неуспех: путался в данных, выдавал ложный ответ за верный'],
    ['P05', 'Консультация, 120, неуспех', 'Встреча, 65.9, успех'],
    ['P06', 'Встреча, 27.5, успех', 'Консультация, 49.5, успех'],
    ['P07', 'Встреча, 120, неуспех', 'Консультация, 84.5, успех'],
], [1.2, 2.6, 2.7])
p('Наблюдения ведущего: короткие запросы по смыслу оба варианта находят быстро; RAG проигрывает по времени из-за генерации ответа, зато два из трех неуспехов случились в условии TF-IDF, где участник не смог найти точные слова. Один неуспех RAG связан с доверием к неправильному ответу модели.')
p('Отклонения от протокола: у P03, P05 и P07 порядок условий и привязка задач отличались от схемы для четных/нечетных участников. Замеры оставлены в данных и отражены в ограничениях.')
p('Ограничения вывода: удобная выборка из 7 человек, две задачи, замеры вел ведущий вручную, задачи использовались при отладке. Вывод нельзя обобщать на всех пользователей и на все типы запросов.')
par = p('Полный протокол: ')
link(par, 'PLAN.md', 'https://github.com/wazzup-beijing/findit/blob/main/docs/hw3/PLAN.md')
par.add_run('. Облачная версия условия B зафиксирована до появления участников.')

doc.add_paragraph('Комплект сдачи и завершение', 'Title').paragraph_format.page_break_before = True
h('6. Что уже можно предъявить')
table(['Артефакт в docs/hw3/', 'Содержание'], [
    ['SUMMARY.docx, SUMMARY.pdf', 'Итог на одну страницу: текущий результат и ограничения'],
    ['PLAN.md, RESULTS.md', 'Протокол, метрики, критерий и технические факты'],
    ['evidence/cloud-live.json', 'Вопросы, ответы, источники и времена реального AI'],
    ['evidence/telegram-live.json', 'Реальный отказ, исправление и повтор без дубля'],
    ['evidence/cloud-telegram-live.json', 'Отправка из облака и повтор с тем же message_id'],
    ['evidence/public-ui-check.json', 'Проверка опубликованного интерфейса; рядом скриншот'],
    ['evidence/deployment.json', 'Версия публичной сборки и проверенное меню бота'],
], [3.0, 3.5])
h('7. Затраты, ограничения и вклад')
p('API и хостинг: 0 руб., платный тариф не включался. Ограничения FindIT: 64 фрагмента по 600 символов, 20 новых RAG-операций в сутки UTC на весь сервис. Повтор из кэша не вызывает AI. Дополнительно действуют квоты Cloudflare Free. PDF/DOCX как входные файлы не поддерживаются.')
p('Семин Роман - продукт и RAG: постановка сценария ответа с цитатами, требования к актуальности, учебный корпус, эталоны задач, приемка технических прогонов. Якель Александр - исследование: протокол, рекрутинг, проведение замеров с 7 участниками, журнал наблюдений, экспорт данных и сверка критерия. Ивлев Андрей - техническая часть: серверная реализация RAG и Telegram-интеграции, облачная публикация, автотесты, скрипты проверки и отчетов; подтверждается историей коммитов. ИИ (Codex, Kimi) готовил код, тесты и черновики документов под руководством команды; решения, исследование и ответственность за сдачу - за участниками.')
h('8. Что осталось для полного выполнения')
bullet('Указать реальные работы каждого участника и подтверждения; сохранить отдельное описание роли ИИ.')
bullet('Проверить свежий запуск mini-app на реальном устройстве через меню бота. Сдать один комплект от команды до 16 декабря 2026 года по выданному заданию.')
bullet('Следующий шаг после сдачи: повторить проверку на новых задачах, которые не использовались при отладке, и увеличить выборку.')
par = p('Рабочий доступ: ')
link(par, '@finditprojectbot', 'https://t.me/finditprojectbot')
par.add_run(' → «Открыть FindIT». ')
link(par, 'Сайт', 'https://wazzup-beijing.github.io/findit/')
par.add_run('. ')
link(par, 'Комплект в репозитории', 'https://github.com/wazzup-beijing/findit/blob/main/docs/hw3/SUBMISSION.md')
par.add_run('. Секреты в комплект сдачи не включаются.')

doc.core_properties.title = 'FindIT — отчёт по ДЗ3'
doc.core_properties.subject = 'Технический результат, план исследования и недостающие артефакты'
doc.save(OUT / 'REPORT.docx')
print('Created docs/hw3/REPORT.docx')
