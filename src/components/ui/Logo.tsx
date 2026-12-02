/**
 * Firma Groulevel (Brandbook v1.0): isotipo de tres niveles ascendentes (aprendizaje, decisión y evolución)
 * + wordmark "groulevel" en minúsculas, Lato Heavy. Las barras usan --color-logo: azul eléctrico sobre fondos
 * claros y lima sobre Midnight (.theme-dark). Área de seguridad: el ancho de una barra.
 */
export function GMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="14" width="5.5" height="9" fill="var(--color-logo)" />
      <rect x="9.25" y="8" width="5.5" height="15" fill="var(--color-logo)" />
      <rect x="17.5" y="1" width="5.5" height="22" fill="var(--color-logo)" />
    </svg>
  );
}

export function Logo({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-end gap-[0.3em] font-black leading-none text-white ${className}`} style={{ fontSize: size, letterSpacing: '-0.01em' }}>
      <GMark size={Math.round(size * 0.95)} className="mb-[0.12em]" />
      groulevel
    </span>
  );
}
