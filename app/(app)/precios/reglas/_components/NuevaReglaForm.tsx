'use client'

import { useEffect, useId, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import { FormError } from '@/components/ui/FormError'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import {
  ALCANCE_LABEL,
  TIPO_REGLA_LABEL,
  type AlcanceRegla,
  type TipoRegla,
  type TipoValorRegla,
} from '@/lib/types/precios'
import { createReglaAction } from '@/app/(app)/precios/_actions/reglas'
import { Checkbox } from '@/components/ui/Checkbox'
import { Select } from '@/components/ui/Select'
import { instanteDeFechaHora } from '@/lib/fechas'
import { formatearMoneda } from '@/lib/utils/moneda'
import { precioConRegla, valorDesdePrecioFinal } from '@/lib/precios/dominio/vistaPreviaRegla'
import { previsualizarPrecioMargenAction } from '@/lib/precios/actions'
import { conflictosDeReglaMargen, type ReglaVigente } from '@/lib/precios/dominio/conflictosRegla'
import { ProductoBuscadorField } from '@/components/inventario/ProductoBuscadorField'
import { resolverProductoDeCodigoAction } from '@/app/(app)/precios/_actions/reglas'
import { ReglasEnConflicto } from './ReglasEnConflicto'
import { VistaPreviaRegla } from './VistaPreviaRegla'

/** `costo`/`precio` solo vienen en productos: alimentan la vista previa de la regla. */
export interface Ref {
  id: string
  nombre: string
  sku?: string | null
  costo?: number | null
  precio?: number | null
  idCategoria?: string | null
  idReglaMargen?: string | null
}

export function NuevaReglaForm({
  categorias,
  proveedores,
  productos,
  reglasMargen = [],
  puedeVerMargenes = true,
  puedeVerProveedores = true,
  onSuccess,
  onCancel,
}: {
  categorias: Ref[]
  proveedores: Ref[]
  productos: Ref[]
  /** Reglas de margen vigentes, para mostrar cuáles pisa la nueva y cuáles la pisan. */
  reglasMargen?: ReglaVigente[]
  puedeVerMargenes?: boolean
  puedeVerProveedores?: boolean
  /** Set when the form runs inside a modal: closes it instead of navigating. */
  onSuccess?: (regla: { id: string; tipoRegla: TipoRegla }) => void | Promise<void>
  onCancel?: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const formId = useId()
  const [pending, start] = useTransition()

  const [nombre, setNombre] = useState('')
  // Margen es lo que más se carga; sin ver_margenes no se ofrece.
  const [tipoRegla, setTipoRegla] = useState<TipoRegla>(puedeVerMargenes ? 'margen' : 'descuento')
  // 'precio_final' no existe en la DB: se guarda como monto_fijo calculado.
  const [tipoValorForm, setTipoValorForm] = useState<TipoValorRegla | 'precio_final'>('porcentaje')
  const [valorPct, setValorPct] = useState('')      // input en %, ej 15 → 0.15
  const [valorMonto, setValorMonto] = useState('')  // input directo en $
  // Vacío al abrir: con 'global' preseleccionado el recuadro de conflictos
  // aparecía antes de que la clienta eligiera nada.
  const [alcance, setAlcance] = useState<AlcanceRegla | ''>('')
  const [idProducto, setIdProducto] = useState('')
  const [idCategoria, setIdCategoria] = useState('')
  const [idProveedor, setIdProveedor] = useState('')
  const [acumulable, setAcumulable] = useState(false)
  const [fechaInicio, setFechaInicio] = useState('')
  const [fechaHasta, setFechaHasta] = useState('')
  const [precioFinal, setPrecioFinal] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { errorGeneral, limpiarErrores, aplicarFallo } = useErroresDeFormulario()


  const producto =
    alcance === 'producto' ? productos.find((p) => p.id === idProducto) ?? null : null
  const costo = producto?.costo ?? null
  const precioActual = producto?.precio ?? null
  // La clienta suele saber a cuánto quiere vender, no cuánto ganar. Solo
  // por producto: con varios productos no hay un costo/precio único de base.
  const baseDePrecioFinal = tipoRegla === 'margen' ? costo : precioActual
  const precioFinalDisponible = producto != null && baseDePrecioFinal != null
  // Si cambia el alcance, el producto o el tipo y ya no hay base, vuelve a
  // porcentaje sin un efecto que resetee el estado.
  const modoPrecioFinal = tipoValorForm === 'precio_final' && precioFinalDisponible
  const tipoValor: TipoValorRegla = modoPrecioFinal
    ? 'monto_fijo'
    : tipoValorForm === 'precio_final'
      ? 'porcentaje'
      : tipoValorForm

  // Valor tal como se guarda: fracción en porcentaje (0.15 = 15%), pesos en monto fijo.
  const valorNum = modoPrecioFinal
    ? valorDesdePrecioFinal({
        tipoRegla,
        costo,
        precio: precioActual,
        precioFinal: Number(precioFinal || 0),
      }) ?? 0
    : tipoValor === 'porcentaje'
      ? Number(valorPct || 0) / 100
      : Number(valorMonto || 0)
  const [previewState, setPreviewState] = useState<{
    key: string
    ejemploMil: number | null
    precioMargen: number | null
  } | null>(null)

  const valorValido = isFinite(valorNum) && valorNum > 0
  const necesitaEjemploMil = tipoRegla === 'margen' && tipoValor === 'porcentaje' && valorValido
  const necesitaPreviewMargen = tipoRegla === 'margen' && producto != null && costo != null && valorValido
  const previewKey =
    necesitaEjemploMil || necesitaPreviewMargen
      ? `${necesitaEjemploMil ? valorNum : ''}|${necesitaPreviewMargen ? `${costo}:${tipoValor}:${valorNum}` : ''}`
      : null

  useEffect(() => {
    if (!previewKey) return
    let cancelado = false
    const timer = setTimeout(async () => {
      const [resEjemplo, resPreview] = await Promise.all([
        necesitaEjemploMil
          ? previsualizarPrecioMargenAction({ costo: 1000, tipoValor: 'porcentaje', valor: valorNum })
          : Promise.resolve(null),
        necesitaPreviewMargen && costo != null
          ? previsualizarPrecioMargenAction({ costo, tipoValor, valor: valorNum })
          : Promise.resolve(null),
      ])
      if (cancelado) return
      setPreviewState({
        key: previewKey,
        ejemploMil: resEjemplo && resEjemplo.ok ? resEjemplo.data.precio : null,
        precioMargen: resPreview && resPreview.ok ? resPreview.data.precio : null,
      })
    }, 250)
    return () => {
      cancelado = true
      clearTimeout(timer)
    }
  }, [previewKey, necesitaEjemploMil, necesitaPreviewMargen, costo, tipoValor, valorNum])

  const previewActual = previewKey && previewState?.key === previewKey ? previewState : null
  const ejemploMil = previewActual?.ejemploMil ?? null
  const precioMargen = previewActual?.precioMargen ?? null

  const precioResultante =
    tipoRegla === 'margen'
      ? necesitaPreviewMargen
        ? precioMargen
        : null
      : producto
        ? precioConRegla({ tipoRegla: 'descuento', tipoValor, valor: valorNum, costo, precio: precioActual })
        : null

  const hintPorcentaje =
    tipoRegla === 'margen'
      ? valorValido && ejemploMil != null
        ? `Se suma al costo: un costo de ${formatearMoneda(1000)} queda en ${formatearMoneda(
            ejemploMil,
          )} (el costo × ${(1 + valorNum).toLocaleString('es-AR', { maximumFractionDigits: 2 })}).`
        : 'Se suma al costo: 100% lo duplica, 200% lo triplica.'
      : 'Se resta del precio de lista. Ej. 15 → 15% menos.'

  const idObjetivo =
    alcance === 'producto' ? idProducto : alcance === 'categoria' ? idCategoria : idProveedor
  const conflictos =
    tipoRegla === 'margen' && alcance !== '' && (alcance === 'global' || idObjetivo !== '')
      ? conflictosDeReglaMargen({
          alcance,
          idObjetivo,
          productos: productos.map((p) => ({
            id: p.id,
            idCategoria: p.idCategoria ?? null,
            idReglaMargen: p.idReglaMargen ?? null,
          })),
          reglas: reglasMargen,
        })
      : undefined

  function handleTipoRegla(t: TipoRegla) {
    setTipoRegla(t)
    if (t !== 'descuento') setAcumulable(false)
  }
  function handleAlcance(a: AlcanceRegla | '') {
    setAlcance(a)
    // Limpia refs que dejan de aplicar
    if (a !== 'producto') setIdProducto('')
    if (a !== 'categoria') setIdCategoria('')
    if (a !== 'proveedor') setIdProveedor('')
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    setError(null)

    if (nombre.trim().length < 2) return setError('Ponele un nombre descriptivo (min 2 chars)')

    if (modoPrecioFinal && valorNum <= 0) {
      return setError(
        tipoRegla === 'margen'
          ? 'El precio final tiene que ser mayor al costo'
          : 'El precio final tiene que ser menor al precio actual',
      )
    }
    if (!isFinite(valorNum) || valorNum <= 0) {
      return setError('El valor tiene que ser mayor a 0')
    }
    if (tipoValor === 'porcentaje' && valorNum > 5) {
      // > 500% suele ser typo
      return setError('El porcentaje parece muy alto — verificalo')
    }

    if (!alcance) return setError('Elegí un alcance')
    // Validar referencia según alcance
    if (alcance === 'producto' && !idProducto) return setError('Elegí un producto')
    if (alcance === 'categoria' && !idCategoria) return setError('Elegí una categoría')
    if (alcance === 'proveedor' && !idProveedor) return setError('Elegí un proveedor')

    start(async () => {
      limpiarErrores()
      const res = await createReglaAction({
        nombre: nombre.trim(),
        tipo_regla: tipoRegla,
        tipo_valor: tipoValor,
        valor: valorNum,
        alcance,
        id_producto: alcance === 'producto' ? idProducto : null,
        id_categoria: alcance === 'categoria' ? idCategoria : null,
        id_proveedor: alcance === 'proveedor' ? idProveedor : null,
        // Margen y descuento nunca dependieron de la forma de pago.
        forma_pago: null,
        // Sin prioridad: entre reglas del mismo alcance gana la última creada (00178).
        acumulable: tipoRegla === 'descuento' ? acumulable : false,
        fecha_inicio: fechaInicio ? instanteDeFechaHora(fechaInicio) : null,
        fecha_hasta: fechaHasta ? instanteDeFechaHora(fechaHasta) : null,
      })
      if (!res.ok) return aplicarFallo(res)
      if (onSuccess) {
        await onSuccess({ id: res.data!.id, tipoRegla })
      } else {
        toast.success('Regla creada')
        router.push('/precios/reglas')
        router.refresh()
      }
    })
  }

  // `BuscadorProductos` monta su propio <form>; usamos `form={formId}` en los
  // controles de la regla para no anidar formularios.
  return (
    <div className="space-y-4">
      <form id={formId} onSubmit={submit} className="hidden" aria-hidden="true" />

      <Field htmlFor="r-nombre" label="Nombre" required>
        <Input
          id="r-nombre"
          form={formId}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder='Ej. "Descuento efectivo 10%"'
          autoFocus
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field htmlFor="r-tipo" label="Tipo de regla" required>
          <Select
            id="r-tipo"
            form={formId}
            value={tipoRegla}
            onChange={(e) => handleTipoRegla(e.target.value as TipoRegla)}
          >
            {/* 'recargo' ya no se ofrece: desde 00063 el recargo por cuotas vive en
        `recargo_cuotas`, en Precios y Cuentas, donde se lo puede enfrentar
        con el arancel que pretende cubrir. El valor del enum sigue en la DB
        para que las reglas viejas se puedan seguir leyendo. */}
    {(puedeVerMargenes ? (['margen', 'descuento'] as TipoRegla[]) : (['descuento'] as TipoRegla[])).map((t) => (
              <option key={t} value={t}>
                {TIPO_REGLA_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="r-alcance" label="Alcance" required>
          <Select
            id="r-alcance"
            form={formId}
            value={alcance}
            onChange={(e) => handleAlcance(e.target.value as AlcanceRegla | '')}
          >
            <option value="">— Elegí un alcance —</option>
            {(['producto', 'categoria', ...(puedeVerProveedores ? ['proveedor'] : []), 'global'] as AlcanceRegla[]).map((a) => (
              <option key={a} value={a}>
                {ALCANCE_LABEL[a]}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {alcance === 'producto' && (
        <ProductoBuscadorField
          id="r-prod"
          label="Producto"
          required
          productos={productos}
          idProducto={idProducto}
          onElegir={setIdProducto}
          resolverCodigo={resolverProductoDeCodigoAction}
          slugNoDisponible="producto-no-disponible-regla"
        />
      )}

      {alcance === 'categoria' && (
        <Field htmlFor="r-cat" label="Categoría" required>
          <Select
            id="r-cat"
            form={formId}
            value={idCategoria}
            onChange={(e) => setIdCategoria(e.target.value)}
          >
            <option value="">— Elegí una categoría —</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {puedeVerProveedores && alcance === 'proveedor' && (
        <Field htmlFor="r-prov" label="Proveedor" required>
          <Select
            id="r-prov"
            form={formId}
            value={idProveedor}
            onChange={(e) => setIdProveedor(e.target.value)}
          >
            <option value="">— Elegí un proveedor —</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {conflictos !== undefined && <ReglasEnConflicto conflictos={conflictos} />}

      {tipoRegla === 'descuento' && (
        <div className="rounded-md border border-border bg-card-2 p-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              form={formId}
              checked={acumulable}
              onChange={(e) => setAcumulable(e.target.checked)}
            />
            Acumulable con otros descuentos
          </label>
          <p className="mt-1 text-xs text-muted">
            Ningún descuento se aplica solo: el vendedor los elige en la venta.
            Este flag no bloquea nada — si se combinan descuentos no acumulables,
            el sistema sólo avisa.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field htmlFor="r-tv" label="Tipo de valor" required>
          <Select
            id="r-tv"
            form={formId}
            value={modoPrecioFinal ? 'precio_final' : tipoValor}
            onChange={(e) => setTipoValorForm(e.target.value as TipoValorRegla | 'precio_final')}
          >
            <option value="porcentaje">Porcentaje</option>
            <option value="monto_fijo">Monto fijo</option>
            {precioFinalDisponible && <option value="precio_final">Precio final</option>}
          </Select>
        </Field>

        {modoPrecioFinal ? (
          <Field htmlFor="r-pf" label="Precio final (ARS)" required>
            <NumberInput
              id="r-pf"
              form={formId}
              thousands
              value={precioFinal}
              onChange={(e) => setPrecioFinal(e.target.value)}
            />
          </Field>
        ) : tipoValor === 'porcentaje' ? (
          <Field
            htmlFor="r-vpct"
            label={tipoRegla === 'margen' ? 'Porcentaje de ganancia sobre el costo' : 'Porcentaje de descuento'}
            required
            hint={hintPorcentaje}
          >
            <div className="flex items-center gap-2">
              <NumberInput
                id="r-vpct"
                form={formId}
                min={0}
                max={500}
                step="0.01"
                value={valorPct}
                onChange={(e) => setValorPct(e.target.value)}
              />
              <span className="text-muted">%</span>
            </div>
          </Field>
        ) : (
          <Field
            htmlFor="r-vm"
            label={tipoRegla === 'margen' ? 'Ganancia en pesos sobre el costo (ARS)' : 'Monto a descontar (ARS)'}
            required
          >
            <NumberInput
              id="r-vm"
              form={formId}
              thousands
              value={valorMonto}
              onChange={(e) => setValorMonto(e.target.value)}
            />
          </Field>
        )}
      </div>

      {producto && (
        <VistaPreviaRegla
          tipoRegla={tipoRegla}
          costo={costo}
          precioActual={precioActual}
          precioResultante={precioResultante}
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field htmlFor="r-fi" label="Vigente desde">
          <DatePicker
            id="r-fi"
            mode="datetime"
            value={fechaInicio}
            onChange={(v) => setFechaInicio(v)}
          />
        </Field>
        <Field htmlFor="r-fh" label="Vigente hasta">
          <DatePicker
            id="r-fh"
            mode="datetime"
            value={fechaHasta}
            onChange={(v) => setFechaHasta(v)}
          />
        </Field>
      </div>

      <FormError message={errorGeneral ?? error} />

      <div className="rounded-md border border-border bg-card-2 p-3 text-xs text-muted">
        Recordatorio: los <b>valores</b> de una regla no se editan después
        (solo nombre / extender vigencia / dar de baja). Si necesitás
        cambiar un %, dá de baja esta y creá una nueva.
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => (onCancel ? onCancel() : router.back())}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" form={formId} disabled={pending}>
          {pending ? 'Creando…' : 'Crear regla'}
        </Button>
      </div>
    </div>
  )
}
