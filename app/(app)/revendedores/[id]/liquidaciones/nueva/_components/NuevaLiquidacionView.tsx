'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useFiltrosUrl } from '@/components/filtros/useFiltrosUrl'
import { FiltroPeriodo } from '@/components/shell/FiltroPeriodo'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field } from '@/components/ui/Field'
import { Kpi } from '@/components/ui/Kpi'
import { Table, type Column } from '@/components/ui/Table'
import { Textarea } from '@/components/ui/Textarea'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type {
  PreviewLineaLiquidacion,
  PreviewLiquidacionResponse,
  RevendedoraRow,
} from '@/lib/types/revendedoras'
import { formatearMoneda } from '@/lib/utils/moneda'
import {
  excluirDetalleLiquidacionAction,
  generarLiquidacionAction,
  reincluirDetalleLiquidacionAction,
} from '../../actions'
import { Card } from '@/components/ui/Card'
import { formatearFecha } from '@/lib/fechas'

interface NuevaLiquidacionViewProps {
  revendedora: RevendedoraRow
  desde: string
  hasta: string
  preview: PreviewLiquidacionResponse
}

export function NuevaLiquidacionView({
  revendedora,
  desde,
  hasta,
  preview,
}: NuevaLiquidacionViewProps) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [observaciones, setObservaciones] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [aDescartar, setADescartar] = useState<PreviewLineaLiquidacion | null>(null)
  const { aplicar, pendiente: navegando } = useFiltrosUrl({ scroll: false })
  const ocupado = pending || navegando

  // Descartadas en esta visita: el preview ya no las devuelve, pero se
  // listan para poder deshacer un descarte hecho por error.
  const [descartadas, setDescartadas] = useState<PreviewLineaLiquidacion[]>([])

  const idRevendedora = revendedora.id_revendedora
  const lineas = preview.lineas || []
  const idsDescartadas = new Set(descartadas.map((l) => l.id_detalle_venta))

  const visibles = lineas.filter(
    (l) => !l.excluida && !l.postergada && !idsDescartadas.has(l.id_detalle_venta),
  )
  const postergadas = lineas.filter((l) => l.postergada && !idsDescartadas.has(l.id_detalle_venta))

  // Postergar no escribe nada: la lista vive en la URL y el server recalcula
  // el preview, porque la comisión por escala depende del total sin estas.
  function cambiarPostergadas(ids: string[]) {
    aplicar({ postergar: ids.join(',') || null })
  }

  function postergarLinea(idDetalle: string) {
    cambiarPostergadas([...postergadas.map((l) => l.id_detalle_venta), idDetalle])
  }

  function incluirLinea(idDetalle: string) {
    cambiarPostergadas(
      postergadas.map((l) => l.id_detalle_venta).filter((id) => id !== idDetalle),
    )
  }

  function confirmarDescarte() {
    const linea = aDescartar
    if (!linea) return
    start(async () => {
      const res = await excluirDetalleLiquidacionAction({ id_detalle: linea.id_detalle_venta })
      setADescartar(null)
      if (!res.ok) {
        return toast.error('No se pudo descartar la venta', mensajeDeError(res.reason))
      }
      setDescartadas((prev) => [...prev, linea])
      toast.info('Venta descartada', 'Quedó registrada como pérdida del local.')
      router.refresh()
    })
  }

  function deshacerDescarte(idDetalle: string) {
    start(async () => {
      const res = await reincluirDetalleLiquidacionAction({ id_detalle: idDetalle })
      if (!res.ok) {
        return toast.error('No se pudo deshacer el descarte', mensajeDeError(res.reason))
      }
      setDescartadas((prev) => prev.filter((l) => l.id_detalle_venta !== idDetalle))
      toast.success('Descarte deshecho', 'La venta vuelve a estar pendiente de liquidación.')
      router.refresh()
    })
  }

  function confirmarGeneracion() {
    start(async () => {
      const res = await generarLiquidacionAction({
        id_revendedora: idRevendedora,
        desde,
        hasta,
        postergados: postergadas.map((l) => l.id_detalle_venta),
        observaciones: observaciones.trim() || null,
      })

      if (!res.ok) {
        setConfirmOpen(false)
        return toast.error('No se pudo generar la liquidación', mensajeDeError(res.reason))
      }

      toast.success('Liquidación generada', 'Las ventas del período fueron selladas.')
      router.push(`/revendedores/${idRevendedora}/liquidaciones/${res.data}`)
    })
  }

  const columnasVisibles: Column<PreviewLineaLiquidacion>[] = [
    {
      key: 'fecha_venta',
      label: 'Fecha venta',
      render: (l) => (
        <span className="font-mono text-xs">
          {formatearFecha(l.fecha_venta)}
        </span>
      ),
    },
    {
      key: 'producto',
      label: 'Producto',
      render: (l) => (
        <div>
          <div className="font-medium text-sm">{l.nombre_producto}</div>
          <div className="font-mono text-xs text-muted">SKU: {l.sku}</div>
        </div>
      ),
    },
    {
      key: 'precio_venta',
      label: 'Precio venta',
      render: (l) => <span className="font-mono">{formatearMoneda(Number(l.precio_venta))}</span>,
    },
    {
      key: 'porcentaje_preview',
      label: '% Est.',
      render: (l) => <span className="font-mono text-xs">{Number(l.porcentaje_preview)} %</span>,
    },
    {
      key: 'comision_estimada',
      label: 'Comisión est.',
      render: (l) => (
        <span className="font-mono">{formatearMoneda(Number(l.monto_comision_estimada))}</span>
      ),
    },
    {
      key: 'acciones',
      label: '',
      render: (l) => (
        <div className="flex justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={ocupado}
            onClick={() => postergarLinea(l.id_detalle_venta)}
          >
            Postergar
          </Button>
          <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => setADescartar(l)}>
            Descartar
          </Button>
        </div>
      ),
    },
  ]

  const columnasApartadas = (
    accion: string,
    onAccion: (idDetalle: string) => void,
  ): Column<PreviewLineaLiquidacion>[] => [
    {
      key: 'fecha_venta',
      label: 'Fecha venta',
      render: (l) => (
        <span className="font-mono text-xs">
          {formatearFecha(l.fecha_venta)}
        </span>
      ),
    },
    {
      key: 'producto',
      label: 'Producto',
      render: (l) => (
        <div>
          <div className="font-medium text-sm text-muted">{l.nombre_producto}</div>
          <div className="font-mono text-xs text-muted">SKU: {l.sku}</div>
        </div>
      ),
    },
    {
      key: 'precio_venta',
      label: 'Precio venta',
      render: (l) => (
        <span className="font-mono text-muted">{formatearMoneda(Number(l.precio_venta))}</span>
      ),
    },
    {
      key: 'acciones',
      label: '',
      render: (l) => (
        <Button
          variant="secondary"
          size="sm"
          disabled={ocupado}
          onClick={() => onAccion(l.id_detalle_venta)}
        >
          {accion}
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      {/* Selector de período */}
      <Card padding="none" className="p-6">
        <h2 className="font-display text-lg mb-4">Período de liquidación</h2>
        <FiltroPeriodo
          ariaLabel="Período de liquidación"
          idPrefix="liq"
          desde={desde}
          hasta={hasta}
        />
      </Card>

      {/* Tarjetas resumen devueltas por el SP preview_liquidacion */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Monto vendido"
          value={formatearMoneda(Number(preview.monto_vendido))}
          sub={`${preview.cantidad_lineas} ventas registradas`}
        />
        <Kpi
          label="Tramo resuelto"
          value={`${Number(preview.porcentaje_resuelto)} %`}
          sub="Por escala acumulada"
        />
        <Kpi
          label="Monto comisión"
          value={formatearMoneda(Number(preview.monto_comision))}
          sub="A favor de revendedor"
        />
        <Kpi
          label="Total a cobrar"
          value={formatearMoneda(Number(preview.monto_a_cobrar))}
          sub="A favor del negocio"
          variant={Number(preview.monto_a_cobrar) > 0 ? 'alert' : 'default'}
        />
      </div>

      {/* Líneas pendientes a liquidar */}
      <Card padding="none" className="p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold">Líneas a liquidar</h3>
          <span className="text-sm text-muted">{visibles.length} línea(s)</span>
        </div>

        <div className="overflow-x-auto">
          <Table
            data={visibles}
            columns={columnasVisibles}
            getRowId={(l) => l.id_detalle_venta}
            emptyState={
              <p className="p-4 text-center text-sm text-muted">
                No hay ventas pendientes de liquidación para el período seleccionado.
              </p>
            }
          />
        </div>
      </Card>

      {postergadas.length > 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card/50 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base text-muted font-medium">
              Postergadas para el próximo cierre
            </h3>
            <span className="text-xs text-muted">{postergadas.length} línea(s)</span>
          </div>

          <div className="overflow-x-auto">
            <Table
              data={postergadas}
              columns={columnasApartadas('Incluir', incluirLinea)}
              getRowId={(l) => l.id_detalle_venta}
            />
          </div>
        </div>
      )}

      {descartadas.length > 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card/50 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base text-muted font-medium">Descartadas</h3>
            <span className="text-xs text-muted">{descartadas.length} línea(s)</span>
          </div>

          <div className="overflow-x-auto">
            <Table
              data={descartadas}
              columns={columnasApartadas('Deshacer', deshacerDescarte)}
              getRowId={(l) => l.id_detalle_venta}
            />
          </div>
        </div>
      )}

      {/* Observaciones y confirmación */}
      <Card padding="none" className="p-4 sm:p-6 space-y-4">
        <Field htmlFor="liq-obs" label="Observaciones (opcional)">
          <Textarea
            id="liq-obs"
            placeholder="Anotaciones para la liquidación..."
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            rows={3}
          />
        </Field>

        <div className="flex justify-end gap-3 pt-2">
          <Button
            variant="secondary"
            onClick={() => router.push(`/revendedores/${idRevendedora}/liquidaciones`)}
            disabled={ocupado}
          >
            Cancelar
          </Button>
          <Button
            onClick={() => setConfirmOpen(true)}
            disabled={ocupado || visibles.length === 0}
          >
            Generar liquidación
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        title="¿Confirmar liquidación?"
        description={`Se sellarán ${visibles.length} líneas de venta por un total vendido de ${formatearMoneda(
          Number(preview.monto_vendido),
        )} y un total a cobrar de ${formatearMoneda(Number(preview.monto_a_cobrar))}.`}
        confirmLabel={pending ? 'Generando…' : 'Confirmar liquidación'}
        onConfirm={confirmarGeneracion}
        onCancel={() => setConfirmOpen(false)}
      />

      <ConfirmDialog
        open={aDescartar !== null}
        variant="danger"
        title="¿Descartar esta venta?"
        description="No se liquidará ni ahora ni en futuros cierres. Se registra como pérdida."
        confirmLabel={pending ? 'Descartando…' : 'Descartar'}
        onConfirm={confirmarDescarte}
        onCancel={() => setADescartar(null)}
      />
    </div>
  )
}
