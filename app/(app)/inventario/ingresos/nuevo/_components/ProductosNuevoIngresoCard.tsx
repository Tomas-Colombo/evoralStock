'use client'

import type { ChangeEvent, ComponentProps, RefObject } from 'react'
import { AdvertenciasPdf } from '@/components/inventario/AdvertenciasPdf'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import type {
  CategoriaRow,
  ProductoConDetalle,
  ProductoSinCosto,
} from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { resolverProductoDeCodigoAction } from '../../../_actions/productos'
import { LineaNuevoIngreso, type FilaNuevoIngreso } from './LineaNuevoIngreso'

export function ProductosNuevoIngresoCard({
  fileRef,
  onFileChange,
  onAgregarFila,
  pending,
  filas,
  categorias,
  productos,
  productosBuscador,
  tallesDisponibles,
  matchDe,
  moneda,
  cotizacionValor,
  puedeCargarCostos,
  onActualizar,
  onCambiarNombre,
  onCambiarCantidad,
  onVincularProducto,
  onQuitar,
  onAbrirNuevaCategoria,
  advertencias,
}: {
  fileRef: RefObject<HTMLInputElement | null>
  onFileChange: (e: ChangeEvent<HTMLInputElement>) => void
  onAgregarFila: () => void
  pending: boolean
  filas: FilaNuevoIngreso[]
  categorias: CategoriaRow[]
  productos: (ProductoConDetalle | ProductoSinCosto)[]
  productosBuscador: ComponentProps<typeof LineaNuevoIngreso>['productosBuscador']
  tallesDisponibles: (f: FilaNuevoIngreso) => string[]
  matchDe: (f: FilaNuevoIngreso) => ProductoConDetalle | ProductoSinCosto | null
  moneda: Moneda
  cotizacionValor?: number | null
  puedeCargarCostos: boolean
  onActualizar: (clave: string, patch: Partial<FilaNuevoIngreso>) => void
  onCambiarNombre: (clave: string, nombre: string) => void
  onCambiarCantidad: (clave: string, valor: string) => void
  onVincularProducto: (clave: string, idProducto: string) => void
  onQuitar: (clave: string) => void
  onAbrirNuevaCategoria: (clave: string) => void
  advertencias: string[]
}) {
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Productos</h2>
          <p className="text-xs text-muted">
            Cargá las líneas desde el remito en PDF o a mano. Podés combinar ambas.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label>
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf"
              onChange={onFileChange}
              disabled={pending}
              className="hidden"
            />
            <span className="inline-flex cursor-pointer items-center rounded-md border border-border bg-card-2 px-4 py-2 text-sm hover:bg-card">
              {pending ? 'Leyendo…' : 'Importar PDF'}
            </span>
          </label>
          <Button variant="secondary" size="sm" onClick={onAgregarFila} disabled={pending}>
            + Agregar producto
          </Button>
        </div>
      </div>

      {filas.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-card-2 px-4 py-8 text-center text-sm text-muted">
          Todavía no cargaste productos. Importá un PDF o agregá uno a mano.
        </div>
      ) : (
        <div className="space-y-2">
          {filas.map((f) => (
            <LineaNuevoIngreso
              key={f.clave}
              fila={f}
              categorias={categorias}
              productos={productos}
              productosBuscador={productosBuscador}
              talles={tallesDisponibles(f)}
              match={matchDe(f)}
              moneda={moneda}
              cotizacionValor={cotizacionValor ?? undefined}
              puedeCargarCostos={puedeCargarCostos}
              pending={pending}
              onActualizar={onActualizar}
              onCambiarNombre={onCambiarNombre}
              onCambiarCantidad={onCambiarCantidad}
              onVincularProducto={onVincularProducto}
              onQuitar={onQuitar}
              onAbrirNuevaCategoria={onAbrirNuevaCategoria}
              resolverCodigo={resolverProductoDeCodigoAction}
            />
          ))}
        </div>
      )}

      <AdvertenciasPdf advertencias={advertencias} titulo="Renglones del PDF que no pude interpretar" />
    </Card>
  )
}
