/** Visitas: páginas vistas anónimas (incluye el blog) y recorrido por visita solo con consentimiento. */
import { afterAll, describe, expect, it } from 'vitest';
import { startTestDb } from './testDb';

const db = await startTestDb({ seedCatalog: true });
afterAll(() => db.stop());
const sql = db.sql;
const track = await import('../../track');
const visits = await import('../visits');
const { getCurrentCatalog } = await import('../catalogRepo');

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile';
let ip = 1;
const post = (body: Record<string, unknown>) =>
  track.POST(new Request('https://x/api/track', { method: 'POST', headers: { 'user-agent': UA, 'x-forwarded-for': `10.1.0.${ip++}`, 'x-vercel-ip-country': 'PE', 'x-vercel-ip-city': 'Lima' }, body: JSON.stringify(body) }));
const journey = { visitor_id: 'v_test123456', session_id: 's_test123456' };

describe('rutas', () => {
  it('limpia la ruta y clasifica la sección', () => {
    expect(visits.cleanPath('/blog/hola/?utm_source=x#a')).toBe('/blog/hola');
    expect(visits.cleanPath('/admin?seccion=x')).toBeNull();
    expect(visits.cleanPath('https://evil.com/x')).toBeNull();
    expect(visits.cleanPath('/mi-ruta/prf_abc123')).toBe('/mi-ruta/resultado');
    expect(['/', '/blog', '/blog/x', '/programa/x', '/mba/data', '/carreras/x', '/nosotros'].map(visits.pageKind)).toEqual(['inicio', 'blog', 'blog', 'programa', 'listado', 'contenido', 'otra']);
  });
});

describe('registro', () => {
  it('sin consentimiento solo suma la página vista (anónimo)', async () => {
    expect((await post({ event: 'page_view', path: '/blog', title: 'Blog' })).status).toBe(204);
    expect((await post({ event: 'page_view', path: '/blog', title: 'Blog' })).status).toBe(204);
    expect((await post({ event: 'action', action: 'search', label: 'x' })).status).toBe(204);
    const [row] = await sql`select kind, path, count, device, country from page_daily`;
    expect(row).toMatchObject({ kind: 'blog', path: '/blog', count: 2, device: 'móvil', country: 'Perú' });
    expect((await sql`select count(*)::int n from visit_sessions`)[0].n).toBe(0);
  });

  it('con consentimiento guarda el recorrido y lo enlaza con la solicitud', async () => {
    const cat = (await getCurrentCatalog(sql))!;
    const course = cat.data.courses[0];
    await post({ event: 'page_view', path: '/', title: 'Inicio', journey, utm_source: 'chatgpt.com', utm_medium: 'referral' });
    await post({ event: 'action', action: 'search', label: 'Buscó «power bi» (5 resultados)', path: '/programas', journey });
    await post({ event: 'page_view', path: `/programa/${course.slug}`, title: String(course.name), journey });
    await post({ event: 'view', course_id: course.id, path: `/programa/${course.slug}`, journey });
    await sql`insert into leads (id, created_at, course_name, first_name, last_name, email, raw) values ('lead_v1', now(), 'x', 'Ana', 'Pérez', 'ana@x.com', '{}')`;
    await post({ event: 'action', action: 'lead', lead_id: 'lead_v1', course_id: course.id, label: 'Envió una solicitud de información', path: `/programa/${course.slug}`, journey });
    // Otro navegador no puede escribir en una visita ajena.
    await post({ event: 'page_view', path: '/x', journey: { visitor_id: 'v_otro123456', session_id: journey.session_id } });

    const list = await visits.listVisits({ days: 7 }, sql);
    expect(list.summary).toMatchObject({ visits: 1, visitors: 1, with_lead: 1 });
    expect(list.visits[0]).toMatchObject({ channel: 'Asistentes de IA', landing: '/', pages: 2, actions: 3, city: 'Lima', lead: { name: 'Ana Pérez', email: 'ana@x.com' } });
    const steps = await visits.visitDetail(journey.session_id, sql);
    expect(steps.map((s) => s.type)).toEqual(['page', 'search', 'page', 'view', 'lead']);
    expect(steps[3].course).toBe(course.name);
    expect((await visits.listVisits({ days: 7, leads_only: true }, sql)).visits).toHaveLength(1);
  });

  it('reporta visitas al blog por artículo y borra recorridos antiguos', async () => {
    await sql`insert into blog_posts (slug, topic_key, pillar, title, h1, description, intro) values ('mi-articulo', 'k', 'carreras', 'Mi artículo', 'Mi artículo', 'd', 'i')`;
    await post({ event: 'page_view', path: '/blog/mi-articulo', title: 'Mi artículo' });
    const r = await visits.pagesReport(7, sql);
    expect(r.totals.blog_views).toBe(3);
    expect(r.blog.find((b) => b.slug === 'mi-articulo')).toMatchObject({ title: 'Mi artículo', views: 1 });
    expect(r.kinds.find((k) => k.key === 'blog')?.views).toBe(3);
    await sql`update visit_sessions set last_at = now() - interval '200 days'`;
    expect(await visits.purgeVisits(180, sql)).toBe(1);
    expect((await sql`select count(*)::int n from visit_events`)[0].n).toBe(0);
  });
});
