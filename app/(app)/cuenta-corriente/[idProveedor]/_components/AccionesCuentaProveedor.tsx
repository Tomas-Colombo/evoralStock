'use client'

import { useState } from 'react'
import { BandAction } from '@/components/shell/BandAction'
import type {
  ProveedorCondicionPagoRow,
  ResumenCuentaCorrienteMoneda,
} from '@/lib/types/cuenta-corriente'
import type { CuentaDestinoRow } from '@/lib/types/ventas'
import { CondicionProveedorModal } from './CondicionProveedorModal'
import { RegistrarPagoModal } from './RegistrarPagoModal'
import { SaldoInicialModal } from './SaldoInicialModal'

type ModalAbierto = 'pago' | 'saldo-inicial' | 'condicion' | null

/** Columna de acciones de la franja, con los modales que abre cada una. */
export function AccionesCuentaProveedor({
  idProveedor,
  fechaHoyIso,
  cotizacionVigente,
  cuentasDestino,
  resumen,
  condicion,
  puedePagar,
  puedeEditar,
}: {
  idProveedor: string
  fechaHoyIso: string
  cotizacionVigente: number | null
  cuentasDestino: CuentaDestinoRow[]
  resumen: ResumenCuentaCorrienteMoneda[]
  condicion: ProveedorCondicionPagoRow | null
  puedePagar: boolean
  puedeEditar: boolean
}) {
  const [abierto, setAbierto] = useState<ModalAbierto>(null)
  const cerrar = () => setAbierto(null)

  return (
    <>
      {puedePagar && (
        <BandAction
          tone="primary"
          title="Registrar pago"
          description="En pesos o dólares, a cuenta o a una factura."
          onClick={() => setAbierto('pago')}
        />
      )}
      {puedeEditar && (
        <>
          <BandAction
            title="Condición habitual"
            description="Plazo y moneda de las compras nuevas"
            onClick={() => setAbierto('condicion')}
          />
          <BandAction
            title="Saldo inicial"
            description="Deuda anterior a usar el sistema"
            onClick={() => setAbierto('saldo-inicial')}
          />
        </>
      )}

      <RegistrarPagoModal
        open={abierto === 'pago'}
        onClose={cerrar}
        idProveedor={idProveedor}
        fechaHoyIso={fechaHoyIso}
        cotizacionVigente={cotizacionVigente}
        cuentasDestino={cuentasDestino}
        resumen={resumen}
      />
      <CondicionProveedorModal
        open={abierto === 'condicion'}
        onClose={cerrar}
        idProveedor={idProveedor}
        condicionActual={condicion}
      />
      <SaldoInicialModal
        open={abierto === 'saldo-inicial'}
        onClose={cerrar}
        idProveedor={idProveedor}
        fechaHoyIso={fechaHoyIso}
      />
    </>
  )
}
