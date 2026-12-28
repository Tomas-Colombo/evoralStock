'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { ConfirmarIngresoDialog } from './ConfirmarIngresoDialog'
import { useToast } from '@/components/ui/Toast'
import {
  clampUnidades,
  type LineaTalle,
} from '@/components/inventario/StockTalleLoader'
import { mensajeTallePendiente } from '@/components/inventario/LineaTallesField'
import { AdvertenciasPdf } from '@/components/inventario/AdvertenciasPdf'
import { resolverCambioProveedor } from '@/lib/cuenta-corriente/dominio/condicion-pago'
import type {
  CondicionPago,
  CondicionHabitual,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'
import type {
  CategoriaRow,
  ProductoConDetalle,
  ProductoSinCosto,
  ProveedorRow,
  TipoIngreso,
  TipoProveedor,
} from '@/lib/types/inventario'
import type { Moneda } from '@/lib/types/moneda'
import { buscarMatchNombre, indexarPorNombre } from '@/lib/inventario/dominio/producto-match'
import { sugerirCategoria } from '@/lib/inventario/dominio/categoria-match'
import { MAX_PDF_BYTES } from '@/lib/inventario/dominio/limites'
import {
  crearIngresoCompletoAction,
  parseRemitoPdfAction,
} from '../../../_actions/ingresos'
import { resolverProductoDeCodigoAction } from '../../../_actions/productos'
import { NuevoProveedorModal } from '@/components/inventario/NuevoProveedorModal'
import {
  aplicarCantidadFila,
  totalCostoFilas,
  totalEstimadoArsFilas,
  unitarioDeFila,
} from '@/lib/inventario/dominio/filas-ingreso'
import { NuevaCategoriaModal } from './NuevaCategoriaModal'
import { ResumenIngreso } from './ResumenIngreso'
import {
  CabeceraNuevoIngreso,
} from './CabeceraNuevoIngreso'
import {
  LineaNuevoIngreso,
  type FilaNuevoIngreso,
} from './LineaNuevoIngreso'
import { useRemitoPorPartes } from './useRemitoPorPartes'
import { useCondicionesProveedor } from './useCondicionesProveedor'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { Card } from '@/components/ui/Card'

type Fila = FilaNuevoIngreso

/** Costo por unidad de la fila, que es lo que se guarda. */
const unitarioDe = unitarioDeFila

/**
 * Alta de ingreso en UNA sola pantalla: cabecera (proveedor/tipo/remito/obs) +
 * carga de productos (por PDF o a mano) juntas. Las líneas viven en estado
 * hasta «Guardar»; ahí, tras confirmar la advertencia, se crea + importa +
 * confirma en un solo flujo (no quedan borradores).
 */
export function NuevoIngresoView({
  proveedores: proveedoresIniciales,
  productos,
  categorias: categoriasIniciales,
  prefill,
  agregarAInicial = null,
  tiposIngreso,
  tiposProveedor,
  cotizacion,
  puedeCargarCostos,
  puedeActualizarPrecio = false,
  puedeVerProveedores = true,
  puedeVerIngresos = true,
  cuentaCorrienteHabilitada,
  puedeEditarCuentaCorriente,
  condicionesProveedor,
  fechaHoyIso,
  backHref = '/inventario',
}: {
  proveedores: ProveedorRow[]
  productos: (ProductoConDetalle | ProductoSinCosto)[]
  categorias: CategoriaRow[]
  /** Modo restock: llega desde /inventario/ingresos/nuevo?producto=<id> y
   *  bloquea el proveedor + agrega una línea vinculada al producto. */
  prefill?: {
    idProducto: string
    idProveedor: string | null
    /** Tipo del último ingreso — default del select, editable. */
    tipoIngreso: TipoIngreso
    /** Costo del último ingreso — default del input, editable. */
    costoUnitario: number | null
  } | null
  /** Modo agregar a factura: llega desde ?agregarA=<id> o al confirmar remito existente. */
  agregarAInicial?: {
    idIngreso: string
    idProveedor: string | null
    tipoIngreso: TipoIngreso
    numeroRemito: string
    siguienteParte: number
    condicionPago?: CondicionPago
    moneda?: Moneda | null
    fechaVencimiento?: string | null
  } | null
  tiposIngreso: readonly TipoIngreso[]
  tiposProveedor: readonly TipoProveedor[]
  cotizacion?: { valor: number; fechaValor?: string | null; desactualizada?: boolean } | null
  puedeCargarCostos: boolean
  puedeActualizarPrecio?: boolean
  puedeVerProveedores?: boolean
  puedeVerIngresos?: boolean
  cuentaCorrienteHabilitada: boolean
  puedeEditarCuentaCorriente: boolean
  condicionesProveedor: ProveedorCondicionPagoRow[]
  fechaHoyIso: string
  backHref?: string
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const fileRef = useRef<HTMLInputElement>(null)

  const { porProveedor: condicionesPorProveedor, agregar: agregarCondicion } =
    useCondicionesProveedor(condicionesProveedor)
  const provInicial = agregarAInicial ? (agregarAInicial.idProveedor ?? '') : (prefill?.idProveedor ?? '')
  const condInicial = cuentaCorrienteHabilitada && provInicial
    ? condicionesPorProveedor.get(provInicial)
    : undefined
  const monedaInicial: Moneda =
    cuentaCorrienteHabilitada && agregarAInicial?.moneda
      ? agregarAInicial.moneda
      : (condInicial?.moneda ?? 'ARS')

  // ─── Cabecera ──────────────────────────────────────────────────────
  const monedaTouchedRef = useRef(false)
  const [moneda, setMoneda] = useState<Moneda>(monedaInicial)
  const [condicionPago, setCondicionPago] = useState<CondicionPago>(
    () => condInicial?.condicion_pago ?? 'contado',
  )
  const [plazoDias, setPlazoDias] = useState<number | null>(
    () => condInicial?.plazo_dias ?? null,
  )
  const [proveedores, setProveedores] = useState(proveedoresIniciales)
  // Arranca SIEMPRE en "sin proveedor" para evitar cargar a un proveedor por
  // descuido; el usuario lo elige explícitamente. Vacío = sin proveedor.
  // En modo restock, arranca con el proveedor habitual del producto y queda
  // bloqueado (regla de negocio: cada producto es mono-proveedor).
  const [idProveedor, setIdProveedor] = useState(
    agregarAInicial ? (agregarAInicial.idProveedor ?? '') : (prefill?.idProveedor ?? ''),
  )
  const soloCompra = tiposIngreso.length === 1 && tiposIngreso[0] === 'compra'
  // Sin valor por defecto en alta normal — «compra» y «consignación» pagan
  // en momentos distintos, así que el usuario tiene que elegirlo. Si solo
  // hay 'compra', queda fijo en 'compra' y no se muestra el selector.
  // En modo restock arranca con el tipo del último ingreso del producto (editable).
  const [tipoIngreso, setTipoIngreso] = useState<TipoIngreso | ''>(() => {
    if (agregarAInicial) return agregarAInicial.tipoIngreso
    if (soloCompra) return 'compra'
    if (prefill?.tipoIngreso && tiposIngreso.includes(prefill.tipoIngreso)) {
      return prefill.tipoIngreso
    }
    return ''
  })
  const [numeroRemito, setNumeroRemito] = useState(agregarAInicial?.numeroRemito ?? '')
  const remitoPartes = useRemitoPorPartes({
    agregarAInicial,
    puedeVerIngresos,
    setIdProveedor,
    setTipoIngreso,
    setNumeroRemito,
  })
  const proveedorBloqueado = !!prefill?.idProveedor || !!remitoPartes.agregarA
  const [observaciones, setObservaciones] = useState('')
  const [consignacionSinProvError, setConsignacionSinProvError] = useState(false)
  const errorConsignacionSinProv = puedeVerProveedores
    ? 'Elegí un proveedor para cargar en consignación.'
    : 'Tu rol no puede elegir proveedores. Pedile a un administrador que cargue esta consignación.'
  const [modalOpen, setModalOpen] = useState(false)

  // Categorías en estado: el alta rápida (modal) agrega una sin recargar.
  const [categorias, setCategorias] = useState(categoriasIniciales)

  // ─── Líneas ────────────────────────────────────────────────────────
  const [filas, setFilas] = useState<Fila[]>(() => {
    if (!prefill?.idProducto) return []
    const prod = productos.find((p) => p.id_producto === prefill.idProducto)
    if (!prod) return []
    const prodConCosto = 'costo_vigente' in prod ? (prod as ProductoConDetalle) : null
    return [
      {
        clave: `prefill-${prod.id_producto}`,
        nombre: prod.nombre,
        cantidad: '1',
        // Prefill del costo: solo si puedeCargarCostos y la moneda inicial no es USD
        modoCosto: 'unitario',
        costo:
          monedaInicial === 'USD'
            ? ''
            : puedeCargarCostos && prefill.costoUnitario != null
              ? String(prefill.costoUnitario)
              : puedeCargarCostos && prodConCosto?.costo_vigente != null
                ? String(prodConCosto.costo_vigente)
                : '',
        costoPrecargado: puedeCargarCostos && monedaInicial !== 'USD',
        esNuevo: false,
        idProducto: prod.id_producto,
        idCategoria: '',
        talles: [],
        tallesAbierto: false,
      },
    ]
  })
  const [advertencias, setAdvertencias] = useState<string[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [previewRefresh, setPreviewRefresh] = useState(0)
  // Clave de la fila que disparó el alta de categoría (null = modal cerrado).
  const [nuevaCatParaFila, setNuevaCatParaFila] = useState<string | null>(null)

  // Índice nombre-normalizado → producto existente, para auto-match.
  const porNombre = useMemo(() => indexarPorNombre(productos), [productos])
  const productosBuscador = useMemo(
    () => productos.map((p) => ({ id: p.id_producto, nombre: p.nombre, sku: p.sku })),
    [productos],
  )
  /** Producto existente con el mismo nombre que la fila (match vivo). */
  const matchDe = (f: Fila) => buscarMatchNombre(porNombre, f.nombre)

  const tallesDeCategoria = (idCat?: string | null) =>
    categorias.find((c) => c.id_categoria === idCat)?.talles ?? []

  /** Talles disponibles para una fila según su categoría (nueva o vinculada). */
  function tallesDisponibles(f: Fila): string[] {
    if (f.esNuevo) return tallesDeCategoria(f.idCategoria)
    const cat = productos.find((p) => p.id_producto === f.idProducto)?.categoria?.id_categoria
    return tallesDeCategoria(cat)
  }

  const totalUnidades = filas.reduce((a, f) => a + Number(f.cantidad || 0), 0)
  const totalCosto = totalCostoFilas(filas)
  const totalEstimadoArs = moneda === 'USD' ? totalEstimadoArsFilas(filas, cotizacion?.valor) : null

  function aplicarProveedor(
    nextProvId: string,
    hab = nextProvId ? condicionesPorProveedor.get(nextProvId) : undefined,
  ) {
    setIdProveedor(nextProvId)
    setConsignacionSinProvError(false)
    if (!remitoPartes.agregarA) {
      const next = resolverCambioProveedor({
        cuentaCorrienteHabilitada,
        condicionHabitual: hab,
        monedaActual: moneda,
        monedaElegidaPorUsuario: monedaTouchedRef.current,
        tieneCostoCargado: filas.some((f) => !f.costoPrecargado && f.costo.trim() !== ''),
      })
      setCondicionPago(next.condicionPago)
      setPlazoDias(next.plazoDias)
      if (next.moneda !== moneda) {
        cambiarMoneda(next.moneda)
      }
    }
    remitoPartes.invalidarConsulta()
  }

  function onProveedorCreado(nuevo: ProveedorRow, habitual: CondicionHabitual | null) {
    setProveedores((prev) => [...prev, nuevo].sort((a, b) => a.nombre.localeCompare(b.nombre)))
    aplicarProveedor(nuevo.id_proveedor, agregarCondicion(nuevo.id_proveedor, habitual))
    setModalOpen(false)
  }

  function agregarFila() {
    setFilas((fs) => [
      ...fs,
      {
        clave: crypto.randomUUID(),
        nombre: '',
        cantidad: '1',
        costo: '',
        modoCosto: 'unitario',
        esNuevo: true,
        idProducto: '',
        idCategoria: '', // sin sugerencia hasta que haya nombre
        talles: [],
        tallesAbierto: false,
      },
    ])
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    // Se corta acá para no subir al pedo: por encima del límite de Server
    // Actions el request muere en el framework con un error ilegible.
    if (file.size > MAX_PDF_BYTES) {
      if (fileRef.current) fileRef.current.value = ''
      return toast.error(
        'El PDF es muy grande',
        `Pesa ${(file.size / 1024 / 1024).toFixed(1)} MB y el máximo es ${MAX_PDF_BYTES / 1024 / 1024} MB.`,
      )
    }
    const fd = new FormData()
    fd.append('file', file)
    start(async () => {
      const res = await parseRemitoPdfAction(fd)
      if (fileRef.current) fileRef.current.value = ''
      if (!res.ok) return toast.error('No se pudo leer el PDF', mensajeDeError(res.reason))
      const parsed = res.data!
      if (parsed.lineas.length === 0) {
        toast.error('No se detectaron productos', parsed.advertencias[0] ?? 'Revisá el formato del PDF')
        return
      }
      setFilas((fs) => [
        ...fs,
        ...parsed.lineas.map((l) => {
          const match = buscarMatchNombre(porNombre, l.nombre)
          return {
            clave: crypto.randomUUID(),
            nombre: l.nombre,
            cantidad: String(l.cantidad),
            costo: puedeCargarCostos ? String(l.costoUnitario) : '',
            modoCosto: 'unitario' as const,
            esNuevo: !match,
            idProducto: match?.id_producto ?? '',
            idCategoria: sugerirCategoria(l.nombre, categorias) ?? '',
            talles: [] as LineaTalle[],
            tallesAbierto: false,
          }
        }),
      ])
      setAdvertencias(parsed.advertencias)
    })
  }

  function actualizar(clave: string, patch: Partial<Fila>) {
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...patch } : f)))
  }

  function cambiarMoneda(m: 'ARS' | 'USD', limpiarTodosCostos = false) {
    setMoneda(m)
    if (limpiarTodosCostos) {
      setFilas((fs) => fs.map((f) => ({ ...f, costo: '', costoPrecargado: false })))
    } else if (m === 'USD') {
      setFilas((fs) => fs.map((f) => (f.costoPrecargado ? { ...f, costo: '', costoPrecargado: false } : f)))
    }
  }

  // Al editar el nombre: si pasa a coincidir con un producto existente,
  // destildamos "es nuevo" y lo vinculamos automáticamente. Si es nuevo,
  // resugerimos la categoría según el nombre (anillo → anillos, etc.); sin
  // coincidencia se conserva la que eligió el usuario. Solo reseteamos talles
  // si la categoría efectivamente cambió.
  function cambiarNombre(clave: string, nombre: string) {
    setFilas((fs) =>
      fs.map((f) => {
        if (f.clave !== clave) return f
        const match = buscarMatchNombre(porNombre, nombre)
        if (match) {
          const cambioVinculo = f.esNuevo || f.idProducto !== match.id_producto
          return cambioVinculo
            ? {
                ...f,
                nombre,
                esNuevo: false,
                idProducto: match.id_producto,
                talles: [],
                tallesAbierto: false,
                borradorTalle: null,
              }
            : { ...f, nombre }
        }
        if (!f.esNuevo) return { ...f, nombre }
        const idCategoria = sugerirCategoria(nombre, categorias) ?? f.idCategoria
        return idCategoria === f.idCategoria
          ? { ...f, nombre }
          : { ...f, nombre, idCategoria, talles: [], tallesAbierto: false, borradorTalle: null }
      }),
    )
  }

  // En modo «Reestock» el producto elegido manda: el nombre lo aporta el
  // producto (no hay input de texto) y el costo arranca en el costo vigente
  // si puedeCargarCostos como valor por defecto editable. Solo en ARS.
  function vincularProducto(clave: string, idProducto: string) {
    const prod = productos.find((p) => p.id_producto === idProducto)
    const prodConCosto = prod && 'costo_vigente' in prod ? (prod as ProductoConDetalle) : null
    const costoArs =
      puedeCargarCostos && moneda === 'ARS' && prodConCosto?.costo_vigente != null
        ? String(prodConCosto.costo_vigente)
        : null
    setFilas((fs) =>
      fs.map((f) =>
        f.clave === clave
          ? {
              ...f,
              esNuevo: false,
              idProducto,
              nombre: prod?.nombre ?? '',
              costo: costoArs ?? f.costo,
              // El costo vigente es por unidad: no puede quedar leído como total.
              modoCosto: costoArs != null ? 'unitario' : f.modoCosto,
              costoPrecargado: costoArs != null || f.costoPrecargado,
              talles: [],
              tallesAbierto: false,
              borradorTalle: null,
            }
          : f,
      ),
    )
  }

  function cambiarCantidad(clave: string, val: string) {
    const limpio = clampUnidades(val)
    setFilas((fs) => fs.map((f) => (f.clave === clave ? aplicarCantidadFila(f, limpio) : f)))
  }

  function quitar(clave: string) {
    setFilas((fs) => fs.filter((f) => f.clave !== clave))
  }

  const mensajePendiente = mensajeTallePendiente(filas)

  /** Valida las líneas; devuelve false y muestra el toast si algo falla. */
  function lineasValidas(): boolean {
    if (filas.length === 0) {
      toast.error('Agregá al menos un producto')
      return false
    }
    if (mensajePendiente) {
      toast.error('Falta agregar un talle', mensajePendiente)
      return false
    }
    for (const f of filas) {
      // En «Reestock» el nombre viene del producto elegido: el error útil es
      // «falta elegir el producto», no «falta el nombre».
      if (!f.esNuevo && !f.idProducto) {
        toast.error('Elegí un producto en todas las líneas')
        return false
      }
      if (!f.nombre.trim()) {
        toast.error('Hay una línea sin nombre')
        return false
      }
      if (Number(f.cantidad || 0) <= 0) {
        toast.error('Cantidad inválida', f.nombre)
        return false
      }
      // Invariante: es nuevo → nombre único. Si el nombre ya existe, hay que
      // cambiarlo o vincularlo, no crear un duplicado.
      if (f.esNuevo && matchDe(f)) {
        toast.error('Ese nombre ya existe', `Cambiá el nombre de "${f.nombre}" o usá «Reestock»`)
        return false
      }
      if (f.esNuevo && !f.idCategoria) {
        toast.error('Elegí la categoría', f.nombre)
        return false
      }
    }
    return true
  }

  async function onGuardar() {
    if (!tipoIngreso) {
      toast.error('Elegí el tipo de ingreso', 'Compra o consignación')
      return
    }
    if (tipoIngreso === 'consignacion' && !idProveedor) {
      setConsignacionSinProvError(true)
      // Mismo motivo que el remito: el error de la cabecera puede quedar fuera de la pantalla.
      toast.error('Falta el proveedor', errorConsignacionSinProv)
      return
    }
    if (remitoPartes.remitoError) {
      // El error vive en la cabecera: con muchas líneas queda fuera de la pantalla.
      toast.error('Revisá el número de remito', remitoPartes.remitoError)
      return
    }
    if (!lineasValidas()) return
    if (remitoPartes.necesitaEsperarConsulta(idProveedor, numeroRemito)) {
      if (await remitoPartes.hayMatchAntesDeGuardar(idProveedor, numeroRemito)) return
    }
    setConfirmOpen(true)
  }

  function guardar(opts?: { actualizarPrecio: boolean; huellaPrecios: string | null }) {
    if (!tipoIngreso) return
    start(async () => {
      const res = await crearIngresoCompletoAction({
        idProveedor: idProveedor || null,
        tipoIngreso,
        numeroRemito: numeroRemito || null,
        ...(remitoPartes.agregarA ? { agregarAIngreso: remitoPartes.agregarA.idIngreso } : {}),
        observaciones: observaciones || null,
        moneda: puedeCargarCostos ? moneda : undefined,
        ...(cuentaCorrienteHabilitada && tipoIngreso === 'compra' && !remitoPartes.agregarA && puedeEditarCuentaCorriente
          ? { condicionPago, plazoDias }
          : {}),
        ...(opts?.actualizarPrecio ? { actualizarPrecio: true, huellaPrecios: opts.huellaPrecios } : {}),
        lineas: filas.map((f) => ({
          esNuevo: f.esNuevo,
          idProducto: f.esNuevo ? null : f.idProducto || null,
          idCategoria: f.esNuevo ? f.idCategoria || null : null,
          nombre: f.nombre.trim(),
          cantidad: Number(f.cantidad || 0),
          costoUnitario: puedeCargarCostos && unitarioDe(f) ? Number(unitarioDe(f)) : null,
          talles: f.talles.length > 0 ? f.talles : undefined,
        })),
      })
      if (!res.ok) {
        if (res.reason === 'precios-cambiaron') {
          setPreviewRefresh((n) => n + 1)
          toast.error('No se pudo crear el ingreso', mensajeDeError(res.reason))
          return
        }
        setConfirmOpen(false)
        toast.error('No se pudo crear el ingreso', mensajeDeError(res.reason))
        return
      }
      setConfirmOpen(false)
      toast.success('Ingreso confirmado', `Se generaron ${res.data!.itemsGenerados} ítems con QR único`)
      if (res.data?.cotizacionDesactualizada) {
        toast.info('Cotización desactualizada', 'La cotización oficial del BCRA no se encuentra al día; se utilizó el último valor disponible.')
      }
      router.push(puedeVerIngresos ? `/inventario/ingresos/${res.data!.id}` : backHref)
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <CabeceraNuevoIngreso
        agregarA={remitoPartes.agregarA}
        onSalirAgregarA={() => remitoPartes.salirAgregarA(numeroRemito)}
        puedeVerProveedores={puedeVerProveedores}
        proveedorBloqueado={proveedorBloqueado}
        idProveedor={idProveedor}
        onChangeProveedor={(nextProv) => {
          aplicarProveedor(nextProv)
          void remitoPartes.consultarRemito(nextProv, numeroRemito)
        }}
        proveedores={proveedores}
        proveedorError={
          consignacionSinProvError && puedeVerProveedores ? errorConsignacionSinProv : null
        }
        onOpenNuevoProveedor={() => setModalOpen(true)}
        numeroRemito={numeroRemito}
        onChangeRemito={(v) => {
          setNumeroRemito(v)
          remitoPartes.invalidarConsulta()
        }}
        onBlurRemito={() => void remitoPartes.consultarRemito(idProveedor, numeroRemito)}
        remitoError={remitoPartes.remitoError}
        soloCompra={soloCompra}
        tipoIngreso={tipoIngreso}
        tiposIngreso={tiposIngreso}
        tipoIngresoError={
          consignacionSinProvError && !puedeVerProveedores ? errorConsignacionSinProv : null
        }
        onChangeTipoIngreso={(nextTipo) => {
          setTipoIngreso(nextTipo)
          setConsignacionSinProvError(false)
        }}
        puedeCargarCostos={puedeCargarCostos}
        moneda={moneda}
        cotizacion={cotizacion}
        onChangeMoneda={(m) => {
          monedaTouchedRef.current = true
          cambiarMoneda(m)
        }}
        cuentaCorrienteHabilitada={cuentaCorrienteHabilitada}
        puedeEditarCuentaCorriente={puedeEditarCuentaCorriente}
        condicionPago={condicionPago}
        plazoDias={plazoDias}
        fechaHoyIso={fechaHoyIso}
        onChangeCondicionPago={(next) => {
          setCondicionPago(next.condicion)
          setPlazoDias(next.plazoDias)
        }}
        observaciones={observaciones}
        onChangeObservaciones={setObservaciones}
        pending={pending}
        matchRemito={remitoPartes.matchRemito}
        onConfirmarAgregarAFactura={() => {
          setConsignacionSinProvError(false)
          const monFactura = cuentaCorrienteHabilitada && remitoPartes.matchRemito?.tipo === 'confirmado' ? remitoPartes.matchRemito.moneda : null
          if (monFactura && monFactura !== moneda) {
            const conCosto = filas.some((f) => f.costo.trim() !== '')
            cambiarMoneda(monFactura, conCosto)
            if (conCosto) toast.info(monFactura === 'USD' ? 'Esta factura está en dólares. Volvé a cargar los costos.' : 'Esta factura está en pesos. Volvé a cargar los costos.')
          }
          remitoPartes.confirmarAgregarAFactura()
        }}
        onCancelarAgregarAFactura={remitoPartes.cancelarAgregarAFactura}
        onConfirmarAbrirBorrador={remitoPartes.confirmarAbrirBorrador}
        onCancelarAbrirBorrador={remitoPartes.cancelarAbrirBorrador}
      />

      {/* ─── Productos ────────────────────────────────────────────── */}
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
                onChange={handleFile}
                disabled={pending}
                className="hidden"
              />
              <span className="inline-flex cursor-pointer items-center rounded-md border border-border bg-card-2 px-4 py-2 text-sm hover:bg-card">
                {pending ? 'Leyendo…' : 'Importar PDF'}
              </span>
            </label>
            <Button variant="secondary" size="sm" onClick={agregarFila} disabled={pending}>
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
                cotizacionValor={cotizacion?.valor}
                puedeCargarCostos={puedeCargarCostos}
                pending={pending}
                onActualizar={actualizar}
                onCambiarNombre={cambiarNombre}
                onCambiarCantidad={cambiarCantidad}
                onVincularProducto={vincularProducto}
                onQuitar={quitar}
                onAbrirNuevaCategoria={setNuevaCatParaFila}
                resolverCodigo={resolverProductoDeCodigoAction}
              />
            ))}
          </div>
        )}

        <AdvertenciasPdf advertencias={advertencias} titulo="Renglones del PDF que no pude interpretar" />
      </Card>

      {mensajePendiente && (
        <p role="alert" className="text-xs font-medium text-alerta-ink">
          {mensajePendiente}
        </p>
      )}

      <ResumenIngreso
        cantidadFilas={filas.length}
        totalUnidades={totalUnidades}
        totalCosto={totalCosto}
        moneda={moneda}
        totalEstimadoArs={totalEstimadoArs}
        puedeCargarCostos={puedeCargarCostos}
        pending={pending}
        onCancelar={() => router.back()}
        onGuardar={onGuardar}
      />

      <NuevoProveedorModal
        open={modalOpen} onClose={() => setModalOpen(false)} onCreated={onProveedorCreado}
        tiposPermitidos={tiposProveedor} puedeConfigurarCondicion={puedeEditarCuentaCorriente}
      />

      <NuevaCategoriaModal
        open={nuevaCatParaFila !== null}
        onClose={() => setNuevaCatParaFila(null)}
        onCreated={(cat) => {
          setCategorias((prev) => [...prev, cat].sort((a, b) => a.nombre.localeCompare(b.nombre)))
          if (nuevaCatParaFila !== null) actualizar(nuevaCatParaFila, { idCategoria: cat.id_categoria, talles: [], tallesAbierto: false, borradorTalle: null })
          setNuevaCatParaFila(null)
        }}
      />

      <ConfirmarIngresoDialog
        open={confirmOpen} totalUnidades={totalUnidades} puedeActualizarPrecio={puedeActualizarPrecio}
        puedeCargarCostos={puedeCargarCostos} idProveedor={idProveedor || null}
        agregarAIngresoId={remitoPartes.agregarA?.idIngreso ?? null} moneda={moneda} cotizacion={cotizacion}
        filas={filas.map((f) => ({ esNuevo: f.esNuevo, idProducto: f.idProducto, costoUnitario: unitarioDe(f) ? Number(unitarioDe(f)) : null }))}
        pending={pending} refreshSignal={previewRefresh} onConfirm={guardar} onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}
