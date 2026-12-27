'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import {
  MEDIO_PAGO_LABEL,
  type CuentaDestinoRow,
  type MedioPago,
} from '@/lib/types/cobros'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { cambiarItemVentaAction } from '../../actions'

export function CambiarItemModal({
  linea,
  idVenta,
  canal,
  idRevendedora,
  cuentas,
  onClose,
}: {
  linea: VentaConDetalle['lineas'][number] | null
  idVenta: string
  canal: VentaConDetalle['canal']
  idRevendedora: VentaConDetalle['id_revendedora']
  cuentas: Array<Pick<CuentaDestinoRow, 'id_cuenta_destino' | 'nombre' | 'tipo'>>
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [codigoBusqueda, setCodigoBusqueda] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [itemCandidato, setItemCandidato] = useState<{
    id_item: string
    producto_nombre: string
    qr_code: string
    talle?: string | null
    precio: number
  } | null>(null)
  const [motivoCambio, setMotivoCambio] = useState('')
  const [tallesCandidatos, setTallesCandidatos] = useState<{
    idProducto: string
    productoNombre: string
    talles: Array<{ talle: string; disponibles: number }>
    sinTalle: number
  } | null>(null)
  const [cambioMedio, setCambioMedio] = useState<MedioPago | ''>('')
  const [cambioCuenta, setCambioCuenta] = useState<string>('')
  const [fallada, setFallada] = useState(false)

  const erroresCambio = useErroresDeFormulario()

  const precioOriginal = linea ? Number(linea.precio_venta) : 0
  const precioNuevo = itemCandidato ? Number(itemCandidato.precio) : null
  const diferenciaCambio = precioNuevo !== null ? precioNuevo - precioOriginal : null

  function cerrar() {
    onClose()
    setTallesCandidatos(null)
    setCodigoBusqueda('')
    setItemCandidato(null)
    setMotivoCambio('')
    setCambioMedio('')
    setCambioCuenta('')
    setFallada(false)
    erroresCambio.limpiarErrores()
  }

  async function buscarItemEntregado(e?: React.FormEvent) {
    if (e) e.preventDefault()
    erroresCambio.limpiarErrores()
    const codigo = codigoBusqueda.trim()
    if (!codigo) return
    setBuscando(true)
    try {
      const url =
        canal === 'revendedora' && idRevendedora
          ? `/api/revendedores/lookup-item?code=${encodeURIComponent(codigo)}&id_revendedora=${idRevendedora}&modo=venta`
          : `/api/ventas/lookup-item?code=${encodeURIComponent(codigo)}`
      const res = await fetch(url)
      const data = await res.json()
      if (!data.ok) {
        if (data.reason === 'elegir-talle') {
          setItemCandidato(null)
          setTallesCandidatos({
            idProducto: (data.id_producto as string) ?? '',
            productoNombre: (data.producto_nombre as string) ?? 'Producto',
            talles: (
              (data.talles as Array<{ talle: string; disponibles: number }>) ?? []
            ).filter((t) => t.disponibles > 0),
            sinTalle: Number(data.sin_talle ?? 0),
          })
          return
        }
        setTallesCandidatos(null)
        erroresCambio.fijarErrorGeneral(data.reason || 'item-not-found')
        setItemCandidato(null)
        return
      }
      const lineaEncontrada = data.linea || data.item
      setTallesCandidatos(null)
      const precio = Number(lineaEncontrada.precio_final ?? lineaEncontrada.precio_lista ?? lineaEncontrada.precio_venta ?? 0)
      setItemCandidato({
        id_item: lineaEncontrada.id_item,
        producto_nombre: lineaEncontrada.producto_nombre || lineaEncontrada.nombre || '(producto)',
        qr_code: lineaEncontrada.qr_code || codigo,
        talle: lineaEncontrada.talle,
        precio,
      })
    } catch {
      erroresCambio.fijarErrorGeneral('error-desconocido')
    } finally {
      setBuscando(false)
    }
  }

  async function elegirTalleCandidato(talle: string | null) {
    if (!tallesCandidatos || buscando) return
    erroresCambio.limpiarErrores()
    setBuscando(true)
    try {
      const qs = new URLSearchParams({ id_producto: tallesCandidatos.idProducto })
      if (talle === null) qs.set('sin_talle', '1')
      else qs.set('talle', talle)
      if (canal === 'revendedora' && idRevendedora) {
        qs.set('id_revendedora', idRevendedora)
        qs.set('modo', 'venta')
      }
      const base =
        canal === 'revendedora' && idRevendedora
          ? '/api/revendedores/lookup-item'
          : '/api/ventas/lookup-item'
      const res = await fetch(`${base}?${qs.toString()}`)
      const data = await res.json()
      if (!data.ok) {
        erroresCambio.fijarErrorGeneral(data.reason || 'item-not-found')
        return
      }
      const lineaEncontrada = data.linea || data.item
      const precio = Number(lineaEncontrada.precio_final ?? lineaEncontrada.precio_lista ?? lineaEncontrada.precio_venta ?? 0)
      setTallesCandidatos(null)
      setItemCandidato({
        id_item: lineaEncontrada.id_item,
        producto_nombre: lineaEncontrada.producto_nombre || lineaEncontrada.nombre || '(producto)',
        qr_code: lineaEncontrada.qr_code || codigoBusqueda.trim(),
        talle: lineaEncontrada.talle,
        precio,
      })
    } catch {
      erroresCambio.fijarErrorGeneral('error-desconocido')
    } finally {
      setBuscando(false)
    }
  }

  function confirmarCambio() {
    if (!linea || !itemCandidato) return
    erroresCambio.limpiarErrores()
    const marcadaFallada = canal === 'local' ? fallada : false
    start(async () => {
      const res = await cambiarItemVentaAction({
        idDetalleOriginal: linea.id_detalle_venta,
        idItemEntregado: itemCandidato.id_item,
        idVenta,
        canal,
        idRevendedora,
        motivo: motivoCambio.trim() || undefined,
        medioCobro: (diferenciaCambio ?? 0) > 0 && canal === 'local' ? (cambioMedio as MedioPago) : undefined,
        idCuentaDestino: (diferenciaCambio ?? 0) > 0 && canal === 'local' ? cambioCuenta : undefined,
        fallada: marcadaFallada,
      })
      if (!res.ok) {
        return erroresCambio.aplicarFallo(res)
      }
      const partes = ['Cambio registrado.']
      if (canal === 'revendedora') {
        partes.push('La prenda original volvió a estar en poder del revendedor.')
      } else if (marcadaFallada) {
        partes.push('La prenda original quedó en revisión hasta reponerla o darla de baja desde su ficha.')
      } else {
        partes.push('La prenda original volvió a estar disponible para vender.')
      }
      if ((res.data?.consignaciones_reabiertas ?? 0) > 0) {
        partes.push('Se reabrió la consignación del revendedor.')
      }
      toast.success(partes.join(' '))
      cerrar()
      router.refresh()
    })
  }

  return (
    <Modal
      open={linea !== null}
      title="Cambiar producto"
      onClose={() => {
        if (pending) return
        cerrar()
      }}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={cerrar}
            disabled={pending}
          >
            Cancelar
          </Button>
          <Button
            onClick={confirmarCambio}
            disabled={
              pending ||
              !itemCandidato ||
              (diferenciaCambio !== null && diferenciaCambio < 0) ||
              (diferenciaCambio !== null &&
                diferenciaCambio > 0 &&
                canal === 'local' &&
                (!cambioMedio || !cambioCuenta))
            }
          >
            {pending ? 'Registrando cambio…' : 'Confirmar cambio'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {linea && (
          <div className="rounded border border-border p-3 bg-card-2 text-sm">
            <div className="text-xs uppercase font-mono text-muted">Producto original</div>
            <div className="font-medium mt-0.5">{linea.producto?.nombre}</div>
            <div className="flex justify-between text-xs text-muted mt-1">
              <span>QR: {linea.item?.qr_code ?? '—'}</span>
              <span className="font-mono font-medium text-foreground">
                $ {Number(linea.precio_venta).toLocaleString('es-AR')}
              </span>
            </div>
          </div>
        )}

        {canal === 'local' && (
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
            <Checkbox
              checked={fallada}
              onChange={(e) => setFallada(e.target.checked)}
            />
            <span>La prenda que vuelve está fallada, dejar para revisar</span>
          </label>
        )}

        <form onSubmit={buscarItemEntregado} className="space-y-2">
          <Field htmlFor="c-codigo" label="Código o QR del nuevo producto" required>
            <div className="flex gap-2">
              <Input
                id="c-codigo"
                value={codigoBusqueda}
                onChange={(e) => setCodigoBusqueda(e.target.value)}
                placeholder="Escaneá el QR o escribí el código"
                autoFocus
              />
              <Button type="submit" variant="secondary" disabled={buscando || !codigoBusqueda.trim()}>
                {buscando ? 'Buscando…' : 'Buscar'}
              </Button>
            </div>
          </Field>
        </form>

        {tallesCandidatos && (
          <div className="rounded border border-border p-3 bg-card-2 text-sm space-y-2">
            <div className="text-xs text-muted">
              Elegí un talle de <b>{tallesCandidatos.productoNombre}</b>:
            </div>
            <div className="flex flex-wrap gap-2">
              {tallesCandidatos.talles.map((t) => (
                <Button
                  key={t.talle}
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={buscando}
                  onClick={() => void elegirTalleCandidato(t.talle)}
                >
                  {t.talle} ({t.disponibles})
                </Button>
              ))}
              {tallesCandidatos.sinTalle > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={buscando}
                  onClick={() => void elegirTalleCandidato(null)}
                >
                  Sin talle ({tallesCandidatos.sinTalle})
                </Button>
              )}
            </div>
          </div>
        )}

        {itemCandidato && (
          <div className="rounded border border-border p-3 bg-card-2 text-sm space-y-2">
            <div className="text-xs uppercase font-mono text-muted">Producto a entregar</div>
            <div className="font-medium">{itemCandidato.producto_nombre}</div>
            <div className="flex justify-between text-xs text-muted">
              <span>
                QR: {itemCandidato.qr_code}
                {itemCandidato.talle && ` · Talle: ${itemCandidato.talle}`}
              </span>
              <span className="font-mono font-medium text-foreground">
                $ {itemCandidato.precio.toLocaleString('es-AR')}
              </span>
            </div>

            {diferenciaCambio !== null && (
              <div className="border-t border-border-2 pt-2 mt-2">
                {diferenciaCambio < 0 ? (
                  <div className="text-xs text-danger font-medium">
                    El nuevo producto tiene un precio menor al original. No se permiten cambios con diferencia negativa.
                  </div>
                ) : diferenciaCambio === 0 ? (
                  <div className="text-xs text-success font-medium">
                    Diferencia: $ 0 (cambio directo, sin diferencia de precio).
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="text-sm font-semibold text-warning">
                      Diferencia a cobrar: $ {diferenciaCambio.toLocaleString('es-AR')}
                      {canal === 'revendedora' && (
                        <span className="block text-xs font-normal text-muted mt-0.5">
                          Se cargará a la cuenta del revendedor sin entrar a caja directa.
                        </span>
                      )}
                    </div>

                    {canal === 'local' && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <Field htmlFor="c-medio" label="Medio de cobro" required>
                          <Select
                            id="c-medio"
                            className="text-sm"
                            value={cambioMedio}
                            onChange={(e) => setCambioMedio(e.target.value as MedioPago | '')}
                          >
                            <option value="">Seleccionar medio...</option>
                            {(Object.keys(MEDIO_PAGO_LABEL) as MedioPago[])
                              .filter((m) => m !== 'cuenta_revendedora')
                              .map((m) => (
                                <option key={m} value={m}>
                                  {MEDIO_PAGO_LABEL[m]}
                                </option>
                              ))}
                          </Select>
                        </Field>

                        <Field htmlFor="c-cuenta" label="Cuenta destino" required>
                          <Select
                            id="c-cuenta"
                            className="text-sm"
                            value={cambioCuenta}
                            onChange={(e) => setCambioCuenta(e.target.value)}
                          >
                            <option value="">Seleccionar cuenta...</option>
                            {cuentas.map((c) => (
                              <option key={c.id_cuenta_destino} value={c.id_cuenta_destino}>
                                {c.nombre}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <Field htmlFor="c-motivo" label="Motivo del cambio (opcional)">
          <Textarea
            id="c-motivo"
            value={motivoCambio}
            onChange={(e) => setMotivoCambio(e.target.value)}
            placeholder="Ej: Cambio de medida o variante"
            rows={2}
          />
        </Field>
        <FormError message={erroresCambio.errorGeneral} />
      </div>
    </Modal>
  )
}
