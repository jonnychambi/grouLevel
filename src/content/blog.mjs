/** Textos y utilidades del blog compartidos por la app y las páginas del servidor (scripts/blogPages.mjs). */
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const blogDate = (iso) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
};
export const BLOG_META = {
  title: 'Blog de formación en tecnología y negocios | Groulevel',
  h1: 'Blog: decide qué aprender con información clara',
  eyebrow: 'Blog · Diseña tu futuro',
  description: 'Guías, comparativas y datos del catálogo de Groulevel para elegir cursos, diplomados, maestrías y bootcamps de tecnología y negocios en Perú.'
};
export const blogPath = (slug) => `/blog/${slug}`;
/** Título SEO: con la marca si entra en ~65 caracteres. */
export const blogTitle = (title) => (title.length <= 52 ? `${title} | Groulevel` : title);
