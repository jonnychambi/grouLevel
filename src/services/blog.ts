/** Artículos del blog (se publican desde la base; ver api/_lib/blog.ts). */
const ENDPOINT = `${import.meta.env.BASE_URL}api/catalog`;

export interface BlogSummary { slug: string; pillar: string; pillar_label: string; title: string; h1: string; description: string; course_ids: string[]; tags: string[]; published_at: string; updated_at: string }
export interface BlogPost extends BlogSummary {
  intro: string;
  sections: { h2: string; p: string[]; ul: string[] }[];
  faq: { q: string; a: string }[];
  links: { path: string; label: string }[];
}

let listCache: Promise<BlogSummary[]> | null = null;

export function fetchBlogList(): Promise<BlogSummary[]> {
  listCache ??= fetch(`${ENDPOINT}?blog=list`, { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : { posts: [] }))
    .then((d: { posts?: BlogSummary[] }) => d.posts ?? [])
    .catch(() => {
      listCache = null;
      return [];
    });
  return listCache;
}

/** null = no existe; lanza si no se pudo consultar. */
export async function fetchBlogPost(slug: string): Promise<BlogPost | null> {
  const r = await fetch(`${ENDPOINT}?blog=${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`blog_${r.status}`);
  return ((await r.json()) as { post: BlogPost }).post;
}
