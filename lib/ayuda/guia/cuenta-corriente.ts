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
      'Si a alguna deuda se le pasó el plazo, arriba de la lista aparece el aviso "Deuda vencida" con la más vieja: hacé clic en "Ver" para filtrar la lista por vencidos, o en "+N más" para elegir un proveedor y abrir sus facturas vencidas.',
      'Filtrá por proveedor con el buscador o seleccioná Con deuda o Vencidos.',
      'Hacé clic en un proveedor para ver sus facturas, pagos y registrar movimientos.',
    ],
    detalles: [
      {
        tema: 'Aviso de deuda vencida',
        texto: 'Solo aparece si se cargó un plazo en días en el ingreso o un vencimiento en el saldo inicial. Sin plazo, la deuda nunca vence.',
      },
      {
        tema: 'Filtros dentro de la cuenta',
        texto: 'En la cuenta del proveedor, el período y la moneda filtran las facturas y los pagos. Las facturas se buscan además por remito y estado; los pagos, por medio de pago y estado. El saldo de arriba no cambia con los filtros: siempre es la deuda real.',
      },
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
      {
        tema: 'Factura que no aparece en la lista',
        texto: 'La lista muestra las 50 facturas impagas más viejas de esa moneda. Si hay más, aparece un buscador por número de remito.',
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
