/** Blog: encargos editoriales (indicaciones o introducción), inmediatos o en cola. */
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startTestDb } from './testDb';

const calls: Record<string, any>[] = [];
let fail = false;
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = {
      messages: {
        stream: (params: Record<string, any>) => {
          calls.push(params);
          const data = JSON.parse(/<datos>\n([\s\S]*?)\n<\/datos>/.exec(params.messages[0].content)![1]);
          const para = 'Texto útil para decidir qué estudiar y cómo comparar programas de formación con información clara y concreta. '.repeat(5);
          const draft = fail ? { title: 'x', h1: 'x', description: 'x', intro: 'x', sections: [], faq: [], tags: [], program_ids: [], link_paths: [] } : {
            title: `Artículo ${calls.length}`, h1: `Artículo ${calls.length}`, description: 'Descripción del artículo con datos del catálogo de Groulevel para decidir mejor qué estudiar en Perú hoy.',
            intro: 'Resumen del modelo.', sections: Array.from({ length: 5 }, (_, i) => ({ h2: `Sección ${i + 1}`, p: [para, para], ul: [] })), faq: [], tags: ['power bi'],
            program_ids: data.ejemplos.slice(0, 3).map((e: { id: string }) => e.id), link_paths: []
          };
          return { finalMessage: async () => ({ model: params.model, stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 2500 }, content: [{ type: 'text', text: JSON.stringify(draft) }] }) };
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

describe('encargos', () => {
  it('valida el texto y arma un tema con programas relacionados', async () => {
    expect(blog.makeBrief({ text: 'corto' })).toEqual({ error: 'Escribe al menos 20 caracteres.' });
    expect(blog.makeBrief({ text: 'x'.repeat(2001) })).toEqual({ error: 'Máximo 2000 caracteres.' });
    const b = blog.makeBrief({ text: 'Cómo elegir un curso de Power BI si trabajas en finanzas', mode: 'otra cosa', pillar: 'tendencias' });
    expect(b).toMatchObject({ mode: 'prompt', pillar: 'tendencias' });
    const cat = (await getCurrentCatalog(sql))!;
    const t = blog.briefTopic(b as never, cat.data);
    expect(t.pillar).toBe('tendencias');
    expect(t.courses.length).toBeGreaterThanOrEqual(3);
    expect(String(t.courses[0].name).toLowerCase() + JSON.stringify(t.courses[0].tools ?? []).toLowerCase()).toContain('power bi');
    expect(t.links.some((l) => l.path === '/habilidades/power-bi')).toBe(true);
  });

  it('con introducción: la publica tal cual y el modelo recibe la instrucción', async () => {
    const intro = 'Cada año miles de profesionales en Perú se preguntan si deben aprender Python o quedarse con Excel.\nLa respuesta depende de su trabajo.';
    const b = blog.makeBrief({ text: intro, mode: 'intro' }) as never;
    const r = await blog.generatePost({ sql, force: true, brief: b });
    expect(r.status).toBe('publicado');
    expect(calls.at(-1)!.messages[0].content).toContain('<introduccion_editorial>');
    const [row] = await sql`select intro, topic_key, pillar from blog_posts where slug = ${r.slug!}`;
    expect(row.intro).toBe(intro.replace(/\s+/g, ' '));
    expect(String(row.topic_key)).toMatch(/^encargo:/);
    expect(row.pillar).toBe('decisiones');
  });

  it('la cola tiene prioridad sobre el plan y se vacía al publicar; tras 3 fallos se retira', async () => {
    const b = blog.makeBrief({ text: 'Escribe sobre bootcamps de programación para personas que trabajan a tiempo completo.' }) as never;
    await blog.enqueueBrief(b, sql);
    await sql`update blog_posts set published_at = now() - interval '4 days'`;
    const r = await blog.generatePost({ sql });
    expect(r.status).toBe('publicado');
    expect(calls.at(-1)!.messages[0].content).toContain('<indicaciones_editoriales>');
    expect(await blog.getQueue(sql)).toEqual([]);

    fail = true;
    await blog.enqueueBrief(blog.makeBrief({ text: 'Otro encargo que va a fallar por un borrador corto.' }) as never, sql);
    for (let i = 0; i < 2; i++) await blog.generatePost({ sql, force: true });
    expect((await blog.getQueue(sql))[0].attempts).toBe(2);
    await blog.generatePost({ sql, force: true });
    expect(await blog.getQueue(sql)).toEqual([]);
    const overview = await blog.blogAdminOverview(sql);
    expect(overview.queue).toEqual([]);
  });
});
