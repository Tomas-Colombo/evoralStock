'use client'

import { type ComponentProps } from 'react'
import { IconButton } from '@/components/ui/IconButton'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import { CalculadoraCostoPorPeso } from '@/components/inventario/CalculadoraCostoPorPeso'
import { CampoCosto } from '@/components/inventario/CampoCosto'
import { LineaTallesField } from '@/components/inventario/LineaTallesField'
import { NuevoReestockToggle } from '@/components/inventario/NuevoReestockToggle'
import { ProductoBuscadorField } from '@/components/inventario/ProductoBuscadorField'
import {
  MAX_UNIDADES_LINEA,
  type BorradorTalle,
  type LineaTalle,
} from '@/components/inventario/StockTalleLoader'
import { type ModoCosto } from '@/lib/inventario/dominio/costo-linea'
import { sugerirCategoria } from '@/lib/inventario/dominio/categoria-match'
import type {
  CategoriaRow,
  ProductoConDetalle,
  ProductoSinCosto,
} from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'

/** Valor sentinela del select de categoría: abre el alta rápida de categoría. */
export const NUEVA_CATEGORIA = '__nueva__'

/** Línea en edición: producto (nuevo o vinculado) + cantidad + costo + talles. */
export type FilaNuevoIngreso = {
  clave: string
  nombre: string
  cantidad: string
  costo: string // lo tipeado: por unidad o total, según modoCosto
  modoCosto: ModoCosto
  // El costo vino precargado del producto (siempre en ARS): en un comprobante
  // USD se mandaba como dólares y se convertía otra vez, dando costos millonarios.
  costoPrecargado?: boolean
  esNuevo: boolean
  idProducto: string // producto vinculado cuando esNuevo=false
  idCategoria: string // categoría del producto nuevo (por línea)
  talles: LineaTalle[] // desglose por talle (opcional)
  tallesAbierto: boolean
  borradorTalle?: BorradorTalle | null
}

type ProductoBuscador = { id: string; nombre: string; sku: string | null }

export function LineaNuevoIngreso({
  fila: f,
  categorias,
  productos,
  productosBuscador,
  talles,
  match,
  moneda,
  cotizacionValor,
  puedeCargarCostos,
  pending,
  onActualizar,
  onCambiarNombre,
  onCambiarCantidad,
  onVincularProducto,
  onQuitar,
  onAbrirNuevaCategoria,
  resolverCodigo,
}: {
  fila: FilaNuevoIngreso
  categorias: CategoriaRow[]
  productos: (ProductoConDetalle | ProductoSinCosto)[]
  productosBuscador: ProductoBuscador[]
  talles: string[]
  match: { id_producto: string } | null
  moneda: Moneda
  cotizacionValor?: number
  puedeCargarCostos: boolean
  pending: boolean
  onActualizar: (clave: string, patch: Partial<FilaNuevoIngreso>) => void
  onCambiarNombre: (clave: string, nombre: string) => void
  onCambiarCantidad: (clave: string, cantidad: string) => void
  onVincularProducto: (clave: string, idProducto: string) => void
  onQuitar: (clave: string) => void
  onAbrirNuevaCategoria: (clave: string) => void
  resolverCodigo: ComponentProps<typeof ProductoBuscadorField>['resolverCodigo']
}) {
  const cantNum = Number(f.cantidad || 0)
  const prodLinea =
    !f.esNuevo && f.idProducto
      ? productos.find((p) => p.id_producto === f.idProducto)
      : undefined
  const catLinea = f.esNuevo
    ? categorias.find((c) => c.id_categoria === f.idCategoria)
    : prodLinea
      ? (prodLinea.categoria ?? categorias.find((c) => c.id_categoria === prodLinea.id_categoria))
      : undefined
  const llevaPeso = catLinea?.lleva_peso ?? false
  const pesoInicialLinea = prodLinea?.peso_gramos ?? null

  return (
    <div className="rounded-lg border border-border bg-card-2 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {f.esNuevo && (
          <Input
            value={f.nombre}
            onChange={(e) => onCambiarNombre(f.clave, e.target.value)}
            placeholder="Producto"
            className="min-w-[9rem] flex-[2]"
          />
        )}

        <NuevoReestockToggle
          esNuevo={f.esNuevo}
          onNuevo={() =>
            onActualizar(f.clave, {
              esNuevo: true,
              idCategoria: sugerirCategoria(f.nombre, categorias) ?? '',
              talles: [],
              tallesAbierto: false,
              borradorTalle: null,
            })
          }
          onReestock={() => onVincularProducto(f.clave, match?.id_producto ?? f.idProducto)}
        />

        {f.esNuevo && (
          <Select
            value={f.idCategoria}
            onChange={(e) => {
              if (e.target.value === NUEVA_CATEGORIA) {
                onAbrirNuevaCategoria(f.clave)
                return
              }
              onActualizar(f.clave, {
                idCategoria: e.target.value,
                talles: [],
                tallesAbierto: false,
                borradorTalle: null,
              })
            }}
            aria-label="Categoría del producto nuevo"
            className="min-w-[8rem] flex-1"
          >
            <option value="" disabled>
              Elegí una categoría
            </option>
            {categorias.map((c) => (
              <option key={c.id_categoria} value={c.id_categoria}>
                {c.nombre}
              </option>
            ))}
            <option value={NUEVA_CATEGORIA}>+ Nueva categoría…</option>
          </Select>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="text-xs text-muted">Cant.</span>
          <NumberInput
            min={1}
            max={MAX_UNIDADES_LINEA}
            step={1}
            value={f.cantidad}
            onChange={(e) => onCambiarCantidad(f.clave, e.target.value)}
            aria-label="Cantidad"
            className="w-16 text-right"
          />
        </div>

        {puedeCargarCostos && (
          <CampoCosto
            modo={f.modoCosto}
            costo={f.costo}
            cantidad={f.cantidad}
            moneda={moneda}
            cotizacion={cotizacionValor}
            disabled={pending}
            onCostoChange={(costo) => onActualizar(f.clave, { costo, costoPrecargado: false })}
            onModoChange={(modoCosto, costo) => onActualizar(f.clave, { modoCosto, costo })}
          />
        )}

        <IconButton
          type="button"
          onClick={() => onQuitar(f.clave)}
          disabled={pending}
          aria-label="Quitar línea"
          className="ml-auto"
        >
          ✕
        </IconButton>
      </div>

      {!f.esNuevo && (
        <div className="mt-2">
          <ProductoBuscadorField
            id={`prod-buscador-${f.clave}`}
            label="Producto existente"
            productos={productosBuscador}
            idProducto={f.idProducto}
            onElegir={(id) => onVincularProducto(f.clave, id)}
            resolverCodigo={resolverCodigo}
            slugNoDisponible="producto-no-disponible-ingreso"
            disabled={pending}
          />
        </div>
      )}

      {puedeCargarCostos && llevaPeso && (
        <div className="mt-2">
          <CalculadoraCostoPorPeso
            key={`${prodLinea?.id_producto ?? (f.esNuevo ? 'nuevo' : 'sin-prod')}-${f.modoCosto}`}
            modo={f.modoCosto}
            pesoInicial={f.modoCosto === 'unitario' ? pesoInicialLinea : null}
            moneda={moneda}
            disabled={pending}
            onCostoCalculado={(costo) =>
              onActualizar(f.clave, { costo, costoPrecargado: false })
            }
          />
        </div>
      )}

      {(match && f.esNuevo) || talles.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {match && f.esNuevo && (
            <span className="text-xs text-alerta-ink">
              Ya existe un producto con este nombre. Cambiá el nombre o usá «Reestock».
            </span>
          )}
          <LineaTallesField
            talles={talles}
            value={f.talles}
            max={cantNum}
            abierto={f.tallesAbierto}
            borrador={f.borradorTalle ?? null}
            disabled={pending}
            onToggleAbierto={(abierto) => onActualizar(f.clave, { tallesAbierto: abierto })}
            onChange={(v) => onActualizar(f.clave, { talles: v })}
            onBorradorChange={(b) => onActualizar(f.clave, { borradorTalle: b })}
          />
        </div>
      ) : null}
    </div>
  )
}
