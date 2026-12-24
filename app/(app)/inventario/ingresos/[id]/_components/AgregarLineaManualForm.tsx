'use client'

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { CalculadoraCostoPorPeso } from '@/components/inventario/CalculadoraCostoPorPeso'
import { CampoCosto } from '@/components/inventario/CampoCosto'
import {
  ProductoNombreCombobox,
  type ProductoNombreValue,
} from '@/components/inventario/ProductoNombreCombobox'
import { clampUnidades, MAX_UNIDADES_LINEA } from '@/components/inventario/StockTalleLoader'
import { costoUnitarioDeLinea, type ModoCosto } from '@/lib/inventario/dominio/costo-linea'
import { buscarMatchNombre, indexarPorNombre } from '@/lib/inventario/dominio/producto-match'
import type { CategoriaRow, ProductoConDetalle, ProductoSinCosto } from '@/lib/types/inventario'
import type { DetalleImportado } from './RemitoImportPanel'

export function AgregarLineaManualForm({
  idIngreso,
  productos,
  categorias,
  puedeCargarCostos,
  pending,
  onStart,
  onImportar,
  onImported,
  mensajeDeError,
}: {
  idIngreso: string
  productos: (ProductoConDetalle | ProductoSinCosto)[]
  categorias: CategoriaRow[]
  puedeCargarCostos: boolean
  pending: boolean
  onStart: (fn: () => Promise<void>) => void
  onImportar: (input: {
    idIngreso: string
    lineas: Array<{
      esNuevo: boolean
      idProducto: string | null
      idCategoria: string | null
      nombre: string
      cantidad: number
      costoUnitario: number | null
      talles?: Array<{ talle: string; cantidad: number }>
    }>
  }) => Promise<{ ok: boolean; data?: { detalles: DetalleImportado[] }; reason?: string }>
  onImported: (detalles: DetalleImportado[]) => void
  mensajeDeError: (reason: string) => string
}) {
  const toast = useToast()
  const catInicial = categorias[0]?.id_categoria ?? ''
  const [linea, setLinea] = useState<ProductoNombreValue>({
    nombre: '',
    idProducto: '',
    esNuevo: true,
  })
  const [idCategoriaAdd, setIdCategoriaAdd] = useState(catInicial)
  const [cantidad, setCantidad] = useState('1')
  const [costoLinea, setCostoLinea] = useState('')
  const [modoCosto, setModoCosto] = useState<ModoCosto>('unitario')
  const [talleAdd, setTalleAdd] = useState('')

  const index = useMemo(() => indexarPorNombre(productos), [productos])
  const matchLinea = buscarMatchNombre(index, linea.nombre)

  const tallesAdd = (() => {
    const catId = linea.esNuevo
      ? idCategoriaAdd
      : productos.find((p) => p.id_producto === linea.idProducto)?.categoria?.id_categoria
    return categorias.find((c) => c.id_categoria === catId)?.talles ?? []
  })()

  function addLinea(e: React.FormEvent) {
    e.preventDefault()
    const nombre = linea.nombre.trim()
    if (!nombre) return toast.error('Escribí el producto')
    if (linea.esNuevo && matchLinea) {
      return toast.error('Ese nombre ya existe', 'Cambiá el nombre o desmarcá "es nuevo" para vincularlo')
    }
    if (linea.esNuevo && !idCategoriaAdd) return toast.error('Elegí la categoría del producto nuevo')
    if (!linea.esNuevo && !linea.idProducto) {
      return toast.error('Elegí un producto del inventario', 'O marcá "es nuevo" si no existe')
    }
    const cant = Number(cantidad || 0)
    const unitario = costoUnitarioDeLinea(modoCosto, costoLinea, cantidad)
    const costo = puedeCargarCostos && unitario.trim() ? Number(unitario) : null
    if (cant <= 0) return toast.error('Cantidad inválida')
    if (costo != null && costo < 0) return toast.error('Costo inválido')

    onStart(async () => {
      const res = await onImportar({
        idIngreso,
        lineas: [
          {
            esNuevo: linea.esNuevo,
            idProducto: linea.esNuevo ? null : linea.idProducto || null,
            idCategoria: linea.esNuevo ? idCategoriaAdd || null : null,
            nombre,
            cantidad: cant,
            costoUnitario: costo,
            talles: talleAdd ? [{ talle: talleAdd, cantidad: cant }] : undefined,
          },
        ],
      })
      if (!res.ok) return toast.error('No se pudo agregar', mensajeDeError(res.reason ?? 'error'))
      onImported(res.data!.detalles)
      setLinea({ nombre: '', idProducto: '', esNuevo: true })
      setIdCategoriaAdd(catInicial)
      setCantidad('1')
      setCostoLinea('')
      setTalleAdd('')
    })
  }

  const prodLinea = !linea.esNuevo && linea.idProducto
    ? productos.find((p) => p.id_producto === linea.idProducto)
    : undefined
  const catLinea = linea.esNuevo
    ? categorias.find((c) => c.id_categoria === idCategoriaAdd)
    : prodLinea
      ? (prodLinea.categoria ?? categorias.find((c) => c.id_categoria === prodLinea.id_categoria))
      : undefined

  return (
    <form onSubmit={addLinea} className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Agregar producto a mano</h3>
        <div className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs">
          <button
            type="button"
            onClick={() => {
              setLinea((l) => ({ ...l, esNuevo: true, idProducto: '' }))
              setTalleAdd('')
            }}
            className={`px-3 py-1.5 font-medium transition-colors ${
              linea.esNuevo ? 'bg-block text-block-ink' : 'text-muted hover:bg-card-2'
            }`}
          >
            Es nuevo
          </button>
          <button
            type="button"
            onClick={() => {
              setLinea((l) => ({
                ...l,
                esNuevo: false,
                idProducto: matchLinea?.id_producto ?? l.idProducto,
              }))
              setTalleAdd('')
            }}
            className={`px-3 py-1.5 font-medium transition-colors ${
              !linea.esNuevo ? 'bg-block text-block-ink' : 'text-muted hover:bg-card-2'
            }`}
          >
            Del inventario
          </button>
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-3 ${puedeCargarCostos ? 'md:grid-cols-6' : 'md:grid-cols-5'} md:items-end`}>
        <div className="md:col-span-2">
          <Field htmlFor="l-prod" label="Producto">
            <ProductoNombreCombobox
              productos={productos}
              value={linea}
              onChange={(next) => {
                setLinea(next)
                setTalleAdd('')
              }}
            />
          </Field>
        </div>

        {linea.esNuevo && (
          <Field htmlFor="l-cat" label="Categoría (nuevo)">
            <Select
              id="l-cat"
              value={idCategoriaAdd}
              onChange={(e) => {
                setIdCategoriaAdd(e.target.value)
                setTalleAdd('')
              }}
            >
              {categorias.map((c) => (
                <option key={c.id_categoria} value={c.id_categoria}>
                  {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field htmlFor="l-talle" label="Talle">
          <Select
            id="l-talle"
            value={talleAdd}
            onChange={(e) => setTalleAdd(e.target.value)}
            disabled={tallesAdd.length === 0}
          >
            <option value="">Sin talle</option>
            {tallesAdd.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="l-cant" label="Cantidad">
          <NumberInput
            id="l-cant"
            min={1}
            max={MAX_UNIDADES_LINEA}
            step={1}
            value={cantidad}
            onChange={(e) => setCantidad(clampUnidades(e.target.value))}
          />
        </Field>

        {puedeCargarCostos && (
          <div className="md:col-span-2">
            <Field htmlFor="l-costo" label="Costo">
              <CampoCosto
                id="l-costo"
                modo={modoCosto}
                costo={costoLinea}
                cantidad={cantidad}
                disabled={pending}
                onCostoChange={setCostoLinea}
                onModoChange={(modo, costo) => {
                  setModoCosto(modo)
                  setCostoLinea(costo)
                }}
              />
            </Field>
          </div>
        )}

        <Button type="submit" disabled={pending}>
          {pending ? 'Agregando…' : 'Agregar línea'}
        </Button>
      </div>

      {puedeCargarCostos && catLinea?.lleva_peso && (
        <CalculadoraCostoPorPeso
          key={`${prodLinea?.id_producto ?? (linea.esNuevo ? 'nuevo' : 'sin-prod')}-${modoCosto}`}
          modo={modoCosto}
          pesoInicial={modoCosto === 'unitario' ? (prodLinea?.peso_gramos ?? null) : null}
          moneda="ARS"
          disabled={pending}
          onCostoCalculado={setCostoLinea}
        />
      )}

      {linea.esNuevo && matchLinea && (
        <p className="text-xs text-alerta-ink">
          Ya existe un producto con este nombre. Cambiá el nombre o usá «Del inventario» para vincularlo.
        </p>
      )}
      {!linea.esNuevo && linea.nombre.trim() && !linea.idProducto && (
        <p className="text-xs text-muted">
          Ese producto no está en tu inventario. Elegí uno del listado o marcá «Es nuevo» para crearlo.
        </p>
      )}
    </form>
  )
}
