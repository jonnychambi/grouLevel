/**
 * Páginas para buscadores (Google): HTML con contenido real, metadatos y datos estructurados (Schema.org).
 *
 * Lo usan:
 *  · scripts/postbuild.mjs → genera los HTML estáticos (GitHub Pages y páginas sin catálogo).
 *  · api/seo.ts            → en Vercel sirve las páginas del catálogo desde la base (siempre al día,
 *                            incluidos programas nuevos), cacheadas en el CDN.
 * React reemplaza el contenido al montar; los JSON-LD llevan data-seo-jsonld para que la app los actualice.
 */

const TYPE = { curso: 'Curso', especializacion: 'Especialización', certificacion: 'Certificación', bootcamp: 'Bootcamp', diplomado: 'Diplomado', 'programa-ejecutivo': 'Programa ejecutivo', maestria: 'Maestría', mba: 'MBA', membresia: 'Membresía' };
const MODALITY = { 'en-vivo': 'Online en vivo', grabado: 'Online a tu ritmo', hibrido: 'Híbrido', presencial: 'Presencial' };
const COURSE_MODE = { 'en-vivo': 'online', grabado: 'online', hibrido: 'blended', presencial: 'onsite' };
const LEVEL = { basico: 'Básico', intermedio: 'Intermedio', avanzado: 'Avanzado' };
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

import { buildContentRoutes } from './seoContentPages.mjs';
import { INSTITUTION_GROUPS, institutionGroup } from '../src/content/institutionGroups.mjs';
import { REWARDS_FAQ, REWARDS_HERO, REWARDS_META, REWARDS_RULES, REWARDS_STEPS } from '../src/content/rewards.mjs';
import { HOME_COPY, compareListingPath, categoryMeta, programsMeta, comparablePrograms, homeMeta, institutionMeta, programCompareCopy, programDescription, programHeading, programTitle } from '../src/content/meta.mjs';
import { TYPE_PATHS, isContentPath, matchesSkill, SKILLS, skillPath, typeAreaLandings, typeAreaPath, TYPE_PLURAL } from '../src/content/seoModel.mjs';

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…`;
};
const money = (amount, currency) => (amount === 0 ? 'Gratis' : `${currency === 'USD' ? 'US$' : 'S/'} ${Number(amount).toLocaleString('en-US', Number.isInteger(Number(amount)) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const priceOf = (c) => (c.price == null ? null : c.discount_price ?? c.price);
const priceText = (c) => (priceOf(c) == null ? 'Precio a consultar' : money(priceOf(c), c.currency));
const dateText = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${Number(m[3])} de ${MONTHS[Number(m[2]) - 1]} de ${m[1]}` : null;
};
const duration = (c) => c.duration_text || (c.duration_hours ? `${c.duration_hours} horas` : null);
const facts = (c) => [TYPE[c.program_type], MODALITY[c.modality], duration(c), priceText(c)].filter(Boolean).join(' · ');

/** Páginas que dependen del catálogo (en Vercel las sirve api/seo.ts). */
export const isCatalogPath = (path) => isContentPath(path) || /^\/blog(\/[a-z0-9-]+)?$/.test(path) || path === '/' || path === '/programas' || path === '/instituciones' || /^\/(programas|programa|institucion)\/[^/]+$/.test(path) || /^\/(programa|institucion)\/[^/]+\/opiniones$/.test(path);

/**
 * Construye todas las páginas indexables.
 * @param {{courses: any[], institutions: any[], categories: any[]}} catalog
 * @param {{siteUrl: string, base?: string, ratings?: Map<string, {avg: number, count: number}>, reviews?: ReviewsData}} opts
 */
export function buildRoutes(catalog, { siteUrl, base = '', ratings = new Map(), reviews = null }) {
  const courseLd = new Map();
  const abs = (path) => `${siteUrl}${path === '/' ? '/' : path}`;
  const href = (path) => `${base}${path}`;
  const courses = catalog.courses.filter((c) => (c.status ?? 'publicado') === 'publicado');
  const instById = new Map(catalog.institutions.map((i) => [i.id, i]));
  const used = new Set(courses.map((c) => c.category));
  const categories = catalog.categories.filter((c) => used.has(c.id));
  const catById = new Map(catalog.categories.map((c) => [c.id, c]));
  const institutions = catalog.institutions.filter((i) => courses.some((c) => c.institution_id === i.id));
  const lastmodOf = (list) => list.map((c) => c.updated_at).filter(Boolean).sort().at(-1) ?? null;
  const siteLastmod = lastmodOf(courses);

  const breadcrumb = (items) => ({
    html: `<nav aria-label="Ruta"><ol>${items.map((it, i) => (i < items.length - 1 ? `<li><a href="${href(it.path)}">${esc(it.name)}</a></li>` : `<li aria-current="page">${esc(it.name)}</li>`)).join('')}</ol></nav>`,
    ld: { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: abs(it.path) })) }
  });
  const itemList = (list) => ({ '@context': 'https://schema.org', '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`/programa/${c.slug}`), name: c.name })) });
  const courseItem = (c) => {
    const inst = instById.get(c.institution_id);
    return `<li><a href="${href(`/programa/${c.slug}`)}">${esc(c.name)}</a> — ${esc(inst?.name ?? '')}. ${esc(facts(c))}</li>`;
  };
  // Groulevel es un comparador (Organization), no una institución educativa (esas son el `provider` de cada Course).
  const ABOUT = 'Comparador de maestrías, diplomados, cursos y bootcamps de distintas universidades e instituciones.';
  const organization = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Groulevel', url: abs('/'), logo: `${siteUrl}/favicon.svg`, description: ABOUT };

  const routes = [];

  routes.push({
    path: '/', kind: 'catalog', lastmod: siteLastmod,
    ...homeMeta(courses.length, institutions.length),
    jsonLd: [
      organization,
      { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Groulevel', url: abs('/'), description: ABOUT, inLanguage: 'es-PE', publisher: { '@type': 'Organization', name: 'Groulevel', url: abs('/') }, potentialAction: { '@type': 'SearchAction', target: `${abs('/programas')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' } }
    ],
    body: `<h1>${esc(HOME_COPY.h1)}</h1>
<p>${esc(HOME_COPY.subtitle)}</p>
<p><a href="${href('/programas')}">Buscar y comparar programas</a> · <a href="${href('/analizar-perfil')}">Analizar mi perfil</a> · <a href="${href('/carreras')}">Explorar carreras tecnológicas</a></p>
<p>Compara por tipo: ${Object.entries(TYPE_PATHS).filter(([t]) => courses.filter((c) => c.program_type === t).length >= 3).map(([t, seg]) => `<a href="${href(`/${seg}`)}">${esc(TYPE_PLURAL[t])}</a>`).join(' · ')}</p>
<p>${esc(HOME_COPY.note)}</p>
<p>${courses.length} programas de ${institutions.length} instituciones: precios, duración, modalidad y fechas de inicio en un solo lugar. <a href="${href('/comparar')}">Comparar programas</a> · <a href="${href('/guias')}">Guías</a></p>
<h2>Áreas</h2><ul>${categories.map((c) => `<li><a href="${href(`/programas/${c.slug}`)}">Programas de ${esc(c.name)}</a> (${courses.filter((x) => x.category === c.id).length})</li>`).join('')}</ul>
<h2>Instituciones que puedes comparar</h2><ul>${institutions.map((i) => `<li><a href="${href(`/institucion/${i.slug}`)}">Programas de ${esc(i.name)}</a></li>`).join('')}</ul>`
  });

  const bcPrograms = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Programas', path: '/programas' }]);
  routes.push({
    path: '/programas', kind: 'catalog', lastmod: siteLastmod,
    title: programsMeta(courses.length).title, description: programsMeta(courses.length).description,
    jsonLd: [bcPrograms.ld, itemList(courses.slice(0, 100))],
    body: `${bcPrograms.html}<h1>${esc(programsMeta(courses.length).h1)}</h1>
<h2>Por área</h2><ul>${categories.map((c) => `<li><a href="${href(`/programas/${c.slug}`)}">${esc(c.name)}</a></li>`).join('')}</ul>
<h2>Todos los programas</h2><ul>${courses.map(courseItem).join('')}</ul>`
  });

  const bcInst = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Instituciones', path: '/instituciones' }]);
  routes.push({
    path: '/instituciones', kind: 'catalog', lastmod: siteLastmod,
    title: 'Universidades, escuelas y bootcamps de tecnología | Groulevel',
    description: `Conoce ${institutions.length} universidades, escuelas de negocio, institutos y bootcamps con programas de tecnología, y compara su oferta.`,
    jsonLd: [bcInst.ld],
    body: `${bcInst.html}<h1>Instituciones</h1>${INSTITUTION_GROUPS.map((g) => {
      const items = institutions.filter((i) => institutionGroup(i) === g.id);
      return items.length ? `<h2>${esc(g.title)}</h2><p>${esc(g.description)}</p><ul>${items.map((i) => `<li><a href="${href(`/institucion/${i.slug}`)}">${esc(i.name)}</a> — ${courses.filter((c) => c.institution_id === i.id).length} programas</li>`).join('')}</ul>` : '';
    }).join('')}`
  });

  const byArea = new Map();
  for (const l of typeAreaLandings(courses, categories)) byArea.set(l.category.id, [...(byArea.get(l.category.id) ?? []), l]);
  for (const cat of categories) {
    const list = courses.filter((c) => c.category === cat.id);
    const bc = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Programas', path: '/programas' }, { name: cat.name, path: `/programas/${cat.slug}` }]);
    const prices = list.map(priceOf).filter((p) => p != null && p > 0);
    const catMeta = categoryMeta(cat, list);
    routes.push({
      path: `/programas/${cat.slug}`, kind: 'catalog', lastmod: lastmodOf(list),
      title: catMeta.title, description: catMeta.description,
      jsonLd: [bc.ld, itemList(list)],
      body: `${bc.html}<h1>${esc(catMeta.h1)}</h1><p>${esc(cat.description ?? '')}</p>
<p>${list.length} programas de ${new Set(list.map((c) => c.institution_id)).size} instituciones${prices.length ? `, desde ${esc(money(Math.min(...prices), 'PEN'))}` : ''}.</p>
<ul>${list.map(courseItem).join('')}</ul>
${byArea.get(cat.id)?.length ? `<h2>Por tipo de programa</h2><ul>${byArea.get(cat.id).map((l) => `<li><a href="${href(typeAreaPath(l.type, cat.slug))}">${esc(`${TYPE_PLURAL[l.type]} de ${cat.name}`)}</a> (${l.courses.length})</li>`).join('')}</ul>` : ''}
<h2>Otras áreas</h2><ul>${categories.filter((c) => c.id !== cat.id).map((c) => `<li><a href="${href(`/programas/${c.slug}`)}">${esc(c.name)}</a></li>`).join('')}</ul>`
    });
  }

  for (const c of courses) {
    const inst = instById.get(c.institution_id);
    const cat = catById.get(c.category);
    const items = [{ name: 'Inicio', path: '/' }, { name: 'Programas', path: '/programas' }];
    if (cat) items.push({ name: cat.name, path: `/programas/${cat.slug}` });
    items.push({ name: c.name, path: `/programa/${c.slug}` });
    const bc = breadcrumb(items);
    const price = priceOf(c);
    const rating = ratings.get(c.id) ?? (c.rating != null && c.reviews_count ? { avg: c.rating, count: c.reviews_count } : null);
    const start = dateText(c.start_date) ?? c.start_text;
    const details = [
      ['Institución', inst ? `<a href="${href(`/institucion/${inst.slug}`)}">${esc(inst.name)}</a>` : null],
      ['Tipo', esc(TYPE[c.program_type] ?? c.published_type ?? '')],
      ['Modalidad', esc(MODALITY[c.modality] ?? '')],
      ['Duración', esc(duration(c) ?? '')],
      ['Inicio', esc(start ?? '')],
      ['Horario', esc(c.schedule ?? '')],
      ['Precio', esc(priceText(c)) + (c.discount_price != null && c.price != null && c.discount_price < c.price ? ` (precio regular ${esc(money(c.price, c.currency))})` : '')],
      ['Financiamiento', c.financing?.installments ? esc(`Hasta ${c.financing.installments} cuotas${c.financing.installment_amount ? ` de ${money(c.financing.installment_amount, c.currency)}` : ''}`) : null],
      ['Certificado', esc(c.certificate?.description ?? '')],
      ['Nivel', esc(LEVEL[c.level] ?? '')]
    ].filter(([, v]) => v);
    const comparable = comparablePrograms(c, courses, 4);
    const cmpCopy = programCompareCopy(c.program_type);
    const cmpHref = compareListingPath(c, courses, cat?.slug);
    const related = courses.filter((x) => x.category === c.category && x.id !== c.id && !comparable.includes(x)).slice(0, 6);
    const instance = {
      '@type': 'CourseInstance',
      courseMode: COURSE_MODE[c.modality] ?? 'online',
      ...(c.duration_hours ? { courseWorkload: `PT${c.duration_hours}H` } : {}),
      ...(c.schedule ? { courseSchedule: { '@type': 'Schedule', description: c.schedule, ...(c.duration_weeks ? { duration: `P${c.duration_weeks}W` } : {}) } } : {}),
      ...(c.start_date ? { startDate: c.start_date } : {}),
      ...(c.teachers?.length ? { instructor: c.teachers.map((t) => ({ '@type': 'Person', name: t.name })) } : {})
    };
    routes.push({
      path: `/programa/${c.slug}`, kind: 'catalog', lastmod: c.updated_at ?? null,
      title: programTitle(c, inst),
      altTitle: `${programHeading(c, inst)} (${[MODALITY[c.modality], start].filter(Boolean).join(', ') || c.slug}) | Groulevel`,
      description: programDescription(c, inst),
      image: c.image || null,
      jsonLd: [
        bc.ld,
        courseLd.set(c.id, {
          '@context': 'https://schema.org',
          '@type': 'Course',
          name: c.name,
          description: clip(c.short_description || c.description, 500),
          url: abs(`/programa/${c.slug}`),
          inLanguage: c.language === 'Inglés' ? 'en' : 'es',
          ...(c.level && LEVEL[c.level] ? { educationalLevel: LEVEL[c.level] } : {}),
          ...(c.objectives?.length || c.skills?.length ? { teaches: (c.objectives?.length ? c.objectives : c.skills).slice(0, 10) } : {}),
          ...(c.certificate?.description ? { educationalCredentialAwarded: c.certificate.description } : {}),
          provider: { '@type': 'EducationalOrganization', name: inst?.name ?? '', ...(inst?.website ? { sameAs: inst.website } : {}) },
          offers: price != null
            ? { '@type': 'Offer', category: price === 0 ? 'Free' : 'Paid', price, priceCurrency: c.currency || 'PEN', url: abs(`/programa/${c.slug}`), ...(c.features?.enrollment_open === true ? { availability: 'https://schema.org/InStock' } : c.features?.enrollment_open === false ? { availability: 'https://schema.org/SoldOut' } : {}) }
            : { '@type': 'Offer', category: 'Paid', url: abs(`/programa/${c.slug}`) },
          hasCourseInstance: [instance],
          ...(rating ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(rating.avg), reviewCount: rating.count, bestRating: 5, worstRating: 1 } } : {})
        }) && courseLd.get(c.id)
      ],
      body: `${bc.html}<h1>${esc(programHeading(c, inst))}</h1>
<p>Programa de ${esc(inst?.name ?? '')} · ${esc(facts(c))}</p>
${rating ? `<p>Valoración: ${Number(rating.avg).toFixed(1)} de 5 (${rating.count} ${rating.count === 1 ? 'reseña' : 'reseñas'})</p>` : ''}
<dl>${details.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
<p>${esc(c.description)}</p>
${c.target_audience ? `<h2>¿Para quién es?</h2><p>${esc(c.target_audience)}</p>` : ''}
${c.objectives?.length ? `<h2>Lo que aprenderás</h2><ul>${c.objectives.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
${c.syllabus?.length ? `<h2>Temario</h2><ol>${c.syllabus.map((m) => `<li>${esc(m.title)}${m.hours ? ` (${m.hours} h)` : ''}</li>`).join('')}</ol>` : ''}
${c.tools?.length ? `<h2>Herramientas</h2><p>${c.tools.map(esc).join(', ')}</p>` : ''}
${c.requirements?.length ? `<h2>Requisitos</h2><ul>${c.requirements.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
<h2>${esc(cmpCopy.question)}</h2><p>${esc(cmpCopy.intro)}</p>
${comparable.length ? `<ul>${comparable.map(courseItem).join('')}</ul>` : ''}
<p><a href="${href(cmpHref)}">${esc(cmpCopy.cta)}</a> · <a href="${href('/comparar')}">Abrir el comparador</a></p>
${related.length ? `<h2>Otros programas de ${esc(cat?.name ?? '')}</h2><ul>${related.map(courseItem).join('')}</ul>` : ''}
${(() => { const sk = SKILLS.filter((s) => matchesSkill(s, c)).slice(0, 4); return sk.length ? `<h2>Habilidades que desarrolla</h2><ul>${sk.map((s) => `<li><a href="${href(skillPath(s.slug))}">${esc(s.name)}</a></li>`).join('')}</ul>` : ''; })()}`
    });
  }

  const instRating = (id) => reviews?.institutions.get(id) ?? null;
  const orgLd = (i, extra = {}) => {
    const r = instRating(i.id);
    return { '@context': 'https://schema.org', '@type': 'EducationalOrganization', name: i.name, ...(i.website ? { url: i.website, sameAs: i.website } : {}), ...(i.city || i.country ? { address: { '@type': 'PostalAddress', ...(i.city ? { addressLocality: i.city } : {}), ...(i.country ? { addressCountry: i.country } : {}) } } : {}), ...(i.founded ? { foundingDate: String(i.founded) } : {}), description: clip(i.description, 500),
      ...(r?.count ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(r.avg), reviewCount: r.count, bestRating: 5, worstRating: 1 } } : {}), ...extra };
  };

  // Ficha de institución: datos verificables calculados de sus programas publicados (sin alianzas ni acreditaciones supuestas).
  const instFacts = (list) => {
    const areas = [...new Set(list.map((c) => catById.get(c.category)?.name).filter(Boolean))];
    const mods = [...new Set(list.map((c) => MODALITY[c.modality]).filter(Boolean))];
    const types = [...new Set(list.map((c) => TYPE[c.program_type]).filter(Boolean))];
    const pen = list.filter((c) => c.currency === 'PEN' && priceOf(c) > 0).map(priceOf);
    return `<dl>${areas.length ? `<dt>Especialidades</dt><dd>${areas.map(esc).join(', ')}</dd>` : ''}${types.length ? `<dt>Tipos de programa</dt><dd>${types.map(esc).join(', ')}</dd>` : ''}${mods.length ? `<dt>Modalidades</dt><dd>${mods.map(esc).join(', ')}</dd>` : ''}${pen.length >= 2 ? `<dt>Rango de precios publicados</dt><dd>${esc(money(Math.min(...pen), 'PEN'))} – ${esc(money(Math.max(...pen), 'PEN'))}</dd>` : ''}</dl>`;
  };
  for (const i of institutions) {
    const list = courses.filter((c) => c.institution_id === i.id);
    const bc = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Instituciones', path: '/instituciones' }, { name: i.name, path: `/institucion/${i.slug}` }]);
    routes.push({
      path: `/institucion/${i.slug}`, kind: 'catalog', lastmod: lastmodOf(list),
      ...institutionMeta(i, list),
      jsonLd: [
        bc.ld,
        orgLd(i),
        itemList(list)
      ],
      body: `${bc.html}<h1>${esc(i.name)}</h1><p>${esc(institutionMeta(i, list).description)}</p><p>${esc(i.description)}</p>
${instFacts(list)}
<h2>Programas (${list.length})</h2><ul>${list.map(courseItem).join('')}</ul>
<p><a href="${href('/comparar')}">Comparar programas</a>${reviews?.items.get(`i:${i.id}`)?.length ? ` · <a href="${href(`/institucion/${i.slug}/opiniones`)}">Opiniones de ${esc(i.name)}</a>` : ''}</p>`
    });
  }

  // Páginas de opiniones: indexables solo con reseñas propias (contenido auténtico, no duplicado).
  if (reviews) {
    const reviewLd = (r) => ({ '@type': 'Review', author: { '@type': 'Person', name: r.author_name }, datePublished: String(r.created_at).slice(0, 10),
      reviewRating: { '@type': 'Rating', ratingValue: Number(r.rating), bestRating: 5, worstRating: 1 }, reviewBody: clip([r.best, r.improve].filter(Boolean).join(' — ') || r.comment, 600) });
    const reviewHtml = (r) => `<article><p>${'★'.repeat(Math.round(r.rating))} ${Number(r.rating).toFixed(1)}${r.verified ? ' · Reseña verificada' : ''}${r.incentivized ? ' · Incentivada' : ''}</p>
${r.best ? `<p><strong>Lo mejor:</strong> ${esc(r.best)}</p>` : ''}${r.improve ? `<p><strong>Debería mejorar:</strong> ${esc(r.improve)}</p>` : ''}${!r.best && !r.improve ? `<p>${esc(r.comment)}</p>` : ''}
<p>${esc(r.author_name)} · ${r.student_status === 'estudiante' ? 'Estudiante' : 'Egresado'}${r.study_year ? ` (${r.study_year})` : ''} · ${esc(String(r.created_at).slice(0, 10))}</p></article>`;
    const dimsHtml = (dims, labels) => !Object.keys(labels).some((k) => dims?.[k] != null) ? '' : `<ul>${Object.entries(labels).filter(([k]) => dims?.[k] != null).map(([k, l]) => `<li>${l}: ${Number(dims[k]).toFixed(1)} de 5</li>`).join('')}</ul>`;
    const INST_DIMS = { academic: 'Calidad académica', teachers: 'Docentes', experience: 'Experiencia educativa', compliance: 'Cumplimiento', value: 'Relación calidad-precio' };
    const PROG_DIMS = { content: 'Contenido', methodology: 'Metodología', tools: 'Herramientas', teacher: 'Docente' };
    const latest = (list) => list.map((r) => String(r.created_at).slice(0, 10)).sort().at(-1) ?? null;

    for (const i of institutions) {
      const items = reviews.items.get(`i:${i.id}`) ?? [];
      const r = instRating(i.id);
      const path = `/institucion/${i.slug}/opiniones`;
      const bc = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Instituciones', path: '/instituciones' }, { name: i.name, path: `/institucion/${i.slug}` }, { name: 'Opiniones', path }]);
      routes.push({
        path, kind: 'catalog', index: items.length > 0, lastmod: latest(items),
        title: clip(`Opiniones de ${i.name}${r?.count ? ` (${Number(r.avg).toFixed(1)}★)` : ''}`, 58) + ' | Groulevel',
        description: clip(r?.count ? `${r.count} ${r.count === 1 ? 'opinión' : 'opiniones'} de estudiantes y egresados sobre ${i.name}: calidad académica, docentes, cumplimiento y relación calidad-precio. ${r.recommend_pct != null ? `${r.recommend_pct}% la recomienda.` : ''}` : `Opiniones de estudiantes y egresados sobre ${i.name}.`, 300),
        jsonLd: [bc.ld, orgLd(i, items.length ? { review: items.slice(0, 10).map(reviewLd) } : {})],
        body: `${bc.html}<h1>Opiniones de ${esc(i.name)}</h1>
${r?.count ? `<p>Calificación: ${Number(r.avg).toFixed(1)} de 5 en ${r.count} ${r.count === 1 ? 'opinión' : 'opiniones'}${r.recommend_pct != null ? ` · ${r.recommend_pct}% la recomienda` : ''}.</p>${dimsHtml(r.dims, INST_DIMS)}` : '<p>Aún no hay opiniones publicadas.</p>'}
${items.slice(0, 30).map(reviewHtml).join('')}
<p><a href="${href(`/opinar?institucion=${i.slug}`)}">Escribe una reseña</a> · <a href="${href(`/institucion/${i.slug}`)}">Ver programas de ${esc(i.name)}</a></p>`
      });
    }
    for (const c of courses) {
      const items = reviews.items.get(`c:${c.id}`) ?? [];
      const inst = instById.get(c.institution_id);
      const r = reviews.courses.get(c.id);
      const path = `/programa/${c.slug}/opiniones`;
      const bc = breadcrumb([{ name: 'Inicio', path: '/' }, { name: 'Programas', path: '/programas' }, { name: c.name, path: `/programa/${c.slug}` }, { name: 'Opiniones', path }]);
      const base = courseLd.get(c.id);
      routes.push({
        path, kind: 'catalog', index: items.length > 0, lastmod: latest(items),
        title: clip(`Opiniones: ${c.name} · ${inst?.short_name ?? inst?.name ?? ''}`, 58) + ' | Groulevel',
        description: clip(r?.count ? `${r.count} ${r.count === 1 ? 'opinión' : 'opiniones'} de estudiantes sobre ${c.name} de ${inst?.name ?? ''}: contenido, metodología, herramientas y docente.` : `Opiniones sobre ${c.name} y la reputación de ${inst?.name ?? ''}.`, 300),
        jsonLd: [bc.ld, ...(base && items.length ? [{ ...base, review: items.slice(0, 10).map((x) => ({ ...reviewLd(x), reviewRating: { '@type': 'Rating', ratingValue: Number(x.program_rating ?? x.rating), bestRating: 5, worstRating: 1 } })) }] : [])],
        body: `${bc.html}<h1>Opiniones de ${esc(c.name)}</h1><p>${esc(inst?.name ?? '')}</p>
${r?.count ? `<p>Calificación del programa: ${Number(r.avg).toFixed(1)} de 5 en ${r.count} ${r.count === 1 ? 'opinión' : 'opiniones'}.</p>${dimsHtml(r.dims, PROG_DIMS)}` : '<p>Este programa aún no tiene reseñas propias.</p>'}
${items.slice(0, 30).map(reviewHtml).join('')}
<p><a href="${href(`/opinar?institucion=${inst?.slug ?? ''}&programa=${c.slug}`)}">Escribe una reseña</a> · <a href="${href(`/institucion/${inst?.slug ?? ''}/opiniones`)}">Opiniones de ${esc(inst?.name ?? '')}</a></p>`
      });
    }
  }

  routes.push(...buildContentRoutes({ courses, categories: catalog.categories, instById, abs, href, breadcrumb, itemList, courseItem, lastmod: siteLastmod, lastmodOf, siteUrl }));

  // Títulos únicos: si dos páginas quedan con el mismo título (nombres largos recortados), se usa el completo.
  const seen = new Map();
  for (const r of routes) seen.set(r.title, (seen.get(r.title) ?? 0) + 1);
  for (const r of routes) if (seen.get(r.title) > 1 && r.altTitle) r.title = r.altTitle;
  for (const r of routes) delete r.altTitle;
  return routes;
}

/**
 * @typedef {{ institutions: Map<string, {avg: number, count: number, dims?: Record<string, number>, recommend_pct?: number | null}>,
 *   courses: Map<string, {avg: number, count: number, dims?: Record<string, number>}>, items: Map<string, any[]> }} ReviewsData
 */

/** Páginas fijas (no dependen del catálogo). */
export function staticRoutes(base = '') {
  return [
    { path: '/comparar', title: 'Comparador de programas de tecnología | Groulevel', description: 'Compara hasta 4 programas de tecnología lado a lado: precio, duración, modalidad, certificación, docentes y financiamiento.', body: `<h1>Comparador de programas</h1><p>Elige hasta 4 programas y compáralos lado a lado.</p><p><a href="${base}/programas">Explorar programas</a> · <a href="${base}/guias">Guías y comparaciones</a></p>` },
    { path: '/opinar', title: 'Opina sobre tu institución o programa | Groulevel', description: 'Comparte tu experiencia como estudiante o egresado: calidad académica, docentes, cumplimiento y relación calidad-precio. Reseñas verificadas en Groulevel.', body: `<h1>Opina sobre tu institución</h1><p>Tu experiencia ayuda a otros profesionales a elegir dónde estudiar tecnología.</p><p><a href="${base}/instituciones">Ver instituciones</a></p>` },
    { path: '/rewards', ...REWARDS_META, jsonLd: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: REWARDS_FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }],
      body: `<h1>${esc(REWARDS_HERO.h1)}</h1><p>${esc(REWARDS_HERO.subtitle)}</p><p><a href="${base}/opinar">Escribir mi reseña</a> · <a href="${base}/mis-creditos">Ver mis créditos</a></p>
<h2>Cómo funciona</h2><ol>${REWARDS_STEPS.map((x) => `<li><strong>${esc(x.title)}:</strong> ${esc(x.text)}</li>`).join('')}</ol>
<h2>Bases de la campaña</h2><ul>${REWARDS_RULES.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<h2>Preguntas frecuentes</h2>${REWARDS_FAQ.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}` },
    { path: '/mis-creditos', index: false, title: 'Mis créditos | Groulevel', description: 'Tus créditos de descuento en Groulevel.', body: '<h1>Mis créditos</h1>' },
    { path: '/instituciones/partners', title: 'Para instituciones: publica tus programas | Groulevel', description: 'Publica tus programas de tecnología en Groulevel y recibe leads calificados con Signal Score™, visibilidad destacada y métricas de interés.', body: '<h1>Conecta tus programas con profesionales que están buscando dónde estudiar</h1>' },
    { path: '/nosotros', title: 'Nosotros | Groulevel', description: 'Elegir dónde aprender tecnología no debería ser complicado. Groulevel hace más transparente y eficiente la decisión de formación profesional.', body: `<h1>Elegir dónde aprender tecnología no debería ser complicado</h1><p><a href="${base}/programas">Ver programas</a></p>` },
    { path: '/mi-ruta', title: 'Analiza tu perfil gratis: brecha, salario y qué estudiar | Groulevel', description: 'Sube tu CV, indica el rol al que quieres llegar y recibe un diagnóstico exigente: habilidades, puestos sugeridos, brecha, salario referencial y qué estudiar.', body: `<h1>Analiza tu perfil, descubre tu brecha</h1><p>Sube tu CV o describe tu perfil y el rol al que quieres llegar.</p><p><a href="${base}/programas">Ver programas</a></p>` },
    { path: '/favoritos', index: false, title: 'Mis favoritos | Groulevel', description: 'Tus programas guardados.', body: '<h1>Mis favoritos</h1>' }
  ];
}

/** Inserta título, metadatos, canonical, JSON-LD y contenido en la plantilla de la app. */
export function renderPage(template, route, siteUrl) {
  const url = `${siteUrl}${route.path === '/' ? '/' : route.path}`;
  const image = route.image && /^https?:\/\//.test(route.image) ? route.image : `${siteUrl}/og-image.png`;
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(route.title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(route.description)}" />`)
    .replace(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(route.title)}" />`)
    .replace(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(route.description)}" />`)
    .replace(/<meta name="robots"[^>]*>\s*/g, '');
  const ld = (route.jsonLd ?? []).map((o) => `<script type="application/ld+json" data-seo-jsonld="true">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`);
  const extra = [
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta name="twitter:title" content="${esc(route.title)}" />`,
    `<meta name="twitter:description" content="${esc(route.description)}" />`,
    route.index === false ? '<meta name="robots" content="noindex, follow" />' : '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />',
    ...ld
  ].join('\n    ');
  html = html.replace('</head>', `    ${extra}\n  </head>`);
  // Contenido para buscadores y para quien llega antes de que cargue la app; React lo reemplaza al montar.
  return html.replace(/<div id="root">[\s\S]*?<\/div>\s*(?=<noscript|<script)/, `<div id="root"><main style="max-width:960px;margin:0 auto;padding:48px 16px;font-family:system-ui;color:#3D4E67;line-height:1.5">${route.body}</main></div>\n    `);
}

export function sitemapXml(routes, siteUrl) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes
  .filter((r) => r.index !== false)
  .map((r) => `  <url><loc>${siteUrl}${r.path === '/' ? '/' : r.path}</loc>${r.lastmod ? `<lastmod>${String(r.lastmod).slice(0, 10)}</lastmod>` : ''}</url>`)
  .join('\n')}
</urlset>
`;
}
