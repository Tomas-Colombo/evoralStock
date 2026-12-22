'use client'

/** Lista de renglones de un PDF que el parser no pudo interpretar. */
export function AdvertenciasPdf({
  advertencias,
  titulo = 'Renglones que no pude interpretar',
}: {
  advertencias: string[]
  titulo?: string
}) {
  if (advertencias.length === 0) return null
  return (
    <div className="rounded-md border border-border bg-card-2 p-3 text-xs text-muted">
      <div className="mb-1 font-medium text-text">
        {titulo} ({advertencias.length}):
      </div>
      <ul className="list-disc space-y-0.5 pl-4">
        {advertencias.map((a, i) => (
          <li key={i} className="font-mono">
            {a}
          </li>
        ))}
      </ul>
    </div>
  )
}
