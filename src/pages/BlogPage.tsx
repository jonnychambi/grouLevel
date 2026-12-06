import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnalyzerCta, Faq, LinkCards, PageHeader, ProgramsBlock, Sections } from '../components/content/ContentBlocks';
import { Breadcrumbs } from '../components/ui/Breadcrumbs';
import { Icon } from '../components/ui/Icon';
import { useCatalog } from '../hooks/useCatalog';
import { useSeo } from '../hooks/useSeo';
import { track } from '../services/analytics';
import { fetchBlogList, fetchBlogPost, type BlogPost, type BlogSummary } from '../services/blog';
import { BLOG_META, blogDate, blogPath, blogTitle } from '../content/blog.mjs';
import { breadcrumbSchema } from '../utils/schema';
import NotFoundPage from './NotFoundPage';

const SITE = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/$/, '') ?? 'https://www.groulevel.com';

/** /blog (listado) y /blog/:slug (artículo). */
export default function BlogPage() {
  const { slug } = useParams();
  return slug ? <Article key={slug} slug={slug} /> : <BlogHub />;
}

function BlogHub() {
  const [posts, setPosts] = useState<BlogSummary[] | null>(null);
  const [pillar, setPillar] = useState<string | null>(null);
  useEffect(() => { void fetchBlogList().then(setPosts); }, []);
  useSeo({ title: BLOG_META.title, description: BLOG_META.description, path: '/blog', jsonLd: breadcrumbSchema([{ name: 'Inicio', path: '/' }, { name: 'Blog', path: '/blog' }]) });
  const pillars = useMemo(() => [...new Map((posts ?? []).map((p) => [p.pillar, p.pillar_label])).entries()], [posts]);
  const shown = (posts ?? []).filter((p) => !pillar || p.pillar === pillar);
  const [first, ...rest] = shown;

  return (
    <div className="container-page pb-16 pt-8">
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Blog' }]} />
      <PageHeader eyebrow={BLOG_META.eyebrow} title={BLOG_META.h1} intro={BLOG_META.description} />
      {pillars.length > 1 && (
        <div className="mt-8 flex flex-wrap gap-2" role="group" aria-label="Filtrar por tema">
          <button type="button" className={`chip ${!pillar ? 'border-white text-white' : ''}`} aria-pressed={!pillar} onClick={() => setPillar(null)}>Todos</button>
          {pillars.map(([id, label]) => (
            <button key={id} type="button" className={`chip ${pillar === id ? 'border-white text-white' : ''}`} aria-pressed={pillar === id} onClick={() => setPillar(id)}>{label}</button>
          ))}
        </div>
      )}
      {posts === null ? (
        <div className="mt-10 grid gap-4 md:grid-cols-2"><div className="skeleton h-56" /><div className="skeleton h-56" /></div>
      ) : !posts.length ? (
        <p className="mt-10 text-gray">Pronto publicaremos los primeros artículos. Mientras tanto, revisa nuestras <Link to="/guias" className="text-cyan hover:underline">guías para decidir qué estudiar</Link>.</p>
      ) : (
        <>
          {first && (
            <Link to={blogPath(first.slug)} className="card theme-dark group mt-10 block border-transparent p-6 sm:p-10">
              <p className="eyebrow">{first.pillar_label}</p>
              <h2 className="mt-3 max-w-3xl text-3xl text-white group-hover:underline sm:text-4xl">{first.h1}</h2>
              <p className="mt-3 max-w-2xl text-gray">{first.description}</p>
              <p className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-cyan">Leer artículo <Icon name="arrow-right" size={16} /></p>
              <p className="mt-3 text-xs text-muted">{blogDate(first.published_at)}</p>
            </Link>
          )}
          <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {rest.map((p) => (
              <li key={p.slug}>
                <Link to={blogPath(p.slug)} className="card group flex h-full flex-col p-6 transition-colors hover:border-cyan/50">
                  <span className="label-mono text-cyan">{p.pillar_label}</span>
                  <span className="mt-2 text-xl font-bold text-white group-hover:underline">{p.h1}</span>
                  <span className="mt-2 flex-1 text-sm text-gray">{p.description}</span>
                  <span className="mt-4 text-xs text-muted">{blogDate(p.published_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <AnalyzerCta />
    </div>
  );
}

function Article({ slug }: { slug: string }) {
  const [post, setPost] = useState<BlogPost | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [others, setOthers] = useState<BlogSummary[]>([]);
  const { catalog } = useCatalog();
  useEffect(() => {
    let alive = true;
    fetchBlogPost(slug).then((p) => alive && setPost(p)).catch(() => alive && setFailed(true));
    void fetchBlogList().then((l) => alive && setOthers(l.filter((p) => p.slug !== slug)));
    return () => { alive = false; };
  }, [slug]);

  const path = blogPath(slug);
  const programs = useMemo(() => {
    if (!catalog || !post) return [];
    const byId = new Map(catalog.courses.map((c) => [c.id, c]));
    return post.course_ids.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  }, [catalog, post]);
  useSeo(post ? {
    title: blogTitle(post.title), description: post.description, path, type: 'article',
    jsonLd: [
      breadcrumbSchema([{ name: 'Inicio', path: '/' }, { name: 'Blog', path: '/blog' }, { name: post.h1, path }]),
      { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: post.title, description: post.description, inLanguage: 'es', datePublished: post.published_at, dateModified: post.updated_at, mainEntityOfPage: `${SITE}${path}`, author: { '@type': 'Organization', name: 'Groulevel', url: `${SITE}/` }, publisher: { '@type': 'Organization', name: 'Groulevel', url: `${SITE}/` } },
      ...(post.faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: post.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }] : [])
    ]
  } : { title: 'Blog | Groulevel', path, noindex: post === null });
  useEffect(() => {
    if (post) track('landing_viewed', { kind: 'blog', slug: post.slug, programs_count: post.course_ids.length });
  }, [post]);

  if (post === null) return <NotFoundPage />;
  if (!post) {
    return (
      <div className="container-page pb-16 pt-8">
        {failed ? <p className="text-gray">No se pudo cargar el artículo. <button className="text-cyan underline" onClick={() => location.reload()}>Reintentar</button></p> : <div className="skeleton mt-10 h-96" />}
      </div>
    );
  }
  const related = others.filter((p) => p.pillar === post.pillar).concat(others.filter((p) => p.pillar !== post.pillar)).slice(0, 3);
  return (
    <div className="container-page pb-16 pt-8">
      <Breadcrumbs items={[{ label: 'Inicio', to: '/' }, { label: 'Blog', to: '/blog' }, { label: post.h1 }]} />
      <article>
        <PageHeader eyebrow={post.pillar_label} title={post.h1} intro={post.intro}>
          <p className="mt-4 text-sm text-muted">Publicado el {blogDate(post.published_at)} · Equipo editorial de Groulevel · Datos del catálogo a esa fecha</p>
        </PageHeader>
        <div className="mt-12"><Sections sections={post.sections} /></div>
        {programs.length > 0 && (
          <section className="mt-14">
            <h2 className="text-2xl text-white sm:text-3xl">Programas mencionados</h2>
            <ProgramsBlock courses={programs} limit={6} source="listado" />
          </section>
        )}
        {post.faq.length > 0 && <div className="mt-14"><Faq items={post.faq} /></div>}
        {post.tags.length > 0 && <p className="mt-10 flex flex-wrap gap-2">{post.tags.map((t) => <span key={t} className="chip">{t}</span>)}</p>}
      </article>
      <LinkCards title="Sigue explorando" items={post.links.map((l) => ({ to: l.path, label: l.label }))} />
      <LinkCards title="Más del blog" items={related.map((p) => ({ to: blogPath(p.slug), label: p.h1, hint: p.pillar_label }))} />
      <AnalyzerCta />
    </div>
  );
}
