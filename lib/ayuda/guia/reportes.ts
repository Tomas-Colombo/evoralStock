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
      'Revisá los indicadores principales: cuánto vendiste, cuánto te quedó de ganancia, cuánto entró a caja y cuánto te deben.',
      'En "Cómo se arma tu ganancia" vas a ver qué se resta: costo de mercadería, costos de cobro, comisiones, incobrables, pérdidas de stock y gastos.',
      'En "Movimientos de dinero" vas a ver lo que cobraste y lo que pagaste en el período.',
      'Analizá el gráfico de tendencia mensual con la evolución de facturación y resultados.',
    ],
    detalles: [
      {
        tema: 'Comparativa de períodos',
        texto: 'Los indicadores del tablero comparan las cifras contra el período inmediatamente anterior de igual duración. Las fechas comparadas aparecen debajo del título. Si el período elegido todavía no terminó, es normal que dé menos.',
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
    permisos: ['reportes.ver'],
    alias: ['cuanto le debo a proveedores', 'deuda con mayoristas', 'cuenta corriente en reportes'],
    pasos: [
      'Ingresá al tablero de Reportes con el módulo de rendiciones o cuenta corriente activo.',
      'Ubicá el bloque "Lo que debés" en la sección de posición financiera.',
      'Consultá por separado la deuda por consignación (lo vendido que falta rendir más las rendiciones sin pagar) y los saldos de cuenta corriente por moneda.',
      'Podés hacer clic en "Ver rendiciones →" o "Ver cuenta corriente →" para abrir el detalle.',
    ],
    detalles: [
      {
        tema: 'Secciones separadas',
        texto: 'La deuda por consignación y la deuda de cuenta corriente se muestran por separado según los paquetes contratados y permisos.',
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
