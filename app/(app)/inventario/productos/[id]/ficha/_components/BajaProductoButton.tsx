'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { BajaReactivarButton } from '@/components/acciones/BajaReactivarButton'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { cambiarActivoProductoAction } from '@/app/(app)/inventario/_actions/productos'
import { mensajeDeError } from '@/lib/errores/mensajes'

export interface BajaProductoButtonProps {
  idProducto: string
  activo: boolean
  stockDisponible: number
}

/**
 * Botón de baja / reactivación en la ficha de producto (REQ-PBAJA-06).
 * Cuando el producto está activo y tiene stock disponible, abre un cuadro de
 * tres acciones para elegir si las unidades fueron error de carga o pérdida.
 * Sin stock o para reactivar, delega en `BajaReactivarButton`.
 */
export function BajaProductoButton({
  idProducto,
  activo,
  stockDisponible,
}: BajaProductoButtonProps) {
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()

  if (!activo || stockDisponible === 0) {
    return (
      <BajaReactivarButton
        activo={activo}
        onCambiar={(nuevoActivo) =>
          cambiarActivoProductoAction({ idProducto, activo: nuevoActivo })
        }
        confirmarBaja={{
          title: '¿Dar de baja el producto?',
          description:
            'Deja de aparecer al cargar ingresos, reservas, consignaciones y reglas de precio, y en las alertas de reposición. Podés reactivarlo cuando quieras.',
        }}
        toastBaja="Producto dado de baja"
        toastReactivar="Producto reactivado"
      />
    )
  }

  function darDeBaja(motivoStock: 'error_carga' | 'perdida') {
    start(async () => {
      const res = await cambiarActivoProductoAction({
        idProducto,
        activo: false,
        motivoStock,
        unidadesEsperadas: stockDisponible,
      })
      if (!res.ok) {
        toast.error('No se pudo actualizar', mensajeDeError(res.reason))
        return
      }
      setOpen(false)
      toast.success('Producto dado de baja')
      router.refresh()
    })
  }

  const unidadTexto = stockDisponible === 1 ? 'unidad' : 'unidades'

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} disabled={pending}>
        Dar de baja
      </Button>
      <Modal
        open={open}
        onClose={() => !pending && setOpen(false)}
        title="¿Seguro que querés dar de baja este producto?"
        footer={
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            Cancelar
          </Button>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Tiene <b className="text-text tabular-nums">{stockDisponible}</b> {unidadTexto} en
            stock. Al darlo de baja salen del inventario y no vuelven si después lo reactivás.
            Elegí qué pasó con ellas:
          </p>
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={pending}
              onClick={() => darDeBaja('error_carga')}
              className="w-full rounded-lg border border-line bg-card p-3.5 text-left transition hover:border-ink disabled:opacity-50"
            >
              <div className="text-sm font-medium text-text">Dar de baja: cargado por error</div>
              <p className="mt-0.5 text-xs text-muted">
                Las unidades nunca existieron o están duplicadas. No afecta tus estadísticas de
                ganancia.
              </p>
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => darDeBaja('perdida')}
              className="w-full rounded-lg border border-danger/40 bg-card p-3.5 text-left transition hover:border-danger disabled:opacity-50"
            >
              <div className="text-sm font-medium text-danger">
                Dar de baja y registrar como pérdida
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Las unidades existían y se perdieron o se rompieron. Su costo se resta de la
                ganancia de este mes.
              </p>
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}
