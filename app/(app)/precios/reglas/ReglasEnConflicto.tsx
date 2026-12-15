import { ALCANCE_LABEL } from '@/lib/types/precios'
import type { Conflicto, conflictosDeReglaMargen } from '@/lib/precios/conflictosRegla'

const productosTexto = (n: number) => (n === 1 ? '1 producto' : `${n} productos`)

function Lista({ titulo, items }: { titulo: string; items: Conflicto[] }) {
  return (
    <div>
      <p className="text-xs font-medium text-muted">{titulo}</p>
      <ul className="mt-1 space-y-0.5">
        {items.map((c) => (
          <li key={c.regla.id}>
            <span className="text-ink">{c.regla.nombre}</span>{' '}
            <span className="text-xs text-muted">
              ({ALCANCE_LABEL[c.regla.alcance]} · {productosTexto(c.productos)})
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** `conflictos` null = alcance por proveedor, donde no se puede calcular antes de crear. */
export function ReglasEnConflicto({
  conflictos,
}: {
  conflictos: ReturnType<typeof conflictosDeReglaMargen>
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-card-2 p-3 text-sm">
      {conflictos == null ? (
        <p className="text-xs text-muted">
          Con alcance por proveedor no se puede saber antes de crearla qué reglas reemplaza: lo
          vas a ver en la confirmación de impacto.
        </p>
      ) : conflictos.pisa.length === 0 && conflictos.laPisan.length === 0 ? (
        <p className="text-xs text-muted">No reemplaza a ninguna regla de margen vigente.</p>
      ) : (
        <>
          {conflictos.pisa.length > 0 && (
            <Lista titulo="Reemplaza a" items={conflictos.pisa} />
          )}
          {conflictos.laPisan.length > 0 && (
            <Lista titulo="Le siguen ganando (son más específicas)" items={conflictos.laPisan} />
          )}
        </>
      )}
    </div>
  )
}
