/**
 * Visitas al sitio (Rendimiento).
 *
 *  · Páginas vistas por día (page_daily): anónimas y agregadas, como el resto del panel. Incluye el blog.
 *  · Recorrido por visita (visit_sessions / visit_events): solo cuando la persona aceptó las cookies
 *    analíticas. El navegador envía un identificador aleatorio de visitante y de sesión (no la IP, ni nombre,
 *    ni correo). Si en esa visita deja una solicitud, se enlaza con el lead. Se borra a los 180 días.
 */
import type { Sql } from './db.js';
import { getSql } from './db.js';
import { classifyOrigin, type Origin } from './demand.js';

export const VISIT_RETENTION_DAYS = 180;
const ID = /^[a-z0-9_]{6,40}$/i;
const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Tipo de página por su ruta (para agrupar en el panel). */
export function pageKind(path: string): string {
  if (path === '/') return 'inicio';
  if (/^\/blog(\/|$)/.test(path)) return 'blog';
  if (/^\/programa\//.test(path)) return 'programa';
  if (/^\/institucion\//.test(path) || path === '/instituciones') return 'institucion';
  if (/^\/(programas|comparar$|maestrias|mba|diplomados|bootcamps|especializaciones|cursos)(\/|$)/.test(path)) return 'listado';
  if (/^\/(carreras|habilidades|guias|comparar\/|analizar-perfil|mi-ruta|rewards|opinar)/.test(path)) return 'contenido';
  return 'otra';
}

/** Ruta limpia: sin parámetros, sin barra final, solo del sitio público. null si no se debe contar. */
export function cleanPath(raw: unknown): string | null {
  const s = String(raw ?? '').split(/[?#]/)[0].slice(0, 200);
  if (!s.startsWith('/') || s.startsWith('//')) return null;
  const p = s.length > 1 ? s.replace(/\/+$/, '') : s;
  if (/^\/(admin|interno|api)(\/|$)/.test(p)) return null;
  // Los resultados del analizador son privados: no se guarda su identificador.
  if (/^\/mi-ruta\/[^/]+$/.test(p)) return '/mi-ruta/resultado';
  return /^[\w\-/.~%]*$/.test(p) ? p : null;
}

export interface Ctx { origin: Origin; country: string; city: string; device: string; day?: string }

export async function recordPageView(path: string, ctx: Ctx, sql: Sql = getSql()) {
  const { channel, source, campaign } = classifyOrigin(ctx.origin);
  const day = ctx.day ?? new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  await sql`insert into page_daily (day, kind, path, channel, source, campaign, country, city, device, count)
    values (${day}, ${pageKind(path)}, ${path}, ${channel}, ${source}, ${campaign}, ${ctx.country}, ${ctx.city}, ${ctx.device}, 1)
    on conflict (day, kind, path, channel, source, campaign, country, city, device) do update set count = page_daily.count + 1`;
}

export interface JourneyIds { visitor_id: string; session_id: string }
export const validJourney = (j: unknown): JourneyIds | null => {
  const o = j as Partial<JourneyIds> | null;
  return o && ID.test(String(o.visitor_id)) && ID.test(String(o.session_id)) ? { visitor_id: String(o.visitor_id), session_id: String(o.session_id) } : null;
};

/** Paso del recorrido de una visita (con consentimiento). Crea la visita en su primer paso. */
export async function recordStep(j: JourneyIds, step: { type: string; path: string; label?: string; course_id?: string | null; institution_id?: string | null; lead_id?: string | null }, ctx: Ctx, sql: Sql = getSql()) {
  const { channel, source, campaign } = classifyOrigin(ctx.origin);
  const page = step.type === 'page' ? 1 : 0;
  await sql`insert into visit_sessions (id, visitor_id, channel, source, campaign, landing, country, city, device, pages, actions)
    values (${j.session_id}, ${j.visitor_id}, ${channel}, ${source}, ${campaign}, ${step.path}, ${ctx.country}, ${ctx.city}, ${ctx.device}, ${page}, ${1 - page})
    on conflict (id) do update set last_at = now(), pages = visit_sessions.pages + ${page}, actions = visit_sessions.actions + ${1 - page},
      lead_id = coalesce(${step.lead_id ?? null}, visit_sessions.lead_id)
    where visit_sessions.visitor_id = ${j.visitor_id}`;
  // Tope por visita para que un script no llene la tabla.
  const [{ n }] = await sql`select count(*)::int n from visit_events where session_id = ${j.session_id}`;
  if (n >= 500) return;
  await sql`insert into visit_events (session_id, type, path, label, course_id, institution_id)
    select ${j.session_id}, ${clip(step.type, 30)}, ${step.path}, ${clip(step.label, 200)}, ${step.course_id ?? null}, ${step.institution_id ?? null}
    where exists (select 1 from visit_sessions where id = ${j.session_id} and visitor_id = ${j.visitor_id})`;
}

export async function purgeVisits(days = VISIT_RETENTION_DAYS, sql: Sql = getSql()) {
  const rows = await sql`delete from visit_sessions where last_at < now() - make_interval(days => ${days}) returning id`;
  return rows.length;
}

// ───────────────────────── Reportes ─────────────────────────

export async function pagesReport(days: number, sql: Sql = getSql()) {
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
  const [totals, kinds, daily, blog] = await Promise.all([
    sql`select coalesce(sum(count), 0)::int page_views, coalesce(sum(count) filter (where kind = 'blog'), 0)::int blog_views from page_daily where day >= ${since}`,
    sql`select kind as key, sum(count)::int views from page_daily where day >= ${since} group by kind order by views desc`,
    sql`select to_char(day, 'YYYY-MM-DD') as day, sum(count)::int views, coalesce(sum(count) filter (where kind = 'blog'), 0)::int blog from page_daily where day >= ${since} group by day order by day`,
    sql`select p.path, b.title, b.slug, sum(p.count)::int views
        from page_daily p left join blog_posts b on '/blog/' || b.slug = p.path
        where p.day >= ${since} and p.kind = 'blog' group by p.path, b.title, b.slug order by views desc limit 50`
  ]);
  const [ch] = await sql`select coalesce(jsonb_object_agg(channel, n), '{}') by_channel from (select channel, sum(count)::int n from page_daily where day >= ${since} and kind = 'blog' group by channel) x`;
  return {
    totals: totals[0] as { page_views: number; blog_views: number },
    kinds: kinds as unknown as { key: string; views: number }[],
    daily: daily as unknown as { day: string; views: number; blog: number }[],
    blog: (blog as unknown as { path: string; title: string | null; slug: string | null; views: number }[]).map(({ path, title, slug, views }) => ({ path, title, slug, views })),
    blog_channels: ch.by_channel as Record<string, number>
  };
}

export interface VisitFilters { days: number; leads_only?: boolean; channel?: string | null; limit?: number }

export async function listVisits(f: VisitFilters, sql: Sql = getSql()) {
  const days = Math.min(180, Math.max(1, Math.round(f.days) || 7));
  const rows = await sql`
    select s.*, l.first_name, l.last_name, l.email
    from visit_sessions s left join leads l on l.id = s.lead_id
    where s.started_at > now() - make_interval(days => ${days})
      and (${f.leads_only === true}::boolean = false or s.lead_id is not null)
      and (${f.channel ?? null}::text is null or s.channel = ${f.channel ?? null})
    order by s.last_at desc limit ${Math.min(500, f.limit ?? 200)}`;
  const visitorSessions = new Map<string, number>();
  if (rows.length) {
    for (const r of await sql`select visitor_id, count(*)::int n from visit_sessions where visitor_id = any(${[...new Set(rows.map((r) => String(r.visitor_id)))]}) group by visitor_id`) visitorSessions.set(String(r.visitor_id), Number(r.n));
  }
  const [summary] = await sql`select count(*)::int visits, count(distinct visitor_id)::int visitors, count(*) filter (where lead_id is not null)::int with_lead,
      coalesce(avg(pages), 0)::float avg_pages, coalesce(avg(extract(epoch from (last_at - started_at))), 0)::float avg_seconds
    from visit_sessions where started_at > now() - make_interval(days => ${days})`;
  return {
    days,
    summary,
    visits: rows.map((r) => ({
      id: String(r.id), visitor: String(r.visitor_id).slice(-6).toUpperCase(), visitor_id: String(r.visitor_id), visitor_sessions: visitorSessions.get(String(r.visitor_id)) ?? 1,
      started_at: new Date(r.started_at as string).toISOString(), last_at: new Date(r.last_at as string).toISOString(),
      channel: String(r.channel), source: String(r.source), campaign: String(r.campaign), landing: String(r.landing),
      country: String(r.country), city: String(r.city), device: String(r.device), pages: Number(r.pages), actions: Number(r.actions),
      lead: r.lead_id ? { id: String(r.lead_id), name: [r.first_name, r.last_name].filter(Boolean).join(' ') || null, email: (r.email as string) ?? null } : null
    }))
  };
}

export async function visitDetail(id: string, sql: Sql = getSql()) {
  const events = await sql`select e.at, e.type, e.path, e.label, e.course_id, c.name course_name, i.name institution_name
    from visit_events e left join courses c on c.id = e.course_id left join institutions i on i.id = coalesce(e.institution_id, c.institution_id)
    where e.session_id = ${id} order by e.at, e.id`;
  return events.map((e) => ({
    at: new Date(e.at as string).toISOString(), type: String(e.type), path: String(e.path), label: String(e.label),
    course: e.course_name ? String(e.course_name) : null, institution: e.institution_name ? String(e.institution_name) : null
  }));
}
