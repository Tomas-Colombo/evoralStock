'use client'

import { NuevoProveedorModal } from '@/components/inventario/NuevoProveedorModal'
import type { CondicionHabitual } from '@/lib/types/cuenta-corriente'
import type { CategoriaRow, ProveedorRow, TipoProveedor } from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { ConfirmarIngresoDialog, type FilaConfirmarIngreso } from './ConfirmarIngresoDialog'
import { NuevaCategoriaModal } from './NuevaCategoriaModal'

export function ModalesNuevoIngreso({
  proveedorOpen,
  onCloseProveedor,
  onProveedorCreado,
  tiposProveedor,
  puedeEditarCuentaCorriente,
  nuevaCatOpen,
  onCloseNuevaCat,
  onCategoriaCreada,
  confirmOpen,
  totalUnidades,
  puedeActualizarPrecio,
  puedeCargarCostos,
  idProveedor,
  agregarAIngresoId,
  moneda,
  filasConfirmar,
  pending,
  previewRefresh,
  onConfirmar,
  onCancelConfirmar,
}: {
  proveedorOpen: boolean
  onCloseProveedor: () => void
  onProveedorCreado: (p: ProveedorRow, habitual: CondicionHabitual | null) => void
  tiposProveedor: readonly TipoProveedor[]
  puedeEditarCuentaCorriente: boolean
  nuevaCatOpen: boolean
  onCloseNuevaCat: () => void
  onCategoriaCreada: (cat: CategoriaRow) => void
  confirmOpen: boolean
  totalUnidades: number
  puedeActualizarPrecio: boolean
  puedeCargarCostos: boolean
  idProveedor: string | null
  agregarAIngresoId: string | null
  moneda: Moneda
  filasConfirmar: FilaConfirmarIngreso[]
  pending: boolean
  previewRefresh: number
  onConfirmar: (opts: { actualizarPrecio: boolean; huellaPrecios: string | null }) => void
  onCancelConfirmar: () => void
}) {
  return (
    <>
      <NuevoProveedorModal
        open={proveedorOpen}
        onClose={onCloseProveedor}
        onCreated={onProveedorCreado}
        tiposPermitidos={tiposProveedor}
        puedeConfigurarCondicion={puedeEditarCuentaCorriente}
      />

      <NuevaCategoriaModal
        open={nuevaCatOpen}
        onClose={onCloseNuevaCat}
        onCreated={onCategoriaCreada}
      />

      <ConfirmarIngresoDialog
        open={confirmOpen}
        totalUnidades={totalUnidades}
        puedeActualizarPrecio={puedeActualizarPrecio}
        puedeCargarCostos={puedeCargarCostos}
        idProveedor={idProveedor}
        agregarAIngresoId={agregarAIngresoId}
        moneda={moneda}
        filas={filasConfirmar}
        pending={pending}
        refreshSignal={previewRefresh}
        onConfirm={onConfirmar}
        onCancel={onCancelConfirmar}
      />
    </>
  )
}
