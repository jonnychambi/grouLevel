/**
 * API del módulo de administración (una sola función para no multiplicar endpoints).
 * Los datos viven en Supabase (PostgreSQL); los CV en Vercel Blob.
 *
 *   POST /api/admin?action=login     { password }                 → { token, expires_at }
 *   GET  /api/admin?action=catalog                                  → { catalog, version }
 *   PUT  /api/admin?action=catalog   { catalog, baseVersion, note } → { version }   (409 si otra persona guardó antes)
 *   GET  /api/admin?action=versions                                 → { versions }
 *   POST /api/admin?action=restore   { pathname }                   → { version }
 *   GET  /api/admin?action=leads     [&limit=500]                    → { leads, total }
 *   POST /api/admin?action=lead      { pathname, status?, notes? }   → { lead }        (pathname = id del lead)
 *   POST /api/admin?action=lead-delete { pathname }                  → { ok }
 *   GET  /api/admin?action=reviews                                  → { reviews }
 *   POST /api/admin?action=review    { pathname, status?, reply?, rejection_reason?, evidence_status?, criteria? } → { review }   (pathname = id)
 *   GET  /api/admin?action=review-evidence&id=rev_…                 → constancia original (descarga; nunca pública)
 *   GET  /api/admin?action=review-incentives | review-reports        → incentivos / reportes de reseñas
 *   POST /api/admin?action=review-incentive { id, status, note? }    → crédito aprobado | rechazado
 *   GET  /api/admin?action=review-redemptions                        → canjes de créditos (descuentos por programa)
 *   POST /api/admin?action=review-redemption { id, status, note? }   → aplicado | anulado
 *   POST /api/admin?action=review-report { id, status }              → resuelto | descartado
 *   POST /api/admin?action=reviewer-block { user_id, blocked }       → bloquea a una persona (antifraude)
 *   POST /api/admin?action=review-delete { pathname }               → { ok }
 *   GET  /api/admin?action=profiles  [&limit=300]                    → { profiles, total }   (diagnósticos "Mi ruta")
 *   GET  /api/admin?action=profile&id=prf_…                         → { profile }   (completo)
 *   GET  /api/admin?action=profile-file&id=prf_…                    → CV original (descarga)
 *   POST /api/admin?action=profile   { id, status?, notes? }        → { profile }
 *   POST /api/admin?action=profile-delete { id }                    → { ok }   (borra también el CV)
 *   GET  /api/admin?action=db-status                                → estado de la base (migraciones, conteos, última importación)
 *   POST /api/admin?action=db-import                                → importa datos antiguos de Blob (no destructivo)
 *   GET  /api/admin?action=refresh                                  → actualización de programas: configuración, propuestas, ejecuciones, consumo
 *   POST /api/admin?action=refresh-settings { frequency, batch_size } → { settings }
 *   POST /api/admin?action=refresh-run                              → revisa un lote ahora → { summary }
 *   POST /api/admin?action=refresh-check { course_id }              → revisa un programa leyendo su link → { result }
 *   GET  /api/admin?action=syllabus                                 → temarios escuetos y resultados de "Completar temarios"
 *   POST /api/admin?action=syllabus-run { ids? }                     → completa temarios de un lote (propuestas en Actualizaciones)
 *   POST /api/admin?action=refresh-apply-all { ids? }                → aplica en bloque las pendientes (una sola versión) → { version, applied, skipped }
 *   POST /api/admin?action=refresh-apply { id, fields? }            → aplica la propuesta (todos o algunos campos) → { version, update }
 *   POST /api/admin?action=refresh-discard { id }                   → { ok }
 *   GET  /api/admin?action=demand&days=30[&channel=&country=&category=] → panel de demanda (vistas, leads, origen)
 *   GET  /api/admin?action=visits&days=7[&leads=1&channel=]       → recorridos por visita (solo con consentimiento)
 *   GET  /api/admin?action=visit&id=…                               → pasos de una visita
 *   GET  /api/admin?action=summary                                  → pendientes por sección (insignias del panel)
 *   GET  /api/admin?action=import                                   → borradores de programas creados desde links
 *   POST /api/admin?action=import-add { links, institution_id? }    → { added, skipped }
 *   POST /api/admin?action=import-process { ids? }                  → lee links en cola con IA → { processed, ready, errors, remaining }
 *   POST /api/admin?action=import-update { id, data?, institution_id? } → { draft }
 *   POST /api/admin?action=import-retry | import-discard { id }      → { ok }
 *   POST /api/admin?action=import-publish { ids, status? }          → publica los borradores como programas → { version, published, skipped }
 *   GET  /api/admin?action=blog                                     → blog: configuración, artículos, próximo tema
 *   POST /api/admin?action=blog-settings { enabled?, every_days? }  → { settings }
 *   POST /api/admin?action=blog-generate { text?, mode?, pillar? }  → escribe y publica ahora (con encargo editorial opcional)
 *   POST /api/admin?action=blog-queue-add { text, mode, pillar? }   → encargo para la próxima publicación automática
 *   POST /api/admin?action=blog-queue-remove { id }                 → quita un encargo de la cola
 *   POST /api/admin?action=blog-status { id, status }               → publicado | oculto
 *   GET  /api/admin?action=blog-post&id=…                           → artículo completo para editar
 *   POST /api/admin?action=blog-update { id, title, h1, description, intro, pillar, status, sections, faq, tags, links, course_ids } → { post }
 *   GET  /api/admin?action=discovery                                → descubrimiento: configuración, fuentes, instituciones sugeridas
 *   POST /api/admin?action=discovery-settings { frequency?, max_per_source?, auto_publish?, search_institutions?, auto_approve? }
 *   POST /api/admin?action=discovery-run { ids? }                    → busca programas nuevos en las fuentes, los lee y publica los completos
 *   POST /api/admin?action=discovery-search                         → busca instituciones nuevas en la web (Claude + búsqueda web)
 *   POST /api/admin?action=discovery-source-add { url, institution_id?, name? } → { source }
 *   POST /api/admin?action=discovery-source-status { id, status }   → activa (aprobar) | pausada | descartada
 *
 * Todas las acciones salvo login requieren Authorization: Bearer <token>.
 */
import { checkPassword, isConfigured, issueToken, verifyRequest } from './_lib/auth.js';
import { audit, auditTarget, listAudit } from './_lib/audit.js';
import { rateLimited } from './_lib/guard.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { json, readJson } from './_lib/http.js';
import { validateCatalog } from './_lib/validate.js';
import { deleteLead, listLeads, updateLead } from './_lib/leads.js';
import { deleteReview, IncentiveError, listAllReviews, listIncentives, listRedemptions, listReports, moderateReview, resolveReport, reviewEvidence, setReviewerBlocked, updateIncentive, updateRedemption } from './_lib/reviews.js';
import { deleteProfile, listProfiles, profileFile, readProfile, updateProfile } from './_lib/profiles.js';
import { diagnoseDb, getSql, isDbConfigured, resetSql } from './_lib/db.js';
import { dbStatus, importFromBlob } from './_lib/dbSync.js';
import { getCurrentCatalog, listVersions, publishCatalog, readVersion, VersionConflictError } from './_lib/catalogRepo.js';
import { legacyBlobSources } from './_lib/legacyBlob.js';
import { demandReport } from './_lib/demand.js';
import { listVisits, pagesReport, visitDetail } from './_lib/visits.js';
import { adminSummary, enqueueLinks, listDrafts, processQueue, publishDrafts, PublishError, setDraftStatus, updateDraft } from './_lib/programImport.js';
import { runSyllabusBatch, syllabusOverview } from './_lib/syllabusEnrich.js';
import { blogAdminOverview, getPostForEdit, updatePost, enqueueBrief, generatePost, makeBrief, removeBrief, saveBlogSettings, setPostStatus, type BlogSettings } from './_lib/blog.js';
import { addSource, autoPublish, discoveryOverview, runDiscovery, saveDiscoverySettings, searchInstitutions, setSourceStatus, type DiscoverySettings } from './_lib/programDiscovery.js';
import { applyAllUpdates, applyUpdate, checkOne, discardUpdate, refreshOverview, runRefresh, saveSettings, UpdateNotPendingError, type RefreshSettings } from './_lib/programRefresh.js';

const action = (request: Request) => new URL(request.url).searchParams.get('action') ?? '';

function guard(request: Request): Response | null {
  if (!isConfigured()) return json(503, { error: 'not_configured', message: 'Falta configurar ADMIN_PASSWORD en Vercel.' });
  if (!isDbConfigured()) return json(503, { error: 'db_not_configured', message: 'Falta conectar la base de datos (POSTGRES_URL de Supabase en Vercel).' });
  if (!verifyRequest(request)) return json(401, { error: 'unauthorized', message: 'Sesión inválida o vencida. Vuelve a ingresar.' });
  return null;
}

async function handlePost(request: Request): Promise<Response> {
  const act = action(request);
  if (act === 'login') {
    if (!isConfigured()) return json(503, { error: 'not_configured', message: 'Falta configurar ADMIN_PASSWORD en Vercel.' });
    if (rateLimited(request, 'admin-login', 8, 15 * 60_000)) {
      await audit(request, 'login', null, false, 'demasiados intentos');
      return json(429, { error: 'rate_limited', message: 'Demasiados intentos. Espera 15 minutos.' });
    }
    const body = await readJson<{ password?: string }>(request);
    if (!checkPassword(body?.password)) {
      await new Promise((r) => setTimeout(r, 600)); // frena ataques de fuerza bruta
      await audit(request, 'login', null, false, 'contraseña incorrecta');
      return json(401, { error: 'invalid_password', message: 'Contraseña incorrecta.' });
    }
    await audit(request, 'login', null, true);
    return json(200, issueToken());
  }
  const denied = guard(request);
  if (denied) return denied;

  if (act === 'restore') {
    const body = await readJson<{ pathname?: string }>(request);
    if (!body?.pathname) return json(400, { error: 'bad_request', message: 'Falta la versión a restaurar.' });
    const data = await readVersion(body.pathname);
    if (!data) return json(404, { error: 'not_found', message: 'La versión no existe o ya no tiene contenido guardado.' });
    const restored = { ...data, meta: { ...(data.meta ?? {}), restored_from: body.pathname, saved_at: new Date().toISOString() } };
    return json(200, { version: await publishCatalog(restored, 'restaurado', null, { force: true }) });
  }
  if (act === 'review-incentive') {
    const body = await readJson<{ id?: number; status?: string; note?: string }>(request);
    try {
      const row = await updateIncentive(Number(body?.id), String(body?.status ?? ''), body?.note?.trim() || null);
      return row ? json(200, { incentive: row }) : json(404, { error: 'not_found' });
    } catch (err) {
      if (err instanceof IncentiveError) return json(409, { error: 'conflict', message: err.message });
      throw err;
    }
  }
  if (act === 'review-redemption') {
    const body = await readJson<{ id?: number; status?: string; note?: string }>(request);
    try {
      const row = await updateRedemption(Number(body?.id), String(body?.status ?? ''), body?.note?.trim() || null);
      return row ? json(200, { redemption: row }) : json(404, { error: 'not_found' });
    } catch (err) {
      if (err instanceof IncentiveError) return json(409, { error: 'conflict', message: err.message });
      throw err;
    }
  }
  if (act === 'review-report') {
    const body = await readJson<{ id?: number; status?: string }>(request);
    return (await resolveReport(Number(body?.id), body?.status === 'descartado' ? 'descartado' : 'resuelto')) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
  }
  if (act === 'reviewer-block') {
    const body = await readJson<{ user_id?: string; blocked?: boolean }>(request);
    return (await setReviewerBlocked(String(body?.user_id ?? ''), !!body?.blocked)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
  }
  if (act === 'review' || act === 'review-delete') {
    const body = await readJson<{ pathname?: string; status?: string; reply?: string; rejection_reason?: string }>(request);
    if (!body?.pathname) return json(400, { error: 'bad_request', message: 'Falta la reseña.' });
    if (act === 'review-delete') return (await deleteReview(body.pathname)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
    const review = await moderateReview(body.pathname, body);
    return review ? json(200, { review }) : json(404, { error: 'not_found', message: 'La reseña no existe.' });
  }
  if (act === 'profile' || act === 'profile-delete') {
    const body = await readJson<{ id?: string; status?: string; notes?: string }>(request);
    if (!body?.id) return json(400, { error: 'bad_request', message: 'Falta el diagnóstico.' });
    if (act === 'profile-delete') return (await deleteProfile(body.id)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
    const profile = await updateProfile(body.id, body);
    return profile ? json(200, { profile }) : json(404, { error: 'not_found', message: 'El diagnóstico no existe.' });
  }
  if (act === 'lead' || act === 'lead-delete') {
    const body = await readJson<{ pathname?: string; status?: string; notes?: string }>(request);
    if (!body?.pathname) return json(400, { error: 'bad_request', message: 'Falta el lead.' });
    if (act === 'lead-delete') return (await deleteLead(body.pathname)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
    const lead = await updateLead(body.pathname, body);
    return lead ? json(200, { lead }) : json(404, { error: 'not_found', message: 'El lead no existe.' });
  }
  if (act === 'import-add') {
    const body = await readJson<{ links?: string[] | string; institution_id?: string | null }>(request);
    const links = Array.isArray(body?.links) ? body.links.map(String) : String(body?.links ?? '').split(/[\s,;]+/);
    if (!links.some((l) => l.trim())) return json(400, { error: 'bad_request', message: 'Pega al menos un link.' });
    try {
      return json(200, await enqueueLinks(links, body?.institution_id || null));
    } catch (err) {
      return json(400, { error: 'bad_request', message: err instanceof Error ? err.message : 'Datos inválidos.' });
    }
  }
  if (act === 'import-process') {
    const body = await readJson<{ ids?: number[] }>(request);
    return json(200, await processQueue({ timeBudgetMs: 75_000, ids: Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isInteger) : undefined }));
  }
  if (act === 'import-update' || act === 'import-retry' || act === 'import-discard') {
    const body = await readJson<{ id?: number; data?: Record<string, unknown>; institution_id?: string | null }>(request);
    const id = Number(body?.id);
    if (!Number.isInteger(id)) return json(400, { error: 'bad_request', message: 'Falta el borrador.' });
    if (act !== 'import-update') return (await setDraftStatus(id, act === 'import-retry' ? 'retry' : 'discard')) ? json(200, { ok: true }) : json(409, { error: 'conflict', message: 'El borrador no admite esa acción en su estado actual.' });
    const allowed = ['name', 'program_type', 'published_type', 'category', 'short_description', 'description', 'target_audience', 'level', 'modality', 'language', 'price', 'discount_price', 'currency',
      'duration_hours', 'duration_weeks', 'duration_text', 'start_date', 'start_text', 'schedule', 'certificate', 'objectives', 'syllabus', 'tools', 'skills', 'requirements', 'financing', 'enrollment_open'];
    const data = body?.data ? Object.fromEntries(Object.entries(body.data).filter(([k]) => allowed.includes(k))) : undefined;
    const draft = await updateDraft(id, { data, institution_id: body?.institution_id });
    return draft ? json(200, { draft }) : json(404, { error: 'not_found', message: 'El borrador no existe o ya fue publicado.' });
  }
  if (act === 'import-publish') {
    const body = await readJson<{ ids?: number[]; status?: string }>(request);
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isInteger) : [];
    if (!ids.length) return json(400, { error: 'bad_request', message: 'Elige al menos un borrador.' });
    try {
      return json(200, await publishDrafts(ids, body?.status === 'borrador' ? 'borrador' : 'publicado'));
    } catch (err) {
      if (err instanceof PublishError) return json(422, { error: 'invalid', message: err.message, errors: err.details });
      throw err;
    }
  }
  if (act === 'blog-settings') {
    const body = await readJson<Partial<BlogSettings>>(request);
    return json(200, { settings: await saveBlogSettings(body ?? {}) });
  }
  if (act === 'blog-generate') {
    const body = await readJson<{ text?: string; mode?: string; pillar?: string }>(request);
    if (!body?.text?.trim()) return json(200, { result: await generatePost({ force: true }) });
    const brief = makeBrief(body);
    if ('error' in brief) return json(400, { error: 'bad_request', message: brief.error });
    return json(200, { result: await generatePost({ force: true, brief }) });
  }
  if (act === 'blog-queue-add') {
    const brief = makeBrief((await readJson<Record<string, unknown>>(request)) ?? {});
    if ('error' in brief) return json(400, { error: 'bad_request', message: brief.error });
    return json(200, { queue: await enqueueBrief(brief) });
  }
  if (act === 'blog-queue-remove') {
    const body = await readJson<{ id?: string }>(request);
    return json(200, { queue: await removeBrief(String(body?.id ?? '')) });
  }
  if (act === 'blog-update') {
    const body = await readJson<Record<string, unknown>>(request);
    const id = Number(body?.id);
    if (!Number.isInteger(id)) return json(400, { error: 'bad_request', message: 'Falta el artículo.' });
    const r = await updatePost(id, body ?? {});
    return r.ok ? json(200, { post: r.post }) : json(422, { error: 'invalid', message: r.error });
  }
  if (act === 'blog-status') {
    const body = await readJson<{ id?: number; status?: string }>(request);
    const status = body?.status === 'publicado' || body?.status === 'oculto' ? body.status : null;
    if (!Number.isInteger(Number(body?.id)) || !status) return json(400, { error: 'bad_request', message: 'Datos incompletos.' });
    return (await setPostStatus(Number(body!.id), status)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
  }
  if (act === 'discovery-settings') {
    const body = await readJson<Partial<DiscoverySettings>>(request);
    return json(200, { settings: await saveDiscoverySettings(body ?? {}) });
  }
  if (act === 'discovery-run') {
    const body = await readJson<{ ids?: number[] }>(request);
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isInteger) : undefined;
    const discovered = await runDiscovery({ timeBudgetMs: 70_000, ids, force: true });
    const imported = await processQueue({ timeBudgetMs: 170_000, concurrency: 6 });
    const published = await autoPublish();
    return json(200, { discovered, imported, published });
  }
  if (act === 'discovery-search') return json(200, { result: await searchInstitutions() });
  if (act === 'discovery-source-add') {
    const body = await readJson<{ url?: string; institution_id?: string | null; name?: string }>(request);
    if (!body?.url) return json(400, { error: 'bad_request', message: 'Falta el link.' });
    try {
      return json(200, { source: await addSource({ url: body.url, institution_id: body.institution_id ?? null, name: body.name }) });
    } catch (err) {
      return json(400, { error: 'bad_request', message: err instanceof Error ? err.message : 'Link inválido.' });
    }
  }
  if (act === 'discovery-source-status') {
    const body = await readJson<{ id?: number; status?: string }>(request);
    const status = body?.status === 'activa' || body?.status === 'pausada' || body?.status === 'descartada' ? body.status : null;
    if (!Number.isInteger(Number(body?.id)) || !status) return json(400, { error: 'bad_request', message: 'Datos incompletos.' });
    return (await setSourceStatus(Number(body!.id), status)) ? json(200, { ok: true }) : json(404, { error: 'not_found' });
  }
  if (act === 'refresh-settings') {
    const body = await readJson<Partial<RefreshSettings>>(request);
    return json(200, { settings: await saveSettings(body ?? {}) });
  }
  if (act === 'refresh-run') return json(200, { summary: await runRefresh('admin', { timeBudgetMs: 240_000 }) });
  if (act === 'refresh-check') {
    const body = await readJson<{ course_id?: string }>(request);
    if (!body?.course_id) return json(400, { error: 'bad_request', message: 'Falta el programa.' });
    const result = await checkOne(body.course_id);
    return result ? json(200, { result }) : json(404, { error: 'not_found', message: 'El programa no existe en el catálogo publicado.' });
  }
  if (act === 'syllabus-run') {
    const body = await readJson<{ ids?: string[] }>(request);
    try {
      return json(200, { summary: await runSyllabusBatch({ timeBudgetMs: 240_000, ids: Array.isArray(body?.ids) ? body.ids.map(String) : undefined }) });
    } catch (err) {
      if (err instanceof Error && err.message.includes('ANTHROPIC_API_KEY')) return json(409, { error: 'ai_not_configured', message: err.message });
      throw err;
    }
  }
  if (act === 'refresh-apply-all') {
    const body = await readJson<{ ids?: number[] }>(request);
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isInteger) : null;
    try {
      return json(200, await applyAllUpdates(ids));
    } catch (err) {
      if (err instanceof UpdateNotPendingError) return json(409, { error: 'conflict', message: err.message });
      throw err;
    }
  }
  if (act === 'refresh-apply' || act === 'refresh-discard') {
    const body = await readJson<{ id?: number; fields?: string[] }>(request);
    const id = Number(body?.id);
    if (!Number.isInteger(id)) return json(400, { error: 'bad_request', message: 'Falta la propuesta.' });
    if (act === 'refresh-discard') return (await discardUpdate(id)) ? json(200, { ok: true }) : json(404, { error: 'not_found', message: 'La propuesta no está pendiente.' });
    try {
      const out = await applyUpdate(id, Array.isArray(body?.fields) ? body.fields.map(String) : null);
      return out ? json(200, out) : json(404, { error: 'not_found', message: 'La propuesta no existe.' });
    } catch (err) {
      if (err instanceof UpdateNotPendingError) return json(409, { error: 'conflict', message: err.message });
      throw err;
    }
  }
  if (act === 'db-import') {
    try {
      return json(200, { stats: await importFromBlob(getSql(), legacyBlobSources, 'admin') });
    } catch (err) {
      return json(500, { error: 'db_import_failed', message: `No se pudo importar: ${err instanceof Error ? err.message : 'error desconocido'}` });
    }
  }
  return json(404, { error: 'unknown_action' });
}

async function handleGet(request: Request): Promise<Response> {
  const act = action(request);
  if (act === 'db-status') {
    const denied = verifyRequest(request) ? null : json(401, { error: 'unauthorized', message: 'Sesión inválida o vencida. Vuelve a ingresar.' });
    if (denied) return denied;
    if (!isDbConfigured()) return json(200, { configured: false });
    try {
      return json(200, { configured: true, connected: true, ...(await dbStatus(getSql())) });
    } catch (err) {
      return json(200, { configured: true, connected: false, error: err instanceof Error ? err.message : String(err) });
    }
  }
  const denied = guard(request);
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (act === 'catalog') {
    const current = await getCurrentCatalog();
    return json(200, { catalog: current?.data ?? null, version: current?.version ?? null });
  }
  if (act === 'versions') return json(200, { versions: await listVersions() });
  if (act === 'refresh') return json(200, await refreshOverview());
  if (act === 'syllabus') return json(200, await syllabusOverview());
  if (act === 'import') return json(200, await listDrafts());
  if (act === 'discovery') return json(200, await discoveryOverview());
  if (act === 'blog') return json(200, await blogAdminOverview());
  if (act === 'blog-post') {
    const post = await getPostForEdit(Number(params.get('id')));
    return post ? json(200, { post }) : json(404, { error: 'not_found', message: 'El artículo no existe.' });
  }
  if (act === 'summary') return json(200, await adminSummary());
  if (act === 'demand') {
    const report = await demandReport({ days: Number(params.get('days')) || 30, channel: params.get('channel'), country: params.get('country'), category: params.get('category') });
    return json(200, { ...report, pages: await pagesReport(report.days) });
  }
  if (act === 'visits') return json(200, await listVisits({ days: Number(params.get('days')) || 7, leads_only: params.get('leads') === '1', channel: params.get('channel') || null }));
  if (act === 'visit') return json(200, { events: await visitDetail(String(params.get('id') ?? '').slice(0, 40)) });
  if (act === 'reviews') return json(200, { reviews: await listAllReviews() });
  if (act === 'review-incentives') return json(200, { incentives: await listIncentives() });
  if (act === 'review-reports') return json(200, { reports: await listReports() });
  if (act === 'review-redemptions') return json(200, { redemptions: await listRedemptions() });
  if (act === 'review-evidence') return (await reviewEvidence(params.get('id') ?? '')) ?? json(404, { error: 'not_found', message: 'Esta reseña no tiene constancia.' });
  if (act === 'profiles') return json(200, await listProfiles(Math.min(2000, Math.max(1, Number(params.get('limit')) || 300))));
  if (act === 'profile' || act === 'profile-file') {
    const id = params.get('id') ?? '';
    if (act === 'profile-file') return (await profileFile(id)) ?? json(404, { error: 'not_found', message: 'Este diagnóstico no tiene CV.' });
    const profile = await readProfile(id);
    return profile ? json(200, { profile }) : json(404, { error: 'not_found' });
  }
  // Catálogo incluido en el build (completo): solo para el administrador; ya no se publica en el sitio.
  if (act === 'bundled-catalog') {
    const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), 'src/data', f), 'utf8'));
    return json(200, { catalog: { courses: read('courses.json'), institutions: read('institutions.json'), categories: read('categories.json') } });
  }
  if (act === 'audit') return json(200, { entries: await listAudit(Math.min(1000, Math.max(1, Number(params.get('limit')) || 300))) });
  if (act === 'leads') return json(200, await listLeads(Math.min(5000, Math.max(1, Number(params.get('limit')) || 500))));
  return json(404, { error: 'unknown_action' });
}

async function handlePut(request: Request): Promise<Response> {
  const denied = guard(request);
  if (denied) return denied;
  if (action(request) !== 'catalog') return json(404, { error: 'unknown_action' });
  const body = await readJson<{ catalog?: unknown; baseVersion?: string | null; note?: string }>(request);
  if (!body?.catalog) return json(400, { error: 'bad_request', message: 'Falta el catálogo.' });

  const result = validateCatalog(body.catalog);
  if (!result.ok) return json(422, { error: 'invalid', message: 'Hay datos inválidos.', errors: result.errors });

  const catalog = { ...result.catalog, meta: { saved_at: new Date().toISOString(), note: body.note ?? '' } };
  try {
    // Control de concurrencia optimista: no pisar cambios guardados por otra sesión.
    return json(200, { version: await publishCatalog(catalog, body.note ?? 'edicion', body.baseVersion ?? null) });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return json(409, { error: 'conflict', message: 'El catálogo cambió desde que lo abriste (otra sesión guardó). Recarga para continuar.', version: err.current });
    }
    throw err;
  }
}

/** Acciones que pueden tardar varios minutos (leen muchas páginas). */
const LONG = new Set(['refresh-run', 'syllabus-run', 'refresh-apply-all', 'db-import', 'refresh-check', 'import-process', 'discovery-run', 'discovery-search', 'blog-generate']);

/**
 * Límite por acción: si algo se queda colgado (p. ej. una conexión a la base) se responde un error claro
 * en lugar de esperar los 5 minutos del límite de la función.
 */
function withTimeout(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    const act = action(request);
    const ms = LONG.has(act) ? 285_000 : 45_000;
    const started = Date.now();
    // Auditoría de toda operación que modifica datos (el acceso se registra en el propio login).
    const mutating = request.method !== 'GET' && act !== 'login';
    const target = mutating ? auditTarget(request.clone()) : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Response>((resolve) => {
      timer = setTimeout(async () => {
        console.error(`admin: ${request.method} ${act} sin respuesta tras ${ms / 1000}s`);
        resetSql();
        // Antes de responder (después Vercel congela la instancia): ¿falla la conexión o la consulta?
        console.error(`admin: diagnóstico base → ${await diagnoseDb()}`);
        resolve(json(504, { error: 'timeout', message: 'El servidor tardó demasiado en responder. Intenta de nuevo.' }));
      }, ms);
    });
    try {
      const res = await Promise.race([handler(request), timeout]);
      const took = Date.now() - started;
      if (took > 10_000) console.log(`admin: ${request.method} ${act} ${res.status} en ${took} ms`);
      if (mutating && res.status !== 401) await audit(request, act || 'catalog', await target, res.ok, res.ok ? null : `HTTP ${res.status}`, res.status);
      return res;
    } catch (err) {
      // El detalle técnico queda en el registro del servidor; al navegador solo un mensaje genérico.
      const ref = Math.random().toString(36).slice(2, 8);
      console.error(`admin: ${request.method} ${act} falló [${ref}]`, err);
      if (mutating) await audit(request, act || 'catalog', await target, false, `error ${ref}`, 500);
      return json(500, { error: 'server_error', message: `Error del servidor (ref. ${ref}). Intenta de nuevo; si persiste, revisa el registro de Vercel.` });
    } finally {
      clearTimeout(timer);
    }
  };
}

export const GET = withTimeout(handleGet);
export const POST = withTimeout(handlePost);
export const PUT = withTimeout(handlePut);
