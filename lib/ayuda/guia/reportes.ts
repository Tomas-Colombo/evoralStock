import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_REPORTES: readonly EntradaGuia[] = [
  {
    id: 'reportes-tablero-general',
    titulo: 'Cómo consultar el tablero financiero general',
    ruta: '/reportes',
    permisos: ['reportes.ver', 'ventas.ver'],
    alias: ['metricas', 'totales', 'facturacion', 'resumen general', 'finanzas', 'resultados del negocio'],
    pasos: [
      'Ingresá a Reportes desde el menú principal de navegación.',
      'Ajustá el período de consulta seleccionando las fechas desde y hasta en el filtro superior.',
      'Revisá los indicadores principales de ventas, ganancia bruta, flujo de fondos y saldo a cobrar.',
      'Consultá el desglose de ingresos, costo de mercadería y gastos operativos en el bloque de Ganancia.',
      'Analizá el gráfico de tendencia mensual con la evolución de facturación y resultados.',
    ],
    detalles: [
      {
        tema: 'Comparativa de períodos',
        texto: 'Los indicadores del tablero comparan las cifras contra el período inmediatamente anterior de igual duración.',
      },
      {
        tema: 'Visibilidad de gastos',
        texto: 'Los gastos operativos se ven solo si tu rol tiene permiso para ver Gastos. Sin él, la ganancia y el flujo se muestran antes de gastos.',
      },
    ],
  },
  {
    id: 'reportes-ranking-productos',
    titulo: 'Cómo consultar el ranking de productos en reportes',
    ruta: '/reportes',
    permisos: ['reportes.ver', 'inventario.ver'],
    alias: ['mas vendidos','lo que mas se vende','productos mas vendidos','ranking de ventas'],
    pasos: [
      'Ingresá a Reportes y desplazate hasta la sección Ranking de productos.',
      'Elegí el criterio de ordenamiento entre Mayor ganancia, Más unidades o Mayor facturación.',
      'Revisá la lista de artículos destacados con sus unidades vendidas y montos acumulados en el período.',
    ],
  },
  {
    id: 'reportes-proveedores',
    titulo: 'Cómo consultar la deuda con proveedores en reportes',
    ruta: '/reportes',
    permisos: ['reportes.ver', 'rendiciones.ver'],
    alias: ['cuanto le debo a proveedores', 'deuda con mayoristas'],
    pasos: [
      'Ingresá al tablero de Reportes con el módulo de rendiciones activo.',
      'Ubicá el bloque "Lo que debés" en la sección de posición financiera.',
      'Consultá el monto acumulado adeudado a proveedores por mercadería en consignación vendida.',
      'Si existen saldos impagos, podés hacer clic en "Ver rendiciones pendientes →" para abrir el detalle.',
    ],
    detalles: [
      {
        tema: 'Paquete de consignación',
        texto: 'El bloque de proveedores solo se muestra si el negocio tiene contratado el paquete de consignación de proveedores.',
      },
    ],
  },
  {
    id: 'reportes-revendedoras',
    titulo: 'Cómo consultar el rendimiento del canal de revendedores en reportes',
    ruta: '/reportes',
    permisos: ['reportes.ver', 'revendedoras.ver'],
    alias: ['ventas de revendedoras', 'rendimiento de vendedoras'],
    pasos: [
      'Ingresá a Reportes teniendo contratado el paquete de revendedores.',
      'Desplazate hasta el bloque inferior Canal Revendedor.',
      'Consultá la facturación total del canal, comisiones generadas y ganancia neta aportada.',
      'Revisá la tabla de cumplimiento de objetivos por revendedor y su estado en el período.',
      'Filtrá opcionalmente por un revendedor específico para ver su perfil y métricas individuales.',
    ],
    detalles: [
      {
        tema: 'Paquete de revendedores',
        texto: 'Las métricas y el cumplimiento de objetivos del canal revendedores solo están disponibles con el paquete contratado.',
      },
    ],
  },
]
