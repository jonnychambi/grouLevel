-- Blog: artículos generados con IA a partir del catálogo de Groulevel (publicación automática cada N días).
create table if not exists blog_posts (
  id            bigint generated always as identity primary key,
  slug          text not null unique,
  topic_key     text not null,              -- tema del plan editorial (no se repite)
  pillar        text not null,              -- carreras | comparativas | tendencias | decisiones
  title         text not null,              -- título SEO (≤ 65)
  h1            text not null,
  description   text not null,              -- meta descripción
  intro         text not null,
  sections      jsonb not null default '[]',
  faq           jsonb not null default '[]',
  links         jsonb not null default '[]',  -- enlaces internos sugeridos [{ path, label }]
  course_ids    text[] not null default '{}',
  tags          text[] not null default '{}',
  status        text not null default 'publicado' check (status in ('publicado', 'oculto')),
  model         text,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  published_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists blog_posts_published_idx on blog_posts (status, published_at desc);
create index if not exists blog_posts_topic_idx on blog_posts (topic_key);
alter table blog_posts enable row level security;
