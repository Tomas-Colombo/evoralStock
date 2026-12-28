'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { FormError } from '@/components/ui/FormError'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import { PermisosEditor } from './PermisosEditor'
import {
  ACCION_LABEL,
  CATALOGO_PERMISOS,
  MODULO_NOMBRE,
  type RolRow,
} from '@/lib/types/administracion'
import { createRolAction, deleteRolAction, updateRolAction } from '../actions'
import { TARJETA_ACCESO_CLASS, TarjetaAccesoContenido } from './TarjetaAcceso'
import { formatearFechaHora } from '@/lib/fechas'

/** El modal alterna entre el listado y el formulario (alta o edición). No
 *  apilamos un segundo modal encima: es el mismo diálogo cambiando de vista. */
type Vista = { kind: 'lista' } | { kind: 'form'; rol: RolRow | null }

/**
 * Roles y permisos como pop-up desde la home de Administración. Antes era una
 * ruta propia (`/administracion/roles`) con dos páginas más para alta y
 * edición; se perdía el contexto de la home por un formulario de dos campos.
 *
 * Los datos llegan del server component (`listRoles()`), así que después de
 * cada mutación alcanza con `router.refresh()` para re-hidratar el listado.
 */
export function RolesModal({
  roles,
  modulosVisibles,
}: {
  roles: RolRow[]
  modulosVisibles: string[]
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [vista, setVista] = useState<Vista>({ kind: 'lista' })
  const [confirmar, setConfirmar] = useState<RolRow | null>(null)
  const { errorDe, errorGeneral, limpiarErrores, aplicarFallo, fijarErrorCampo } =
    useErroresDeFormulario()

  function cerrar() {
    if (pending) return
    limpiarErrores()
    setOpen(false)
    setConfirmar(null)
    setVista({ kind: 'lista' })
  }

  function borrar() {
    if (!confirmar) return
    const r = confirmar
    setConfirmar(null)
    start(async () => {
      const res = await deleteRolAction({ idRol: r.id_rol })
      // El confirm ya se cerró pero el listado sigue abierto: un toast quedaría
      // fuera del modal, así que el error va en el listado.
      if (!res.ok) return aplicarFallo(res, { accion: 'eliminar roles' })
      toast.success('Rol eliminado')
      router.refresh()
    })
  }

  const enForm = vista.kind === 'form'
  const editando = enForm && vista.rol !== null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={TARJETA_ACCESO_CLASS}
      >
        <TarjetaAccesoContenido label="Roles" value={roles.length.toString()} />
      </button>

      <Modal
        open={open}
        onClose={cerrar}
        size="xl"
        title={
          enForm
            ? editando
              ? `Editar rol: ${vista.rol!.nombre}`
              : 'Nuevo rol'
            : 'Roles y permisos'
        }
        footer={
          enForm ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  limpiarErrores()
                  setVista({ kind: 'lista' })
                }}
                disabled={pending}
              >
                Volver
              </Button>
              <Button type="submit" form="rol-modal-form" disabled={pending}>
                {pending ? 'Guardando…' : editando ? 'Guardar cambios' : 'Crear rol'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={cerrar} disabled={pending}>
                Cerrar
              </Button>
              <Button
                onClick={() => {
                  limpiarErrores()
                  setVista({ kind: 'form', rol: null })
                }}
                disabled={pending}
              >
                Nuevo rol
              </Button>
            </>
          )
        }
      >
        {enForm ? (
          <RolForm
            key={vista.rol?.id_rol ?? 'nuevo'}
            rol={vista.rol}
            modulosVisibles={modulosVisibles}
            pending={pending}
            errorNombre={errorDe('nombre')}
            errorGeneral={errorGeneral ?? errorDe('permisos')}
            onNombreCorto={() => fijarErrorCampo('nombre', 'nombre-corto')}
            onSubmit={(nombre, permisos) => {
              limpiarErrores()
              start(async () => {
                const res = vista.rol
                  ? await updateRolAction({ idRol: vista.rol.id_rol, nombre, permisos })
                  : await createRolAction({ nombre, permisos })
                if (!res.ok) {
                  return aplicarFallo(res)
                }
                toast.success(vista.rol ? 'Rol actualizado' : 'Rol creado')
                setVista({ kind: 'lista' })
                router.refresh()
              })
            }}
          />
        ) : (
          <>
            <FormError message={errorGeneral} className="mb-3" />
            <ListaRoles
              roles={roles}
              modulosVisibles={modulosVisibles}
              pending={pending}
              onNuevo={() => {
                limpiarErrores()
                setVista({ kind: 'form', rol: null })
              }}
              onEditar={(rol) => {
                limpiarErrores()
                setVista({ kind: 'form', rol })
              }}
              onEliminar={(rol) => {
                limpiarErrores()
                setConfirmar(rol)
              }}
            />
          </>
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirmar}
        title="Eliminar rol"
        description={
          confirmar
            ? `El rol "${confirmar.nombre}" se elimina definitivamente. Falla si algún usuario lo tiene asignado.`
            : ''
        }
        variant="danger"
        confirmLabel="Sí, eliminar"
        cancelLabel="Cancelar"
        onConfirm={borrar}
        onCancel={() => setConfirmar(null)}
      />
    </>
  )
}

function ListaRoles({
  roles,
  modulosVisibles,
  pending,
  onNuevo,
  onEditar,
  onEliminar,
}: {
  roles: RolRow[]
  modulosVisibles: string[]
  pending: boolean
  onNuevo: () => void
  onEditar: (rol: RolRow) => void
  onEliminar: (rol: RolRow) => void
}) {
  if (roles.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card-2 p-10 text-center">
        <p className="font-display text-lg mb-2">Sin roles</p>
        <p className="text-sm text-muted mb-4">
          Creá al menos un rol para asignarle permisos a tus usuarios.
        </p>
        <Button onClick={onNuevo}>Nuevo rol</Button>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {roles.map((r) => (
        <div key={r.id_rol} className="rounded-lg border border-border bg-card-2 p-4">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h3 className="font-display text-lg">{r.nombre}</h3>
              <p className="text-xs text-muted mt-1">
                Actualizado: {formatearFechaHora(r.updated_at)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => onEditar(r)} disabled={pending}>
                Editar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onEliminar(r)} disabled={pending || r.nombre === 'Revendedora'}>
                Eliminar
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-1 text-xs">
            {modulosVisibles.map((mod) => {
              const acciones = r.permisos?.[mod] ?? []
              return (
                <div key={mod} className="flex items-baseline gap-2">
                  <span className="font-mono text-muted w-32 shrink-0">
                    {MODULO_NOMBRE[mod] ?? mod}:
                  </span>
                  <span>
                    {acciones.length === 0 ? (
                      <span className="text-muted">—</span>
                    ) : (
                      acciones.map((a) => ACCION_LABEL[a] ?? a).join(', ')
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function RolForm({
  rol,
  modulosVisibles,
  pending,
  errorNombre,
  errorGeneral,
  onNombreCorto,
  onSubmit,
}: {
  rol: RolRow | null
  modulosVisibles: string[]
  pending: boolean
  errorNombre?: string
  errorGeneral?: string | null
  onNombreCorto: () => void
  onSubmit: (nombre: string, permisos: Record<string, string[]>) => void
}) {
  const [nombre, setNombre] = useState(rol?.nombre ?? '')
  const [permisos, setPermisos] = useState<Record<string, string[]>>(rol?.permisos ?? {})

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (nombre.trim().length < 2) {
      onNombreCorto()
      return
    }
    // Se mandan solo las claves de los módulos visibles para que el schema
    // las acepte; las claves de módulos apagados se preservan en updateRolAction (REQ-MODOP-09).
    const permisosVisibles: Record<string, string[]> = {}
    for (const mod of modulosVisibles) {
      if (permisos[mod] && permisos[mod].length > 0) {
        permisosVisibles[mod] = permisos[mod]
      }
    }
    onSubmit(nombre.trim(), permisosVisibles)
  }

  return (
    <form id="rol-modal-form" onSubmit={submit} className="space-y-4">
      <Field htmlFor="rol-modal-nombre" label="Nombre del rol" required error={errorNombre}>
        <Input
          id="rol-modal-nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
          invalid={!!errorNombre}
          disabled={pending || rol?.nombre === 'Revendedora'}
          placeholder='Ej. "Vendedor", "Encargado", "Administrador"'
        />
      </Field>

      <div>
        <h3 className="font-display text-lg mb-2">Permisos</h3>
        <PermisosEditor
          value={permisos}
          onChange={setPermisos}
          disabled={rol?.nombre === 'Revendedora'}
          modulosVisibles={modulosVisibles}
        />
      </div>

      <FormError message={errorGeneral} />
    </form>
  )
}

