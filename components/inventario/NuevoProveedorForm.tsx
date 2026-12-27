'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import {
  CONDICION_POR_DEFECTO,
  condicionAGuardar,
} from '@/lib/cuenta-corriente/dominio/condicion-pago'
import type { CondicionHabitual } from '@/lib/types/cuenta-corriente'
import type { ProveedorRow, TipoProveedor } from '@/lib/types/inventario'
import { createProveedorAction } from '@/lib/proveedores/actions'
import { CondicionHabitualFields } from './CondicionHabitualFields'
import {
  ProveedorFields,
  validarProveedor,
  type ProveedorErrores,
  type ProveedorValores,
} from './ProveedorFields'

/**
 * Alta de proveedor. Un solo formulario para la ruta `/proveedores/nuevo`
 * (enlaces directos), el modal del listado y el alta rápida desde el ingreso:
 * antes había dos copias y cualquier campo nuevo había que agregarlo dos veces.
 * Sin `onSuccess` vuelve al listado; con `onSuccess` devuelve la fila (parcial)
 * para que el llamador decida, p. ej. preseleccionarla en el select del ingreso.
 */
export function NuevoProveedorForm({
  onSuccess,
  onCancel,
  tiposPermitidos,
  puedeConfigurarCondicion,
}: {
  onSuccess?: (proveedor: ProveedorRow, condicion: CondicionHabitual | null) => void
  onCancel?: () => void
  tiposPermitidos: readonly TipoProveedor[]
  /** Cuenta corriente habilitada y permiso `cuenta_corriente.editar`. */
  puedeConfigurarCondicion: boolean
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [values, setValues] = useState<ProveedorValores>(() => ({
    nombre: '',
    tipo: tiposPermitidos[0] ?? 'mayorista',
    telefono: '',
    email: '',
    cuit: '',
    dias: '',
    notas: '',
  }))
  const [condicion, setCondicion] = useState<CondicionHabitual>(CONDICION_POR_DEFECTO)
  // Lo que entra en consignación se paga al vender: no tiene condición de compra.
  const muestraCondicion = puedeConfigurarCondicion && values.tipo !== 'consignatario'
  const [errors, setErrors] = useState<ProveedorErrores>({ nombre: null })
  const { errorGeneral, limpiarErrores, aplicarFallo, fijarErrorGeneral } =
    useErroresDeFormulario()

  function submit(e: React.FormEvent) {
    e.preventDefault()
    limpiarErrores()
    const err = validarProveedor(values)
    if (err.nombre) {
      setErrors(err)
      return
    }
    setErrors({ nombre: null })
    const condicionHabitual = muestraCondicion ? condicionAGuardar(condicion) : null
    start(async () => {
      const res = await createProveedorAction({
        nombre: values.nombre,
        tipo: values.tipo,
        telefono: values.telefono || null,
        email: values.email || null,
        cuit: values.cuit || null,
        dias_rotacion: values.dias ? Number(values.dias) : null,
        notas: values.notas || null,
        condicionHabitual,
      })
      if (!res.ok) return aplicarFallo(res)
      if (!res.data) return fijarErrorGeneral('error-desconocido')
      toast.success('Proveedor creado')
      if (!onSuccess) {
        router.push('/proveedores')
        router.refresh()
        return
      }
      onSuccess(
        {
          id_proveedor: res.data.id,
          id_tenant: '',
          nombre: values.nombre.trim(),
          tipo: values.tipo,
          telefono: values.telefono || null,
          email: values.email || null,
          cuit: values.cuit || null,
          dias_rotacion: values.dias ? Number(values.dias) : null,
          notas: values.notas || null,
          activo: true,
          created_at: '',
          updated_at: '',
        },
        condicionHabitual,
      )
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <ProveedorFields
        idPrefix="p"
        values={values}
        errors={errors}
        onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
        tiposPermitidos={tiposPermitidos}
      />

      {muestraCondicion && (
        <fieldset className="space-y-3 border-t border-line pt-4">
          <legend className="sr-only">Condición habitual</legend>
          <div>
            <p className="text-sm font-semibold">Condición habitual (opcional)</p>
            <p className="mt-1 text-xs text-muted">
              Es solo para cargar más rápido: viene elegida cuando ingresás mercadería de este
              proveedor. No condiciona nada, en cada ingreso podés cambiarla.
            </p>
          </div>
          <CondicionHabitualFields
            idPrefix="p-cond"
            valor={condicion}
            disabled={pending}
            onChange={setCondicion}
          />
        </fieldset>
      )}

      <FormError message={errorGeneral} />

      <div className="flex justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          onClick={() => (onCancel ? onCancel() : router.back())}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando…' : 'Crear proveedor'}
        </Button>
      </div>
    </form>
  )
}
