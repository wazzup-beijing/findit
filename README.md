# FindIT - поиск по своим файлам

Telegram mini app: загружаешь файлы (выгрузка чата Telegram result.json, .txt, .md, .csv), спрашиваешь обычным языком - приложение показывает файл, место и точный отрывок с подсветкой.

- Прод: https://wazzup-beijing.github.io/findit/
- Бот: @finditprojectbot
- База: Supabase (таблицы files, chunks, events; схема - supabase-setup.sql)

## Стек

React + Vite + TypeScript + Tailwind. Хранение - Supabase (REST, без SDK), локальный fallback на localStorage, если ключи не заданы. Поиск в MVP - TF-IDF по фрагментам (эмбеддинги - следующий шаг).

## Локальный запуск

```bash
git clone https://github.com/wazzup-beijing/findit.git
cd findit
npm install
```

Создать файл `.env` в корне (не коммитим, он в .gitignore):

```
VITE_SUPABASE_URL=<url проекта Supabase>
VITE_SUPABASE_ANON_KEY=<publishable key из Settings -> API>
```

```bash
npm run dev      # разработка
npm run build    # сборка в dist/
```

Без `.env` приложение работает в локальном режиме (localStorage).

## Деплой (GitHub Pages)

Сайт живет в ветке `gh-pages` (содержимое `dist/` в корне ветки + `.nojekyll`):

```bash
npm run build
git checkout gh-pages
# заменить содержимое ветки файлами из dist/, затем:
git add -A && git commit -m "deploy: <что поменялось>" && git push origin gh-pages
git checkout main
```

После push GitHub Pages обновляется за ~1 минуту.

## Правила работы

- Каждое изменение - отдельный коммит, пушим сразу.
- Ключи и токены - только в `.env`, никогда в репозиторий.
- В текстах интерфейса - без буквы ё и длинных тире.
