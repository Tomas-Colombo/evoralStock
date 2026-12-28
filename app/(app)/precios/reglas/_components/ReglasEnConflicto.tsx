'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { ALCANCE_LABEL, type AlcanceRegla, type ConflictoRegla, type ConflictosReglaResult } from '@/lib/types/precios'

const ORDEN_ALCANCE: AlcanceRegla[] = ['producto', 'categoria', 'proveedor', 'global']

const ALCANCE_PLURAL: Record<AlcanceRegla, [string, string]> = {
  producto: ['regla de producto', 'reglas de producto'],
  categoria: ['regla de categoría', 'reglas de categoría'],
  proveedor: ['regla de proveedor', 'reglas de proveedor'],
  global: ['regla global', 'reglas globales'],
}

const productosTexto = (n: number) => (n === 1 ? '1 producto' : `${n} productos`)

/**
 * Una línea por alcance con cuántas reglas y productos: con muchas reglas por
 * producto, listarlas todas inline estiraba el formulario sin fin.
 */
function Resumen({ titulo, items }: { titulo: string; items: ConflictoRegla[] }) {
  const porAlcance = ORDEN_ALCANCE.flatMap((a) => {
    const deEste = items.filter((c) => c.regla.alcance === a)
    if (deEste.length === 0) return []
    const productos = deEste.reduce((t, c) => t + c.productos, 0)
    return [{ alcance: a, reglas: deEste.length, productos }]
  })
  return (
    <div>
      <p className="text-xs font-medium text-muted">{titulo}</p>
      <ul className="mt-1 space-y-0.5">
        {porAlcance.map((g) => (
          <li key={g.alcance}>
            <span className="text-ink">
              {g.reglas} {ALCANCE_PLURAL[g.alcance][g.reglas === 1 ? 0 : 1]}
            </span>{' '}
            <span className="text-xs text-muted">({productosTexto(g.productos)})</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Detalle({ titulo, items }: { titulo: string; items: ConflictoRegla[] }) {
  if (items.length === 0) return null
  return (
    <section>
      <h3 className="text-sm font-medium text-text">{titulo}</h3>
      <ul className="mt-2 divide-y divide-border rounded-md border border-border">
        {items.map((c) => (
          <li key={c.regla.id} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
            <span className="text-ink">{c.regla.nombre}</span>
            <span className="shrink-0 text-xs text-muted">
              {ALCANCE_LABEL[c.regla.alcance]} · {productosTexto(c.productos)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** `conflictos` null = alcance por proveedor, donde no se puede calcular antes de crear. */
export function ReglasEnConflicto({
  conflictos,
  error,
  onRetry,
}: {
  conflictos?: ConflictosReglaResult
  error?: string | null
  onRetry?: () => void
}) {
  const [detalleAbierto, setDetalleAbierto] = useState(false)

  if (error) {
    return (
      <div className="space-y-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm">
        <p className="text-danger">{mensajeDeError(error)}</p>
        {onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        )}
      </div>
    )
  }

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
          {conflictos.pisa.length > 0 && <Resumen titulo="Reemplaza a" items={conflictos.pisa} />}
          {conflictos.laPisan.length > 0 && (
            <Resumen titulo="Le siguen ganando (son más específicas)" items={conflictos.laPisan} />
          )}
          <Button variant="ghost" size="sm" onClick={() => setDetalleAbierto(true)}>
            Ver detalle
          </Button>
          <Modal
            open={detalleAbierto}
            title="Reglas en conflicto"
            onClose={() => setDetalleAbierto(false)}
          >
            <div className="max-h-[60vh] space-y-4 overflow-y-auto">
              <Detalle titulo="Reemplaza a" items={conflictos.pisa} />
              <Detalle titulo="Le siguen ganando (son más específicas)" items={conflictos.laPisan} />
            </div>
          </Modal>
        </>
      )}
    </div>
  )
}
