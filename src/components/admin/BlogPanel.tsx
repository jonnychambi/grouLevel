import { useCallback, useEffect, useState } from 'react';
import { fetchBlogAdmin, generateBlogPost, saveBlogSettings, setBlogPostStatus, type BlogAdmin } from '../../services/adminApi';
import { Icon } from '../ui/Icon';

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');

/** Blog: publicación automática cada N días, artículos publicados y generación manual. */
export function BlogPanel({ onError, onNotice }: { onError: (e: unknown) => void; onNotice: (text: string) => void }) {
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
