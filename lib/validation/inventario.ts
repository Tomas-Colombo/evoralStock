import { z } from 'zod'
import type { TipoIngreso, TipoProveedor } from '@/lib/types/inventario'
import { normalizarTelefono } from '@/lib/utils/telefono'
import { condicionHabitualSchema, condicionSchema, monedaSchema, plazoOpcionalSchema } from './cuenta-corriente'

const payloadParams = {
  error: (issue: z.core.$ZodRawIssue) =>
    issue.code === 'unrecognized_keys' ? 'campo-desconocido' : 'payload-invalido',
}

/**
 * Esquema de validación para `crearIngresoCompletoAction`.
 * Construido a partir de los tipos de ingreso permitidos por las capacidades
 * del tenant (REQ-MODOP-05).
 */
export function crearIngresoCompletoSchema(tipos: readonly [TipoIngreso, ...TipoIngreso[]]) {
  return z
    .strictObject(
      {
        idProveedor: z.uuid('proveedor-invalido').nullable().optional(),
        tipoIngreso: z.enum(tipos, 'tipo-ingreso-invalido'),
        numeroRemito: z.string().nullable().optional(),
        agregarAIngreso: z.uuid('ingreso-not-found').nullable().optional(),
        observaciones: z.string().nullable().optional(),
        moneda: monedaSchema.nullable().optional(),
        condicionPago: condicionSchema.nullable().optional(),
        plazoDias: plazoOpcionalSchema.optional(),
        actualizarPrecio: z.boolean().optional(),
        huellaPrecios: z.string().nullable().optional(),
        lineas: z.array(
          z.object({
            costoUnitario: z.number().nullable().optional(),
          }).passthrough(),
        ),
      },
      payloadParams,
    )
    .refine((d) => d.condicionPago !== 'contado' || d.plazoDias == null, {
      message: 'plazo-invalido',
      path: ['plazoDias'],
    })
}

export const buscarIngresoPorRemitoSchema = z.strictObject(
  {
    idProveedor: z.uuid('proveedor-invalido').nullable(),
    numeroRemito: z.string().trim().min(1, 'payload-invalido'),
  },
  payloadParams,
)

export const PESO_GRAMOS_MAX = 100_000

const pesoGramosSchema = z
  .number()
  .positive('peso-invalido')
  .max(PESO_GRAMOS_MAX, 'peso-invalido')

export const createCategoriaSchema = z.strictObject(
  {
    nombre: z.string('nombre-requerido').trim().min(1, 'nombre-requerido'),
    descripcion: z.string().nullable().optional(),
    talles: z.array(z.string()).optional(),
    llevaPeso: z.boolean().optional(),
  },
  payloadParams,
)

export const updateCategoriaSchema = z.strictObject(
  {
    nombre: z.string('nombre-requerido').trim().min(1, 'nombre-requerido').optional(),
    descripcion: z.string().nullable().optional(),
    talles: z.array(z.string()).optional(),
    lleva_peso: z.boolean().optional(),
  },
  payloadParams,
)

export const createProductoSchema = z
  .object({
    idCategoria: z.string().min(1, 'falta-categoria'),
    nombre: z.string().trim().min(1, 'nombre-requerido'),
    sku: z.string().nullable().optional(),
    stockMinimo: z.number().nonnegative().optional(),
    descripcion: z.string().nullable().optional(),
    pesoGramos: pesoGramosSchema.nullable().optional(),
    costoInicial: z.number().nonnegative('costo-invalido').nullable().optional(),
    moneda: monedaSchema.nullable().optional(),
    condicionPago: condicionSchema.nullable().optional(),
    plazoDias: plazoOpcionalSchema.optional(),
    idProveedor: z.string().nullable().optional(),
    stock: z
      .array(
        z.object({
          talle: z.string().nullable(),
          cantidad: z.number(),
        }),
      )
      .optional(),
  })
  .refine((d) => d.condicionPago !== 'contado' || d.plazoDias == null, {
    message: 'plazo-invalido',
    path: ['plazoDias'],
  })

export const updateProductoSchema = z.strictObject(
  {
    nombre: z.string('nombre-requerido').trim().min(1, 'nombre-requerido').optional(),
    sku: z.string().nullable().optional(),
    descripcion: z.string().nullable().optional(),
    stock_minimo: z.number().nonnegative().optional(),
    id_categoria: z.string().min(1, 'falta-categoria').optional(),
    peso_gramos: pesoGramosSchema.nullable().optional(),
  },
  payloadParams,
)

export const cambiarActivoProductoSchema = z.strictObject(
  {
    idProducto: z.uuid('producto-invalido'),
    activo: z.boolean(),
    motivoStock: z.enum(['perdida', 'error_carga'], 'motivo-baja-invalido').nullable().optional(),
    unidadesEsperadas: z.number().int().nonnegative().nullable().optional(),
    actualizarPrecio: z.boolean().optional(),
    huellaPrecios: z.string().nullable().optional(),
  },
  payloadParams,
)

export const confirmarIngresoSchema = z.object(
  {
    idIngreso: z.string().min(1, 'ingreso-not-found'),
    costo: z.number().nullable().optional(),
    actualizarPrecio: z.boolean().optional(),
    huellaPrecios: z.string().nullable().optional(),
  },
)

export const lineaRemitoSchema = z.object(
  {
    esNuevo: z.boolean(),
    idProducto: z.string().nullable(),
    idCategoria: z.string().nullable(),
    nombre: z.string(),
    cantidad: z.number(),
    costoUnitario: z.number().nullable().optional(),
    talles: z
      .array(
        z.object({
          talle: z.string().nullable(),
          cantidad: z.number(),
        }),
      )
      .optional(),
  },
)

export const importarRemitoSchema = z.object(
  {
    idIngreso: z.string().min(1, 'ingreso-not-found'),
    moneda: monedaSchema.optional(),
    lineas: z.array(lineaRemitoSchema),
  },
)

export const completarCostoIngresoSchema = z.strictObject(
  {
    idIngreso: z.string().min(1, 'ingreso-not-found'),
    moneda: monedaSchema.nullable().optional(),
    actualizarPrecio: z.boolean().optional(),
    huellaPrecios: z.string().nullable().optional(),
    lineas: z
      .array(
        z.strictObject(
          {
            idDetalle: z.string().min(1, 'detalle-not-found'),
            costoUnitario: z.number().positive('costo-invalido'),
          },
          payloadParams,
        ),
      )
      .min(1, 'sin-lineas'),
  },
  payloadParams,
)

/**
 * Esquema de validación para alta y edición de proveedores (`createProveedorAction`
 * y `updateProveedorAction`), validando el tipo de proveedor según las capacidades
 * del tenant (REQ-MODOP-06).
 */
export function proveedorSchema(tipos: readonly [TipoProveedor, ...TipoProveedor[]]) {
  return z.strictObject(
    {
      nombre: z.string('nombre-requerido').trim().min(1, 'nombre-requerido'),
      tipo: z.enum(tipos, 'tipo-proveedor-invalido'),
      telefono: z.string().nullable().optional().transform(normalizarTelefono),
      email: z.string().nullable().optional(),
      cuit: z.string().nullable().optional(),
      dias_rotacion: z.number().nullable().optional(),
      notas: z.string().nullable().optional(),
      activo: z.boolean().optional(),
    },
    payloadParams,
  )
}

/** Alta: los datos del proveedor más su condición habitual, si se configuró. */
export function proveedorAltaSchema(tipos: readonly [TipoProveedor, ...TipoProveedor[]]) {
  return proveedorSchema(tipos).extend({
    condicionHabitual: condicionHabitualSchema.nullable().optional(),
  })
}

/**
 * Esquema parcial para edición de proveedor. Mantiene `strictObject` para
 * rechazar campos extraños.
 */
export function proveedorPatchSchema(tipos: readonly [TipoProveedor, ...TipoProveedor[]]) {
  return proveedorSchema(tipos).partial()
}

const costoCorreccionSchema = z
  .number({ message: 'costo-invalido' })
  .refine((n) => Number.isFinite(n) && Math.round(n * 100) / 100 > 0, {
    message: 'costo-invalido',
  })

const motivoCorreccionSchema = z
  .string({ message: 'motivo-invalido' })
  .transform((s) => s.trim())
  .refine((s) => s.length <= 200, { message: 'motivo-invalido' })
  .transform((s) => (s.length === 0 ? null : s))
  .nullable()
  .optional()
  .transform((v) => v ?? null)

/** Schema base para formulario de corrección de costo (REQ-CORR-01 N3). */
export const corregirCostoSchema = z.strictObject(
  {
    costo: costoCorreccionSchema,
    motivo: motivoCorreccionSchema,
  },
  payloadParams,
)

export const corregirCostoProductoSchema = z.strictObject(
  {
    idProducto: z.string().uuid('producto-not-found'),
    costo: costoCorreccionSchema,
    motivo: motivoCorreccionSchema,
    actualizarPrecio: z.boolean().optional(),
    huellaPrecios: z.string().nullable().optional(),
  },
  payloadParams,
)

export const corregirCostoIngresoSchema = z.strictObject(
  {
    idIngreso: z.string().uuid('ingreso-not-found'),
    idProducto: z.string().uuid('ingreso-detalle-not-found'),
    costo: costoCorreccionSchema,
    motivo: motivoCorreccionSchema,
    actualizarPrecio: z.boolean().optional(),
    huellaPrecios: z.string().nullable().optional(),
  },
  payloadParams,
)

export const leerAvisosProductoSchema = z.strictObject(
  {
    idProducto: z.string().uuid('producto-not-found'),
  },
  payloadParams,
)

export const leerAvisosIngresoSchema = z.strictObject(
  {
    idIngreso: z.string().uuid('ingreso-not-found'),
    idProducto: z.string().uuid('ingreso-detalle-not-found'),
  },
  payloadParams,
)

export const resolverProductoCodigoSchema = z.strictObject({
  codigo: z.string().trim().min(1, 'payload-invalido').max(100, 'payload-invalido'),
})

export type ResolverProductoCodigoInput = z.infer<typeof resolverProductoCodigoSchema>
