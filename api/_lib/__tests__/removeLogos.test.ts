/** Migración 014: quita los logos descargados (/logos/…) y conserva los cargados a mano. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { startTestDb } from './testDb';

const db = await startTestDb({ seedCatalog: true });
afterAll(() => db.stop());
const { getCurrentCatalog, publishCatalog } = await import('../catalogRepo');

it('vuelve a los monogramas sin tocar los logos propios', async () => {
  const cur = (await getCurrentCatalog(db.sql))!;
  const [a, b] = cur.data.institutions;
  const institutions = cur.data.institutions.map((i) => (i.id === a.id ? { ...i, logo: '/logos/x?v=1' } : i.id === b.id ? { ...i, logo: 'https://cdn.test/l.png' } : i));
  await publishCatalog({ ...cur.data, institutions }, 'logos', cur.version.pathname, {}, db.sql);
  await db.sql.unsafe(readFileSync(join(process.cwd(), 'db/migrations/014_remove_institution_logos.sql'), 'utf8'));
  const after = (await getCurrentCatalog(db.sql))!;
  const logo = (id: unknown) => after.data.institutions.find((i) => i.id === id)!.logo;
  expect([logo(a.id), logo(b.id)]).toEqual([null, 'https://cdn.test/l.png']);
  expect(after.data.institutions.length).toBe(institutions.length);
  const [row] = await db.sql`select logo_url from institutions where id = ${String(a.id)}`;
  expect(row.logo_url).toBeNull();
});
