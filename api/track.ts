/**
 * POST /api/track — interacciones del sitio para el panel de Rendimiento.
 *
 *  · { event: view|compare|favorite|outbound|lead_open|share|institution_view, course_id?, institution_id?, … }
 *    → contador diario anónimo por programa/institución (demand_daily).
 *  · { event: 'page_view', path, title? } → página vista (page_daily, anónimo; incluye el blog).
 *  · { event: 'action', action, label? } → solo para el recorrido (búsquedas, filtros, solicitudes…).
 *  · journey: { visitor_id, session_id } — solo lo envía el navegador si la persona aceptó las cookies
 *    analíticas; entonces cada paso se guarda en el recorrido de su visita (visits.ts).
 * Comunes: utm_source, utm_medium, utm_campaign, referrer. No se guarda la IP.
 */
import { json, readJson } from './_lib/http.js';
import { findCourse, rateLimited } from './_lib/guard.js';
import { getSql, isDbConfigured } from './_lib/db.js';
import { DEMAND_EVENTS, deviceOf, geoOf, isBot, recordDemand, type DemandEvent } from './_lib/demand.js';
import { cleanPath, recordPageView, recordStep, validJourney } from './_lib/visits.js';

const CLIENT_EVENTS: readonly string[] = DEMAND_EVENTS.filter((e) => e !== 'lead'); // los leads se cuentan al guardarse (api/leads)
/** Acciones que solo forman parte del recorrido (no tienen contador propio). */
const ACTIONS = new Set(['search', 'filter', 'comparison', 'lead', 'profile_started', 'profile', 'review', 'referral', 'rewards_cta', 'route_course']);

export async function POST(request: Request): Promise<Response> {
  const ua = request.headers.get('user-agent');
  if (!isDbConfigured() || isBot(ua)) return new Response(null, { status: 204 });
  if (rateLimited(request, 'track', 240)) return new Response(null, { status: 204 });
  const body = await readJson<Record<string, unknown>>(request);
  const event = String(body?.event ?? '');
  const str = (k: string) => (typeof body?.[k] === 'string' ? (body[k] as string) : null);
  const ctx = { origin: { utm_source: str('utm_source'), utm_medium: str('utm_medium'), utm_campaign: str('utm_campaign'), referrer: str('referrer') }, ...geoOf(request), device: deviceOf(ua) };
  const journey = validJourney(body?.journey);
  const path = cleanPath(body?.path) ?? '';
  const sql = getSql();

  if (event === 'page_view') {
    if (!path) return json(400, { error: 'bad_path' });
    await recordPageView(path, ctx);
    if (journey) await recordStep(journey, { type: 'page', path, label: str('title') ?? '' }, ctx);
    return new Response(null, { status: 204 });
  }

  if (event === 'action') {
    const action = str('action') ?? '';
    if (!journey || !ACTIONS.has(action)) return new Response(null, { status: 204 });
    let lead_id: string | null = null;
    if (action === 'lead') {
      const id = (str('lead_id') ?? '').slice(0, 80);
      const [row] = id ? await sql`select id from leads where id = ${id}` : [];
      lead_id = row ? String(row.id) : null;
    }
    const course = str('course_id') ? await findCourse(str('course_id')!) : null;
    await recordStep(journey, { type: action, path, label: str('label') ?? '', course_id: course?.id ?? null, institution_id: course?.institution_id ?? null, lead_id }, ctx);
    return new Response(null, { status: 204 });
  }

  if (!CLIENT_EVENTS.includes(event)) return json(400, { error: 'bad_event' });
  let course_id = '';
  let institution_id = '';
  if (event === 'institution_view') {
    institution_id = String(body?.institution_id ?? '').slice(0, 80);
    const [row] = institution_id ? await sql`select 1 from institutions where id = ${institution_id}` : [];
    if (!row) return json(400, { error: 'unknown_institution' });
  } else {
    const course = await findCourse(String(body?.course_id ?? ''));
    if (!course) return json(400, { error: 'unknown_course' });
    course_id = course.id;
    institution_id = course.institution_id;
  }
  await recordDemand({ event: event as DemandEvent, course_id, institution_id, ...ctx });
  if (journey) await recordStep(journey, { type: event, path, course_id: course_id || null, institution_id: institution_id || null }, ctx);
  return new Response(null, { status: 204 });
}
