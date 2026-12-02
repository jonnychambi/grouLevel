-- Logos de instituciones: se descargan del sitio oficial y se sirven desde /logos/:id (sin depender de su web).
create table if not exists institution_logos (
  institution_id  text primary key,
  status          text not null check (status in ('ok', 'sin_logo', 'error')),
  content_type    text,
  data            bytea,
  hash            text,
  source_url      text,
  error           text,
  updated_at      timestamptz not null default now()
);
alter table institution_logos enable row level security;
