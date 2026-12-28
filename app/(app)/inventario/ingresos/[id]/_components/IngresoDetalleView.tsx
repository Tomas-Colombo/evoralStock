'use client'

import { costoVigenteDeLinea } from '@/lib/inventario/dominio/correccion-costo'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import type {
  CategoriaRow,
  IngresoConResumen,
  IngresoMercaderiaDetalleRow,
  IngresoMercaderiaRow,
  ProductoConDetalle,
  ProductoSinCosto,
  ProveedorRow,
} from '@/lib/types/inventario'
import {
  completarCostoIngresoAction,
  confirmarIngresoAction,
  importarRemitoAction,
  removeIngresoDetalleAction,
} from '../../../_actions/ingresos'
import { RemitoImportPanel, type DetalleImportado } from './RemitoImportPanel'
import { AgregarLineaManualForm } from './AgregarLineaManualForm'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type { CorreccionCostoDetalle } from '@/lib/dal/inventario/correccion-costo'
import type { ConteoImprimiblesIngreso } from '@/lib/inventario/dominio/etiquetas'
import { Card } from '@/components/ui/Card'
import { CorregirCostoModal } from '../../../_components/CorregirCostoModal'
import type { CorreccionTarget } from '../../../_components/CorregirCostoForm'
import { IngresoDatos } from './IngresoDatos'
import { IngresoLineasTable } from './IngresoLineasTable'
import { PartesFacturaCard } from './PartesFacturaCard'
import { EtiquetasIngresoCard } from './EtiquetasIngresoCard'
import { CambiarCondicionIngresoModal } from './CambiarCondicionIngresoModal'
import { textoCondicionAplicada } from '@/lib/cuenta-corriente/dominio/condicion-pago'
import { ActualizarPrecioCheck } from '@/components/precios/ActualizarPrecioCheck'
import { ListaCambiosPrecio } from '@/components/precios/ListaCambiosPrecio'
import { useVistaPreviaDebounce } from '@/components/precios/useVistaPreviaDebounce'
import { previsualizarPreciosAction } from '@/lib/precios/actions'
import { hoyISO } from '@/lib/utils/hoy'

type Ingreso = IngresoMercaderiaRow & {
  proveedor: Pick<ProveedorRow, 'id_proveedor' | 'nombre' | 'telefono'> | null
  detalle: IngresoMercaderiaDetalleRow[]
}

export function IngresoDetalleView({
  ingreso,
  productos,
  categorias,
  conteoImprimibles,
  partes = [],
  cotizacion,
  puedeVerCostos,
  puedeCargarCostos,
  puedeCorregirCosto = false,
  puedeActualizarPrecio = false,
  correccionesPorDetalle = {},
  cuentaCorrienteHabilitada = false,
  puedeEditarCuentaCorriente = false,
  fechaIngresoIso,
}: {
  ingreso: Ingreso
  productos: (ProductoConDetalle | ProductoSinCosto)[]
  categorias: CategoriaRow[]
  conteoImprimibles?: ConteoImprimiblesIngreso
  partes?: IngresoConResumen[]
  cotizacion?: { valor: number; fechaValor?: string | null; desactualizada?: boolean } | null
  puedeVerCostos: boolean
  puedeCargarCostos: boolean
  puedeCorregirCosto?: boolean
  puedeActualizarPrecio?: boolean
  correccionesPorDetalle?: Record<string, CorreccionCostoDetalle>
  cuentaCorrienteHabilitada?: boolean
  puedeEditarCuentaCorriente?: boolean
  fechaIngresoIso?: string
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [detalles, setDetalles] = useState(ingreso.detalle)
  const [costosCompletados, setCostosCompletados] = useState<
    Record<string, { costoUnitario: number; costoOriginalUsd: number | null }>
  >({})
  // Nombres de productos creados en esta sesión (import PDF) que aún no están
  // en `productos` (viene del server), para resolver el nombre en la tabla.
  const [nombresImportados, setNombresImportados] = useState<Record<string, string>>({})
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [actualizarPrecioConf, setActualizarPrecioConf] = useState(true)
  const [pendienteConfirm, setPendienteConfirm] = useState<{
    idDetalle: string
    idProducto: string
    costo: number
  } | null>(null)
  const [actualizarPrecioPend, setActualizarPrecioPend] = useState(true)
  const [costosPendientes, setCostosPendientes] = useState<Record<string, string>>({})
  const [correccionTarget, setCorreccionTarget] = useState<CorreccionTarget | null>(null)
  const [cambiarCondOpen, setCambiarCondOpen] = useState(false)

  const previewConfirmar = useVistaPreviaDebounce(
    confirmOpen && puedeActualizarPrecio && !ingreso.confirmado
      ? `borrador:${ingreso.id_ingreso}:${detalles.length}`
      : null,
    () => previsualizarPreciosAction({ idIngreso: ingreso.id_ingreso }),
    0,
  )

  const previewPendiente = useVistaPreviaDebounce(
    pendienteConfirm && puedeActualizarPrecio
      ? `pend:${pendienteConfirm.idDetalle}:${pendienteConfirm.costo}:${cotizacion?.valor ?? ''}`
      : null,
    () =>
      previsualizarPreciosAction(
        ingreso.moneda === 'USD'
          ? {
              ids: [pendienteConfirm!.idProducto],
              costosUsd: [pendienteConfirm!.costo],
              cotizacion: cotizacion?.valor ?? null,
            }
          : {
              ids: [pendienteConfirm!.idProducto],
              costos: [pendienteConfirm!.costo],
            },
      ),
    0,
  )

  const puedeMostrarCondicion =
    cuentaCorrienteHabilitada &&
    ingreso.confirmado &&
    ingreso.cancelado_at == null &&
    ingreso.tipo_ingreso === 'compra' &&
    Boolean(ingreso.id_proveedor)

  const readonly = ingreso.confirmado
  const lineasMostradas = (readonly ? ingreso.detalle : detalles).map((d) => {
    const completado = costosCompletados[d.id_detalle]
    return completado
      ? {
          ...d,
          costo_unitario: completado.costoUnitario,
          costo_original_usd: completado.costoOriginalUsd,
        }
      : d
  })
  const mostrarCostos = !readonly || puedeVerCostos
  const totalCantidad = lineasMostradas.reduce((a, d) => a + d.cantidad, 0)
  const hayCostoPendiente = lineasMostradas.some((d) => d.costo_unitario == null)
  const totalCosto = mostrarCostos && !hayCostoPendiente
    ? lineasMostradas.reduce(
        (a, d) =>
          a +
          d.cantidad *
            (costoVigenteDeLinea(d.costo_unitario, correccionesPorDetalle[d.id_detalle]?.costoNuevo) ?? 0),
        0,
      )
    : null

  function removeLinea(idDetalle: string) {
    start(async () => {
      const res = await removeIngresoDetalleAction({
        idIngreso: ingreso.id_ingreso,
        idDetalle,
      })
      if (!res.ok) return toast.error('No se pudo eliminar', mensajeDeError(res.reason))
      setDetalles((d) => d.filter((x) => x.id_detalle !== idDetalle))
    })
  }

  function confirmar() {
    const cambios = previewConfirmar.data?.cambios ?? []
    const actualizaEfectivo = Boolean(
      puedeActualizarPrecio &&
        !previewConfirmar.loading &&
        !previewConfirmar.error &&
        cambios.length > 0 &&
        actualizarPrecioConf,
    )
    start(async () => {
      const res = await confirmarIngresoAction({
        idIngreso: ingreso.id_ingreso,
        ...(actualizaEfectivo
          ? { actualizarPrecio: true, huellaPrecios: previewConfirmar.data?.huella ?? null }
          : {}),
      })
      if (!res.ok) {
        if (res.reason === 'precios-cambiaron') {
          previewConfirmar.refresh()
          toast.error('No se pudo confirmar', mensajeDeError(res.reason))
          return
        }
        setConfirmOpen(false)
        return toast.error('No se pudo confirmar', mensajeDeError(res.reason))
      }
      setConfirmOpen(false)
      toast.success(`Ingreso confirmado`, `Se generaron ${res.data?.itemsGenerados ?? 0} ítems con QR único`)
      router.refresh()
    })
  }

  function ejecutarGuardarCostoPendiente(
    idDetalle: string,
    costo: number,
    opts?: { actualizarPrecio: boolean; huellaPrecios: string | null },
  ) {
    start(async () => {
      const res = await completarCostoIngresoAction({
        idIngreso: ingreso.id_ingreso,
        moneda: ingreso.moneda ?? null,
        lineas: [{ idDetalle, costoUnitario: costo }],
        ...(opts?.actualizarPrecio
          ? { actualizarPrecio: true, huellaPrecios: opts.huellaPrecios }
          : {}),
      })
      if (!res.ok) {
        if (res.reason === 'precios-cambiaron') {
          previewPendiente.refresh()
          toast.error('No se pudo guardar el costo', mensajeDeError(res.reason))
          return
        }
        setPendienteConfirm(null)
        return toast.error('No se pudo guardar el costo', mensajeDeError(res.reason))
      }
      setPendienteConfirm(null)
      toast.success('Costo guardado', `Se actualizaron ${res.data?.itemsActualizados ?? 0} ítems.`)
      if (res.data?.cotizacionDesactualizada) {
        toast.info(
          'Cotización desactualizada',
          'La cotización oficial del BCRA no se encuentra al día; se utilizó el último valor disponible.',
        )
      }
      const detRes = res.data?.detalles?.find((d) => d.idDetalle === idDetalle)
      setCostosCompletados((prev) => ({
        ...prev,
        [idDetalle]: {
          costoUnitario: detRes?.costoUnitario ?? costo,
          costoOriginalUsd: detRes?.costoOriginalUsd ?? null,
        },
      }))
      setCostosPendientes((prev) => {
        const next = { ...prev }
        delete next[idDetalle]
        return next
      })
      router.refresh()
    })
  }

  function guardarCostoPendiente(idDetalle: string) {
    const costoStr = costosPendientes[idDetalle]
    const costo = Number(costoStr || 0)
    if (costo <= 0) {
      return toast.error('Costo inválido', 'El costo debe ser mayor a cero.')
    }
    const det = lineasMostradas.find((l) => l.id_detalle === idDetalle)
    if (puedeActualizarPrecio && det) {
      setActualizarPrecioPend(true)
      setPendienteConfirm({ idDetalle, idProducto: det.id_producto, costo })
      return
    }
    ejecutarGuardarCostoPendiente(idDetalle, costo)
  }

  const productoNombre = (id: string) =>
    productos.find((p) => p.id_producto === id)?.nombre ?? nombresImportados[id] ?? id

  function onImported(nuevos: DetalleImportado[]) {
    setDetalles((d) => [
      ...d,
      ...nuevos.map((n) => ({
        id_detalle: n.id_detalle,
        id_tenant: ingreso.id_tenant,
        id_ingreso: ingreso.id_ingreso,
        id_producto: n.id_producto,
        cantidad: n.cantidad,
        costo_unitario: n.costo_unitario,
        talle: n.talle,
        created_at: new Date().toISOString(),
      })),
    ])
    setNombresImportados((m) => {
      const next = { ...m }
      for (const n of nuevos) next[n.id_producto] = n.nombre
      return next
    })
    router.refresh()
  }

  return (
    <div className="space-y-6">
      <IngresoDatos ingreso={ingreso} />

      {puedeMostrarCondicion && (
        <Card className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-muted">
            {textoCondicionAplicada(
              ingreso.condicion_pago ?? 'contado',
              ingreso.fecha_vencimiento ?? null,
            )}
          </span>
          {puedeEditarCuentaCorriente && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setCambiarCondOpen(true)}
            >
              Cambiar condición
            </Button>
          )}
        </Card>
      )}

      {partes.length > 1 && ingreso.numero_remito && (
        <PartesFacturaCard partes={partes} actualId={ingreso.id_ingreso} numeroRemito={ingreso.numero_remito} puedeVerCostos={puedeVerCostos} />
      )}

      {/* Líneas */}
      <IngresoLineasTable
        idIngreso={ingreso.id_ingreso}
        moneda={ingreso.moneda ?? null}
        conteoImprimibles={conteoImprimibles}
        detalles={lineasMostradas}
        mostrarCostos={mostrarCostos}
        readonly={readonly}
        puedeCargarCostos={puedeCargarCostos}
        puedeCorregirCosto={puedeCorregirCosto}
        correccionesPorDetalle={correccionesPorDetalle}
        pending={pending}
        totalCantidad={totalCantidad}
        totalCosto={totalCosto}
        hayCostoPendiente={hayCostoPendiente}
        costosPendientes={costosPendientes}
        onCostoPendienteChange={(idDetalle, value) =>
          setCostosPendientes((prev) => ({ ...prev, [idDetalle]: value }))
        }
        onGuardarCostoPendiente={guardarCostoPendiente}
        onRemoveLinea={removeLinea}
        onCorregirCosto={(idProducto, nombre) =>
          setCorreccionTarget({
            camino: 'ingreso',
            idIngreso: ingreso.id_ingreso,
            idProducto,
            nombreProducto: nombre,
          })
        }
        productoNombre={productoNombre}
      />

      {/* Import desde PDF (planilla de precarga) */}
      {!readonly && (
        <RemitoImportPanel
          idIngreso={ingreso.id_ingreso}
          productos={productos}
          categorias={categorias}
          cotizacion={cotizacion}
          onImported={onImported}
          puedeCargarCostos={puedeCargarCostos}
        />
      )}

      {/* Add line form */}
      {!readonly && (
        <AgregarLineaManualForm
          idIngreso={ingreso.id_ingreso}
          productos={productos}
          categorias={categorias}
          puedeCargarCostos={puedeCargarCostos}
          pending={pending}
          onStart={(fn) => start(fn)}
          onImportar={importarRemitoAction}
          onImported={onImported}
          mensajeDeError={mensajeDeError}
        />
      )}

      {/* Confirmar */}
      {!readonly && (
        <Card className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-muted">
            Al confirmar se generan {totalCantidad} ítem(s) con QR único y estado <b>disponible</b>.
          </div>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={pending || detalles.length === 0}
          >
            Confirmar ingreso
          </Button>
        </Card>
      )}

      {readonly && <EtiquetasIngresoCard idIngreso={ingreso.id_ingreso} totalImprimibles={conteoImprimibles?.total ?? 0} />}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirmar ingreso"
        description={`Se van a generar ${totalCantidad} ítems físicos con QR único. Esta acción no se puede deshacer.`}
        confirmLabel="Confirmar"
        cancelLabel="Cancelar"
        confirmDisabled={pending || previewConfirmar.loading}
        onConfirm={confirmar}
        onCancel={() => setConfirmOpen(false)}
      >
        {puedeActualizarPrecio && (
          <div className="space-y-3">
            <ActualizarPrecioCheck
              checked={actualizarPrecioConf}
              onChange={setActualizarPrecioConf}
              loading={previewConfirmar.loading}
              error={previewConfirmar.error}
              cambiosCount={previewConfirmar.data?.cambios.length ?? 0}
              disabled={pending}
            />
            <ListaCambiosPrecio
              cambios={previewConfirmar.data?.cambios ?? []}
              primerosPrecios={previewConfirmar.data?.primerosPrecios ?? []}
            />
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendienteConfirm !== null}
        title="Completar costo"
        description="Se va a registrar el costo de la línea seleccionada."
        confirmLabel="Guardar costo"
        cancelLabel="Cancelar"
        confirmDisabled={pending || previewPendiente.loading}
        onConfirm={() => {
          if (!pendienteConfirm) return
          const cambios = previewPendiente.data?.cambios ?? []
          const actualizaEfectivo = Boolean(
            !previewPendiente.loading &&
              !previewPendiente.error &&
              cambios.length > 0 &&
              actualizarPrecioPend,
          )
          ejecutarGuardarCostoPendiente(pendienteConfirm.idDetalle, pendienteConfirm.costo, {
            actualizarPrecio: actualizaEfectivo,
            huellaPrecios: actualizaEfectivo ? (previewPendiente.data?.huella ?? null) : null,
          })
        }}
        onCancel={() => setPendienteConfirm(null)}
      >
        {pendienteConfirm && (
          <ActualizarPrecioCheck
            id="actualizar-precio-pendiente"
            checked={actualizarPrecioPend}
            onChange={setActualizarPrecioPend}
            loading={previewPendiente.loading}
            error={previewPendiente.error}
            cambiosCount={previewPendiente.data?.cambios.length ?? 0}
            precioAnterior={previewPendiente.data?.cambios[0]?.precio_anterior}
            precioNuevo={previewPendiente.data?.cambios[0]?.precio_nuevo}
            disabled={pending}
          />
        )}
      </ConfirmDialog>

      <CorregirCostoModal
        open={correccionTarget !== null}
        target={correccionTarget}
        puedeActualizarPrecio={puedeActualizarPrecio}
        onClose={() => setCorreccionTarget(null)}
      />

      {puedeMostrarCondicion && puedeEditarCuentaCorriente && (
        <CambiarCondicionIngresoModal
          open={cambiarCondOpen}
          onClose={() => setCambiarCondOpen(false)}
          idIngreso={ingreso.id_ingreso}
          condicionActual={ingreso.condicion_pago ?? 'contado'}
          fechaPrimeraParteIso={fechaIngresoIso ?? hoyISO(new Date(ingreso.fecha))}
          fechaVencimientoActual={ingreso.fecha_vencimiento ?? null}
          tienePartes={partes.length > 1}
        />
      )}
    </div>
  )
}
