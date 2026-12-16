'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Button, buttonClassName } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/useConfirm'
import { aplicarReglaAction, bajaReglaAction } from '@/app/(app)/precios/_actions/reglas'
import type { ImpactoReglaCategoria } from '@/lib/types/precios'
import { PARAM_IMPACTO } from '../impactoEnUrl'

export interface ImpactoReglaDialogProps {
  idRegla: string
  impacto: ImpactoReglaCategoria[]
  puedeAplicar: boolean
  puedeDeshacer: boolean
  puedeVerCostos: boolean
  /** Cerrar desde el botón: el padre pasa `pedirCierre` de `useCierreImpacto`. */
  onClose: () => void
  /** Avisa al padre que los precios se aplicaron, para no advertir al cerrar. */
  onAplicada?: () => void
  /** Cierre sin advertencia tras deshacer: la regla ya no existe. Default `onClose`. */
  onDeshecha?: () => void
  /**
   * Ruta de la pantalla que abrió el cuadro. Viaja a Control como `?from` para
   * que su flecha de volver reabra el cuadro (vía `?impacto=`), igual que "atrás".
   */
  volverA?: string
}

/** Hay precios que la regla cambiaría y nadie aplicó todavía. */
function hayPreciosSinAplicar(impacto: ImpactoReglaCategoria[], puedeVerCostos: boolean) {
  const productos = impacto.reduce((sum, c) => sum + c.productos, 0)
  if (productos === 0) return false
  // Sin ver_costos no se sabe cuántos cambian: se advierte igual.
  return puedeVerCostos ? impacto.reduce((sum, c) => sum + (c.cambian ?? 0), 0) > 0 : true
}

/**
 * Cerrar el cuadro de impacto sin aplicar deja la regla guardada y los precios
 * viejos: antes se cerraba sin avisar y la clienta creía que ya estaba. Lo usan
 * los dos padres (modal y página) para cubrir también la ×, Escape y el fondo.
 */
export function useCierreImpacto(input: {
  idRegla: string | null
  impacto: ImpactoReglaCategoria[]
  puedeVerCostos: boolean
  onClose: () => void
}): { pedirCierre: () => Promise<void>; marcarAplicada: () => void; dialogo: ReactNode } {
  const { idRegla, impacto, puedeVerCostos, onClose } = input
  const [confirm, dialogo] = useConfirm()
  const [aplicadaId, setAplicadaId] = useState<string | null>(null)

  async function pedirCierre() {
    const sinAplicar =
      idRegla != null && aplicadaId !== idRegla && hayPreciosSinAplicar(impacto, puedeVerCostos)
    if (
      sinAplicar &&
      !(await confirm({
        title: '¿Seguro que querés cerrar?',
        description:
          'La regla no se va a aplicar, pero queda guardada. Para aplicarla, andá a Precios y Cuentas > Control de precios y actualizá los precios ahí.',
        confirmLabel: 'Cerrar',
        cancelLabel: 'Volver',
      }))
    ) {
      return
    }
    onClose()
  }

  return { pedirCierre, marcarAplicada: () => setAplicadaId(idRegla), dialogo }
}

export function ImpactoReglaDialog({
  idRegla,
  impacto,
  puedeAplicar,
  puedeDeshacer,
  puedeVerCostos,
  onClose,
  onAplicada,
  onDeshecha,
  volverA,
}: ImpactoReglaDialogProps) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [loading, setLoading] = useState(false)
  const [aplicada, setAplicada] = useState(false)
  const { errorGeneral, limpiarErrores, aplicarFallo } = useErroresDeFormulario()

  const totalProductos = impacto.reduce((sum, c) => sum + c.productos, 0)
  const totalCambian = impacto.reduce((sum, c) => sum + (c.cambian ?? 0), 0)
  const totalSinCosto = impacto.reduce((sum, c) => sum + (c.sin_costo ?? 0), 0)

  // Al reabrir el cuadro después de aplicar, el impacto recalculado da cambian = 0.
  const yaAplicada = aplicada || (puedeVerCostos && totalProductos > 0 && totalCambian === 0)
  const puedeMostrarAplicar = puedeAplicar && puedeVerCostos && totalCambian > 0 && !yaAplicada

  async function handleAplicar() {
    if (loading) return
    limpiarErrores()
    setLoading(true)
    try {
      const res = await aplicarReglaAction(idRegla)
      if (!res.ok) {
        aplicarFallo(res)
        return
      }
      const n = res.data?.recalculados ?? 0
      toast.success(`${n} ${n === 1 ? 'producto recalculado' : 'productos recalculados'}`)
      setAplicada(true)
      onAplicada?.()
    } finally {
      setLoading(false)
    }
  }

  async function handleDeshacer() {
    if (loading) return
    const ok = await confirm({
      title: '¿Deshacer la regla?',
      description: 'La regla se borra y deja de aplicarse. Los precios ya guardados no cambian.',
      confirmLabel: 'Deshacer regla',
      cancelLabel: 'Volver',
      variant: 'danger',
    })
    if (!ok) return
    limpiarErrores()
    setLoading(true)
    try {
      const res = await bajaReglaAction(idRegla)
      if (!res.ok) {
        aplicarFallo(res)
        return
      }
      toast.success('Regla deshecha')
      ;(onDeshecha ?? onClose)()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {totalProductos === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card-2 p-4 text-sm">
          <p className="font-medium text-text">Esta regla no cambia ningún precio ahora</p>
          <p className="mt-1 text-muted">
            Puede estar tapada por otra regla más específica o tener una vigencia futura.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-card-2 p-3">
            <ul className="space-y-1.5 text-sm">
              {impacto.map((c, i) => (
                <li key={c.id_categoria ?? `sin-cat-${i}`} className="text-text">
                  {puedeVerCostos
                    ? `${c.categoria_nombre} — ${c.productos} ${c.productos === 1 ? 'producto' : 'productos'} (suben ${c.suben ?? 0}, bajan ${c.bajan ?? 0})`
                    : `${c.categoria_nombre} — ${c.productos} ${c.productos === 1 ? 'producto pasa' : 'productos pasan'} a esta regla`}
                </li>
              ))}
            </ul>
          </div>

          {!puedeVerCostos && (
            <p className="text-xs text-muted">
              Otra persona con permiso para ver costos puede aplicar los precios desde Control.
            </p>
          )}

          {puedeVerCostos && totalSinCosto > 0 && (
            <p className="text-xs text-muted">
              {totalSinCosto}{' '}
              {totalSinCosto === 1
                ? 'producto no tiene costo y no se va a recalcular.'
                : 'productos no tienen costo y no se van a recalcular.'}
            </p>
          )}
        </div>
      )}

      {yaAplicada ? (
        <p className="text-sm font-medium text-text">
          Precios aplicados: los productos de esta regla ya tienen el precio nuevo.
        </p>
      ) : (
        <p className="text-xs text-muted">
          La regla queda guardada y los precios sin aplicar.
        </p>
      )}

      <FormError message={errorGeneral} />

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
        {puedeDeshacer && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={loading}
            onClick={handleDeshacer}
          >
            Deshacer regla
          </Button>
        )}

        {loading ? (
          <Button type="button" variant="secondary" size="sm" disabled>
            Ver detalle
          </Button>
        ) : (
          <Link
            // Con costos visibles abre solo lo que falta aplicar; sin ellos el
            // filtro no existe y Control muestra todos los productos de la regla.
            href={`/precios/control?regla=${idRegla}${
              puedeVerCostos ? '&filtro=regla-no-aplicada' : ''
            }${
              volverA ? `&from=${encodeURIComponent(`${volverA}?${PARAM_IMPACTO}=${idRegla}`)}` : ''
            }`}
            className={buttonClassName('secondary', 'sm')}
          >
            Ver detalle
          </Link>
        )}

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={onClose}
        >
          Cerrar
        </Button>

        {puedeMostrarAplicar && (
          <Button
            type="button"
            size="sm"
            disabled={loading}
            onClick={handleAplicar}
          >
            Aplicar a {totalCambian} {totalCambian === 1 ? 'producto' : 'productos'}
          </Button>
        )}
      </div>
      {confirmDialog}
    </div>
  )
}
