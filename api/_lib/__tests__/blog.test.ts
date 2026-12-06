/** Blog: plan editorial, validación del borrador, publicación automática, API pública y páginas SEO. */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startTestDb } from './testDb';

const calls: Record<string, any>[] = [];
let reply: (params: Record<string, any>) => Record<string, unknown> = () => ({});
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = {
      messages: {
        stream: (params: Record<string, any>) => {
          calls.push(params);
          return { finalMessage: async () => ({ model: params.model, stop_reason: 'end_turn', usage: { input_tokens: 6000, output_tokens: 3000 }, content: [{ type: 'text', text: JSON.stringify(reply(params)) }] }) };
        }
      }
    };
  }
}));

const db = await startTestDb({ seedCatalog: true });
afterAll(() => db.stop());
const sql = db.sql;
process.env.ANTHROPIC_API_KEY = 'test';
const blog = await import('../blog');
const { getCurrentCatalog } = await import('../catalogRepo');
const catalogApi = await import('../../catalog');
const { buildBlogRoutes } = await import('../../../scripts/blogPages.mjs');

const para = (n: number) => Array.from({ length: n }, (_, i) => `Frase ${i + 1} con información útil para decidir qué estudiar y cómo comparar opciones de formación.`).join(' ');
const draftFor = (params: Record<string, any>) => {
  const data = JSON.parse(/<datos>\n([\s\S]*?)\n<\/datos>/.exec(params.messages[0].content)![1]);
  const links = [...params.messages[0].content.matchAll(/^(\/\S+) — /gm)].map((m: RegExpMatchArray) => m[1]);
  return {
    title: 'Qué estudiar para ser Data Analyst en Perú',
    h1: 'Qué estudiar para ser Data Analyst en Perú: ruta y programas',
    description: 'Ruta para ser Data Analyst en Perú: habilidades, por dónde empezar y programas del catálogo de Groulevel con precios, duración y modalidad.',
    intro: 'Empieza por Excel y SQL, sigue con Power BI y luego Python.',
    sections: Array.from({ length: 5 }, (_, i) => ({ h2: `Paso ${i + 1}`, p: [para(8), para(6)], ul: ['SQL', 'Power BI'] })),
    faq: [{ q: '¿Cuánto tiempo toma?', a: 'Depende de tu punto de partida.' }],
    tags: ['Data Analyst', 'sql'],
    program_ids: [...data.ejemplos.slice(0, 3).map((e: { id: string }) => e.id), 'crs-inventado'],
    link_paths: [links[0], '/externo-no-permitido']
  };
};

describe('plan editorial', () => {
  it('arma temas de los cuatro pilares con programas reales y rota por pilar', async () => {
    const cat = (await getCurrentCatalog(sql))!;
    const topics = blog.buildTopics(cat.data);
    expect(new Set(topics.map((t) => t.pillar))).toEqual(new Set(['carreras', 'tendencias', 'comparativas', 'decisiones']));
    expect(new Set(topics.map((t) => t.key)).size).toBe(topics.length);
    expect(topics.filter((t) => t.pillar !== 'decisiones').every((t) => t.courses.length >= 2)).toBe(true);
    const first = blog.pickTopic(topics, [])!;
    const second = blog.pickTopic(topics, [{ topic_key: first.key, pillar: first.pillar }])!;
    expect(second.key).not.toBe(first.key);
    expect(second.pillar).not.toBe(first.pillar);
  });
  it('resume datos reales del catálogo para el tema', async () => {
    const cat = (await getCurrentCatalog(sql))!;
    const t = blog.buildTopics(cat.data).find((x) => x.key.startsWith('precios:'))!;
    const d = blog.topicData(t, cat.data);
    expect(d.programas_relacionados).toBe(t.courses.length);
    expect(d.ejemplos[0]).toHaveProperty('ficha');
    expect(d.ejemplos[0].ficha).toMatch(/^\/programa\//);
  });
});

describe('publicación', () => {
  it('rechaza borradores cortos y filtra enlaces y programas no permitidos', async () => {
    const cat = (await getCurrentCatalog(sql))!;
    const t = blog.buildTopics(cat.data)[0];
    expect(blog.validateDraft({ ...draftFor({ messages: [{ content: `<datos>\n${JSON.stringify(blog.topicData(t, cat.data))}\n</datos>` }] }), sections: [] }, t)).toEqual({ ok: false, error: 'Solo 0 secciones (mínimo 4).' });
  });

  it('escribe y publica el siguiente artículo, y no repite hasta que pasen los días', async () => {
    reply = draftFor;
    expect(await blog.blogDue(sql)).toBe(true);
    const r = await blog.generatePost({ sql });
    expect(r).toMatchObject({ status: 'publicado', slug: 'que-estudiar-para-ser-data-analyst-en-peru' });
    expect(calls[0]).toMatchObject({ model: 'claude-opus-5-5', betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    expect(calls[0].output_config.format.type).toBe('json_schema');
    const [row] = await sql`select * from blog_posts`;
    expect(row.course_ids).toHaveLength(3);
    expect((row.links as unknown[]).length).toBe(1);
    expect(row.tags).toEqual(['data analyst', 'sql']);
    expect(await blog.blogDue(sql)).toBe(false);
    expect(await blog.generatePost({ sql })).toEqual({ status: 'no_toca' });
    // Forzado (botón del admin): otro tema, otro slug.
    const again = await blog.generatePost({ sql, force: true });
    expect(again.slug).toBe('que-estudiar-para-ser-data-analyst-en-peru-2');
    const keys = (await sql`select topic_key from blog_posts`).map((x) => x.topic_key);
    expect(new Set(keys).size).toBe(2);
  });

  it('se sirve en la API pública y en las páginas para buscadores; los ocultos no', async () => {
    const own = { headers: { 'sec-fetch-site': 'same-origin' } };
    const list = await (await catalogApi.GET(new Request('https://x/api/catalog?blog=list', own))).json() as { posts: Record<string, unknown>[] };
    expect(list.posts).toHaveLength(2);
    expect(list.posts[0]).not.toHaveProperty('sections');
    const one = await catalogApi.GET(new Request('https://x/api/catalog?blog=que-estudiar-para-ser-data-analyst-en-peru', own));
    expect(((await one.json()) as { post: { sections: unknown[] } }).post.sections).toHaveLength(5);
    const [first] = await sql`select id from blog_posts order by id limit 1`;
    await blog.setPostStatus(Number(first.id), 'oculto', sql);
    expect((await catalogApi.GET(new Request('https://x/api/catalog?blog=que-estudiar-para-ser-data-analyst-en-peru', own))).status).toBe(404);

    const cat = (await getCurrentCatalog(sql))!;
    const routes = buildBlogRoutes(await blog.listPublished(sql), { siteUrl: 'https://www.groulevel.com', courses: cat.data.courses, institutions: cat.data.institutions });
    expect(routes.map((r) => r.path)).toEqual(['/blog', '/blog/que-estudiar-para-ser-data-analyst-en-peru-2']);
    const post = routes[1];
    expect(post.body).toContain('<h2>Programas mencionados</h2>');
    expect(JSON.stringify(post.jsonLd)).toContain('"BlogPosting"');
    expect(JSON.stringify(post.jsonLd)).toContain('"FAQPage"');
  });

  it('registra el error de la IA sin publicar', async () => {
    reply = () => ({ title: 'x', h1: 'x', description: 'x', intro: 'x', sections: [], faq: [], tags: [], program_ids: [], link_paths: [] });
    const r = await blog.generatePost({ sql, force: true });
    expect(r.status).toBe('error');
    const overview = await blog.blogAdminOverview(sql);
    expect(overview.last_run).toMatchObject({ status: 'error' });
    expect(overview.posts).toHaveLength(2);
  });
});
