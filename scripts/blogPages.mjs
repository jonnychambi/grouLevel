/**
 * Páginas del blog para buscadores (/blog y /blog/:slug), servidas por api/seo.ts desde la base.
 * Mismo contenido que ve la app, con datos estructurados BlogPosting, migas de pan y preguntas frecuentes.
 */
import { esc } from './seoPages.mjs';

import { BLOG_META, blogDate, blogPath, blogTitle } from '../src/content/blog.mjs';

export { BLOG_META, blogDate, blogPath };
const BRAND = 'Groulevel';

export function buildBlogRoutes(posts, { siteUrl, courses = [], institutions = [] }) {
  const abs = (p) => `${siteUrl}${p}`;
  const bySlugCourse = new Map(courses.map((c) => [String(c.id), c]));
  const instName = new Map(institutions.map((i) => [String(i.id), String(i.name)]));
  const org = { '@type': 'Organization', name: BRAND, url: abs('/'), logo: { '@type': 'ImageObject', url: abs('/favicon.svg') } };
  const crumbs = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, item: abs(x.path) })) });
  const routes = [{
    path: '/blog', title: BLOG_META.title, description: BLOG_META.description, lastmod: posts[0]?.updated_at,
    jsonLd: [crumbs([{ name: 'Inicio', path: '/' }, { name: 'Blog', path: '/blog' }]), { '@context': 'https://schema.org', '@type': 'Blog', name: `Blog de ${BRAND}`, url: abs('/blog'), inLanguage: 'es', publisher: org,
      blogPost: posts.slice(0, 20).map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: abs(blogPath(p.slug)), datePublished: p.published_at })) }],
    body: `<h1>${esc(BLOG_META.h1)}</h1><p>${esc(BLOG_META.description)}</p><ul>${posts.map((p) => `<li><a href="${blogPath(p.slug)}">${esc(p.h1)}</a> · ${esc(p.pillar_label)} · ${blogDate(p.published_at)}<br>${esc(p.description)}</li>`).join('')}</ul>`
  }];
  for (const p of posts) {
    const path = blogPath(p.slug);
    const programs = p.course_ids.map((id) => bySlugCourse.get(id)).filter((c) => c && (c.status ?? 'publicado') === 'publicado');
    const body = [
      `<p><a href="/blog">Blog</a> · ${esc(p.pillar_label)} · ${blogDate(p.published_at)}</p>`,
      `<h1>${esc(p.h1)}</h1>`, `<p>${esc(p.intro)}</p>`,
      ...p.sections.map((s) => `<h2>${esc(s.h2)}</h2>${(s.p ?? []).map((t) => `<p>${esc(t)}</p>`).join('')}${s.ul?.length ? `<ul>${s.ul.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`),
      programs.length ? `<h2>Programas mencionados</h2><ul>${programs.map((c) => `<li><a href="/programa/${esc(c.slug)}">${esc(c.name)}</a> · ${esc(instName.get(String(c.institution_id)) ?? '')}</li>`).join('')}</ul>` : '',
      p.faq.length ? `<h2>Preguntas frecuentes</h2>${p.faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join('')}` : '',
      p.links.length ? `<h2>Sigue explorando</h2><ul>${p.links.map((l) => `<li><a href="${esc(l.path)}">${esc(l.label)}</a></li>`).join('')}</ul>` : ''
    ].join('\n');
    routes.push({
      path, title: blogTitle(p.title), description: p.description, lastmod: p.updated_at, body,
      jsonLd: [
        crumbs([{ name: 'Inicio', path: '/' }, { name: 'Blog', path: '/blog' }, { name: p.h1, path }]),
        { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.description, inLanguage: 'es', datePublished: p.published_at, dateModified: p.updated_at,
          mainEntityOfPage: abs(path), author: org, publisher: org, keywords: p.tags.join(', '), articleSection: p.pillar_label },
        ...(p.faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }] : [])
      ]
    });
  }
  return routes;
}
