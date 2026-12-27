import Link from 'next/link'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Kpi } from '@/components/ui/Kpi'
import { DataTable, TBody, Td, Th, THead, Tr, TableFrame } from '@/components/ui/TableParts'
import {
  getResumenCuentaCorriente,
  listProveedoresCuentaCorrientePaginado,
} from '@/lib/dal/cuenta-corriente/resumen'
import type { FiltroCuentaCorriente } from '@/lib/types/cuenta-corriente'
import { MONEDA_LABEL } from '@/lib/types/moneda'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

const PAGE_SIZE = 25

function parseFiltro(raw?: string): FiltroCuentaCorriente {
  if (raw === 'con_deuda' || raw === 'vencidos') return raw
  return 'todos'
}

function parsePagina(raw?: string): number {
  const n = Number.parseInt(raw ?? '1', 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

export default async function CuentaCorrientePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filtro?: string; pagina?: string }>
}) {
  const sp = await searchParams
  const q = sp.q?.trim() ?? ''
  const filtro = parseFiltro(sp.filtro)
  const pagina = parsePagina(sp.pagina)

  const [resumen, { items: proveedores, total }] = await Promise.all([
    getResumenCuentaCorriente(),
    listProveedoresCuentaCorrientePaginado({
      busqueda: q,
      filtro,
      limite: PAGE_SIZE,
      desplazamiento: (pagina - 1) * PAGE_SIZE,
    }),
  ])

  const kpis =
    resumen.length > 0
      ? resumen
      : [{ moneda: 'ARS' as const, saldo: 0, vencido: 0, sin_valorizar: 0 }]

  const exportParams = new URLSearchParams()
  if (q) exportParams.set('q', q)
  if (filtro !== 'todos') exportParams.set('filtro', filtro)
  const exportHref = `/api/cuenta-corriente/export${exportParams.toString() ? `?${exportParams.toString()}` : ''}`

  // El listado con sus filtros viaja en `?from=` para volver a esta misma vista.
  const vistaParams = new URLSearchParams(exportParams)
  if (pagina > 1) vistaParams.set('pagina', String(pagina))
  const from = encodeURIComponent(
    `/cuenta-corriente${vistaParams.toString() ? `?${vistaParams.toString()}` : ''}`,
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-text">
            Cuenta corriente
          </h1>
          <p className="text-sm text-muted">
            Saldos, vencimientos y pagos con proveedores por moneda.
          </p>
        </div>
        <a
          href={exportHref}
          className="inline-flex items-center rounded-md border border-control-line bg-transparent px-3.5 py-2 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          Exportar Excel
        </a>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpis.map((k) => (
          <Kpi
            key={k.moneda}
            label={`Saldo ${MONEDA_LABEL[k.moneda]}`}
            value={`${formatearMontoMoneda(k.saldo, k.moneda)}${k.saldo < 0 ? ' (a favor)' : ''}`}
            variant={k.vencido > 0 ? 'alert' : 'default'}
            sub={
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  Vencido: {formatearMontoMoneda(k.vencido, k.moneda)}
                </span>
                {k.sin_valorizar > 0 && (
                  <span>
                    {k.sin_valorizar}{' '}
                    {k.sin_valorizar === 1
                      ? 'ingreso sin valorizar'
                      : 'ingresos sin valorizar'}
                  </span>
                )}
              </div>
            }
          />
        ))}
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <BusquedaUrl
              param="q"
              valor={q}
              placeholder="Buscar proveedor..."
              paramPagina="pagina"
            />
          </div>
          <div className="w-48">
            <SelectUrl
              id="filtro-cta-cte"
              param="filtro"
              valor={filtro}
              valorPorDefecto="todos"
              ariaLabel="Filtrar proveedores"
              paramPagina="pagina"
              opciones={[
                { value: 'todos', label: 'Todos' },
                { value: 'con_deuda', label: 'Con deuda' },
                { value: 'vencidos', label: 'Vencidos' },
              ]}
            />
          </div>
        </div>

        {proveedores.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            {pagina > 1
              ? 'No hay proveedores en esta página.'
              : q || filtro !== 'todos'
                ? 'No hay proveedores que coincidan con el filtro.'
                : 'Todavía no hay movimientos en cuenta corriente.'}
          </p>
        ) : (
          <TableFrame>
            <DataTable>
              <THead>
                <Tr>
                  <Th>Proveedor</Th>
                  <Th>Saldo</Th>
                  <Th>Vencido</Th>
                  <Th>Sin valorizar</Th>
                  <Th align="right">Detalle</Th>
                </Tr>
              </THead>
              <TBody>
              {proveedores.map((p) => {
                const totalSinVal = p.saldos.reduce(
                  (acc, s) => acc + s.sin_valorizar,
                  0,
                )
                return (
                  <Tr key={p.id_proveedor}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/cuenta-corriente/${p.id_proveedor}?from=${from}`}
                          className="font-medium text-text hover:underline"
                        >
                          {p.nombre}
                        </Link>
                        {!p.activo && (
                          <Badge variant="warning">De baja</Badge>
                        )}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-col gap-0.5 tabular-nums">
                        {p.saldos.map((s) => (
                          <span key={s.moneda}>
                            {formatearMontoMoneda(s.saldo, s.moneda)}
                            {s.saldo < 0 ? ' (a favor)' : ''}
                          </span>
                        ))}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-col gap-0.5 tabular-nums">
                        {p.saldos.map((s) => (
                          <span
                            key={s.moneda}
                            className={s.vencido > 0 ? 'font-medium text-alerta-ink' : 'text-muted'}
                          >
                            {s.vencido > 0
                              ? formatearMontoMoneda(s.vencido, s.moneda)
                              : '—'}
                          </span>
                        ))}
                      </div>
                    </Td>
                    <Td>
                      {totalSinVal > 0 ? (
                        <Badge variant="warning">
                          {totalSinVal}{' '}
                          {totalSinVal === 1 ? 'sin valorizar' : 'sin valorizar'}
                        </Badge>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/cuenta-corriente/${p.id_proveedor}?from=${from}`}
                        className="text-xs font-medium text-ink hover:underline"
                      >
                        Ver cuenta
                      </Link>
                    </Td>
                  </Tr>
                )
              })}
              </TBody>
            </DataTable>
          </TableFrame>
        )}

        <PaginacionUrl
          page={pagina}
          pageSize={PAGE_SIZE}
          total={total}
          param="pagina"
        />
      </Card>
    </div>
  )
}
