/**
 * Cliente del API de administración (/api/admin). La sesión vive en sessionStorage
 * (se cierra al cerrar la pestaña) y expira a las 12 horas.
 */
import type { Category, Course, EducationLevel, Institution, Lead, LeadStatus, ProfileAnalysis, ProfileEngine, ProfileSource, ProfileStatus, Review, ReviewStatus, Seniority } from '../types';
import { sessionStore } from './storage';

export interface AdminCatalog {
  courses: Course[];
  institutions: Institution[];
  categories: Category[];
  meta?: { saved_at?: string; note?: string };
}

export interface VersionInfo { pathname: string; uploaded_at: string; size: number; note: string }

export class AdminApiError extends Error {
  constructor(message: string, public status: number, public details: string[] = [], public code = '') {
    super(message);
  }
}

const SESSION_KEY = 'admin-session';
const ENDPOINT = `${import.meta.env.BASE_URL}api/admin`;

interface Session { token: string; expires_at: string }

export function getSession(): Session | null {
  const s = sessionStore.get<Session | null>(SESSION_KEY, null);
  return s && new Date(s.expires_at).getTime() > Date.now() ? s : null;
}

export function logout() {
  sessionStore.set(SESSION_KEY, null);
}

async function call<T>(action: string, init: RequestInit = {}): Promise<T> {
  const session = getSession();
  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}?action=${action}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.token}` } : {}), ...(init.headers ?? {}) }
    });
  } catch {
    throw new AdminApiError('No hay conexión con el servidor.', 0);
  }
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  if (!isJson) {
    if (res.status >= 500) throw new AdminApiError(`El servidor no respondió a tiempo o falló (código ${res.status}). Intenta de nuevo en unos segundos.`, res.status, [], 'server');
    throw new AdminApiError('El API de administración no está disponible en este entorno (funciona en el despliegue de Vercel).', res.status, [], 'no_api');
  }
  const body = (await res.json()) as T & { message?: string; errors?: string[]; error?: string };
  if (!res.ok) {
    if (res.status === 401 && action !== 'login') logout();
    throw new AdminApiError(body.message ?? 'Error inesperado.', res.status, body.errors ?? [], body.error ?? '');
  }
  return body;
}

export async function login(password: string): Promise<void> {
  const session = await call<Session>('login', { method: 'POST', body: JSON.stringify({ password }) });
  sessionStore.set(SESSION_KEY, session);
}

export const fetchCatalog = () => call<{ catalog: AdminCatalog | null; version: VersionInfo | null }>('catalog');

export const saveCatalog = (catalog: AdminCatalog, baseVersion: string | null, note: string) =>
  call<{ version: VersionInfo }>('catalog', { method: 'PUT', body: JSON.stringify({ catalog, baseVersion, note }) });

export const fetchVersions = () => call<{ versions: VersionInfo[] }>('versions');

export const restoreVersion = (pathname: string) => call<{ version: VersionInfo }>('restore', { method: 'POST', body: JSON.stringify({ pathname }) });

/** Catálogo incluido en el build (el que se generó desde el Excel). Lo entrega el servidor con sesión: el sitio público ya no lo publica completo. */
export async function loadBundledCatalog(): Promise<AdminCatalog> {
  return (await call<{ catalog: AdminCatalog }>('bundled-catalog')).catalog;
}

/* ------------------------------------------------------------------ Leads */

export type StoredLead = Lead & { pathname: string };

export const fetchLeads = (limit = 1000) => call<{ leads: StoredLead[]; total: number }>(`leads&limit=${limit}`);

export const updateLeadStatus = (pathname: string, patch: { status?: LeadStatus; notes?: string }) =>
  call<{ lead: StoredLead }>('lead', { method: 'POST', body: JSON.stringify({ pathname, ...patch }) });

export const deleteLeadRecord = (pathname: string) => call<{ ok: true }>('lead-delete', { method: 'POST', body: JSON.stringify({ pathname }) });

/* --------------------------------------------------------------- Reseñas */

export type StoredReview = Review & { pathname: string };

export const fetchReviews = () => call<{ reviews: StoredReview[] }>('reviews');

export const moderateReview = (pathname: string, patch: { status?: ReviewStatus; reply?: string; rejection_reason?: string; evidence_status?: string; criteria?: string[] }) =>
  call<{ review: StoredReview }>('review', { method: 'POST', body: JSON.stringify({ pathname, ...patch }) });

export interface ReviewIncentive {
  id: number; review_id: string; user_id: string; institution_id: string; course_id: string; kind: 'institucion' | 'programa' | 'resena' | 'referido'; amount: string | number;
  status: 'pendiente' | 'aprobado' | 'pagado' | 'rechazado'; note: string | null; created_at: string; decided_at: string | null;
  review_status: string; verified: boolean; author_name: string; institution_name: string; course_name: string | null; flags: string[];
  email: string | null; display_name: string | null; blocked: boolean | null; referred_email: string | null;
}
export interface CreditRedemption {
  id: number; code: string; user_id: string; course_id: string; course_name: string; institution_id: string; institution_name: string; amount: number;
  status: 'solicitado' | 'aplicado' | 'anulado'; note: string | null; created_at: string; decided_at: string | null; email: string | null; display_name: string | null; blocked: boolean | null;
}
export const fetchCreditRedemptions = () => call<{ redemptions: CreditRedemption[] }>('review-redemptions');
export const updateCreditRedemption = (id: number, status: CreditRedemption['status'], note?: string) =>
  call<{ redemption: CreditRedemption }>('review-redemption', { method: 'POST', body: JSON.stringify({ id, status, note }) });
export interface ReviewReport { id: number; review_id: string; reason: string; details: string | null; status: string; created_at: string; institution_name: string; course_name: string | null; author_name: string; review_status: string }
export const fetchReviewIncentives = () => call<{ incentives: ReviewIncentive[] }>('review-incentives');
export const updateReviewIncentive = (id: number, status: string, note?: string) => call<{ incentive: ReviewIncentive }>('review-incentive', { method: 'POST', body: JSON.stringify({ id, status, note }) });
export const fetchReviewReports = () => call<{ reports: ReviewReport[] }>('review-reports');
export const resolveReviewReport = (id: number, status: 'resuelto' | 'descartado') => call<{ ok: true }>('review-report', { method: 'POST', body: JSON.stringify({ id, status }) });
export const blockReviewer = (user_id: string, blocked: boolean) => call<{ ok: true }>('reviewer-block', { method: 'POST', body: JSON.stringify({ user_id, blocked }) });
export async function downloadReviewEvidence(id: string, fileName: string): Promise<void> {
  const session = getSession();
  const res = await fetch(`${ENDPOINT}?action=review-evidence&id=${encodeURIComponent(id)}`, { headers: session ? { Authorization: `Bearer ${session.token}` } : {} });
  if (!res.ok) throw new AdminApiError('No se pudo descargar la constancia.', res.status);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

export const deleteReviewRecord = (pathname: string) => call<{ ok: true }>('review-delete', { method: 'POST', body: JSON.stringify({ pathname }) });

/* ------------------------------------------------------ Mi ruta (perfiles) */

export interface ProfileListItem {
  id: string; created_at: string; updated_at: string; source: ProfileSource; engine: ProfileEngine; objective: string; status: ProfileStatus; notes: string; contact_ok: boolean;
  file: ProfileAnalysis['file']; name: string; email: string | null; phone: string | null; country: string | null; current_role: string | null; seniority: Seniority;
  years_experience: number | null; highest_degree: EducationLevel | null; target_areas: string[];
  target_role: string | null; readiness: number | null; expected_salary: number | null; expected_salary_currency: 'PEN' | 'USD' | null;
}

export const fetchProfiles = (limit = 500) => call<{ profiles: ProfileListItem[]; total: number }>(`profiles&limit=${limit}`);

export const fetchProfileDetail = (id: string) => call<{ profile: ProfileAnalysis }>(`profile&id=${encodeURIComponent(id)}`);

export const updateProfileRecord = (id: string, patch: { status?: ProfileStatus; notes?: string }) =>
  call<{ profile: ProfileAnalysis }>('profile', { method: 'POST', body: JSON.stringify({ id, ...patch }) });

export const deleteProfileRecord = (id: string) => call<{ ok: true }>('profile-delete', { method: 'POST', body: JSON.stringify({ id }) });

/** Descarga el CV original (requiere sesión; no se expone por URL pública). */
export async function downloadProfileFile(id: string, fileName: string): Promise<void> {
  const session = getSession();
  const res = await fetch(`${ENDPOINT}?action=profile-file&id=${encodeURIComponent(id)}`, { headers: session ? { Authorization: `Bearer ${session.token}` } : {} });
  if (!res.ok) throw new AdminApiError(res.status === 401 ? 'Sesión inválida o vencida. Vuelve a ingresar.' : 'No se pudo descargar el CV.', res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/* ------------------------------------------------- Base de datos (Supabase) */

export interface DbStatus {
  configured: boolean;
  connected?: boolean;
  error?: string;
  migrations?: { version: string; applied_at: string }[];
  counts?: Record<'courses' | 'institutions' | 'categories' | 'catalog_versions' | 'catalog_changes' | 'leads' | 'reviews' | 'profiles', number>;
  last_sync?: { id: number; started_at: string; finished_at: string | null; trigger: string; stats: Record<string, unknown> | null; error: string | null } | null;
}

export const fetchDbStatus = () => call<DbStatus>('db-status');

export const runDbImport = () => call<{ stats: { versions: number; leads: number; reviews: number; profiles: number; ms: number; skipped: Record<string, number> } }>('db-import', { method: 'POST' });

/* ---------------------------------------------------- Actualización de programas */

export type RefreshFrequency = 'diario' | 'semanal' | 'desactivado';
export interface RefreshSettings { frequency: RefreshFrequency; batch_size: number }
export interface FieldChange { field: string; label: string; current: unknown; proposed: unknown }
export interface ProgramUpdate {
  id: number; course_id: string; course_name: string; detected_at: string; status: 'pendiente' | 'aplicada' | 'descartada'; changes: FieldChange[];
  source_url: string | null; method: 'ia' | 'huella'; model: string | null; input_tokens: number; output_tokens: number;
  decided_at: string | null; version: string | null; note: string | null;
}
export type CheckStatus = 'sin_cambios' | 'cambios' | 'error' | 'sin_contenido';
export interface ProgramCheck { course_id: string; last_checked_at: string; last_status: CheckStatus; http_status: number | null; last_error: string | null; last_changed_at: string | null }
export interface RefreshRun { id: number; trigger: string; started_at: string; finished_at: string | null; checked: number; unchanged: number; changed: number; errors: number; ai_calls: number; input_tokens: number; output_tokens: number }
export interface RefreshOverview {
  settings: RefreshSettings;
  ai: { configured: boolean; model: string };
  usage_30d: { input_tokens: number; output_tokens: number; ai_calls: number; runs: number; estimated_usd: number };
  pending: ProgramUpdate[];
  recent: ProgramUpdate[];
  runs: RefreshRun[];
  checks: ProgramCheck[];
}
export interface RefreshSummary { checked: number; unchanged: number; changed: number; errors: number; ai_calls: number; input_tokens: number; output_tokens: number; remaining: number }
export interface CheckResult { course_id: string; status: CheckStatus; changes: FieldChange[]; ai_used: boolean; usage: { input_tokens: number; output_tokens: number }; http_status: number | null; error?: string }

export const fetchRefresh = () => call<RefreshOverview>('refresh');
export const saveRefreshSettings = (settings: Partial<RefreshSettings>) => call<{ settings: RefreshSettings }>('refresh-settings', { method: 'POST', body: JSON.stringify(settings) });
export const runRefreshNow = () => call<{ summary: RefreshSummary }>('refresh-run', { method: 'POST' });
export const checkProgram = (course_id: string) => call<{ result: CheckResult }>('refresh-check', { method: 'POST', body: JSON.stringify({ course_id }) });
export const applyProgramUpdate = (id: number, fields: string[]) => call<{ version: VersionInfo }>('refresh-apply', { method: 'POST', body: JSON.stringify({ id, fields }) });
export interface SyllabusOverview { published: number; thin: number; pending: number; checks: Record<string, number> }
export interface SyllabusRunSummary { checked: number; proposed: number; no_improvement: number; not_found: number; errors: number; remaining: number; input_tokens: number; output_tokens: number; estimated_usd: number }
export const fetchSyllabus = () => call<SyllabusOverview>('syllabus');
export const runSyllabus = () => call<{ summary: SyllabusRunSummary }>('syllabus-run', { method: 'POST', body: JSON.stringify({}) });
export const applyAllProgramUpdates = (ids?: number[]) =>
  call<{ version: VersionInfo | null; applied: number; skipped: { id: number; course_name: string; reason: string }[] }>('refresh-apply-all', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) });
export const discardProgramUpdate = (id: number) => call<{ ok: true }>('refresh-discard', { method: 'POST', body: JSON.stringify({ id }) });

/* ---------------------------------------------------- Alta de programas desde links */

export interface DraftData {
  name: string; program_type: string; published_type: string | null; category: string; short_description: string; description: string; target_audience: string | null;
  level: string | null; modality: string | null; language: string; price: number | null; discount_price: number | null; currency: 'PEN' | 'USD';
  duration_hours: number | null; duration_weeks: number | null; duration_text: string | null; start_date: string | null; start_text: string | null; schedule: string | null;
  certificate: { type: string; description: string } | null; objectives: string[]; syllabus: { title: string; hours: number | null }[]; tools: string[]; skills: string[]; requirements: string[];
  financing: { installments: number | null; installment_amount: number | null; methods: string[]; notes: string }; enrollment_open: boolean | null; institution_name: string | null; url: string;
}
export type DraftStatus = 'en_cola' | 'procesando' | 'listo' | 'error' | 'publicado' | 'descartado';
export interface ProgramDraft {
  id: number; url: string; status: DraftStatus; institution_id: string | null; data: DraftData | null; missing: string[]; error: string | null;
  model: string | null; input_tokens: number; output_tokens: number; attempts: number; course_id: string | null; created_at: string; updated_at: string; published_at: string | null;
}
export interface AdminSummary { updates: number; drafts_ready: number; drafts_queue: number; reviews: number; leads: number; profiles_week: number }

export const fetchSummary = () => call<AdminSummary>('summary');
export const fetchDrafts = () => call<{ drafts: ProgramDraft[]; recent: ProgramDraft[]; ai: { configured: boolean; model: string } }>('import');
export const addLinks = (links: string, institution_id: string | null) => call<{ added: number; skipped: { url: string; reason: string }[] }>('import-add', { method: 'POST', body: JSON.stringify({ links, institution_id }) });
export const processDrafts = (ids?: number[]) => call<{ processed: number; ready: number; errors: number; remaining: number }>('import-process', { method: 'POST', body: JSON.stringify({ ids }) });
export const updateDraft = (id: number, patch: { data?: Partial<DraftData>; institution_id?: string | null }) => call<{ draft: ProgramDraft }>('import-update', { method: 'POST', body: JSON.stringify({ id, ...patch }) });
export const retryDraft = (id: number) => call<{ ok: true }>('import-retry', { method: 'POST', body: JSON.stringify({ id }) });
export const discardDraft = (id: number) => call<{ ok: true }>('import-discard', { method: 'POST', body: JSON.stringify({ id }) });
export const publishDrafts = (ids: number[], status: 'publicado' | 'borrador') =>
  call<{ version: VersionInfo; published: number; skipped: { id: number; reason: string }[]; notes?: string[] }>('import-publish', { method: 'POST', body: JSON.stringify({ ids, status }) });

/* ---------------------------------------------------- Demanda */

export interface DemandMetrics { views: number; compares: number; favorites: number; outbound: number; lead_opens: number; leads: number; institution_views: number }
export interface DemandReport {
  days: number;
  since: string;
  totals: DemandMetrics;
  courses: (DemandMetrics & { course_id: string; name: string | null; slug: string | null; institution_id: string | null; institution_name: string | null; category_id: string | null; program_type: string | null })[];
  institutions: (DemandMetrics & { institution_id: string; name: string | null; slug: string | null; programs: number })[];
  channels: (DemandMetrics & { key: string })[];
  sources: (DemandMetrics & { channel: string; source: string; campaign: string })[];
  countries: (DemandMetrics & { key: string })[];
  cities: (DemandMetrics & { key: string; country: string })[];
  devices: (DemandMetrics & { key: string })[];
  daily: (DemandMetrics & { day: string })[];
  options: { channels: string[]; countries: string[] };
  /** Páginas vistas (todo el sitio, anónimo). No se filtran por canal/país/área. */
  pages?: {
    totals: { page_views: number; blog_views: number };
    kinds: { key: string; views: number }[];
    daily: { day: string; views: number; blog: number }[];
    blog: { path: string; title: string | null; slug: string | null; views: number }[];
    blog_channels: Record<string, number>;
  };
}
export const fetchDemand = (f: { days: number; channel?: string; country?: string; category?: string }) => {
  const q = new URLSearchParams({ days: String(f.days) });
  for (const k of ['channel', 'country', 'category'] as const) if (f[k]) q.set(k, f[k]!);
  return call<DemandReport>(`demand&${q.toString()}`);
};

/* ---------------------------------------------------- Descubrimiento autónomo */
export interface DiscoverySettings { frequency: 'diario' | 'semanal' | 'desactivado'; max_per_source: number; auto_publish: boolean; search_institutions: boolean; auto_approve: boolean }
export interface DiscoverySource {
  id: number; url: string; path_prefix: string | null; institution_id: string | null; institution: { name?: string; website?: string; type?: string; country?: string } | null;
  institution_name: string | null; origin: 'auto' | 'manual' | 'sugerida' | 'semilla'; status: 'activa' | 'pausada' | 'sugerida' | 'descartada'; reason: string | null;
  last_run_at: string | null; last_found: number; last_added: number; last_error: string | null; created_at: string;
}
export interface InstitutionSearch { at?: string; suggested: number; approved: number; searches: number; cost_usd: number; error: string | null }
export interface DiscoveryOverview {
  settings: DiscoverySettings; ai: { configured: boolean; model: string }; sources: DiscoverySource[];
  drafts: Record<string, number>; last_search: InstitutionSearch | null;
}
export interface DiscoveryRun {
  discovered: { sources: number; found: number; added: number; errors: number; new_sources: number; timed_out: boolean };
  imported: { processed: number; ready: number; errors: number; remaining: number };
  published: { published: number; waiting: number; error: string | null };
}
export const fetchDiscovery = () => call<DiscoveryOverview>('discovery');
export const saveDiscoverySettings = (s: Partial<DiscoverySettings>) => call<{ settings: DiscoverySettings }>('discovery-settings', { method: 'POST', body: JSON.stringify(s) });
export const runDiscoveryNow = (ids?: number[]) => call<DiscoveryRun>('discovery-run', { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) });
export const searchInstitutionsNow = () => call<{ result: InstitutionSearch }>('discovery-search', { method: 'POST', body: '{}' });
export const addDiscoverySource = (url: string, institution_id: string | null, name?: string) =>
  call<{ source: DiscoverySource }>('discovery-source-add', { method: 'POST', body: JSON.stringify({ url, institution_id, name }) });
export const setDiscoverySourceStatus = (id: number, status: 'activa' | 'pausada' | 'descartada') => call<{ ok: true }>('discovery-source-status', { method: 'POST', body: JSON.stringify({ id, status }) });

/* ---------------------------------------------------- Blog */
export interface BlogSettings { enabled: boolean; every_days: number }
export interface BlogRunResult { status: 'publicado' | 'no_toca' | 'sin_temas' | 'error' | 'desactivado'; slug?: string; title?: string; error?: string; cost_usd?: number; at?: string }
export type BlogPillar = 'carreras' | 'comparativas' | 'tendencias' | 'decisiones';
export interface BlogBrief { id: string; text: string; mode: 'prompt' | 'intro'; pillar: BlogPillar | null; created_at: string; attempts?: number }
export interface BlogAdmin {
  settings: BlogSettings; ai: { configured: boolean; model: string };
  posts: { id: number; slug: string; title: string; pillar: string; status: 'publicado' | 'oculto'; published_at: string; cost_usd: number }[];
  last_run: BlogRunResult | null; next_topic: { pillar: string; brief: string } | null; topics_left: number; next_at: string | null; queue: BlogBrief[];
}
export const fetchBlogAdmin = () => call<BlogAdmin>('blog');
export const saveBlogSettings = (s: Partial<BlogSettings>) => call<{ settings: BlogSettings }>('blog-settings', { method: 'POST', body: JSON.stringify(s) });
export const generateBlogPost = (brief?: { text: string; mode: 'prompt' | 'intro'; pillar: BlogPillar | null }) =>
  call<{ result: BlogRunResult }>('blog-generate', { method: 'POST', body: JSON.stringify(brief ?? {}) });
export const queueBlogBrief = (brief: { text: string; mode: 'prompt' | 'intro'; pillar: BlogPillar | null }) => call<{ queue: BlogBrief[] }>('blog-queue-add', { method: 'POST', body: JSON.stringify(brief) });
export const removeBlogBrief = (id: string) => call<{ queue: BlogBrief[] }>('blog-queue-remove', { method: 'POST', body: JSON.stringify({ id }) });
export const setBlogPostStatus = (id: number, status: 'publicado' | 'oculto') => call<{ ok: true }>('blog-status', { method: 'POST', body: JSON.stringify({ id, status }) });

/* ---------------------------------------------------- Recorridos por visita */
export interface VisitRow {
  id: string; visitor: string; visitor_id: string; visitor_sessions: number; started_at: string; last_at: string;
  channel: string; source: string; campaign: string; landing: string; country: string; city: string; device: string;
  pages: number; actions: number; lead: { id: string; name: string | null; email: string | null } | null;
}
export interface VisitsReport { days: number; summary: { visits: number; visitors: number; with_lead: number; avg_pages: number; avg_seconds: number }; visits: VisitRow[] }
export interface VisitStep { at: string; type: string; path: string; label: string; course: string | null; institution: string | null }
export const fetchVisits = (f: { days: number; leads?: boolean; channel?: string }) =>
  call<VisitsReport>(`visits&days=${f.days}${f.leads ? '&leads=1' : ''}${f.channel ? `&channel=${encodeURIComponent(f.channel)}` : ''}`);
export const fetchVisit = (id: string) => call<{ events: VisitStep[] }>(`visit&id=${encodeURIComponent(id)}`);

/* ---------------------------------------------------- Edición de artículos del blog */
export interface BlogSectionEdit { h2: string; p: string[]; ul: string[] }
export interface BlogPostEdit {
  id: number; slug: string; status: 'publicado' | 'oculto'; pillar: BlogPillar; pillar_label: string; topic_key: string;
  title: string; h1: string; description: string; intro: string;
  sections: BlogSectionEdit[]; faq: { q: string; a: string }[]; links: { path: string; label: string }[];
  tags: string[]; course_ids: string[]; published_at: string; updated_at: string;
}
export const fetchBlogPostForEdit = (id: number) => call<{ post: BlogPostEdit }>(`blog-post&id=${id}`);
export const updateBlogPost = (post: Omit<BlogPostEdit, 'slug' | 'pillar_label' | 'topic_key' | 'published_at' | 'updated_at'>) =>
  call<{ post: BlogPostEdit }>('blog-update', { method: 'POST', body: JSON.stringify(post) });
