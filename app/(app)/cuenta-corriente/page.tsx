import Link from 'next/link'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { PageBand } from '@/components/shell/PageBand'
import { Badge } from '@/components/ui/Badge'
import { buttonClassName } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import {
  getResumenCuentaCorriente,
  listAlertasProveedoresVencidos,
  listProveedoresCuentaCorrientePaginado,
} from '@/lib/dal/cuenta-corriente/resumen'
import type { FiltroCuentaCorriente } from '@/lib/types/cuenta-corriente'
import { AlertasVencidas } from './_components/AlertasVencidas'
import { kpisCuentaCorriente } from './_components/kpisCuentaCorriente'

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

  const [resumen, { items: proveedores, total }, vencidas] = await Promise.all([
    getResumenCuentaCorriente(),
    listProveedoresCuentaCorrientePaginado({
      busqueda: q,
      filtro,
      limite: PAGE_SIZE,
      desplazamiento: (pagina - 1) * PAGE_SIZE,
    }),
    listAlertasProveedoresVencidos(),
  ])

  const exportParams = new URLSearchParams()
  if (q) exportParams.set('q', q)
  if (filtro !== 'todos') exportParams.set('filtro', filtro)
  const exportHref = `/api/cuenta-corriente/export${exportParams.toString() ? `?${exportParams.toString()}` : ''}`

  // El listado con sus filtros viaja en `?from=` para volver a esta misma vista.
  const vistaParams = new URLSearchParams(exportParams)
  if (pagina > 1) vistaParams.set('pagina', String(pagina))
  const estaVista = `/cuenta-corriente${vistaParams.toString() ? `?${vistaParams.toString()}` : ''}`
  const from = encodeURIComponent(estaVista)

  const saldos = proveedores.flatMap((p) => p.saldos)
  const anchoSaldo = anchoMontos(saldos.map((s) => ({ valor: s.saldo, moneda: s.moneda })))
  const anchoVencido = anchoMontos(
    saldos.filter((s) => s.vencido > 0).map((s) => ({ valor: s.vencido, moneda: s.moneda })),
  )
  const hayFiltro = Boolean(q) || filtro !== 'todos'

  return (
    <>
      <PageBand
        breadcrumb={['Cuenta corriente']}
        title="Cuenta corriente"
        subtitle="Saldos, vencimientos y pagos con proveedores por moneda."
        filters={
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
            <div className="w-36">
              <SelectUrl
                id="filtro-cta-cte"
                param="filtro"
                label="Mostrar"
                valor={filtro}
                valorPorDefecto="todos"
                paramPagina="pagina"
                opciones={[
                  { value: 'todos', label: 'Todos' },
                  { value: 'con_deuda', label: 'Con deuda' },
                  { value: 'vencidos', label: 'Vencidos' },
                ]}
              />
            </div>
            <div className="w-full sm:w-80">
              <BusquedaUrl
                param="q"
                valor={q}
                placeholder="Buscar proveedor"
                paramPagina="pagina"
              />
            </div>
          </div>
        }
        kpis={kpisCuentaCorriente(resumen)}
      />
      <main className="flex-1 p-4 sm:p-6 space-y-6">
        <AlertasVencidas alertas={vencidas.alertas} total={vencidas.total} from={estaVista} />

        <Card as="section" padding="none">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="font-display text-lg">Proveedores</h2>
            <a href={exportHref} download className={buttonClassName('secondary', 'sm')}>
              Exportar Excel
            </a>
          </div>

          {proveedores.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">
              {pagina > 1
                ? 'No hay proveedores en esta página.'
                : hayFiltro
                  ? 'No hay proveedores que coincidan con el filtro.'
                  : 'Todavía no hay movimientos en cuenta corriente.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <DataTable>
                <THead>
                  <Th>Proveedor</Th>
                  <Th align="right">Saldo</Th>
                  <Th align="right">Vencido</Th>
                  <Th>Sin valorizar</Th>
                  <Th align="right">
                    <span className="sr-only">Acciones</span>
                  </Th>
                </THead>
                <TBody>
                  {proveedores.map((p) => {
                    const sinValorizar = p.saldos.reduce(
                      (acc, s) => acc + s.sin_valorizar,
                      0,
                    )
                    return (
                      <Tr key={p.id_proveedor}>
                        <Td>
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/cuenta-corriente/${p.id_proveedor}?from=${from}`}
                              className="font-medium hover:underline"
                            >
                              {p.nombre}
                            </Link>
                            {!p.activo && <Badge>De baja</Badge>}
                          </div>
                        </Td>
                        <Td align="right" className="whitespace-nowrap font-mono font-semibold">
                          {p.saldos.map((s) => (
                            <div key={s.moneda}>
                              <MontoColumna valor={s.saldo} moneda={s.moneda} ancho={anchoSaldo} />
                              {/* Va abajo: al lado correría el número de su columna. */}
                              {s.saldo < 0 && (
                                <div className="font-body text-xs font-normal text-muted">
                                  a favor
                                </div>
                              )}
                            </div>
                          ))}
                        </Td>
                        <Td align="right" className="whitespace-nowrap font-mono">
                          {p.saldos.map((s) => (
                            <div
                              key={s.moneda}
                              className={
                                s.vencido > 0 ? 'font-semibold text-alerta-ink' : 'text-muted'
                              }
                            >
                              {s.vencido > 0 ? (
                                <MontoColumna
                                  valor={s.vencido}
                                  moneda={s.moneda}
                                  ancho={anchoVencido}
                                />
                              ) : (
                                '—'
                              )}
                            </div>
                          ))}
                        </Td>
                        <Td>
                          {sinValorizar > 0 ? (
                            <Badge variant="warning">
                              {sinValorizar} {sinValorizar === 1 ? 'ingreso' : 'ingresos'}
                            </Badge>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </Td>
                        <Td align="right">
                          <Link
                            href={`/cuenta-corriente/${p.id_proveedor}?from=${from}`}
                            className={buttonClassName('ghost', 'sm', 'whitespace-nowrap')}
                          >
                            Ver cuenta
                          </Link>
                        </Td>
                      </Tr>
                    )
                  })}
                </TBody>
              </DataTable>
            </div>
          )}

          {total > PAGE_SIZE && (
            <div className="border-t border-border px-3">
              <PaginacionUrl page={pagina} pageSize={PAGE_SIZE} total={total} />
            </div>
          )}
        </Card>
      </main>
    </>
  )
}
