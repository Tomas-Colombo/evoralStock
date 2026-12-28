import { z } from 'zod'
import { OPCIONES_FILTRO_CONTROL, type FiltroControlPrecios } from '@/lib/precios/dominio/motivo-precio'

export const reglaIdSchema = z.strictObject({
  idRegla: z.uuid('payload-invalido'),
})

export type ReglaIdInput = z.infer<typeof reglaIdSchema>

const porcentajeSchema = z
  .number({ message: 'porcentaje-invalido' })
  .refine((n) => Number.isFinite(n) && n >= 0 && n <= 100, {
    message: 'porcentaje-invalido',
  })

/** `dias_acreditacion` es smallint: un decimal rompía en el cast de Postgres. */
export function diasAcreditacionValidos(n: number): boolean {
  return Number.isInteger(n) && n >= 0
}

export const crearCuentaDestinoSchema = z.strictObject({
  nombre: z.string({ message: 'nombre-invalido' }).trim().min(2, 'nombre-invalido'),
  tipo: z.enum(['efectivo', 'banco', 'billetera_virtual'], {
    message: 'payload-invalido',
  }),
  titular: z.string({ message: 'payload-invalido' }).nullable().optional(),
  identificador: z.string({ message: 'payload-invalido' }).nullable().optional(),
  retenciones: z
    .strictObject({
      ret_iva_pct: porcentajeSchema,
      ret_ganancias_pct: porcentajeSchema,
      ret_iibb_pct: porcentajeSchema,
      imp_deb_cred_pct: porcentajeSchema,
    })
    .optional(),
  aranceles: z
    .array(
      z.strictObject({
        medio: z.enum(
          ['efectivo', 'transferencia', 'tarjeta_debito', 'tarjeta_credito', 'cuenta_revendedora'],
          { message: 'payload-invalido' },
        ),
        arancelPct: porcentajeSchema,
        ivaArancelPct: porcentajeSchema,
        diasAcreditacion: z
          .number({ message: 'dias-invalidos' })
          .refine(diasAcreditacionValidos, { message: 'dias-invalidos' }),
      }),
    )
    .optional(),
})

export type CrearCuentaDestinoInput = z.infer<typeof crearCuentaDestinoSchema>

export const calcularPrecioMargenSchema = z.strictObject({
  costo: z.number({ message: 'payload-invalido' }).refine((n) => Number.isFinite(n) && n >= 0, {
    message: 'payload-invalido',
  }),
  tipoValor: z.enum(['porcentaje', 'monto_fijo', 'precio_fijo'], { message: 'payload-invalido' }),
  valor: z.number({ message: 'payload-invalido' }).refine((n) => Number.isFinite(n) && n > 0, {
    message: 'payload-invalido',
  }),
})

export type CalcularPrecioMargenInput = z.infer<typeof calcularPrecioMargenSchema>

export const tipoValorRecargoSchema = z.enum(['porcentaje', 'monto_fijo'], {
  message: 'payload-invalido',
})

const formaPagoSchema = z
  .string({ message: 'payload-invalido' })
  .refine(
    (v) => {
      if (v === 'efectivo' || v === 'transferencia') return true
      const m = /^cuotas_(\d+)$/.exec(v)
      if (!m) return false
      const n = Number(m[1])
      return n >= 2 && n <= 24
    },
    { message: 'payload-invalido' },
  )

export const createReglaSchema = z
  .strictObject({
    nombre: z.string({ message: 'payload-invalido' }).trim().min(2, 'payload-invalido'),
    tipo_regla: z.enum(['margen', 'descuento', 'recargo'], { message: 'payload-invalido' }),
    tipo_valor: z.enum(['porcentaje', 'monto_fijo', 'precio_fijo'], { message: 'payload-invalido' }),
    valor: z.number({ message: 'payload-invalido' }),
    alcance: z.enum(['global', 'categoria', 'proveedor', 'producto'], { message: 'payload-invalido' }),
    id_producto: z.uuid('payload-invalido').nullable().optional(),
    id_categoria: z.uuid('payload-invalido').nullable().optional(),
    id_proveedor: z.uuid('payload-invalido').nullable().optional(),
    forma_pago: formaPagoSchema.nullable().optional(),
    prioridad: z.number({ message: 'payload-invalido' }).int('payload-invalido').optional(),
    acumulable: z.boolean({ message: 'payload-invalido' }).optional(),
    fecha_inicio: z.string({ message: 'payload-invalido' }).nullable().optional(),
    fecha_hasta: z.string({ message: 'payload-invalido' }).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.tipo_valor === 'precio_fijo') {
      if (
        data.tipo_regla !== 'margen' ||
        data.alcance !== 'producto' ||
        !Number.isFinite(data.valor) ||
        data.valor <= 0
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['valor'],
          message: 'regla-precio-fijo-invalida',
        })
      }
      return
    }
    if (!Number.isFinite(data.valor) || data.valor <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['valor'],
        message: 'payload-invalido',
      })
    }
  })

export type CreateReglaInput = z.infer<typeof createReglaSchema>

const FILTROS_CONTROL = OPCIONES_FILTRO_CONTROL.map((o) => o.value) as [
  FiltroControlPrecios,
  ...FiltroControlPrecios[],
]

export const controlPreciosFiltroSchema = z.strictObject({
  q: z.string().max(100).optional(),
  idProducto: z.uuid('payload-invalido').nullable().optional(),
  idCategoria: z.uuid('payload-invalido').nullable().optional(),
  idRegla: z.uuid('payload-invalido').nullable().optional(),
  filtro: z.enum(FILTROS_CONTROL, { message: 'payload-invalido' }).default('pendientes'),
})

export const aplicarPreciosFiltradosSchema = controlPreciosFiltroSchema.extend({
  huella: z.string().min(1, 'precios-cambiaron'),
})

export const MAX_PREVISUALIZAR_PRODUCTOS = 500

export const previsualizarPreciosSchema = z
  .strictObject({
    ids: z
      .array(z.uuid('payload-invalido'))
      .max(MAX_PREVISUALIZAR_PRODUCTOS, 'demasiados-productos-en-un-batch')
      .optional(),
    costos: z
      .array(
        z
          .number({ message: 'payload-invalido' })
          .refine((n) => Number.isFinite(n) && n > 0, { message: 'payload-invalido' })
          .nullable(),
      )
      .max(MAX_PREVISUALIZAR_PRODUCTOS, 'demasiados-productos-en-un-batch')
      .optional(),
    costosUsd: z
      .array(
        z
          .number({ message: 'payload-invalido' })
          .refine((n) => Number.isFinite(n) && n > 0, { message: 'payload-invalido' })
          .nullable(),
      )
      .max(MAX_PREVISUALIZAR_PRODUCTOS, 'demasiados-productos-en-un-batch')
      .optional(),
    cotizacion: z
      .number({ message: 'payload-invalido' })
      .refine((n) => Number.isFinite(n) && n > 0, { message: 'payload-invalido' })
      .nullable()
      .optional(),
    simularProveedor: z.boolean({ message: 'payload-invalido' }).optional(),
    idProveedor: z.uuid('payload-invalido').nullable().optional(),
    idIngreso: z.uuid('payload-invalido').nullable().optional(),
    revaluarUsd: z.boolean({ message: 'payload-invalido' }).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.costos && (!data.ids || data.costos.length !== data.ids.length)) {
      ctx.addIssue({ code: 'custom', path: ['costos'], message: 'payload-invalido' })
    }
    if (data.costosUsd && (!data.ids || data.costosUsd.length !== data.ids.length)) {
      ctx.addIssue({ code: 'custom', path: ['costosUsd'], message: 'payload-invalido' })
    }
  })

export type PrevisualizarPreciosInput = z.infer<typeof previsualizarPreciosSchema>
