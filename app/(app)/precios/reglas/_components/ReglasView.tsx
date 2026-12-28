'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import {
  ALCANCE_LABEL,
  TIPO_REGLA_LABEL,
  formaPagoLabel,
  type ImpactoBajaRegla,
  type PlanCuotasRow,
  type ReglaPrecioRow,
  type TipoRegla,
} from '@/lib/types/precios'
import { bajaReglaAction, impactoBajaReglaAction } from '../../_actions/reglas'
import { PlanesCuotasModal } from '../../_components/PlanesCuotasModal'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { TableFrame, DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Card } from '@/components/ui/Card'
import { formatearFecha } from '@/lib/fechas'

const TIPO_VARIANT: Record<TipoRegla, 'success' | 'info' | 'warning'> = {
  margen: 'info',
  descuento: 'success',
  recargo: 'warning',
}

/**
 * La más nueva primero: entre reglas de margen del mismo alcance es la que
 * gana (00178). La prioridad ya no decide nada y no se muestra.
 */
function ordenarPorCreacion(grupo: ReglaPrecioRow[]): ReglaPrecioRow[] {
  return [...grupo].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export function ReglasView({
  initial,
  planesCuotas,
  puedeVerMargenes = false,
}: {
  initial: ReglaPrecioRow[]
  planesCuotas: PlanCuotasRow[]
  puedeVerMargenes?: boolean
}) {
  const router = useRouter()
  const toast = useToast()
  const [rows, setRows] = useState(initial)
  const [confirm, setConfirm] = useState<ReglaPrecioRow | null>(null)
  const [impactoBaja, setImpactoBaja] = useState<{
    idRegla: string
    datos: ImpactoBajaRegla | null
  } | null>(null)
  const [pending, start] = useTransition()
  const [planes, setPlanes] = useState(planesCuotas)
  const [cuotasOpen, setCuotasOpen] = useState(false)

  function abrirConfirmacionBaja(r: ReglaPrecioRow) {
    setConfirm(r)
    setImpactoBaja(null)
    if (r.tipo_regla !== 'margen' || !puedeVerMargenes) return
    void impactoBajaReglaAction(r.id_regla)
      .then((res) => {
        if (res.ok && res.data) {
          setImpactoBaja({ idRegla: r.id_regla, datos: res.data.impacto })
        }
      })
      .catch(() => {})
  }

  function ejecutarBaja() {
    if (!confirm) return
    const r = confirm
    setConfirm(null)
    setImpactoBaja(null)
    start(async () => {
      const res = await bajaReglaAction(r.id_regla)
      if (!res.ok) return toast.error('No se pudo dar de baja', mensajeDeError(res.reason))
      toast.success('Regla dada de baja')
      setRows((rs) => rs.filter((x) => x.id_regla !== r.id_regla))
      router.refresh()
    })
  }

  function fmtValor(r: ReglaPrecioRow): string {
    if (r.tipo_valor === 'porcentaje') {
      return `${(r.valor * 100).toFixed(2)}%`
    }
    const n = Number(r.valor)
    const monto = `$ ${n.toLocaleString('es-AR', {
      minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      maximumFractionDigits: 2,
    })}`
    if (r.tipo_valor === 'precio_fijo') {
      return `Precio fijo ${monto}`
    }
    return monto
  }

  function fmtVigencia(r: ReglaPrecioRow): string {
    const desde = r.fecha_inicio ? formatearFecha(r.fecha_inicio) : 'ahora'
    const hasta = r.fecha_hasta ? formatearFecha(r.fecha_hasta) : 'indefinido'
    return `${desde} → ${hasta}`
  }

  const grupos = useMemo(() => groupBy(rows, (r) => r.tipo_regla), [rows])

  return (
    <div className="space-y-6">
      {/* Los planes de cuotas son el paso previo a un recargo por cuotas, así
          que su configuración vive donde se administran las reglas. */}
      <Card padding="none" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <p className="text-sm text-muted">
          Planes de cuotas activos:{' '}
          {planes.some((p) => p.activo) ? (
            <b className="text-text">
              {planes
                .filter((p) => p.activo)
                .map((p) => p.cuotas)
                .join(' · ')}
            </b>
          ) : (
            <span className="text-muted">ninguno</span>
          )}
        </p>
        <Button variant="secondary" size="sm" onClick={() => setCuotasOpen(true)}>
          Editar cuotas
        </Button>
      </Card>

      {rows.length === 0 && (
        <Card padding="none" className="border-dashed p-10 text-center">
          <p className="font-display text-lg mb-2">Sin reglas configuradas</p>
          <p className="text-sm text-muted mb-4">
            Creá al menos una regla de margen para poder calcular precios.
          </p>
        </Card>
      )}

      {rows.length > 0 && (
        <p className="text-sm text-muted">
          Ordenadas de la más nueva a la más vieja dentro de cada tipo. Entre dos reglas de
          margen del mismo alcance gana la más nueva.
        </p>
      )}

      {(['margen', 'descuento', 'recargo'] as TipoRegla[]).map((tipo) => {
        const grupo = grupos.get(tipo) ?? []
        if (grupo.length === 0) return null
        const ordenado = ordenarPorCreacion(grupo)
        return (
          <section key={tipo}>
            <div className="mb-3 flex items-center gap-2">
              <Badge variant={TIPO_VARIANT[tipo]}>{TIPO_REGLA_LABEL[tipo]}</Badge>
              <span className="text-sm text-muted">
                {grupo.length} regla{grupo.length === 1 ? '' : 's'}
              </span>
            </div>
            <TableFrame>
              <DataTable className="min-w-[900px] table-fixed">
                <colgroup>
                  <col className="w-[28%]" />
                  <col className="w-[14%]" />
                  <col className="w-[14%]" />
                  <col className="w-[13%]" />
                  <col className="w-[19%]" />
                  <col className="w-[12%]" />
                </colgroup>
                <THead>
                  <Th>Nombre</Th>
                  <Th>Alcance</Th>
                  <Th>Forma pago</Th>
                  <Th align="right">Valor</Th>
                  <Th>Vigencia</Th>
                  <Th></Th>
                </THead>
                <TBody>
                  {ordenado.map((r) => (
                    <Tr key={r.id_regla}>
                      <Td>
                        <div className="truncate" title={r.nombre}>
                          {r.nombre}
                        </div>
                      </Td>
                      <Td>{ALCANCE_LABEL[r.alcance]}</Td>
                      <Td>
                        {r.forma_pago ? formaPagoLabel(r.forma_pago) : <span className="text-muted">—</span>}
                      </Td>
                      <Td align="right" className="font-mono">{fmtValor(r)}</Td>
                      <Td className="text-xs text-muted">{fmtVigencia(r)}</Td>
                      <Td align="right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => abrirConfirmacionBaja(r)}
                          disabled={pending}
                        >
                          Dar de baja
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </DataTable>
            </TableFrame>
          </section>
        )
      })}

      <ConfirmDialog
        open={!!confirm}
        title="Dar de baja regla"
        description={descripcionBaja(
          confirm,
          impactoBaja?.idRegla === confirm?.id_regla ? impactoBaja?.datos ?? null : null,
        )}
        variant="danger"
        confirmLabel="Sí, dar de baja"
        cancelLabel="Cancelar"
        onConfirm={ejecutarBaja}
        onCancel={() => {
          setConfirm(null)
          setImpactoBaja(null)
        }}
      />

      <PlanesCuotasModal
        open={cuotasOpen}
        onClose={() => setCuotasOpen(false)}
        planes={planes}
        onChange={setPlanes}
      />
    </div>
  )
}

function descripcionBaja(regla: ReglaPrecioRow | null, impacto: ImpactoBajaRegla | null): string {
  if (!regla) return ''
  const textoBase = `"${regla.nombre}" dejará de aplicarse. Los precios ya guardados no cambian. Si es una regla de margen, los productos afectados van a marcarse como desactualizados.`
  if (regla.tipo_regla !== 'margen' || !impacto) return textoBase
  const total = impacto.quedan_sin_regla + impacto.pasan_a_otra
  if (total === 0) {
    return `"${regla.nombre}" dejará de aplicarse. No hay productos activos que hoy usen esta regla.`
  }
  const partes = [
    `${impacto.quedan_sin_regla} ${impacto.quedan_sin_regla === 1 ? 'queda' : 'quedan'} sin regla`,
    `${impacto.pasan_a_otra} ${impacto.pasan_a_otra === 1 ? 'pasa' : 'pasan'} a otra regla`,
  ]
  if (impacto.suben != null && impacto.bajan != null) {
    partes.push(
      `${impacto.suben} ${impacto.suben === 1 ? 'sube' : 'suben'}`,
      `${impacto.bajan} ${impacto.bajan === 1 ? 'baja' : 'bajan'}`,
    )
  }
  return `"${regla.nombre}" dejará de aplicarse. Los precios ya guardados no cambian. Impacto actual: ${partes.join(', ')}.`
}

function groupBy<T, K>(arr: T[], key: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>()
  for (const item of arr) {
    const k = key(item)
    const bucket = map.get(k) ?? []
    bucket.push(item)
    map.set(k, bucket)
  }
  return map
}
