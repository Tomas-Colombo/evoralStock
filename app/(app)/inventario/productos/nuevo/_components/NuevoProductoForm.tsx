'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import { Textarea } from '@/components/ui/Textarea'
import { FormError } from '@/components/ui/FormError'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import {
  clampUnidades,
  MAX_UNIDADES_LINEA,
  StockTalleLoader,
  type BorradorTalle,
  type LineaTalle,
} from '@/components/inventario/StockTalleLoader'
import { AvisoCupoUnidades } from '@/components/inventario/AvisoCupoUnidades'
import { excedeMaximoOperacion } from '@/lib/inventario/dominio/limites'
import { esBorradorTallePendiente } from '@/lib/inventario/dominio/talles'
import { CalculadoraCostoPorPeso } from '@/components/inventario/CalculadoraCostoPorPeso'
import { SelectorCondicionPago } from '@/components/inventario/SelectorCondicionPago'
import { resolverCambioProveedor } from '@/lib/cuenta-corriente/dominio/condicion-pago'
import type {
  CondicionPago,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'
import type { CategoriaRow, ProveedorRow } from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { buscarMatchNombre, indexarPorNombre } from '@/lib/inventario/dominio/producto-match'
import { tipoIngresoDeProveedor } from '@/lib/inventario/dominio/tipo-ingreso'
import { convertirUsdEnArsSeguro } from '@/lib/cotizacion/convertir'
import { createProductoAction } from '../../../_actions/productos'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { Select } from '@/components/ui/Select'

const SIN_PROVEEDOR = '__sin_proveedor__'

export function NuevoProductoForm({
  categorias,
  productos,
  proveedores,
  cotizacion,
  puedeCargarCostos,
  consignacionHabilitada = false,
  cuentaCorrienteHabilitada,
  puedeEditarCuentaCorriente,
  condicionesProveedor,
  fechaHoyIso,
  onSuccess,
  onCancel,
}: {
  categorias: CategoriaRow[]
  productos: Array<{ nombre: string }>
  proveedores: ProveedorRow[]
  cotizacion?: { valor: number; fechaValor?: string | null; desactualizada?: boolean } | null
  puedeCargarCostos: boolean
  consignacionHabilitada?: boolean
  cuentaCorrienteHabilitada: boolean
  puedeEditarCuentaCorriente: boolean
  condicionesProveedor: ProveedorCondicionPagoRow[]
  fechaHoyIso: string
  onSuccess?: () => void
  onCancel?: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const condicionesPorProveedor = useMemo(
    () => new Map(condicionesProveedor.map((c) => [c.id_proveedor, c])),
    [condicionesProveedor],
  )
  const monedaTouchedRef = useRef(false)
  const [condicionPago, setCondicionPago] = useState<CondicionPago>('contado')
  const [plazoDias, setPlazoDias] = useState<number | null>(null)

  const [nombre, setNombre] = useState('')
  const [idCategoria, setIdCategoria] = useState(categorias[0]?.id_categoria ?? '')
  const [idProveedor, setIdProveedor] = useState('')
  const [stockMinimo, setStockMinimo] = useState('0')
  const [pesoGramos, setPesoGramos] = useState('')
  const [calcPorPesoActivo, setCalcPorPesoActivo] = useState(false)
  const [descripcion, setDescripcion] = useState('')
  const [costoInicial, setCostoInicial] = useState('')
  const [moneda, setMoneda] = useState('ARS')
  const [stock, setStock] = useState<LineaTalle[]>([])
  const [borradorTalle, setBorradorTalle] = useState<BorradorTalle | null>(null)
  const [stockTotalDeclarado, setStockTotalDeclarado] = useState('')

  const tallePendiente = esBorradorTallePendiente(borradorTalle, stock)

  const stockCargado = stock.reduce((a, l) => a + l.cantidad, 0)
  const totalDeclaradoNum = stockTotalDeclarado === '' ? null : Number(stockTotalDeclarado)
  // Lo que se va a crear: el declarado manda si supera la suma de talles.
  const unidadesACrear = Math.max(stockCargado, totalDeclaradoNum ?? 0)
  const excedeMaximo = excedeMaximoOperacion(unidadesACrear)
  const excesoStock = totalDeclaradoNum != null && totalDeclaradoNum > 0 && stockCargado > totalDeclaradoNum
  const faltanTalles =
    totalDeclaradoNum != null && totalDeclaradoNum > 0 && stockCargado > 0 && stockCargado < totalDeclaradoNum

  const [errors, setErrors] = useState<{ nombre?: string; categoria?: string; proveedor?: string }>({})
  const { errorGeneral, limpiarErrores, aplicarFallo } = useErroresDeFormulario()

  const proveedorSeleccionado = proveedores.find((p) => p.id_proveedor === idProveedor)
  const tipoIngresoProveedor = proveedorSeleccionado
    ? tipoIngresoDeProveedor(proveedorSeleccionado.tipo, consignacionHabilitada)
    : null
  const mostrarCondicion =
    cuentaCorrienteHabilitada &&
    Boolean(proveedorSeleccionado) &&
    tipoIngresoProveedor === 'compra' &&
    unidadesACrear > 0
  const hintProveedor = proveedorSeleccionado
    ? tipoIngresoProveedor === 'consignacion'
      ? 'Entra en consignación: se paga al vender.'
      : 'Entra como compra.'
    : undefined

  // Talles y flag de peso según la categoría elegida.
  const categoriaSeleccionada = categorias.find((c) => c.id_categoria === idCategoria)
  const tallesCategoria = categoriaSeleccionada?.talles ?? []
  const llevaPeso = categoriaSeleccionada?.lleva_peso ?? false

  // Índice nombre-normalizado → producto existente, para bloquear duplicados.
  const indexNombres = useMemo(() => indexarPorNombre(productos), [productos])
  const nombreDuplicado = buscarMatchNombre(indexNombres, nombre)

  const costoNum = Number(costoInicial || 0)
  const estimadoArs =
    moneda === 'USD' ? convertirUsdEnArsSeguro(costoNum, cotizacion?.valor) : null

  const desactualizadaAviso = cotizacion?.desactualizada ? ' (desactualizada)' : ''
  const hintCosto =
    moneda === 'USD'
      ? cotizacion?.valor
        ? `Cotización oficial: $ ${cotizacion.valor.toLocaleString('es-AR', {
            minimumFractionDigits: 2,
          })}${desactualizadaAviso}.${
            estimadoArs != null
              ? ` Estimado: $ ${estimadoArs.toLocaleString('es-AR', {
                  minimumFractionDigits: 2,
                })} ARS.`
              : ''
          }`
        : 'Cotización del dólar no disponible.'
      : 'Se historiza; se puede cambiar luego'

  function submit(e: React.FormEvent) {
    e.preventDefault()
    // Si declararon un total mayor a la suma de talles, el resto se registra sin talle.
    const stockFinal: LineaTalle[] =
      totalDeclaradoNum != null && totalDeclaradoNum > stockCargado
        ? (() => {
            const diff = totalDeclaradoNum - stockCargado
            const idx = stock.findIndex((l) => l.talle === null)
            if (idx >= 0) return stock.map((l, i) => (i === idx ? { ...l, cantidad: l.cantidad + diff } : l))
            return [...stock, { talle: null, cantidad: diff }]
          })()
        : stock
    const tieneStock = stockFinal.some((l) => l.cantidad > 0)

    const errs: typeof errors = {}
    if (nombre.trim().length < 2) errs.nombre = 'Mínimo 2 caracteres'
    else if (nombreDuplicado) errs.nombre = 'Ya existe un producto con ese nombre'
    if (!idCategoria) errs.categoria = 'Elegí una categoría'
    if (proveedores.length > 0 && tieneStock && idProveedor === '') {
      errs.proveedor = 'Elegí un proveedor o marcá «Sin proveedor».'
    }
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    if (excesoStock || tallePendiente || excedeMaximo) return

    const idProveedorParaEnviar =
      proveedores.length > 0 && idProveedor && idProveedor !== SIN_PROVEEDOR
        ? idProveedor
        : null

    start(async () => {
      limpiarErrores()
      const res = await createProductoAction({
        idCategoria,
        nombre,
        sku: null, // el SKU se autogenera en la DB (sp_gen_sku)
        stockMinimo: Number(stockMinimo || 0),
        descripcion: descripcion || null,
        pesoGramos: llevaPeso && pesoGramos.trim() ? Number(pesoGramos) : null,
        costoInicial: puedeCargarCostos && costoInicial ? Number(costoInicial) : null,
        moneda: puedeCargarCostos ? (moneda as Moneda) : null,
        ...(mostrarCondicion && puedeEditarCuentaCorriente
          ? { condicionPago, plazoDias }
          : {}),
        idProveedor: idProveedorParaEnviar,
        stock: stockFinal,
      })
      if (!res.ok) return aplicarFallo(res)
      const items = res.data?.itemsCreados ?? 0
      toast.success('Producto creado', items > 0 ? `${items} ítem(s) de stock generados` : undefined)
      if (res.data?.cotizacionDesactualizada) {
        toast.info(
          'Cotización desactualizada',
          'La cotización oficial del BCRA no se encuentra al día; se utilizó el último valor disponible.',
        )
      }
      if (onSuccess) {
        onSuccess()
      } else {
        router.push('/inventario')
      }
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field
        htmlFor="prod-nombre"
        label="Nombre"
        required
        error={errors.nombre ?? (nombreDuplicado ? 'Ya existe un producto con ese nombre' : undefined)}
      >
        <Input
          id="prod-nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
          invalid={!!errors.nombre || !!nombreDuplicado}
        />
      </Field>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field htmlFor="prod-cat" label="Categoría" required error={errors.categoria}>
          <Select
            id="prod-cat"
            value={idCategoria}
            onChange={(e) => {
              const nextCatId = e.target.value
              setIdCategoria(nextCatId)
              setStock([]) // los talles son propios de cada categoría
              setBorradorTalle(null)
              if (!categorias.find((c) => c.id_categoria === nextCatId)?.lleva_peso) {
                setPesoGramos('')
                setCalcPorPesoActivo(false)
              }
            }}
            aria-invalid={!!errors.categoria || undefined}
          >
            {categorias.map((c) => (
              <option key={c.id_categoria} value={c.id_categoria}>
                {c.nombre}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-end">
          <p className="rounded-md border border-border bg-card-2 p-3 text-xs text-muted">
            El <b>SKU</b> se genera automáticamente al crear (ej: <span className="font-mono">REM-0007</span>).
            No hace falta cargarlo a mano.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field htmlFor="prod-stock" label="Stock mínimo">
          <NumberInput
            id="prod-stock"
            min={0}
            value={stockMinimo}
            onChange={(e) => setStockMinimo(e.target.value)}
          />
        </Field>
        {puedeCargarCostos && (
          <Field htmlFor="prod-costo" label="Costo inicial" hint={hintCosto}>
            <div className="space-y-2">
              <div className="flex gap-2">
                <NumberInput
                  id="prod-costo"
                  thousands
                  value={costoInicial}
                  onChange={(e) => setCostoInicial(e.target.value)}
                  className="flex-1"
                />
                <Select
                  value={moneda}
                  onChange={(e) => {
                    monedaTouchedRef.current = true
                    setMoneda(e.target.value)
                  }}
                  aria-label="Moneda"
                  className="w-auto"
                >
                  <option value="ARS">ARS</option>
                  <option value="USD">USD</option>
                </Select>
              </div>
              {llevaPeso && (
                <CalculadoraCostoPorPeso
                  peso={pesoGramos}
                  onPesoChange={setPesoGramos}
                  activo={calcPorPesoActivo}
                  onActivoChange={setCalcPorPesoActivo}
                  moneda={moneda}
                  disabled={pending}
                  onCostoCalculado={setCostoInicial}
                />
              )}
            </div>
          </Field>
        )}
      </div>

      {llevaPeso && !calcPorPesoActivo && (
        <Field
          htmlFor="prod-peso"
          label="Peso en gramos (opcional)"
          hint="Solo informativo y para calcular costo por peso."
        >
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

      {proveedores.length > 0 && (
        <Field
          htmlFor="prod-proveedor"
          label="Proveedor"
          hint={hintProveedor}
          error={errors.proveedor}
        >
          <Select
            id="prod-proveedor"
            value={idProveedor}
            onChange={(e) => {
              const nextProv = e.target.value
              setIdProveedor(nextProv)
              if (errors.proveedor) setErrors((prev) => ({ ...prev, proveedor: undefined }))
              const hab =
                nextProv && nextProv !== SIN_PROVEEDOR
                  ? condicionesPorProveedor.get(nextProv)
                  : undefined
              const next = resolverCambioProveedor({
                cuentaCorrienteHabilitada,
                condicionHabitual: hab,
                monedaActual: moneda as Moneda,
                monedaElegidaPorUsuario: monedaTouchedRef.current,
                tieneCostoCargado: costoInicial.trim() !== '',
              })
              setCondicionPago(next.condicionPago)
              setPlazoDias(next.plazoDias)
              setMoneda(next.moneda)
            }}
            aria-invalid={!!errors.proveedor || undefined}
          >
            <option value="">Elegí un proveedor</option>
            <option value={SIN_PROVEEDOR}>Sin proveedor</option>
            {proveedores.map((p) => (
              <option key={p.id_proveedor} value={p.id_proveedor}>
                {p.nombre} · {p.tipo}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {mostrarCondicion && (
        <SelectorCondicionPago
          condicion={condicionPago}
          plazoDias={plazoDias}
          fechaIngresoIso={fechaHoyIso}
          puedeEditar={puedeEditarCuentaCorriente}
          disabled={pending}
          onChange={(next) => {
            setCondicionPago(next.condicion)
            setPlazoDias(next.plazoDias)
          }}
        />
      )}

      <Field
        htmlFor="prod-stock-total"
        label="Stock total inicial (opcional)"
        hint="Si lo cargás, se usa como referencia y avisa si no coincide con la suma de talles. Si lo dejás vacío, se calcula automáticamente."
      >
        <NumberInput
          id="prod-stock-total"
          min={0}
          max={MAX_UNIDADES_LINEA}
          step={1}
          value={stockTotalDeclarado}
          onChange={(e) => setStockTotalDeclarado(clampUnidades(e.target.value))}
          placeholder={stockCargado > 0 ? `${stockCargado} (auto)` : '0'}
        />
      </Field>

      <Field
        htmlFor="prod-stock-inicial"
        label="Stock por talle (opcional)"
        hint={
          tallesCategoria.length > 0
            ? faltanTalles
              ? `Cargaste ${stockCargado} de ${totalDeclaradoNum}. Las ${
                  (totalDeclaradoNum ?? 0) - stockCargado
                } unidades restantes se registran sin talle.`
              : 'Cargá cuántas unidades de cada talle tenés (ej: 2 S, 2 XL). El resto se registra sin talle.'
            : 'Esta categoría no tiene talles. Podés cargar unidades sin talle, o definí talles en la categoría.'
        }
        error={
          excesoStock
            ? `La suma de talles (${stockCargado}) supera el stock total declarado (${totalDeclaradoNum}). Quitá unidades o subí el total.`
            : tallePendiente
              ? 'Tenés un talle sin agregar. Tocá "Agregar" o "Descartar".'
              : undefined
        }
      >
        <StockTalleLoader
          talles={tallesCategoria}
          value={stock}
          onChange={setStock}
          borrador={borradorTalle}
          onBorradorChange={setBorradorTalle}
          disabled={pending}
        />
      </Field>

      <AvisoCupoUnidades total={unidadesACrear} />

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
        <Button variant="secondary" onClick={onCancel ?? (() => router.back())} disabled={pending}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={pending || !!nombreDuplicado || excesoStock || tallePendiente || excedeMaximo}
        >
          {pending ? 'Guardando…' : 'Crear producto'}
        </Button>
      </div>
    </form>
  )
}
