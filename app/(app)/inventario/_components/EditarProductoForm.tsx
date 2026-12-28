'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import { Textarea } from '@/components/ui/Textarea'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import type { CategoriaRow, ProductoRow } from '@/lib/types/inventario'
import { updateProductoAction } from '@/app/(app)/inventario/_actions/productos'
import { Select } from '@/components/ui/Select'
import { CampoCosto, MotivoYAvisosCosto, PrecioDesactualizado } from './CamposCorreccionCosto'
import { useCorreccionCosto } from './useCorreccionCosto'

/** Campos mínimos que la UI toca para editar un producto. Toma `ProductoRow`
 *  o cualquier subtipo (p. ej. `ProductoConDetalle` de la tabla). */
export type ProductoEditable = Pick<
  ProductoRow,
  'id_producto' | 'nombre' | 'id_categoria' | 'stock_minimo' | 'descripcion' | 'peso_gramos'
>

/**
 * Edición de producto. Un solo formulario para la ruta `/inventario/productos/[id]`
 * (enlaces directos desde el buscador) y el modal del listado y de la ficha:
 * antes eran dos copias casi idénticas. Sin `onSuccess` vuelve al inventario.
 * Siembra el estado al montar, así que quien lo reutiliza con otro producto
 * tiene que remontarlo (`key`).
 *
 * Con `puedeCorregirCosto` suma el costo vigente. Se guarda aparte de los demás
 * datos, por la misma vía que "Corregir costo", y solo si cambió. Un producto que
 * todavía no tiene costo no muestra el campo: ahí no hay nada que corregir.
 */
export function EditarProductoForm({
  producto,
  categorias,
  puedeCorregirCosto = false,
  puedeActualizarPrecio = false,
  onSuccess,
  onCancel,
}: {
  producto: ProductoEditable
  categorias: CategoriaRow[]
  puedeCorregirCosto?: boolean
  puedeActualizarPrecio?: boolean
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [nombre, setNombre] = useState(producto.nombre)
  const [idCategoria, setIdCategoria] = useState(producto.id_categoria)
  const [stockMinimo, setStockMinimo] = useState(String(producto.stock_minimo))
  const [pesoGramos, setPesoGramos] = useState(
    producto.peso_gramos != null ? String(producto.peso_gramos) : '',
  )
  const [descripcion, setDescripcion] = useState(producto.descripcion ?? '')

  const correccion = useCorreccionCosto(
    puedeCorregirCosto
      ? { camino: 'producto', idProducto: producto.id_producto, nombreProducto: producto.nombre }
      : null,
    puedeActualizarPrecio,
  )
  const muestraCosto = correccion.cargando || correccion.costoActual != null
  const [costoCorregido, setCostoCorregido] = useState(false)

  const llevaPeso = categorias.find((c) => c.id_categoria === idCategoria)?.lleva_peso ?? false

  const [errors, setErrors] = useState<{ nombre?: string; categoria?: string; costo?: string }>({})
  const { errorDe, errorGeneral, limpiarErrores, aplicarFallo } = useErroresDeFormulario()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    limpiarErrores()
    const errs: typeof errors = {}
    if (nombre.trim().length < 2) errs.nombre = 'Mínimo 2 caracteres'
    if (!idCategoria) errs.categoria = 'Elegí una categoría'
    if (correccion.cambio && !correccion.montoValido) errs.costo = 'Ingresá un costo mayor a cero'
    setErrors(errs)
    if (Object.keys(errs).length > 0) return

    start(async () => {
      const res = await updateProductoAction(producto.id_producto, {
        nombre: nombre.trim(),
        id_categoria: idCategoria,
        stock_minimo: Number(stockMinimo || 0),
        descripcion: descripcion.trim() || null,
        ...(llevaPeso ? { peso_gramos: pesoGramos.trim() ? Number(pesoGramos) : null } : {}),
      })
      if (!res.ok) return aplicarFallo(res)

      if (correccion.cambio) {
        const costo = await correccion.guardar()
        if (!costo.ok) {
          setErrors({ costo: `Los demás datos se guardaron, pero el costo no. ${costo.mensaje}` })
          router.refresh()
          return
        }
        toast.success('Producto y costo actualizados')
        router.refresh()
        if (costo.precioDesactualizado) {
          setCostoCorregido(true)
        } else {
          terminar()
        }
        return
      }

      toast.success('Producto actualizado')
      terminar()
      router.refresh()
    })
  }

  function terminar() {
    if (onSuccess) onSuccess()
    else router.push('/inventario')
  }

  if (costoCorregido) return <PrecioDesactualizado onCerrar={terminar} />

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field htmlFor="prod-nombre" label="Nombre" required error={errors.nombre}>
        <Input
          id="prod-nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
          invalid={!!errors.nombre}
        />
      </Field>

      <Field htmlFor="prod-cat" label="Categoría" required error={errors.categoria}>
        <Select
          id="prod-cat"
          value={idCategoria}
          onChange={(e) => setIdCategoria(e.target.value)}
          aria-invalid={!!errors.categoria || undefined}
        >
          {categorias.map((c) => (
            <option key={c.id_categoria} value={c.id_categoria}>
              {c.nombre}
            </option>
          ))}
        </Select>
      </Field>

      {muestraCosto && (
        <CampoCosto
          correccion={correccion}
          etiqueta="Costo"
          error={errors.costo}
          disabled={pending}
        />
      )}
      <FormError message={correccion.errorCarga} />
      {muestraCosto && correccion.cambio && (
        <MotivoYAvisosCosto correccion={correccion} disabled={pending} />
      )}

      <Field htmlFor="prod-stock" label="Stock mínimo">
        <NumberInput
          id="prod-stock"
          min={0}
          value={stockMinimo}
          onChange={(e) => setStockMinimo(e.target.value)}
        />
      </Field>

      {llevaPeso && (
        <Field htmlFor="prod-peso" label="Peso en gramos (opcional)">
          <NumberInput
            id="prod-peso"
            min={0.001}
            step={0.001}
            value={pesoGramos}
            onChange={(e) => setPesoGramos(e.target.value)}
            placeholder="Ej: 4.5"
          />
        </Field>
      )}

      <Field htmlFor="prod-desc" label="Descripción">
        <Textarea
          id="prod-desc"
          rows={3}
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
        />
      </Field>

      <FormError message={errorGeneral} />

      <div className="flex justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          onClick={() => (onCancel ? onCancel() : router.back())}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || correccion.calculandoPrecio}>
          {pending ? 'Guardando…' : 'Guardar cambios'}
        </Button>
      </div>
    </form>
  )
}
