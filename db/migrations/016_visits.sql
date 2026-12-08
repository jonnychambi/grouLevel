-- Visitas al sitio y recorridos.
--  · page_daily: páginas vistas por día (anónimo, agregado; incluye el blog).
--  · visit_sessions / visit_events: recorrido de cada visita, SOLO de quienes aceptan las cookies analíticas.
--    Identificadores aleatorios del navegador (sin IP). Se borran a los 180 días (tarea diaria).
create table if not exists page_daily (
  day       date not null,
  kind      text not null,                 -- blog | programa | institucion | listado | contenido | inicio | otra
  path      text not null,
  channel   text not null,
  source    text not null default '',
  campaign  text not null default '',
  country   text not null default '',
  city      text not null default '',
  device    text not null default '',
  count     integer not null default 0,
  primary key (day, kind, path, channel, source, campaign, country, city, device)
);
create index if not exists page_daily_kind_idx on page_daily (kind, day);
alter table page_daily enable row level security;

create table if not exists visit_sessions (
  id          text primary key,
  visitor_id  text not null,
  started_at  timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  channel     text not null default '',
  source      text not null default '',
  campaign    text not null default '',
  landing     text not null default '',
  country     text not null default '',
  city        text not null default '',
  device      text not null default '',
  pages       integer not null default 0,
  actions     integer not null default 0,
  lead_id     text
);
create index if not exists visit_sessions_last_idx on visit_sessions (last_at desc);
create index if not exists visit_sessions_visitor_idx on visit_sessions (visitor_id, started_at);
alter table visit_sessions enable row level security;

create table if not exists visit_events (
  id              bigint generated always as identity primary key,
  session_id      text not null references visit_sessions(id) on delete cascade,
  at              timestamptz not null default now(),
  type            text not null,             -- page | view | compare | favorite | outbound | lead_open | lead | share | search | filter | ...
  path            text not null default '',
  label           text not null default '',
  course_id       text,
  institution_id  text
);
create index if not exists visit_events_session_idx on visit_events (session_id, at);
alter table visit_events enable row level security;
