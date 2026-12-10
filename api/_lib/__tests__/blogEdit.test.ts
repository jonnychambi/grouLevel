/** Blog: edición de artículos publicados desde el administrador. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDb } from './testDb';

const db = await startTestDb({ seedCatalog: true });
afterAll(() => db.stop());
const sql = db.sql;
const admin = await import('../../admin');
const blog = await import('../blog');
const catalogApi = await import('../../catalog');
const { getCurrentCatalog } = await import('../catalogRepo');
let token = '';
const call = async (method: string, action: string, b?: unknown) => {
  const res = await (method === 'GET' ? admin.GET : admin.POST)(new Request(`https://x/api/admin?action=${action}`, { method, headers: { authorization: `Bearer ${token}` }, body: b ? JSON.stringify(b) : undefined }));
  return { status: res.status, body: (await res.json()) as Record<string, any> };
};
let id = 0;

beforeAll(async () => {
  Object.assign(process.env, { ADMIN_PASSWORD: 'pw', ADMIN_SESSION_SECRET: 's' });
  token = ((await (await admin.POST(new Request('https://x/api/admin?action=login', { method: 'POST', body: JSON.stringify({ password: 'pw' }) }))).json()) as { token: string }).token;
  const [row] = await sql`insert into blog_posts (slug, topic_key, pillar, title, h1, description, intro, sections, course_ids, tags)
    values ('mi-articulo', 'k', 'carreras', 'Título original', 'H1 original', 'Descripción original', 'Intro original',
      ${sql.json([{ h2: 'Uno', p: ['Texto'], ul: [] }] as never)}, ${['crs-x']}, ${['a']}) returning id`;
  id = Number(row.id);
});

describe('edición', () => {
  it('devuelve el artículo completo para editar', async () => {
    const r = await call('GET', `blog-post&id=${id}`);
    expect(r.status).toBe(200);
    expect(r.body.post).toMatchObject({ id, slug: 'mi-articulo', status: 'publicado', title: 'Título original' });
    expect((await call('GET', 'blog-post&id=999999')).status).toBe(404);
  });

  it('guarda los cambios, limpia lo inválido y conserva la URL', async () => {
    const course = (await getCurrentCatalog(sql))!.data.courses[0];
    const r = await call('POST', 'blog-update', {
      id, slug: 'otra-url', status: 'publicado', pillar: 'comparativas', title: '  Título   nuevo  ', h1: '', description: 'Nueva descripción', intro: 'Nueva intro',
      sections: [{ h2: 'Primera', p: ['Párrafo uno', ''], ul: ['Viñeta'] }, { h2: '', p: ['sin título'], ul: [] }, { h2: 'Segunda', p: ['Otro párrafo'], ul: [] }],
      faq: [{ q: '¿Pregunta?', a: 'Respuesta.' }, { q: '', a: 'x' }],
      links: [{ path: '/carreras/data-analyst', label: 'Data Analyst' }, { path: 'https://otro.com', label: 'externo' }, { path: '//evil', label: 'x' }],
      tags: ['Power BI', 'power bi', ''], course_ids: [course.id, 'crs-inexistente']
    });
    expect(r.status).toBe(200);
    expect(r.body.post).toMatchObject({ slug: 'mi-articulo', title: 'Título nuevo', h1: 'Título nuevo', pillar: 'comparativas', tags: ['power bi'], course_ids: [course.id] });
    expect(r.body.post.sections).toEqual([{ h2: 'Primera', p: ['Párrafo uno'], ul: ['Viñeta'] }, { h2: 'Segunda', p: ['Otro párrafo'], ul: [] }]);
    expect(r.body.post.faq).toHaveLength(1);
    expect(r.body.post.links).toEqual([{ path: '/carreras/data-analyst', label: 'Data Analyst' }]);
    // Lo ve el sitio público.
    const pub = await catalogApi.GET(new Request('https://x/api/catalog?blog=mi-articulo', { headers: { 'sec-fetch-site': 'same-origin' } }));
    expect(((await pub.json()) as { post: { title: string } }).post.title).toBe('Título nuevo');
  });

  it('rechaza ediciones incompletas y permite ocultar', async () => {
    const base = (await blog.getPostForEdit(id, sql))!;
    expect((await call('POST', 'blog-update', { ...base, description: '' })).body).toMatchObject({ error: 'invalid', message: 'Falta la descripción.' });
    expect((await call('POST', 'blog-update', { ...base, sections: [] })).body.message).toContain('al menos una sección');
    expect((await call('POST', 'blog-update', { ...base, status: 'oculto' })).status).toBe(200);
    const pub = await catalogApi.GET(new Request('https://x/api/catalog?blog=mi-articulo', { headers: { 'sec-fetch-site': 'same-origin' } }));
    expect(pub.status).toBe(404);
  });
});
