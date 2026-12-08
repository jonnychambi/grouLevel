/**
 * Capa de analítica agnóstica del proveedor.
 *
 * `track()` es la única API que usan los componentes. Cada evento se:
 *  1. enriquece con sesión, página y UTMs;
 *  2. envía a todos los "sinks" registrados (dataLayer/GTM, GA4 gtag, log local);
 *  3. guarda en un buffer local (últimos 1.000) para calcular métricas del funnel
 *     en /interno/metricas mientras no exista un backend de eventos.
 *
 * Para conectar Segment, Mixpanel, PostHog o un endpoint propio: `registerSink(fn)`.
 */
import type { AnalyticsEvent, AnalyticsEventMap, AnalyticsEventName, CourseContext, CourseWithInstitution } from '../types';
import { getAttribution, getSessionId } from './attribution';
import { STORAGE_KEYS, storage } from './storage';
import { effectivePrice, uid } from '../utils/format';
import { consentStore, gaSink } from './ga';

type Sink = (event: AnalyticsEvent) => void;

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
    gtag?: (...args: unknown[]) => void;
  }
}

const MAX_EVENTS = 1000;

const sinks: Sink[] = [
  // Google Tag Manager / dataLayer (formato GTM; GA4 usa su propio sink)
  (e) => {
    window.dataLayer = window.dataLayer ?? [];
    window.dataLayer.push({ event: `gl_${e.name}`, ...e.props, session_id: e.session_id, page: e.page });
  },
  // Google Analytics 4 (si hay ID configurado y la página no es /admin)
  gaSink,
  // Panel de Demanda (contadores anónimos propios en /api/track)
  demandSink,
  // Buffer local
  (e) => {
    const events = storage.get<AnalyticsEvent[]>(STORAGE_KEYS.events, []);
    events.push(e);
    storage.set(STORAGE_KEYS.events, events.slice(-MAX_EVENTS));
  }
];

/** Eventos que alimentan el panel de Demanda del administrador (los leads se cuentan en el servidor). */
const DEMAND: Partial<Record<AnalyticsEventName, string>> = {
  course_viewed: 'view', compare_added: 'compare', favorite_added: 'favorite', outbound_click: 'outbound',
  lead_form_opened: 'lead_open', share_clicked: 'share', institution_viewed: 'institution_view'
};

const currentPath = () => window.location.pathname.replace(import.meta.env.BASE_URL, '/');
const trackingOff = () => import.meta.env.DEV || /^\/(admin|interno)(\/|$)/.test(currentPath());

/**
 * Identificadores del recorrido: solo si la persona aceptó las cookies analíticas. Visitante = aleatorio y
 * persistente en este navegador; sesión = la de esta pestaña. Sin consentimiento no se envía nada que la identifique.
 */
function journeyIds(): { visitor_id: string; session_id: string } | undefined {
  if (consentStore.get() !== 'granted') return undefined;
  let visitor = storage.get<string | null>(STORAGE_KEYS.visitor, null);
  if (!visitor) {
    visitor = `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    storage.set(STORAGE_KEYS.visitor, visitor);
  }
  return { visitor_id: visitor, session_id: getSessionId() };
}

function send(payload: Record<string, unknown>): void {
  const a = getAttribution();
  const body = JSON.stringify({ ...payload, path: currentPath(), journey: journeyIds(), utm_source: a.utm_source, utm_medium: a.utm_medium, utm_campaign: a.utm_campaign, referrer: a.referrer });
  const url = `${import.meta.env.BASE_URL}api/track`;
  // sendBeacon no se pierde si la persona sale de la página (p. ej. clic al sitio de la institución).
  if (!navigator.sendBeacon?.(url, new Blob([body], { type: 'application/json' }))) {
    void fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {});
  }
}

function demandSink(e: AnalyticsEvent): void {
  if (trackingOff()) return;
  const p = e.props as unknown as Record<string, unknown>;
  const event = DEMAND[e.name];
  if (event) return send({ event, course_id: p.course_id, institution_id: p.institution_id });
  // Pasos del recorrido sin contador propio: solo con consentimiento.
  const step = JOURNEY_ACTIONS[e.name]?.(p);
  if (step && consentStore.get() === 'granted') send({ event: 'action', ...step });
}

/** Acciones que se muestran en el recorrido de una visita (texto breve, sin datos de contacto). */
const JOURNEY_ACTIONS: Partial<Record<AnalyticsEventName, (p: Record<string, unknown>) => Record<string, unknown>>> = {
  search_performed: (p) => ({ action: 'search', label: `Buscó «${String(p.query ?? '').slice(0, 80)}» (${p.results_count} resultados)` }),
  filter_applied: (p) => ({ action: 'filter', label: `Filtró ${p.filter}: ${String(p.value ?? '').slice(0, 60)}` }),
  comparison_viewed: (p) => ({ action: 'comparison', label: `Comparó ${p.count} programas` }),
  lead_submitted: (p) => ({ action: 'lead', lead_id: p.lead_id, course_id: p.course_id, label: 'Envió una solicitud de información' }),
  profile_analysis_started: (p) => ({ action: 'profile_started', label: `Empezó el análisis de perfil (${p.source === 'cv' ? 'con CV' : 'con texto'})` }),
  profile_submitted: () => ({ action: 'profile', label: 'Recibió su diagnóstico de perfil' }),
  review_submitted: (p) => ({ action: 'review', course_id: p.course_id, label: `Envió una reseña (${p.rating}/5)` }),
  referral_shared: (p) => ({ action: 'referral', label: `Compartió su enlace de referido (${p.channel})` }),
  rewards_cta_clicked: (p) => ({ action: 'rewards_cta', label: `Rewards: ${p.cta}` }),
  route_course_clicked: (p) => ({ action: 'route_course', course_id: p.course_id, label: `Abrió un programa de su ruta (etapa ${p.stage})` })
};

/** Página vista (anónima; con consentimiento también entra al recorrido). Se llama al cambiar de ruta. */
export function trackPageView(): void {
  if (trackingOff()) return;
  try {
    send({ event: 'page_view', title: document.title.replace(/\s*\|\s*Groulevel$/, '').slice(0, 160) });
  } catch {
    /* nunca romper la navegación */
  }
}

if (import.meta.env.DEV) sinks.push((e) => console.debug('[analytics]', e.name, e.props));

export function registerSink(sink: Sink) {
  sinks.push(sink);
}

export function track<N extends AnalyticsEventName>(name: N, props: AnalyticsEventMap[N]): void {
  const attribution = getAttribution();
  const event: AnalyticsEvent<N> = {
    id: uid('evt'),
    name,
    props,
    timestamp: new Date().toISOString(),
    session_id: getSessionId(),
    page: window.location.pathname,
    utm_source: attribution.utm_source,
    utm_medium: attribution.utm_medium,
    utm_campaign: attribution.utm_campaign
  };
  for (const sink of sinks) {
    try {
      sink(event as AnalyticsEvent);
    } catch {
      /* un sink caído no debe romper la UX */
    }
  }
}

export function getStoredEvents(): AnalyticsEvent[] {
  return storage.get<AnalyticsEvent[]>(STORAGE_KEYS.events, []);
}

/** Contexto estándar de un curso para cualquier evento. */
export function courseContext(c: CourseWithInstitution): CourseContext {
  return {
    course_id: c.id,
    course_name: c.name,
    institution_id: c.institution_id,
    institution_name: c.institution.name,
    category: c.category,
    program_type: c.program_type,
    price: effectivePrice(c),
    currency: c.currency,
    featured: c.featured
  };
}
