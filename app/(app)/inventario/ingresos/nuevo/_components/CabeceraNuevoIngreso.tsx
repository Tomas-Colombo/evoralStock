'use client'

import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { SelectorCondicionPago } from '@/components/inventario/SelectorCondicionPago'
import type { CondicionPago } from '@/lib/types/cuenta-corriente'
import type { ProveedorRow, TipoIngreso } from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { AvisoFacturaPorPartes } from './AvisoFacturaPorPartes'

const TIPOS: { value: TipoIngreso; label: string }[] = [
  { value: 'compra', label: 'Compra (paga al ingresar)' },
  { value: 'consignacion', label: 'Consignación (paga al vender)' },
]

export type AgregarAFacturaState = {
  idIngreso: string
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito: string
  siguienteParte: number
  condicionPago?: CondicionPago
  moneda?: Moneda | null
  fechaVencimiento?: string | null
}

export type MatchRemitoState =
  | ({ tipo: 'confirmado' } & AgregarAFacturaState)
  | { tipo: 'borrador'; idIngreso: string }

export function CabeceraNuevoIngreso({
  agregarA,
  onSalirAgregarA,
  puedeVerProveedores,
  proveedorBloqueado,
  idProveedor,
  onChangeProveedor,
  proveedores,
  proveedorError = null,
  onOpenNuevoProveedor,
  numeroRemito,
  onChangeRemito,
  onBlurRemito,
  remitoError,
  soloCompra,
  tipoIngreso,
  tiposIngreso,
  tipoIngresoError = null,
  onChangeTipoIngreso,
  puedeCargarCostos,
  moneda,
  cotizacion,
  onChangeMoneda,
  cuentaCorrienteHabilitada = false,
  puedeEditarCuentaCorriente = false,
  condicionPago = 'contado',
  plazoDias = null,
  fechaHoyIso = '',
  onChangeCondicionPago,
  observaciones,
  onChangeObservaciones,
  pending,
  matchRemito,
  onConfirmarAgregarAFactura,
  onCancelarAgregarAFactura,
  onConfirmarAbrirBorrador,
  onCancelarAbrirBorrador,
}: {
  agregarA: AgregarAFacturaState | null
  onSalirAgregarA: () => void
  puedeVerProveedores: boolean
  proveedorBloqueado: boolean
  idProveedor: string
  onChangeProveedor: (id: string) => void
  proveedores: ProveedorRow[]
  proveedorError?: string | null
  onOpenNuevoProveedor: () => void
  numeroRemito: string
  onChangeRemito: (v: string) => void
  onBlurRemito: () => void
  remitoError: string | null
  soloCompra: boolean
  tipoIngreso: TipoIngreso | ''
  tiposIngreso: readonly TipoIngreso[]
  tipoIngresoError?: string | null
  onChangeTipoIngreso: (t: TipoIngreso) => void
  puedeCargarCostos: boolean
  moneda: 'ARS' | 'USD'
  cotizacion?: { valor: number; fechaValor?: string | null; desactualizada?: boolean } | null
  onChangeMoneda: (m: 'ARS' | 'USD') => void
  cuentaCorrienteHabilitada?: boolean
  puedeEditarCuentaCorriente?: boolean
  condicionPago?: CondicionPago
  plazoDias?: number | null
  fechaHoyIso?: string
  onChangeCondicionPago?: (next: { condicion: CondicionPago; plazoDias: number | null }) => void
  observaciones: string
  onChangeObservaciones: (v: string) => void
  pending: boolean
  matchRemito: MatchRemitoState | null
  onConfirmarAgregarAFactura: () => void
  onCancelarAgregarAFactura: () => void
  onConfirmarAbrirBorrador: () => void
  onCancelarAbrirBorrador: () => void
}) {
  return (
    <>
      {agregarA && (
        <AvisoFacturaPorPartes
          numeroRemito={agregarA.numeroRemito}
          siguienteParte={agregarA.siguienteParte}
          disabled={pending}
          onSalir={onSalirAgregarA}
        />
      )}

      <Card padding="none" className="p-6 space-y-4">
        <h2 className="text-sm font-semibold">Datos del ingreso</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {puedeVerProveedores && (
            <Field
              htmlFor="i-prov"
              label="Proveedor"
              error={proveedorError ?? undefined}
              hint={
                agregarA
                  ? 'Fijado al ingreso original de esta factura.'
                  : proveedorBloqueado
                    ? 'Proveedor del producto — no se puede cambiar en un restock (regla mono-proveedor).'
                    : 'Opcional: dejá «Sin proveedor» para producción propia, ofertas o ajustes.'
              }
            >
              <div className="flex gap-2">
                <Select
                  id="i-prov"
                  value={idProveedor}
                  invalid={Boolean(proveedorError)}
                  onChange={(e) => onChangeProveedor(e.target.value)}
                  disabled={proveedorBloqueado || pending}
                  className="min-w-0 flex-1"
                >
                  <option value="">— Sin proveedor —</option>
                  {proveedores.map((p) => (
                    <option key={p.id_proveedor} value={p.id_proveedor}>
                      {p.nombre} · {p.tipo}
                    </option>
                  ))}
                </Select>
                {!proveedorBloqueado && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onOpenNuevoProveedor}
                    disabled={pending}
                  >
                    + Nuevo
                  </Button>
                )}
              </div>
            </Field>
          )}

          <Field
            htmlFor="i-remito"
            label="Número de remito/factura"
            hint="Opcional. Si ya existe para este proveedor, podés agregar los productos como otra parte."
            error={remitoError ?? undefined}
          >
            <Input
              id="i-remito"
              value={numeroRemito}
              disabled={!!agregarA || pending}
              onChange={(e) => onChangeRemito(e.target.value)}
              onBlur={onBlurRemito}
            />
          </Field>

          {!soloCompra && (
            <Field
              htmlFor="i-tipo"
              label="Tipo de ingreso"
              required
              error={tipoIngresoError ?? undefined}
            >
              <Select
                id="i-tipo"
                value={tipoIngreso}
                invalid={Boolean(tipoIngresoError)}
                disabled={!!agregarA || pending}
                onChange={(e) => onChangeTipoIngreso(e.target.value as TipoIngreso)}
              >
                <option value="" disabled>
                  — Elegí el tipo —
                </option>
                {TIPOS.filter((t) => tiposIngreso.includes(t.value)).map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {puedeCargarCostos && (
            <Field
              htmlFor="i-moneda"
              label="Moneda del comprobante"
              hint={
                moneda === 'USD'
                  ? cotizacion?.valor
                    ? `Cotización oficial: $ ${cotizacion.valor.toLocaleString('es-AR', {
                        minimumFractionDigits: 2,
                      })}${cotizacion.desactualizada ? ' (desactualizada)' : ''}. Los valores en pesos se calculan como referencia.`
                    : 'Cotización del dólar no disponible.'
                  : 'Comprobante en pesos argentinos (una moneda por comprobante).'
              }
            >
              <Select
                id="i-moneda"
                value={moneda}
                onChange={(e) => onChangeMoneda(e.target.value as 'ARS' | 'USD')}
                disabled={pending || Boolean(cuentaCorrienteHabilitada && agregarA?.moneda)}
              >
                <option value="ARS">ARS (Pesos)</option>
                <option value="USD">USD (Dólares)</option>
              </Select>
            </Field>
          )}

          {cuentaCorrienteHabilitada && tipoIngreso === 'compra' && (idProveedor || agregarA) && (
            <div className="md:col-span-2">
              <SelectorCondicionPago
                condicion={agregarA ? (agregarA.condicionPago ?? 'contado') : condicionPago}
                plazoDias={plazoDias}
                fechaIngresoIso={fechaHoyIso}
                puedeEditar={puedeEditarCuentaCorriente}
                fijo={Boolean(agregarA)}
                fechaVencimientoFija={agregarA?.fechaVencimiento ?? null}
                disabled={pending}
                onChange={onChangeCondicionPago}
              />
            </div>
          )}

          <Field htmlFor="i-obs" label="Observaciones">
            <Textarea
              id="i-obs"
              rows={1}
              value={observaciones}
              onChange={(e) => onChangeObservaciones(e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <ConfirmDialog
        open={matchRemito?.tipo === 'confirmado'}
        title="Remito ya registrado"
        description="Ya existe un ingreso con este número para este proveedor. ¿Agregar productos a esa factura?"
        confirmLabel="Agregar a esa factura"
        cancelLabel="Cancelar"
        onConfirm={onConfirmarAgregarAFactura}
        onCancel={onCancelarAgregarAFactura}
      />

      <ConfirmDialog
        open={matchRemito?.tipo === 'borrador'}
        title="Borrador existente"
        description="Ya existe un ingreso en borrador con este número para este proveedor. ¿Querés abrirlo para continuar cargándolo?"
        confirmLabel="Abrir borrador"
        cancelLabel="Cancelar"
        onConfirm={onConfirmarAbrirBorrador}
        onCancel={onCancelarAbrirBorrador}
      />
    </>
  )
}
