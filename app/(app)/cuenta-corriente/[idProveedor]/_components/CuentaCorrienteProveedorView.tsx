'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Kpi } from '@/components/ui/Kpi'
import { useToast } from '@/components/ui/Toast'
import type { GrupoFacturaProveedor } from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type {
  CargoImputadoProveedor,
  PagoProveedorRow,
  ProveedorCondicionPagoRow,
  ResumenCuentaCorrienteMoneda,
} from '@/lib/types/cuenta-corriente'
import { MONEDA_LABEL } from '@/lib/types/moneda'
import type { CuentaDestinoRow } from '@/lib/types/ventas'
import { formatearMontoMoneda } from '@/lib/utils/moneda'
import { eliminarSaldoInicialProveedorAction } from '../../actions'
import { AnularPagoModal } from './AnularPagoModal'
import { CargosProveedorTable } from './CargosProveedorTable'
import { CondicionProveedorModal } from './CondicionProveedorModal'
import { PagosProveedorTable } from './PagosProveedorTable'
import { RegistrarPagoModal } from './RegistrarPagoModal'
import { SaldoInicialModal } from './SaldoInicialModal'

export function CuentaCorrienteProveedorView({
  proveedor,
  resumen,
  gruposFacturas,
  totalFacturas,
  paginaFacturas,
  pageSizeFacturas,
  cargosParaPagar,
  pagos,
  destinosPagos,
  totalPagos,
  paginaPagos,
  pageSizePagos,
  condicion,
  cotizacionVigente,
  cuentasDestino,
  fechaHoyIso,
  puedePagar,
  puedeEditar,
  puedeVerProveedor,
  puedeVerIngresos,
  backHref,
  fichaHref,
  volverHref,
}: {
  proveedor: { id_proveedor: string; nombre: string; activo: boolean }
  resumen: ResumenCuentaCorrienteMoneda[]
  gruposFacturas: GrupoFacturaProveedor[]
  totalFacturas: number
  paginaFacturas: number
  pageSizeFacturas: number
  cargosParaPagar: CargoImputadoProveedor[]
  pagos: PagoProveedorRow[]
  destinosPagos: Record<string, string>
  totalPagos: number
  paginaPagos: number
  pageSizePagos: number
  condicion: ProveedorCondicionPagoRow | null
  cotizacionVigente: number | null
  cuentasDestino: CuentaDestinoRow[]
  fechaHoyIso: string
  puedePagar: boolean
  puedeEditar: boolean
  puedeVerProveedor: boolean
  puedeVerIngresos: boolean
  backHref: string
  fichaHref: string
  /** URL de esta cuenta, para que el detalle del ingreso vuelva acá. */
  volverHref: string
}) {
  const router = useRouter()
  const toast = useToast()
  const [pendingEliminar, startEliminar] = useTransition()
  const [pagoModalOpen, setPagoModalOpen] = useState(false)
  const [condicionModalOpen, setCondicionModalOpen] = useState(false)
  const [saldoInicialOpen, setSaldoInicialOpen] = useState(false)
  const [pagoAAnular, setPagoAAnular] = useState<PagoProveedorRow | null>(null)
  const [saldoAEliminar, setSaldoAEliminar] = useState<string | null>(null)

  const kpis =
    resumen.length > 0
      ? resumen
      : [{ moneda: 'ARS' as const, saldo: 0, vencido: 0, sin_valorizar: 0 }]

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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={backHref}
            className="text-xs text-muted hover:text-ink hover:underline"
          >
            ← Volver
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-text">
              {proveedor.nombre}
            </h1>
            {!proveedor.activo && <Badge variant="warning">De baja</Badge>}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>
              Condición habitual:{' '}
              {!condicion || condicion.condicion_pago === 'contado'
                ? `Contado · ${MONEDA_LABEL[condicion?.moneda ?? 'ARS']}`
                : `Cuenta corriente · ${
                    condicion.plazo_dias
                      ? `${condicion.plazo_dias} días`
                      : 'Sin plazo'
                  } · ${MONEDA_LABEL[condicion.moneda]}`}
            </span>
            {puedeVerProveedor && (
              <Link
                href={fichaHref}
                className="text-ink hover:underline"
              >
                Ver ficha del proveedor
              </Link>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/cuenta-corriente/export?idProveedor=${proveedor.id_proveedor}`}
            className="inline-flex items-center rounded-md border border-control-line bg-transparent px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            Exportar Excel
          </a>
          {puedeEditar && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCondicionModalOpen(true)}
              >
                Condición habitual
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSaldoInicialOpen(true)}
              >
                Saldo inicial
              </Button>
            </>
          )}
          {puedePagar && (
            <Button size="sm" onClick={() => setPagoModalOpen(true)}>
              Registrar pago
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((k) => (
          <Kpi
            key={k.moneda}
            label={`Saldo ${MONEDA_LABEL[k.moneda]}`}
            value={`${formatearMontoMoneda(k.saldo, k.moneda)}${k.saldo < 0 ? ' (a favor)' : ''}`}
            variant={k.vencido > 0 ? 'alert' : 'default'}
            sub={
              <span>
                Vencido: {formatearMontoMoneda(k.vencido, k.moneda)}
                {k.sin_valorizar > 0
                  ? ` · ${k.sin_valorizar} sin valorizar`
                  : ''}
              </span>
            }
          />
        ))}
      </div>

      <CargosProveedorTable
        volverHref={volverHref}
        grupos={gruposFacturas}
        totalFacturas={totalFacturas}
        paginaFacturas={paginaFacturas}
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
        paginaPagos={paginaPagos}
        pageSizePagos={pageSizePagos}
        puedePagar={puedePagar}
        onAnular={setPagoAAnular}
      />

      <RegistrarPagoModal
        open={pagoModalOpen}
        onClose={() => setPagoModalOpen(false)}
        idProveedor={proveedor.id_proveedor}
        fechaHoyIso={fechaHoyIso}
        cotizacionVigente={cotizacionVigente}
        cuentasDestino={cuentasDestino}
        cargos={cargosParaPagar}
        resumen={resumen}
      />

      <AnularPagoModal
        pago={pagoAAnular}
        onClose={() => setPagoAAnular(null)}
      />

      <CondicionProveedorModal
        open={condicionModalOpen}
        onClose={() => setCondicionModalOpen(false)}
        idProveedor={proveedor.id_proveedor}
        condicionActual={condicion}
        fechaHoyIso={fechaHoyIso}
      />

      <SaldoInicialModal
        open={saldoInicialOpen}
        onClose={() => setSaldoInicialOpen(false)}
        idProveedor={proveedor.id_proveedor}
        fechaHoyIso={fechaHoyIso}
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
