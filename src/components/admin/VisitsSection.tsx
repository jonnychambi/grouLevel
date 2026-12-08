import { useCallback, useEffect, useState } from 'react';
import { fetchVisit, fetchVisits, type VisitRow, type VisitStep, type VisitsReport } from '../../services/adminApi';
import { Icon, type IconName } from '../ui/Icon';

const num = (n: number) => n.toLocaleString('es-PE');
const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const secs = (s: number) => {
  s = Math.max(0, Math.round(s));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim() : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
};
const dur = (a: string, b: string) => secs((Date.parse(b) - Date.parse(a)) / 1000);

/** Cómo se muestra cada tipo de paso del recorrido. */
const STEP: Record<string, { icon: IconName; text: (s: VisitStep) => string }> = {
  page: { icon: 'file', text: (s) => `Vio ${s.label || s.path}` },
  view: { icon: 'book', text: (s) => `Abrió la ficha de ${s.course ?? 'un programa'}` },
  compare: { icon: 'compare', text: (s) => `Agregó a comparar: ${s.course ?? 'un programa'}` },
  favorite: { icon: 'heart', text: (s) => `Guardó en favoritos: ${s.course ?? 'un programa'}` },
  outbound: { icon: 'external', text: (s) => `Fue a la web de ${s.institution ?? 'la institución'} (${s.course ?? 'programa'})` },
  lead_open: { icon: 'target', text: (s) => `Abrió el formulario de información de ${s.course ?? 'un programa'}` },
  lead: { icon: 'target', text: (s) => `${s.label}${s.course ? `: ${s.course}` : ''}` },
  share: { icon: 'share', text: (s) => `Compartió ${s.course ?? 'un programa'}` },
  institution_view: { icon: 'building', text: (s) => `Vio la institución ${s.institution ?? ''}` }
};
const stepOf = (s: VisitStep) => STEP[s.type] ?? { icon: 'sparkle' as IconName, text: (x: VisitStep) => `${x.label}${x.course ? `: ${x.course}` : ''}` };

/** Recorrido por visita: solo de quienes aceptaron las cookies analíticas. */
export function VisitsSection({ days, onError }: { days: number; onError: (e: unknown) => void }) {
  const [data, setData] = useState<VisitsReport | null>(null);
  const [leadsOnly, setLeadsOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<string, VisitStep[]>>({});
  const [limit, setLimit] = useState(30);
  const span = Math.min(days, 180);

  const load = useCallback(async () => {
    try {
      setData(await fetchVisits({ days: span, leads: leadsOnly }));
    } catch (e) {
      onError(e);
    }
  }, [span, leadsOnly, onError]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (v: VisitRow) => {
    if (open === v.id) return setOpen(null);
    setOpen(v.id);
    if (!steps[v.id]) {
      try {
        const { events } = await fetchVisit(v.id);
        setSteps((s) => ({ ...s, [v.id]: events }));
      } catch (e) {
        onError(e);
      }
    }
  };
  const s = data?.summary;

  return (
    <section className="mt-10" aria-labelledby="visits-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-3xl">
          <h2 id="visits-title" className="text-lg text-white">Visitas por usuario</h2>
          <p className="mt-1 text-sm text-gray">
            Qué hizo cada visitante durante su visita, paso a paso. Solo aparecen quienes aceptaron las cookies analíticas; se identifican con un código
            aleatorio del navegador (sin IP). Si dejó una solicitud, se muestra su nombre. Se borra a los 180 días.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray">
          <input type="checkbox" className="accent-[#2457E8]" checked={leadsOnly} onChange={(e) => setLeadsOnly(e.target.checked)} /> Solo visitas con solicitud
        </label>
      </div>

      {s && (
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Visitas', num(s.visits)], ['Visitantes', num(s.visitors)], ['Páginas por visita', s.avg_pages.toFixed(1)], ['Duración media', secs(s.avg_seconds)]
          ].map(([k, v]) => <div key={k} className="card p-4"><dt className="text-xs text-gray">{k}</dt><dd className="tnum mt-1 text-xl text-white">{v}</dd></div>)}
        </dl>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-line">
        {!data ? <div className="skeleton m-3 h-24" /> : !data.visits.length ? (
          <p className="p-4 text-sm text-gray">Aún no hay visitas registradas en este período. Se registran desde ahora, solo de quienes aceptan las cookies analíticas en el aviso del sitio.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.visits.slice(0, limit).map((v) => (
              <li key={v.id}>
                <button onClick={() => void toggle(v)} aria-expanded={open === v.id} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-raise/50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-white">
                      {v.lead ? <>{v.lead.name ?? 'Lead'} <span className="text-xs text-pos">· dejó solicitud</span></> : <>Visitante {v.visitor}</>}
                      {v.visitor_sessions > 1 && <span className="text-xs text-muted"> · {v.visitor_sessions} visitas</span>}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {when(v.started_at)} · {dur(v.started_at, v.last_at)} · {v.channel || 'Directo'}{v.source ? ` (${v.source})` : ''}{v.campaign ? ` · ${v.campaign}` : ''} · {[v.city, v.country].filter(Boolean).join(', ') || 'Ubicación no identificada'} · {v.device}
                    </span>
                    <span className="block truncate text-xs text-gray">Entró por {v.landing}</span>
                  </span>
                  <span className="tnum text-sm text-gray">{num(v.pages)} págs · {num(v.actions)} acciones</span>
                  <Icon name={open === v.id ? 'chevron-up' : 'chevron-down'} size={16} className="text-muted" />
                </button>
                {open === v.id && (
                  <div className="border-t border-line bg-surface px-4 py-3">
                    {v.lead?.email && <p className="mb-2 text-xs text-gray">Contacto del lead: {v.lead.email} (ver en Leads)</p>}
                    {!steps[v.id] ? <div className="skeleton h-16" /> : (
                      <ol className="space-y-2">
                        {steps[v.id].map((st, i) => {
                          const k = stepOf(st);
                          return (
                            <li key={i} className="flex gap-3 text-sm">
                              <span className="tnum w-20 shrink-0 text-xs text-muted">{clock(st.at)}</span>
                              <Icon name={k.icon} size={15} className="mt-0.5 shrink-0 text-cyan" />
                              <span className="min-w-0 text-gray">
                                {k.text(st)}
                                {st.type === 'page' && st.label && <span className="block truncate text-xs text-muted">{st.path}</span>}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {data && data.visits.length > limit && <button className="w-full border-t border-line py-2 text-sm text-blue-soft hover:text-white" onClick={() => setLimit((l) => l + 50)}>Ver más ({num(data.visits.length - limit)})</button>}
      </div>
    </section>
  );
}
