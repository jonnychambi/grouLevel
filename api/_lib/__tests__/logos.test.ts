/** Logos de instituciones: elección en la página oficial, descarga validada, publicación y entrega en /logos/:id. */
import { afterAll, describe, expect, it } from 'vitest';
import { startTestDb } from './testDb';

const png = (w: number, h: number) => {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b;
};
const files = new Map<string, { body: Uint8Array | string; type: string }>();
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const f = files.get(String(input));
  return f ? new Response(f.body as BodyInit, { status: 200, headers: { 'content-type': f.type } }) : new Response('no', { status: 404 });
}) as typeof fetch;

const db = await startTestDb({ seedCatalog: true });
afterAll(() => db.stop());
const sql = db.sql;
const logos = await import('../institutionLogos');
const { getCurrentCatalog, publishCatalog } = await import('../catalogRepo');
const catalogApi = await import('../../catalog');

describe('candidatos y validación', () => {
  it('prefiere íconos cuadrados grandes y luego el logo del encabezado', () => {
    const html = `<head><link rel="icon" href="/favicon.ico"><link rel="icon" sizes="32x32" href="/f32.png">
      <link rel="apple-touch-icon" sizes="180x180" href="/apple.png"><meta property="og:logo" content="https://cdn.x.pe/og-logo.png"></head>
      <body><header><img class="site-logo" src="/img/logo.svg" alt="Instituto X"></header><footer><img class="footer-logo partner" src="/p.png"></footer></body>`;
    expect(logos.findLogoCandidates(html, 'https://x.pe/').map((c) => c.url)).toEqual(['https://x.pe/apple.png', 'https://cdn.x.pe/og-logo.png', 'https://x.pe/img/logo.svg']);
  });
  it('reconoce el tipo real y el tamaño', () => {
    expect(logos.sniffType(png(10, 10))).toBe('image/png');
    expect(logos.imageSize(png(180, 120))).toEqual({ w: 180, h: 120 });
    expect(logos.sniffType(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="x"></svg>'))).toBe('image/svg+xml');
    expect(logos.sniffType(new TextEncoder().encode('<html>no</html>'))).toBeNull();
  });
});

describe('búsqueda y publicación', () => {
  it('guarda el logo, lo publica en el catálogo y lo sirve en /logos/:id', async () => {
    const cat = (await getCurrentCatalog(sql))!;
    const [a, b, c] = cat.data.institutions;
    // A: ícono grande. B: ícono diminuto → usa el logo del encabezado (SVG). C: con logo propio (no se toca).
    const withSites = cat.data.institutions.map((i) =>
      i.id === a.id ? { ...i, website: 'https://a.test/', logo: null }
      : i.id === b.id ? { ...i, website: 'https://b.test/', logo: null }
      : i.id === c.id ? { ...i, website: 'https://c.test/', logo: 'https://cdn.c.test/logo.png' }
      : { ...i, website: '', logo: null });
    await publishCatalog({ ...cat.data, institutions: withSites }, 'sitios', cat.version.pathname, {}, sql);
    files.set('https://a.test/', { body: '<link rel="apple-touch-icon" href="/touch.png">', type: 'text/html' });
    files.set('https://a.test/touch.png', { body: png(180, 180), type: 'application/octet-stream' });
    files.set('https://b.test/', { body: '<link rel="apple-touch-icon" href="/t.png"><img id="logo" src="/logo.svg">', type: 'text/html' });
    files.set('https://b.test/t.png', { body: png(16, 16), type: 'image/png' });
    files.set('https://b.test/logo.svg', { body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>', type: 'image/svg+xml' });

    const s = await logos.runLogoBatch({ sql });
    expect(s.found).toBe(2);
    expect(s.published).toBe(true);
    const after = (await getCurrentCatalog(sql))!;
    const logo = (id: unknown) => after.data.institutions.find((i) => i.id === id)!.logo as string | null;
    expect(logo(a.id)).toMatch(new RegExp(`^/logos/${a.id}\\?v=[0-9a-f]{10}$`));
    expect(logo(b.id)).toMatch(/^\/logos\//);
    expect(logo(c.id)).toBe('https://cdn.c.test/logo.png');
    const [rowB] = await sql`select content_type, source_url from institution_logos where institution_id = ${String(b.id)}`;
    expect(rowB).toEqual({ content_type: 'image/svg+xml', source_url: 'https://b.test/logo.svg' });
    // Sin sitio web: queda registrado y no se reintenta en la próxima ejecución.
    expect((await logos.runLogoBatch({ sql })).checked).toBe(0);

    const res = await catalogApi.GET(new Request(`https://x/api/catalog?logo=${String(a.id)}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(new Uint8Array(await res.arrayBuffer()).slice(0, 4)).toEqual(png(1, 1).slice(0, 4));
    expect((await catalogApi.GET(new Request('https://x/api/catalog?logo=no-existe'))).status).toBe(404);
  });
});
