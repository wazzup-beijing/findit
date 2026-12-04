-- FindIT: схема данных для Supabase
-- Выполнить в Supabase -> SQL Editor -> New query -> вставить весь текст -> Run

create table if not exists files (
  id text primary key,
  user_id text not null,
  name text not null,
  kind text not null,
  size integer not null,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists chunks (
  id text primary key,
  file_id text not null references files(id) on delete cascade,
  user_id text not null,
  idx integer not null,
  text text not null
);

create table if not exists events (
  id text primary key,
  user_id text not null,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  duration_ms integer,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists files_user_idx on files(user_id);
create index if not exists chunks_user_idx on chunks(user_id);
create index if not exists chunks_file_idx on chunks(file_id);
create index if not exists events_user_idx on events(user_id);

-- MVP-политика: анонимный ключ может читать и писать.
-- Изоляция пользователей выполняется в приложении по user_id (tg-<id>).
-- Ужесточение (RLS по подписанному initData Telegram) - следующий шаг после MVP.
alter table files enable row level security;
alter table chunks enable row level security;
alter table events enable row level security;

create policy "mvp_anon_all_files" on files for all to anon using (true) with check (true);
create policy "mvp_anon_all_chunks" on chunks for all to anon using (true) with check (true);
create policy "mvp_anon_all_events" on events for all to anon using (true) with check (true);

-- Права роли anon на сами таблицы (иначе RLS-политики не применяются)
grant select, insert, update, delete on files to anon;
grant select, insert, update, delete on chunks to anon;
grant select, insert, update, delete on events to anon;
