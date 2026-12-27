'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { calcularAplicacionPago } from '@/lib/cuenta-corriente/dominio/pago'
import { mensajeDeError } from '@/lib/errores/mensajes'
import {
  MEDIOS_PAGO_PROVEEDOR,
  type CargoImputadoProveedor,
  type ResumenCuentaCorrienteMoneda,
} from '@/lib/types/cuenta-corriente'
import { MONEDAS, MONEDA_LABEL, type Moneda } from '@/lib/types/moneda'
import type { CuentaDestinoRow } from '@/lib/types/cobros'
import { formatearMontoMoneda } from '@/lib/utils/moneda'
import {
  buscarCargosPendientesAction,
  registrarPagoProveedorAction,
} from '../../actions'

interface Props {
  open: boolean
  onClose: () => void
  idProveedor: string
  fechaHoyIso: string
  cotizacionVigente: number | null
  cuentasDestino: CuentaDestinoRow[]
  resumen: ResumenCuentaCorrienteMoneda[]
}

export function RegistrarPagoModal(props: Props) {
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title="Registrar pago a proveedor"
      size="lg"
    >
      {props.open && <RegistrarPagoForm {...props} />}
    </Modal>
  )
}

function RegistrarPagoForm({
  onClose,
  idProveedor,
  fechaHoyIso,
  cotizacionVigente,
  cuentasDestino,
  resumen,
}: Omit<Props, 'open'>) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const monedaInicial: Moneda = resumen.find((r) => r.saldo > 0)?.moneda ?? 'ARS'
  const [idOperacion] = useState(() => crypto.randomUUID())
  const [fecha, setFecha] = useState(fechaHoyIso)
  const [monedaDeuda, setMonedaDeuda] = useState<Moneda>(monedaInicial)
  const [monedaEntrega, setMonedaEntrega] = useState<Moneda>(monedaInicial)
  const [montoStr, setMontoStr] = useState('')
  const [cotizacionStr, setCotizacionStr] = useState(
    cotizacionVigente ? String(cotizacionVigente) : '',
  )
  const [medioPago, setMedioPago] = useState<string>('efectivo')
  const [idCuentaDestino, setIdCuentaDestino] = useState('')
  const [referencia, setReferencia] = useState('')
  // Se guarda el cargo entero: al buscar otro remito, el elegido puede salir de la lista.
  const [cargoElegido, setCargoElegido] = useState<CargoImputadoProveedor | null>(null)
  const [busquedaRemito, setBusquedaRemito] = useState('')
  const [encontrados, setEncontrados] = useState<{
    clave: string
    cargos: CargoImputadoProveedor[]
    hayMas: boolean
  } | null>(null)

  const remito = busquedaRemito.trim()
  const claveBusqueda = `${monedaDeuda}::${remito}`
  const cargandoCargos = encontrados?.clave !== claveBusqueda

  useEffect(() => {
    let vigente = true
    const timer = setTimeout(
      async () => {
        const res = await buscarCargosPendientesAction({
          idProveedor,
          moneda: monedaDeuda,
          remito,
        }).catch(() => ({ ok: false as const, reason: 'error-desconocido' }))
        // Una respuesta vieja no debe pisar la de una búsqueda más nueva.
        if (!vigente) return
        if (!res.ok) setError(mensajeDeError(res.reason))
        setEncontrados({
          clave: claveBusqueda,
          cargos: (res.ok && res.data?.cargos) || [],
          hayMas: Boolean(res.ok && res.data?.hayMas),
        })
      },
      remito ? 300 : 0,
    )
    return () => {
      vigente = false
      clearTimeout(timer)
    }
  }, [idProveedor, monedaDeuda, remito, claveBusqueda])

  const requiereCotizacion = !(monedaDeuda === 'ARS' && monedaEntrega === 'ARS')
  const montoEntrega = Number(montoStr) || 0
  const cotizacion = requiereCotizacion ? (Number(cotizacionStr) || null) : null

  const preview = useMemo(
    () =>
      calcularAplicacionPago({
        monedaDeuda,
        monedaEntrega,
        montoEntrega,
        cotizacion,
      }),
    [monedaDeuda, monedaEntrega, montoEntrega, cotizacion],
  )

  const cargosEncontrados = cargandoCargos ? [] : encontrados.cargos
  const cargosDisponibles =
    cargoElegido && !cargosEncontrados.some((c) => c.id_cargo === cargoElegido.id_cargo)
      ? [cargoElegido, ...cargosEncontrados]
      : cargosEncontrados
  const mostrarBusqueda = Boolean(remito) || Boolean(encontrados?.hayMas)

  const saldoActualMoneda =
    resumen.find((r) => r.moneda === monedaDeuda)?.saldo ?? 0
  const superaSaldoMoneda =
    preview.montoAplicado > 0 &&
    (saldoActualMoneda <= 0 || preview.montoAplicado > saldoActualMoneda)
  const superaSoloFactura =
    !superaSaldoMoneda &&
    preview.montoAplicado > 0 &&
    Boolean(cargoElegido && preview.montoAplicado > cargoElegido.resta)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await registrarPagoProveedorAction({
        idProveedor,
        fecha,
        monedaDeuda,
        monedaEntrega,
        montoEntrega,
        cotizacion,
        medioPago,
        idCuentaDestino: idCuentaDestino || null,
        referencia: referencia.trim() || null,
        idCargo: cargoElegido?.id_cargo ?? null,
        idOperacion,
      })
      if (!res.ok) {
        setError(mensajeDeError(res.reason))
        return
      }
      toast.success('Pago registrado')
      onClose()
      router.refresh()
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Fecha del pago" htmlFor="pago-fecha">
          <Input
            id="pago-fecha"
            type="date"
            value={fecha}
            max={fechaHoyIso}
            onChange={(e) => setFecha(e.target.value)}
            disabled={pending}
            required
          />
        </Field>

        <Field label="Moneda de la deuda" htmlFor="pago-moneda-deuda">
          <Select
            id="pago-moneda-deuda"
            value={monedaDeuda}
            onChange={(e) => {
              setMonedaDeuda(e.target.value as Moneda)
              setCargoElegido(null)
              setBusquedaRemito('')
            }}
            disabled={pending}
          >
            {MONEDAS.map((m) => (
              <option key={m} value={m}>
                {MONEDA_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Moneda que entregás" htmlFor="pago-moneda-entrega">
          <Select
            id="pago-moneda-entrega"
            value={monedaEntrega}
            onChange={(e) => setMonedaEntrega(e.target.value as Moneda)}
            disabled={pending}
          >
            {MONEDAS.map((m) => (
              <option key={m} value={m}>
                {MONEDA_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Monto entregado" htmlFor="pago-monto">
          <NumberInput
            id="pago-monto"
            min="0.01"
            step="0.01"
            value={montoStr}
            onChange={(e) => setMontoStr(e.target.value)}
            disabled={pending}
            required
          />
        </Field>

        {requiereCotizacion && (
          <Field
            label="Cotización (ARS por 1 USD)"
            htmlFor="pago-cotizacion"
          >
            <NumberInput
              id="pago-cotizacion"
              min="0.01"
              step="0.01"
              value={cotizacionStr}
              onChange={(e) => setCotizacionStr(e.target.value)}
              disabled={pending}
              required
            />
          </Field>
        )}

        <Field label="Medio de pago" htmlFor="pago-medio">
          <Select
            id="pago-medio"
            value={medioPago}
            onChange={(e) => setMedioPago(e.target.value)}
            disabled={pending}
          >
            {MEDIOS_PAGO_PROVEEDOR.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Cuenta de origen (opcional)" htmlFor="pago-cuenta">
          <Select
            id="pago-cuenta"
            value={idCuentaDestino}
            onChange={(e) => setIdCuentaDestino(e.target.value)}
            disabled={pending}
          >
            <option value="">— Sin cuenta —</option>
            {cuentasDestino.map((c) => (
              <option key={c.id_cuenta_destino} value={c.id_cuenta_destino}>
                {c.nombre}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Referencia (opcional)" htmlFor="pago-referencia">
          <Input
            id="pago-referencia"
            maxLength={100}
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            disabled={pending}
            placeholder="N° de transferencia, comprobante..."
          />
        </Field>
      </div>

      {mostrarBusqueda && (
        <Field
          label="Buscar factura por remito"
          htmlFor="pago-buscar-remito"
          hint="Se muestran las 50 más viejas. Buscá el remito si la tuya no está."
        >
          <Input
            id="pago-buscar-remito"
            maxLength={60}
            value={busquedaRemito}
            onChange={(e) => setBusquedaRemito(e.target.value)}
            disabled={pending}
          />
        </Field>
      )}

      <Field
        label="Aplicar a (opcional)"
        htmlFor="pago-destino"
        hint="Por defecto se imputa a lo más viejo de la misma moneda."
      >
        <Select
          id="pago-destino"
          value={cargoElegido?.id_cargo ?? ''}
          onChange={(e) =>
            setCargoElegido(
              cargosDisponibles.find((c) => c.id_cargo === e.target.value) ?? null,
            )
          }
          disabled={pending}
        >
          <option value="">A cuenta del saldo (más viejo primero)</option>
          {cargandoCargos && <option disabled>Buscando facturas…</option>}
          {cargosDisponibles.map((c) => {
            const etiqueta =
              c.origen === 'saldo_inicial'
                ? 'Saldo inicial'
                : `Remito ${c.numero_remito ?? 'S/N'}${c.numero_parte ? ` (parte ${c.numero_parte})` : ''}`
            return (
              <option key={c.id_cargo} value={c.id_cargo}>
                {etiqueta} — Resta {formatearMontoMoneda(c.resta, c.moneda)}
              </option>
            )
          })}
        </Select>
      </Field>

      {preview.montoAplicado > 0 && (
        <div className="rounded-md border border-line-2 bg-card-2 p-3 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-muted">Se aplica a la deuda:</span>
            <span className="font-semibold text-text tabular-nums">
              {formatearMontoMoneda(preview.montoAplicado, monedaDeuda)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Equivalente en pesos:</span>
            <span className="font-semibold text-text tabular-nums">
              {formatearMontoMoneda(preview.montoArs, 'ARS')}
            </span>
          </div>
        </div>
      )}

      {superaSaldoMoneda && (
        <div className="rounded-md border border-alerta-ink bg-alerta-bg p-3 text-xs text-alerta-ink">
          Estás pagando más de lo que debés. La diferencia queda como saldo a
          tu favor.
        </div>
      )}

      {superaSoloFactura && (
        <div className="rounded-md border border-alerta-ink bg-alerta-bg p-3 text-xs text-alerta-ink">
          El pago supera lo que resta de esta factura. La diferencia baja las
          demás, de la más vieja a la más nueva.
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Registrando...' : 'Registrar pago'}
        </Button>
      </div>
    </form>
  )
}
