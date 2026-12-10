import { useCallback, useEffect, useState } from 'react';
import { fetchBlogAdmin, generateBlogPost, queueBlogBrief, removeBlogBrief, saveBlogSettings, setBlogPostStatus, type BlogAdmin, type BlogPillar } from '../../services/adminApi';
import { Icon } from '../ui/Icon';
import type { Course, Institution } from '../../types';
import { BlogEditor } from './BlogEditor';

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/** Blog: publicación automática cada N días, artículos publicados y generación manual. */
export function BlogPanel({ courses, institutions, onError, onNotice }: { courses: Course[]; institutions: Institution[]; onError: (e: unknown) => void; onNotice: (text: string) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [data, setData] = useState<BlogAdmin | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await fetchBlogAdmin());
    } catch (e) {
      onError(e);
    }
  }, [onError]);
  useEffect(() => { void load(); }, [load]);
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };
  const generate = () => run('generate', async () => {
    const { result } = await generateBlogPost();
    if (result.status === 'publicado') onNotice(`Artículo publicado: «${result.title}». Costo aprox. US$ ${(result.cost_usd ?? 0).toFixed(2)}. Se verá en /blog en aproximadamente 1 minuto.`);
    else onError(new Error(result.error ?? 'No se pudo generar el artículo.'));
    await load();
  });
  const s = data?.settings;

  if (editing != null) {
    return (
      <BlogEditor id={editing} courses={courses} institutions={institutions} onError={onError}
        onClose={() => { setEditing(null); void load(); }}
        onSaved={(p) => onNotice(`Artículo guardado: «${p.title}». Los cambios se verán en /blog/${p.slug} en pocos minutos.`)} />
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl text-white">Blog</h1>
          <p className="mt-1 text-sm text-gray">
            Un artículo nuevo cada {s?.every_days ?? 3} días, escrito con IA a partir de los datos vigentes del catálogo (precios, duraciones, programas e
            instituciones). Sigue el sistema editorial: carreras y rutas, comparativas, tendencias y skills, decisiones y perfil. Se publica solo; aquí puedes ocultarlo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/blog" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Ver blog <Icon name="external" size={14} /></a>
          <button className="btn btn-accent btn-sm" disabled={!!busy || (data ? !data.ai.configured : true)} onClick={generate}>
            <Icon name="sparkle" size={15} /> {busy === 'generate' ? 'Escribiendo… (1-3 min)' : 'Generar artículo ahora'}
          </button>
        </div>
      </div>

      {data && !data.ai.configured && <p role="alert" className="mt-4 rounded-lg border border-neg/40 bg-neg/10 p-3 text-sm text-neg">Falta una ANTHROPIC_API_KEY válida en Vercel para escribir los artículos.</p>}

      {s && data && (
        <section className="card mt-6 grid gap-4 p-5 md:grid-cols-3" aria-label="Configuración del blog">
          <label className="flex min-w-0 items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1 accent-[#2457E8]" checked={s.enabled} disabled={!!busy} onChange={(e) => run('settings', async () => { const r = await saveBlogSettings({ enabled: e.target.checked }); setData({ ...data, settings: r.settings }); })} />
            <span><span className="block text-white">Publicación automática</span><span className="block text-gray">Próximo artículo: {s.enabled ? when(data.next_at) : 'desactivada'}</span></span>
          </label>
          <label className="min-w-0 text-sm text-gray">
            <span className="block text-white">Frecuencia (días)</span>
            <input type="number" min={1} max={30} className="input mt-1.5" defaultValue={s.every_days} key={s.every_days} disabled={!!busy}
              onBlur={(e) => Number(e.target.value) !== s.every_days && run('settings', async () => { const r = await saveBlogSettings({ every_days: Number(e.target.value) }); setData({ ...data, settings: r.settings }); })} />
          </label>
          <div className="min-w-0 text-sm text-gray">
            <span className="block text-white">Siguiente tema ({data.topics_left} disponibles)</span>
            {data.next_topic ? <span className="block">{data.next_topic.pillar}: {data.next_topic.brief}</span> : <span className="block">No quedan temas nuevos en el plan.</span>}
            <span className="mt-1 block text-xs text-muted">Modelo: {data.ai.model}</span>
          </div>
          {data.last_run && (
            <p className={`text-sm md:col-span-3 ${data.last_run.status === 'error' ? 'text-neg' : 'text-muted'}`}>
              Última ejecución ({when(data.last_run.at)}): {data.last_run.status === 'publicado' ? `publicado «${data.last_run.title}»` : data.last_run.error ?? data.last_run.status}
            </p>
          )}
        </section>
      )}

      {data && <BriefComposer data={data} busy={busy} run={run} onNotice={onNotice} onError={onError} reload={load} />}

      <section className="card mt-6 p-5" aria-labelledby="posts-title">
        <h2 id="posts-title" className="text-lg text-white">Artículos ({data?.posts.length ?? 0})</h2>
        {data?.posts.length ? (
          <ul className="mt-3 divide-y divide-line">
            {data.posts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <a href={`/blog/${p.slug}`} target="_blank" rel="noreferrer" className="text-white hover:underline">{p.title}</a>
                  <p className="text-xs text-muted">{p.pillar} · {when(p.published_at)} · US$ {p.cost_usd.toFixed(2)}{p.status === 'oculto' ? ' · Oculto' : ''}</p>
                </div>
                <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => setEditing(p.id)}><Icon name="tool" size={14} /> Editar</button>
                <button className="btn btn-quiet btn-sm" disabled={!!busy} onClick={() => run(`s:${p.id}`, async () => { await setBlogPostStatus(p.id, p.status === 'publicado' ? 'oculto' : 'publicado'); await load(); })}>
                  {p.status === 'publicado' ? 'Ocultar' : 'Publicar'}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted">Todavía no hay artículos. Pulsa «Generar artículo ahora» o espera la publicación automática.</p>}
      </section>
    </div>
  );
}

const PILLAR_OPTIONS: { value: BlogPillar | ''; label: string }[] = [
  { value: '', label: 'Automático' }, { value: 'carreras', label: 'Carreras y rutas' }, { value: 'comparativas', label: 'Comparativas' },
  { value: 'tendencias', label: 'Tendencias y skills' }, { value: 'decisiones', label: 'Decisiones y perfil' }
];
const MAX = 2000;

/** Encargo editorial: un texto propio como indicación o como introducción del próximo artículo. */
function BriefComposer({ data, busy, run, onNotice, onError, reload }: {
  data: BlogAdmin; busy: string | null; run: (key: string, fn: () => Promise<void>) => Promise<void>;
  onNotice: (t: string) => void; onError: (e: unknown) => void; reload: () => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'prompt' | 'intro'>('prompt');
  const [pillar, setPillar] = useState<BlogPillar | ''>('');
  const valid = text.trim().length >= 20 && text.length <= MAX;
  const brief = { text: text.trim(), mode, pillar: pillar || null };

  const now = () => run('brief-now', async () => {
    const { result } = await generateBlogPost(brief);
    if (result.status === 'publicado') {
      onNotice(`Artículo publicado: «${result.title}». Costo aprox. US$ ${(result.cost_usd ?? 0).toFixed(2)}. Se verá en /blog en aproximadamente 1 minuto.`);
      setText('');
    } else onError(new Error(result.error ?? 'No se pudo generar el artículo.'));
    await reload();
  });
  const later = () => run('brief-queue', async () => {
    await queueBlogBrief(brief);
    setText('');
    onNotice('Encargo guardado: se usará en la próxima publicación automática, antes que el plan editorial.');
    await reload();
  });

  return (
    <section className="card mt-6 p-5" aria-labelledby="brief-title">
      <h2 id="brief-title" className="text-lg text-white">Encargar un artículo</h2>
      <p className="mt-1 max-w-3xl text-sm text-gray">
        Escribe qué artículo quieres o su introducción. La IA lo completa con los datos vigentes del catálogo y las mismas reglas del blog (sin inventar cifras ni prometer empleo).
      </p>
      <div role="radiogroup" aria-label="Uso del texto" className="mt-4 flex flex-wrap gap-2">
        {([['prompt', 'Indicaciones para la IA', 'Tema, enfoque, público y puntos a cubrir.'], ['intro', 'Introducción del artículo', 'Se publica tal cual y el artículo continúa desde ahí.']] as const).map(([v, label, hint]) => (
          <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)}
            className={`rounded-lg border px-3 py-2 text-left text-sm ${mode === v ? 'border-blue bg-blue/10 text-white' : 'border-line text-gray hover:text-white'}`}>
            <span className="block font-bold">{label}</span><span className="block text-xs text-muted">{hint}</span>
          </button>
        ))}
      </div>
      <label className="mt-4 block text-sm text-white" htmlFor="brief-text">{mode === 'prompt' ? 'Indicaciones' : 'Introducción'}</label>
      <textarea id="brief-text" className="input mt-1.5 min-h-40 resize-y py-3" maxLength={MAX} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={mode === 'prompt'
          ? 'Ej.: Escribe sobre cómo elegir un curso de Power BI para analistas de finanzas que nunca programaron. Compara cursos cortos vs. especializaciones, menciona cuánto tiempo semanal requieren y qué preguntar sobre el proyecto final.'
          : 'Ej.: Cada año miles de profesionales en Perú se preguntan si deben aprender Python o quedarse con Excel. La respuesta depende menos de la moda y más de lo que haces cada día en tu trabajo…'} />
      <div className="mt-1 flex justify-between text-xs text-muted"><span>Mínimo 20 caracteres.</span><span className="tnum">{text.length} / {MAX}</span></div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm text-gray">
          <span className="block text-white">Tema del blog</span>
          <select className="input mt-1.5 min-h-10 w-auto py-1.5 text-sm" value={pillar} onChange={(e) => setPillar(e.target.value as BlogPillar | '')}>
            {PILLAR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <button className="btn btn-accent btn-sm" disabled={!valid || !!busy || !data.ai.configured} onClick={now}>
          <Icon name="sparkle" size={15} /> {busy === 'brief-now' ? 'Escribiendo… (1-3 min)' : 'Generar y publicar ahora'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={!valid || !!busy} onClick={later}>Programar para la próxima publicación</button>
      </div>

      {data.queue.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="label-mono">En cola ({data.queue.length}) · se usan en orden, uno por publicación automática</h3>
          <ul className="mt-2 divide-y divide-line">
            {data.queue.map((b, i) => (
              <li key={b.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="text-xs text-muted">{i + 1}. {b.mode === 'intro' ? 'Introducción' : 'Indicaciones'}{b.pillar ? ` · ${PILLAR_OPTIONS.find((o) => o.value === b.pillar)?.label}` : ''}{b.attempts ? ` · ${b.attempts} intento(s) fallido(s)` : ''}</p>
                  <p className="line-clamp-2 text-gray">{b.text}</p>
                </div>
                <button className="btn btn-quiet btn-sm" disabled={!!busy} onClick={() => run(`q:${b.id}`, async () => { await removeBlogBrief(b.id); await reload(); })} aria-label="Quitar de la cola"><Icon name="trash" size={14} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
