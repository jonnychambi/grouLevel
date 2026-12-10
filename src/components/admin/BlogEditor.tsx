import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Course, Institution } from '../../types';
import { fetchBlogPostForEdit, updateBlogPost, type BlogPillar, type BlogPostEdit, type BlogSectionEdit } from '../../services/adminApi';
import { Icon } from '../ui/Icon';
import { TextArea, TextInput } from './fields';

/** Bloque del editor (una columna, a todo el ancho). */
function Fieldset({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-2xl border border-line bg-navy/40 p-4 sm:p-5">
      <legend className="px-1 text-sm font-semibold text-white">{title}</legend>
      {description && <p className="-mt-1 mb-3 text-xs text-muted">{description}</p>}
      {children}
    </fieldset>
  );
}

const PILLARS: { value: BlogPillar; label: string }[] = [
  { value: 'carreras', label: 'Carreras y rutas' }, { value: 'comparativas', label: 'Comparativas' },
  { value: 'tendencias', label: 'Tendencias y skills' }, { value: 'decisiones', label: 'Decisiones y perfil' }
];
/** Párrafos separados por una línea en blanco; viñetas, una por línea. */
const toParas = (t: string) => t.split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
const toLines = (t: string) => t.split('\n').map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

interface SectionDraft { h2: string; p: string; ul: string }
const toDraft = (s: BlogSectionEdit): SectionDraft => ({ h2: s.h2, p: s.p.join('\n\n'), ul: s.ul.join('\n') });

function Counter({ value, ideal, max }: { value: string; ideal: [number, number]; max: number }) {
  const n = value.trim().length;
  const tone = n > max ? 'text-neg' : n >= ideal[0] && n <= ideal[1] ? 'text-pos' : 'text-warn';
  return <span className={`tnum text-xs ${tone}`}>{n} caracteres (ideal {ideal[0]}–{ideal[1]})</span>;
}

/** Edición completa de un artículo del blog (la URL no cambia). */
export function BlogEditor({ id, courses, institutions, onClose, onSaved, onError }: {
  id: number; courses: Course[]; institutions: Institution[];
  onClose: () => void; onSaved: (post: BlogPostEdit) => void; onError: (e: unknown) => void;
}) {
  const [post, setPost] = useState<BlogPostEdit | null>(null);
  const [sections, setSections] = useState<SectionDraft[]>([]);
  const [tags, setTags] = useState('');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchBlogPostForEdit(id).then(({ post: p }) => {
      setPost(p);
      setSections(p.sections.map(toDraft));
      setTags(p.tags.join(', '));
    }).catch(onError);
  }, [id, onError]);

  const instName = useMemo(() => new Map(institutions.map((i) => [i.id, i.name])), [institutions]);
  const byId = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !post) return [];
    return courses.filter((c) => c.status === 'publicado' && !post.course_ids.includes(c.id) && `${c.name} ${instName.get(c.institution_id) ?? ''}`.toLowerCase().includes(q)).slice(0, 8);
  }, [query, courses, post, instName]);

  if (!post) return <div className="skeleton mt-6 h-96" />;
  const set = <K extends keyof BlogPostEdit>(k: K, v: BlogPostEdit[K]) => { setPost({ ...post, [k]: v }); setDirty(true); };
  const setSection = (i: number, patch: Partial<SectionDraft>) => { setSections(sections.map((s, j) => (j === i ? { ...s, ...patch } : s))); setDirty(true); };
  const move = <T,>(list: T[], i: number, d: -1 | 1) => { const out = [...list]; [out[i], out[i + d]] = [out[i + d], out[i]]; return out; };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = {
        id: post.id, status: post.status, pillar: post.pillar, title: post.title, h1: post.h1, description: post.description, intro: post.intro,
        sections: sections.map((s) => ({ h2: s.h2.trim(), p: toParas(s.p), ul: toLines(s.ul) })),
        faq: post.faq.filter((f) => f.q.trim() && f.a.trim()), links: post.links.filter((l) => l.path.trim() && l.label.trim()),
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean), course_ids: post.course_ids
      };
      const { post: saved } = await updateBlogPost(body);
      setPost(saved);
      setSections(saved.sections.map(toDraft));
      setTags(saved.tags.join(', '));
      setDirty(false);
      onSaved(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  };
  const close = () => { if (!dirty || window.confirm('Hay cambios sin guardar. ¿Salir sin guardar?')) onClose(); };

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-navy/95 px-1 py-3 backdrop-blur">
        <div className="min-w-0">
          <button className="text-sm text-gray hover:text-white" onClick={close}>← Volver al blog</button>
          <h1 className="truncate text-xl text-white">Editar artículo</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty && <span className="text-xs text-warn">Cambios sin guardar</span>}
          <a href={`/blog/${post.slug}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Ver artículo <Icon name="external" size={14} /></a>
          <button className="btn btn-accent btn-sm" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg border border-neg/40 bg-neg/10 p-3 text-sm text-neg">{error}</p>}

      <div className="mt-5 space-y-5">
        <Fieldset title="Publicación" description={`URL: /blog/${post.slug} (no cambia, para no perder enlaces ni posicionamiento).`}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm text-gray"><span className="block text-white">Estado</span>
              <select className="input mt-1.5 min-h-10 py-1.5 text-sm" value={post.status} onChange={(e) => set('status', e.target.value as BlogPostEdit['status'])}>
                <option value="publicado">Publicado</option><option value="oculto">Oculto</option>
              </select>
            </label>
            <label className="text-sm text-gray"><span className="block text-white">Tema del blog</span>
              <select className="input mt-1.5 min-h-10 py-1.5 text-sm" value={post.pillar} onChange={(e) => set('pillar', e.target.value as BlogPillar)}>
                {PILLARS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
          </div>
        </Fieldset>

        <Fieldset title="Título y descripción (Google)">
          <div className="space-y-4">
            <div><TextInput title="Título SEO" value={post.title} onChange={(v) => set('title', v)} required /><Counter value={post.title} ideal={[40, 60]} max={70} /></div>
            <TextInput title="Título visible (H1)" value={post.h1} onChange={(v) => set('h1', v)} />
            <div><TextArea title="Descripción" rows={2} value={post.description} onChange={(v) => set('description', v)} /><Counter value={post.description} ideal={[140, 155]} max={170} /></div>
            <TextArea title="Introducción" rows={4} value={post.intro} onChange={(v) => set('intro', v)} hint="Responde de inmediato la pregunta del artículo." />
          </div>
        </Fieldset>

        <Fieldset title={`Secciones (${sections.length})`} description="Párrafos separados por una línea en blanco. Viñetas: una por línea.">
          <ol className="space-y-4">
            {sections.map((s, i) => (
              <li key={i} className="rounded-xl border border-line bg-navy p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="label-mono">Sección {i + 1}</span>
                  <span className="flex gap-1">
                    <button type="button" className="btn btn-quiet btn-sm" disabled={i === 0} onClick={() => { setSections(move(sections, i, -1)); setDirty(true); }} aria-label="Subir sección"><Icon name="chevron-up" size={14} /></button>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={i === sections.length - 1} onClick={() => { setSections(move(sections, i, 1)); setDirty(true); }} aria-label="Bajar sección"><Icon name="chevron-down" size={14} /></button>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => { if (window.confirm('¿Eliminar esta sección?')) { setSections(sections.filter((_, j) => j !== i)); setDirty(true); } }} aria-label="Eliminar sección"><Icon name="trash" size={14} /></button>
                  </span>
                </div>
                <div className="mt-2 space-y-3">
                  <TextInput title="Subtítulo (H2)" value={s.h2} onChange={(v) => setSection(i, { h2: v })} />
                  <TextArea title="Párrafos" rows={6} value={s.p} onChange={(v) => setSection(i, { p: v })} />
                  <TextArea title="Viñetas (opcional)" rows={3} value={s.ul} onChange={(v) => setSection(i, { ul: v })} />
                </div>
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => { setSections([...sections, { h2: '', p: '', ul: '' }]); setDirty(true); }}><Icon name="plus" size={14} /> Agregar sección</button>
        </Fieldset>

        <Fieldset title={`Preguntas frecuentes (${post.faq.length})`} description="Aparecen al final y en los resultados de Google como preguntas frecuentes.">
          <ul className="space-y-3">
            {post.faq.map((f, i) => (
              <li key={i} className="grid gap-2 rounded-xl border border-line bg-navy p-3 sm:grid-cols-[1fr_auto]">
                <div className="space-y-2">
                  <TextInput title="Pregunta" value={f.q} onChange={(v) => set('faq', post.faq.map((x, j) => (j === i ? { ...x, q: v } : x)))} />
                  <TextArea title="Respuesta" rows={2} value={f.a} onChange={(v) => set('faq', post.faq.map((x, j) => (j === i ? { ...x, a: v } : x)))} />
                </div>
                <button type="button" className="btn btn-quiet btn-sm self-start" onClick={() => set('faq', post.faq.filter((_, j) => j !== i))} aria-label="Eliminar pregunta"><Icon name="trash" size={14} /></button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => set('faq', [...post.faq, { q: '', a: '' }])}><Icon name="plus" size={14} /> Agregar pregunta</button>
        </Fieldset>

        <Fieldset title={`Programas mencionados (${post.course_ids.length})`}>
          <ul className="space-y-2">
            {post.course_ids.map((cid) => {
              const c = byId.get(cid);
              return (
                <li key={cid} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-navy px-3 py-2 text-sm">
                  <span className="min-w-0 truncate text-white">{c?.name ?? `${cid} (ya no está en el catálogo)`} <span className="text-muted">· {c ? instName.get(c.institution_id) : ''}</span></span>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => set('course_ids', post.course_ids.filter((x) => x !== cid))} aria-label="Quitar programa"><Icon name="x" size={14} /></button>
                </li>
              );
            })}
          </ul>
          <input className="input mt-3 min-h-10 py-2 text-sm" placeholder="Buscar un programa para agregarlo" value={query} onChange={(e) => setQuery(e.target.value)} />
          {matches.length > 0 && (
            <ul className="mt-1 divide-y divide-line rounded-lg border border-line bg-navy">
              {matches.map((c) => (
                <li key={c.id}><button type="button" className="w-full px-3 py-2 text-left text-sm text-gray hover:bg-raise hover:text-white" onClick={() => { set('course_ids', [...post.course_ids, c.id]); setQuery(''); }}>{c.name} <span className="text-muted">· {instName.get(c.institution_id)}</span></button></li>
              ))}
            </ul>
          )}
        </Fieldset>

        <Fieldset title="Enlaces internos y etiquetas" description="Rutas de Groulevel que empiezan con /, por ejemplo /carreras/data-analyst o /programas/data-analytics.">
          <ul className="space-y-2">
            {post.links.map((l, i) => (
              <li key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input className="input min-h-10 py-2 text-sm" aria-label="Ruta" value={l.path} onChange={(e) => set('links', post.links.map((x, j) => (j === i ? { ...x, path: e.target.value } : x)))} />
                <input className="input min-h-10 py-2 text-sm" aria-label="Texto del enlace" value={l.label} onChange={(e) => set('links', post.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => set('links', post.links.filter((_, j) => j !== i))} aria-label="Quitar enlace"><Icon name="trash" size={14} /></button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => set('links', [...post.links, { path: '/', label: '' }])}><Icon name="plus" size={14} /> Agregar enlace</button>
          <div className="mt-4"><TextInput title="Etiquetas (separadas por comas)" value={tags} onChange={(v) => { setTags(v); setDirty(true); }} /></div>
        </Fieldset>
      </div>

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button className="btn btn-ghost btn-sm" onClick={close}>Cancelar</button>
        <button className="btn btn-accent btn-sm" disabled={saving || !dirty} onClick={() => void save()}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
      <p className="mt-3 text-right text-xs text-muted">Publicado el {new Date(post.published_at).toLocaleDateString('es-PE')} · última edición {new Date(post.updated_at).toLocaleString('es-PE')}. Los cambios se ven en el sitio en pocos minutos.</p>
    </div>
  );
}
