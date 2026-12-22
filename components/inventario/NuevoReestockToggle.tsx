'use client'

/** Toggle «Nuevo / Reestock» compartido por las pantallas de ingreso y remito. */
export function NuevoReestockToggle({
  esNuevo,
  onNuevo,
  onReestock,
}: {
  esNuevo: boolean
  onNuevo: () => void
  onReestock: () => void
}) {
  return (
    <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs">
      <button
        type="button"
        onClick={onNuevo}
        className={`px-3 py-1.5 font-medium transition-colors ${
          esNuevo ? 'bg-block text-block-ink' : 'text-muted hover:bg-card'
        }`}
      >
        Nuevo
      </button>
      <button
        type="button"
        onClick={onReestock}
        className={`px-3 py-1.5 font-medium transition-colors ${
          !esNuevo ? 'bg-block text-block-ink' : 'text-muted hover:bg-card'
        }`}
      >
        Reestock
      </button>
    </div>
  )
}
