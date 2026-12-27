'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import type { GrupoFacturaProveedor } from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import type { FiltrosCuentaProveedor } from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type { PagoProveedorRow } from '@/lib/types/cuenta-corriente'
import { eliminarSaldoInicialProveedorAction } from '../../actions'
import { AnularPagoModal } from './AnularPagoModal'
import { CargosProveedorTable } from './CargosProveedorTable'
import { PagosProveedorTable } from './PagosProveedorTable'

export function CuentaCorrienteProveedorView({
  idProveedor,
  volverHref,
  filtros,
  gruposFacturas,
  totalFacturas,
  pageSizeFacturas,
  pagos,
  destinosPagos,
  totalPagos,
  pageSizePagos,
  puedePagar,
  puedeEditar,
  puedeVerIngresos,
}: {
  idProveedor: string
  /** URL de esta cuenta, para que el detalle del ingreso vuelva acá. */
  volverHref: string
  filtros: FiltrosCuentaProveedor
  gruposFacturas: GrupoFacturaProveedor[]
  totalFacturas: number
  pageSizeFacturas: number
  pagos: PagoProveedorRow[]
  destinosPagos: Record<string, string>
  totalPagos: number
  pageSizePagos: number
  puedePagar: boolean
  puedeEditar: boolean
  puedeVerIngresos: boolean
}) {
  const router = useRouter()
  const toast = useToast()
  const [pendingEliminar, startEliminar] = useTransition()
  const [pagoAAnular, setPagoAAnular] = useState<PagoProveedorRow | null>(null)
  const [saldoAEliminar, setSaldoAEliminar] = useState<string | null>(null)

  function confirmarEliminarSaldoInicial() {
    if (!saldoAEliminar) return
    const idCargo = saldoAEliminar
    startEliminar(async () => {
      const res = await eliminarSaldoInicialProveedorAction({ idCargo })
      setSaldoAEliminar(null)
      if (!res.ok) {
        toast.error('No se pudo eliminar', mensajeDeError(res.reason))
        return
      }
      toast.success('Saldo inicial eliminado')
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <CargosProveedorTable
        exportHref={`/api/cuenta-corriente/export?idProveedor=${idProveedor}`}
        volverHref={volverHref}
        grupos={gruposFacturas}
        totalFacturas={totalFacturas}
        filtros={filtros}
        pageSizeFacturas={pageSizeFacturas}
        puedeEditar={puedeEditar}
        puedeVerIngresos={puedeVerIngresos}
        pendingEliminar={pendingEliminar}
        onEliminarSaldoInicial={setSaldoAEliminar}
      />

      <PagosProveedorTable
        pagos={pagos}
        destinosPagos={destinosPagos}
        totalPagos={totalPagos}
        filtros={filtros}
        pageSizePagos={pageSizePagos}
        puedePagar={puedePagar}
        onAnular={setPagoAAnular}
      />

      <AnularPagoModal
        pago={pagoAAnular}
        onClose={() => setPagoAAnular(null)}
      />

      <ConfirmDialog
        open={Boolean(saldoAEliminar)}
        title="Eliminar saldo inicial"
        description="Se eliminará el saldo inicial cargado. Si ya tenía pagos aplicados o el saldo quedaría negativo, no se podrá eliminar."
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        variant="danger"
        onConfirm={confirmarEliminarSaldoInicial}
        onCancel={() => setSaldoAEliminar(null)}
      />
    </div>
  )
}
