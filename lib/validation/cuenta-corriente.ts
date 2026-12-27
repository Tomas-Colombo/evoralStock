import { z } from 'zod'
import { esFechaValida } from '@/lib/fechas'
import { CONDICIONES_PAGO } from '@/lib/types/cuenta-corriente'
import { MONEDAS } from '@/lib/types/moneda'

export const monedaSchema = z.enum(MONEDAS, { message: 'moneda-invalida' })
export const condicionSchema = z.enum(CONDICIONES_PAGO, { message: 'condicion-pago-invalida' })

const fechaCalendarioSchema = z
  .string()
  .refine((v) => esFechaValida(v), { message: 'fecha-invalida' })

export const plazoOpcionalSchema = z
  .number()
  .int('plazo-invalido')
  .min(1, 'plazo-invalido')
  .max(365, 'plazo-invalido')
  .nullable()

/** Condición habitual dentro del alta de un proveedor, que todavía no tiene id. */
export const condicionHabitualSchema = z
  .strictObject({
    condicion: condicionSchema,
    plazoDias: plazoOpcionalSchema,
    moneda: monedaSchema,
  })
  .refine((d) => d.condicion === 'cuenta_corriente' || d.plazoDias === null, {
    message: 'plazo-invalido',
    path: ['plazoDias'],
  })

export const setCondicionProveedorSchema = z
  .strictObject({
    idProveedor: z.string().uuid('proveedor-invalido'),
    condicion: condicionSchema,
    plazoDias: plazoOpcionalSchema,
    moneda: monedaSchema,
  })
  .refine((d) => d.condicion === 'cuenta_corriente' || d.plazoDias === null, {
    message: 'plazo-invalido',
    path: ['plazoDias'],
  })

export const cambiarCondicionIngresoSchema = z
  .strictObject({
    idIngreso: z.string().uuid('ingreso-not-found'),
    condicion: condicionSchema,
    plazoDias: plazoOpcionalSchema,
  })
  .refine((d) => d.condicion === 'cuenta_corriente' || d.plazoDias === null, {
    message: 'plazo-invalido',
    path: ['plazoDias'],
  })

export const registrarSaldoInicialSchema = z.strictObject({
  idProveedor: z.string().uuid('proveedor-invalido'),
  moneda: monedaSchema,
  monto: z.number().finite('monto-invalido').positive('monto-invalido'),
  fecha: fechaCalendarioSchema,
  fechaVencimiento: fechaCalendarioSchema.nullable(),
})

export const eliminarSaldoInicialSchema = z.strictObject({
  idCargo: z.string().uuid('cargo-not-found'),
})

export const registrarPagoProveedorSchema = z
  .strictObject({
    idProveedor: z.string().uuid('proveedor-invalido'),
    fecha: fechaCalendarioSchema,
    monedaDeuda: monedaSchema,
    monedaEntrega: monedaSchema,
    montoEntrega: z.number().finite('monto-invalido').positive('monto-invalido'),
    cotizacion: z.number().finite('cotizacion-requerida').positive('cotizacion-requerida').nullable(),
    medioPago: z
      .string()
      .trim()
      .min(1, 'medio-pago-invalido')
      .max(50, 'medio-pago-invalido'),
    idCuentaDestino: z.string().uuid('id-cuenta-invalido').nullable(),
    referencia: z.string().trim().max(100, 'referencia-larga').nullable(),
    idCargo: z.string().uuid('cargo-invalido').nullable(),
    idOperacion: z.string().uuid('payload-invalido'),
  })
  .refine(
    (d) =>
      (d.monedaDeuda === 'ARS' && d.monedaEntrega === 'ARS') ||
      (d.cotizacion !== null && d.cotizacion > 0),
    {
      message: 'cotizacion-requerida',
      path: ['cotizacion'],
    },
  )

export const buscarCargosPendientesSchema = z.strictObject({
  idProveedor: z.string().uuid('proveedor-invalido'),
  moneda: monedaSchema,
  remito: z.string().trim().max(60, 'payload-invalido'),
})

export const anularPagoProveedorSchema = z.strictObject({
  idPago: z.string().uuid('pago-not-found'),
  motivo: z
    .string()
    .trim()
    .min(1, 'motivo-invalido')
    .max(200, 'motivo-invalido'),
})
