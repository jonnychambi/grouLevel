/**
 * Logos de instituciones.
 *
 * Se lee la página oficial de cada institución y se elige su logo: primero los íconos cuadrados que el sitio
 * publica (apple-touch-icon, íconos grandes), luego la imagen de logo del encabezado. La imagen se descarga y
 * se guarda en la base (institution_logos); el sitio la sirve desde /logos/:id (api/catalog.ts), así no
 * depende de la web de la institución ni de enlaces externos. Luego se publica una versión del catálogo con
 * institution.logo = /logos/:id?v=<hash>.
 */
import { createHash } from 'node:crypto';
import type { Sql } from './db.js';
import { getSql } from './db.js';
import { getCurrentCatalog, publishCatalog, VersionConflictError } from './catalogRepo.js';
import type { CatalogPayload } from './validate.js';
import { fetchPage } from './programRefresh.js';

type Rec = Record<string, unknown>;

const UA = 'Mozilla/5.0 (compatible; GroulevelBot/1.0; +https://www.groulevel.com)';
const MAX_BYTES = 400_000;
const MIN_PX = 64;
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif' };
const RETRY_DAYS = 30;

export const logoPath = (id: string, hash: string) => `/logos/${encodeURIComponent(id)}?v=${hash}`;

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? null;
const abs = (href: string, base: string) => {
  try {
    const u = new URL(href.replace(/&amp;/g, '&').trim(), base);
    return /^https?:$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
};
const biggest = (sizes: string | null) => Math.max(0, ...(sizes ?? '').split(/\s+/).map((s) => Number(s.split('x')[0]) || 0));

export interface LogoCandidate { url: string; kind: 'icono' | 'logo'; score: number }

/** Candidatos a logo en el HTML de la página oficial, del mejor al peor. */
export function findLogoCandidates(html: string, baseUrl: string): LogoCandidate[] {
  const out: LogoCandidate[] = [];
  const add = (href: string | null, kind: LogoCandidate['kind'], score: number) => {
    const url = href ? abs(href, baseUrl) : null;
    if (url && !/\.ico($|\?)/i.test(url) && !out.some((c) => c.url === url)) out.push({ url, kind, score });
  };
  const head = html.slice(0, 400_000);
  for (const tag of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(tag, 'rel') ?? '').toLowerCase();
    const href = attr(tag, 'href');
    if (rel.includes('apple-touch-icon')) add(href, 'icono', 100 + Math.min(biggest(attr(tag, 'sizes')), 512) / 10);
    else if (/\bicon\b/.test(rel)) {
      const size = biggest(attr(tag, 'sizes'));
      const svg = /\.svg($|\?)/i.test(href ?? '') || /svg/i.test(attr(tag, 'type') ?? '');
      if (svg) add(href, 'icono', 95);
      else if (size >= 96) add(href, 'icono', 80 + Math.min(size, 512) / 10);
    }
  }
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = (attr(tag, 'name') ?? attr(tag, 'property') ?? attr(tag, 'itemprop') ?? '').toLowerCase();
    if (name === 'msapplication-tileimage') add(attr(tag, 'content'), 'icono', 70);
    if (name === 'og:logo' || name === 'logo') add(attr(tag, 'content'), 'logo', 65);
  }
  // Datos estructurados: "logo" de la organización.
  for (const m of head.matchAll(/"logo"\s*:\s*(?:\{[^}]*?"url"\s*:\s*)?"([^"]+)"/gi)) add(m[1].replace(/\\\//g, '/'), 'logo', 60);
  // Imagen con "logo" en su clase, id, alt o archivo (normalmente en el encabezado).
  for (const tag of head.match(/<img\b[^>]*>/gi) ?? []) {
    const src = attr(tag, 'src') ?? attr(tag, 'data-src');
    const hint = `${attr(tag, 'class') ?? ''} ${attr(tag, 'id') ?? ''} ${attr(tag, 'alt') ?? ''} ${src ?? ''}`;
    if (src && !src.startsWith('data:') && /logo/i.test(hint) && !/(footer|partner|aliad|client|sponsor|cert|acredit|award|premio)/i.test(hint)) add(src, 'logo', 50);
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Ancho y alto de una imagen PNG, GIF, JPEG o WebP (sin decodificarla). SVG → null (escala sin pérdida). */
export function imageSize(bytes: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49) return { w: v.getUint16(6, true), h: v.getUint16(8, true) };
  if (bytes.length > 30 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[12] === 0x56) {
    const chunk = String.fromCharCode(...bytes.slice(12, 16));
    if (chunk === 'VP8X') return { w: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), h: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)) };
    if (chunk === 'VP8 ') return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (chunk === 'VP8L') return { w: 1 + (v.getUint16(21, true) & 0x3fff), h: 1 + ((v.getUint32(21, true) >> 14) & 0x3fff) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = v.getUint16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

/** Tipo real por los primeros bytes (no se confía en el encabezado del servidor). */
export function sniffType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  const head = new TextDecoder().decode(bytes.slice(0, 1024)).trimStart().toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

/** Descarga y valida una imagen candidata: tipo real de imagen, tamaño razonable y no diminuta. */
export async function downloadLogo(url: string): Promise<{ type: string; bytes: Uint8Array } | { error: string }> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': UA, Accept: 'image/*,*/*;q=0.5' } });
  } catch {
    return { error: 'no se pudo descargar' };
  }
  if (!res.ok) return { error: `respondió ${res.status}` };
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return { error: 'imagen vacía o demasiado pesada' };
  const type = sniffType(bytes);
  if (!type || !TYPES[type]) return { error: 'no es una imagen válida' };
  const size = imageSize(bytes);
  if (size && (size.w < MIN_PX || size.h < MIN_PX / 2)) return { error: `imagen muy pequeña (${size.w}×${size.h})` };
  return { type, bytes };
}

export interface LogoResult { institution_id: string; status: 'ok' | 'sin_logo' | 'error'; source_url?: string; error?: string }

/** Busca y guarda el logo de una institución. */
export async function fetchInstitutionLogo(inst: Rec, sql: Sql): Promise<LogoResult> {
  const id = String(inst.id);
  const save = async (r: LogoResult, file?: { type: string; bytes: Uint8Array; hash: string }) => {
    await sql`insert into institution_logos (institution_id, status, content_type, data, hash, source_url, error, updated_at)
      values (${id}, ${r.status}, ${file?.type ?? null}, ${file ? Buffer.from(file.bytes) : null}, ${file?.hash ?? null}, ${r.source_url ?? null}, ${r.error ?? null}, now())
      on conflict (institution_id) do update set status = excluded.status, content_type = coalesce(excluded.content_type, institution_logos.content_type),
        data = coalesce(excluded.data, institution_logos.data), hash = coalesce(excluded.hash, institution_logos.hash),
        source_url = coalesce(excluded.source_url, institution_logos.source_url), error = excluded.error, updated_at = now()`;
    return r;
  };
  const website = typeof inst.website === 'string' ? inst.website.trim() : '';
  if (!/^https?:\/\//i.test(website)) return save({ institution_id: id, status: 'sin_logo', error: 'La institución no tiene sitio web.' });
  let page: { status: number; html: string };
  try {
    page = await fetchPage(website, 12_000);
  } catch {
    return save({ institution_id: id, status: 'error', error: 'No se pudo leer el sitio web.' });
  }
  if (page.status >= 400 || !page.html) return save({ institution_id: id, status: 'error', error: `El sitio respondió ${page.status}.` });
  const candidates = [...findLogoCandidates(page.html, website), { url: new URL('/apple-touch-icon.png', website).toString(), kind: 'icono' as const, score: 0 }];
  const tried: string[] = [];
  for (const c of candidates.slice(0, 6)) {
    const out = await downloadLogo(c.url);
    if ('error' in out) {
      tried.push(out.error);
      continue;
    }
    const hash = createHash('sha256').update(out.bytes).digest('hex').slice(0, 10);
    return save({ institution_id: id, status: 'ok', source_url: c.url }, { ...out, hash });
  }
  return save({ institution_id: id, status: 'sin_logo', error: tried.length ? `Ninguna imagen sirvió (${[...new Set(tried)].slice(0, 3).join('; ')}).` : 'No se encontró un logo en la página.' });
}

export interface LogoRunSummary { checked: number; found: number; missing: number; errors: number; remaining: number; published: boolean }

/**
 * Busca logos de las instituciones que no tienen (o de las indicadas) y publica una versión con los nuevos.
 * Las que no tienen logo se reintentan cada 30 días. `force` vuelve a buscar aunque ya tengan.
 */
export async function runLogoBatch(opts: { sql?: Sql; ids?: string[]; force?: boolean; timeBudgetMs?: number } = {}): Promise<LogoRunSummary> {
  const sql = opts.sql ?? getSql();
  const summary: LogoRunSummary = { checked: 0, found: 0, missing: 0, errors: 0, remaining: 0, published: false };
  const current = await getCurrentCatalog(sql);
  if (!current) return summary;
  const rows = new Map((await sql`select institution_id, status, updated_at from institution_logos`).map((r) => [String(r.institution_id), r]));
  const recent = (id: string) => {
    const r = rows.get(id);
    return !!r && Date.now() - new Date(r.updated_at as string).getTime() < RETRY_DAYS * 86_400_000;
  };
  const pending = current.data.institutions.filter((i) => {
    const id = String(i.id);
    if (opts.ids?.length) return opts.ids.includes(id);
    if (i.is_demo === true) return false;
    if (opts.force) return true;
    if (i.logo) return false; // ya tiene (propio o cargado a mano)
    return rows.get(id)?.status !== 'ok' && !recent(id);
  });
  const deadline = Date.now() + (opts.timeBudgetMs ?? 60_000);
  const queue = [...pending];
  const worker = async () => {
    for (let inst = queue.shift(); inst; inst = queue.shift()) {
      if (Date.now() > deadline - 12_000) {
        queue.unshift(inst);
        return;
      }
      const r = await fetchInstitutionLogo(inst, sql);
      summary.checked++;
      if (r.status === 'ok') summary.found++;
      else if (r.status === 'sin_logo') summary.missing++;
      else summary.errors++;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  summary.remaining = queue.length;
  summary.published = await publishLogos(sql);
  return summary;
}

/** Publica en el catálogo el logo guardado de cada institución (sin pisar los cargados a mano). */
export async function publishLogos(sql: Sql = getSql()): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await getCurrentCatalog(sql);
    if (!current) return false;
    const saved = new Map((await sql`select institution_id, hash from institution_logos where status = 'ok' and data is not null`).map((r) => [String(r.institution_id), String(r.hash)]));
    let changed = 0;
    const institutions = current.data.institutions.map((i) => {
      const hash = saved.get(String(i.id));
      const own = typeof i.logo === 'string' && i.logo && !i.logo.startsWith('/logos/');
      if (!hash || own) return i;
      const logo = logoPath(String(i.id), hash);
      if (i.logo === logo) return i;
      changed++;
      return { ...i, logo };
    });
    if (!changed) return false;
    const candidate = { ...current.data, institutions, meta: { ...(current.data.meta ?? {}), saved_at: new Date().toISOString(), note: `logos de ${changed} instituciones` } };
    try {
      await publishCatalog(candidate as CatalogPayload, `logos ${changed} instituciones`, current.version.pathname, {}, sql);
      return true;
    } catch (err) {
      if (!(err instanceof VersionConflictError)) throw err;
    }
  }
  return false;
}

/** Imagen guardada para servirla en /logos/:id. */
export async function readLogo(id: string, sql: Sql = getSql()): Promise<{ type: string; bytes: Buffer; hash: string } | null> {
  const [row] = await sql`select content_type, data, hash from institution_logos where institution_id = ${id} and status = 'ok' and data is not null`;
  return row ? { type: String(row.content_type), bytes: Buffer.from(row.data as Uint8Array), hash: String(row.hash) } : null;
}

export async function logosOverview(sql: Sql = getSql()) {
  const rows = await sql`select institution_id, status, source_url, error, updated_at from institution_logos order by institution_id`;
  return rows.map((r) => ({ institution_id: String(r.institution_id), status: String(r.status), source_url: (r.source_url as string) ?? null, error: (r.error as string) ?? null, updated_at: new Date(r.updated_at as string).toISOString() }));
}
