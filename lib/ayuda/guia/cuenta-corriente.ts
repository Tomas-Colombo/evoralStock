import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_CUENTA_CORRIENTE: readonly EntradaGuia[] = [
  {
    id: 'cuenta-corriente-proveedores',
    titulo: 'Cómo consultar la cuenta corriente con proveedores',
    ruta: '/cuenta-corriente',
    permisos: ['cuenta_corriente.ver'],
    alias: [
      'saldo proveedores',
      'deuda proveedores',
      'cuentas por pagar',
      'facturas vencidas',
    ],
    pasos: [
      'Ingresá a Cuenta corriente en el grupo Finanzas del menú lateral.',
      'Revisá los saldos totales y vencidos separados por moneda (pesos y dólares).',
      'Filtrá por proveedor con el buscador o seleccioná Con deuda o Vencidos.',
      'Hacé clic en un proveedor para ver sus facturas, pagos y registrar movimientos.',
    ],
    detalles: [
      {
        tema: 'Monedas separadas',
        texto: 'Las deudas en pesos y en dólares se llevan por separado y nunca se suman entre sí.',
      },
      {
        tema: 'Ingresos sin valorizar',
        texto: 'Un ingreso en cuenta corriente sin costo cargado figura como "Falta cargar el costo" hasta completar los costos.',
      },
    ],
  },
  {
    id: 'cuenta-corriente-registrar-pago',
    titulo: 'Cómo registrar o anular un pago a proveedor',
    ruta: '/cuenta-corriente/[idProveedor]',
    permisos: ['cuenta_corriente.ver', 'cuenta_corriente.pagar'],
    alias: ['pagar proveedor', 'registrar pago', 'anular pago proveedor'],
    pasos: [
      'Abrí la cuenta del proveedor desde Cuenta corriente.',
      'Hacé clic en "Registrar pago" para cargar fecha, moneda de la deuda, monto entregado, cotización si corresponde, medio y destino opcional.',
      'Para anular un pago existente, hacé clic en "Anular" en la fila del pago e ingresá el motivo obligatorio.',
    ],
    detalles: [
      {
        tema: 'Imputación automática',
        texto: 'Si no elegís una factura o parte puntual, el pago se aplica primero a lo más viejo de esa moneda.',
      },
    ],
  },
  {
    id: 'cuenta-corriente-condicion-y-saldo-inicial',
    titulo: 'Cómo configurar condición habitual y saldo inicial de un proveedor',
    ruta: '/cuenta-corriente/[idProveedor]',
    permisos: ['cuenta_corriente.ver', 'cuenta_corriente.editar'],
    alias: ['condicion habitual proveedor', 'saldo inicial proveedor', 'plazo de pago'],
    pasos: [
      'Desde la cuenta del proveedor, hacé clic en "Condición habitual" para definir contado o cuenta corriente, plazo en días y moneda habitual.',
      'Si el proveedor tenía deuda previa que no está cargada como ingreso en Utopía, usá "Saldo inicial".',
    ],
    detalles: [
      {
        tema: 'Compras ya cargadas',
        texto: 'No cargues saldo inicial para compras que ya existen en Utopía: cambiá la condición de pago directamente en ese ingreso.',
      },
    ],
  },
]
