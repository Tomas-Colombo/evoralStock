import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_CONSIGNACIONES: readonly EntradaGuia[] = [
  {
    id: 'consignaciones-listado',
    titulo: 'Cómo consultar el listado de devoluciones a proveedor',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver'],
    alias: ['devoluciones a proveedor', 'mercaderia devuelta'],
    pasos: [
      'Ingresá a Consignaciones desde el menú principal de navegación.',
      'Ajustá el rango de fechas con el filtro de período para acotar las operaciones.',
      'Filtrá opcionalmente por proveedor o por estado del lote (activa o cerrada).',
      'Revisá en la cabecera los indicadores de lotes, ítems pendientes y devueltos.',
      'Hacé clic en "Abrir" en cualquier fila para inspeccionar el detalle de los productos incluidos.',
    ],
    detalles: [
      {
        tema: 'Permiso de costos',
        texto: 'La columna de costo en el detalle del lote aparece si tu rol tiene permiso para ver costos.',
      },
    ],
  },
  {
    id: 'consignaciones-nueva',
    titulo: 'Cómo registrar una devolución de mercadería a proveedor',
    ruta: '/consignaciones/nueva',
    permisos: ['consignaciones.ver', 'consignaciones.crear'],
    alias: ['devolucion a proveedor', 'retorno de mercaderia', 'mandar mercaderia de vuelta'],
    pasos: [
      'En Consignaciones, hacé clic en "Nueva devolución".',
      'Seleccioná el proveedor destinatario en el menú desplegable.',
      'Buscá los productos en consignación a devolver o escaneá sus códigos para sumarlos al lote.',
      'Ingresá opcionalmente el motivo y observaciones del lote.',
      'Hacé clic en "Devolver productos" para asentar la operación con los ítems en estado pendiente.',
    ],
    detalles: [
      {
        tema: 'Solo mercadería en consignación',
        texto: 'Solo se pueden seleccionar unidades que ingresaron en consignación de ese proveedor y siguen disponibles.',
      },
    ],
  },
  {
    id: 'consignaciones-confirmar-lote',
    titulo: 'Cómo confirmar la salida de un lote de devolución',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.editar'],
    alias: ['despachar devolucion'],
    pasos: [
      'En Consignaciones, hacé clic en "Abrir" sobre el lote activo.',
      'En la cabecera de la ficha, hacé clic en el botón "Confirmar lote".',
      'En el cuadro de diálogo, hacé clic en "Sí, salió todo".',
      'El sistema asentará la salida física de todos los ítems pendientes y cerrará el lote.',
    ],
    detalles: [
      {
        tema: 'Baja del stock',
        texto: 'Al confirmar el lote, los artículos se descuentan definitivamente del inventario disponible.',
      },
    ],
  },
  {
    id: 'consignaciones-agregar-item',
    titulo: 'Cómo agregar un artículo a un lote de consignación activo',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.crear'],
    alias: ['sumar articulo a la devolucion'],
    pasos: [
      'En Consignaciones, hacé clic en "Abrir" sobre el lote deseado.',
      'En la sección "Apartar ítem", escaneá el código o buscá el producto por nombre.',
      'Escribí opcionalmente el motivo en "Motivo (aplica al próximo)".',
      'Hacé clic en "Apartar" para incorporar la unidad en estado pendiente.',
    ],
  },
  {
    id: 'consignaciones-confirmar-salida-item',
    titulo: 'Cómo confirmar la devolución individual de un ítem',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.editar'],
    alias: ['confirmar devolucion de un articulo'],
    pasos: [
      'En Consignaciones, hacé clic en "Abrir" para acceder a la ficha del lote.',
      'En la tabla de ítems, localizá el artículo pendiente.',
      'Hacé clic en "Confirmar salida" en la fila del ítem.',
      'En el diálogo de confirmación, hacé clic en "Sí, salió" para asentar la salida individual.',
    ],
  },
  {
    id: 'consignaciones-cancelar-item',
    titulo: 'Cómo cancelar la devolución de un ítem pendiente',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.editar'],
    alias: ['anular devolucion de un articulo'],
    pasos: [
      'Desde la ficha del lote en Consignaciones, buscá el ítem pendiente en la tabla.',
      'Hacé clic en "Liberar" en la fila del ítem correspondiente.',
      'En el cuadro de diálogo, hacé clic en "Sí, liberar" para cancelar la salida.',
      'El artículo volverá a estar disponible para la venta en el local.',
    ],
  },
  {
    id: 'consignaciones-cerrar',
    titulo: 'Cómo cerrar un lote de consignación activo',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.editar'],
    alias: ['finalizar lote de consignacion'],
    pasos: [
      'En la lista de Consignaciones, hacé clic en "Abrir" sobre el lote deseado.',
      'En la cabecera de la ficha, hacé clic en "Cerrar lote".',
      'En el cuadro de confirmación, hacé clic en "Sí, cerrar".',
      'El lote pasará a estado cerrada y no admitirá nuevos ítems ni modificaciones.',
    ],
    detalles: [
      {
        tema: 'Pendientes resueltos',
        texto: 'Solo se puede cerrar el lote si no quedan ítems pendientes de resolución.',
      },
    ],
  },
  {
    id: 'consignaciones-eliminar',
    titulo: 'Cómo eliminar un lote de devolución',
    ruta: '/consignaciones',
    permisos: ['consignaciones.ver', 'consignaciones.eliminar'],
    alias: ['borrar lote de devolucion', 'anular lote de devolucion'],
    pasos: [
      'En el listado de Consignaciones, localizá el lote a anular.',
      'Hacé clic en "Eliminar" en la fila correspondiente.',
      'Confirmá la acción haciendo clic en "Sí, eliminar" en la ventana de confirmación.',
    ],
    detalles: [
      {
        tema: 'Reintegro de stock',
        texto: 'Los ítems que ya hubiesen sido marcados como devueltos en el lote volverán automáticamente al stock disponible.',
      },
    ],
  },
  {
    id: 'rendiciones-listado',
    titulo: 'Cómo consultar el listado de rendiciones',
    ruta: '/rendiciones',
    permisos: ['rendiciones.ver'],
    alias: ['rendiciones a consignadores'],
    pasos: [
      'Ingresá a Rendiciones desde el menú principal de navegación.',
      'Revisá en la cabecera los indicadores de cantidad total, rendiciones pendientes y monto adeudado.',
      'Consultá la tabla con la fecha, proveedor, cantidad de ítems, monto total y estado de cada rendición.',
      'Hacé clic en "Ver" en la fila correspondiente para revisar el detalle de artículos saldados.',
    ],
  },
  {
    id: 'rendiciones-generar',
    titulo: 'Cómo generar una rendición de ventas a un proveedor',
    ruta: '/rendiciones/nueva',
    permisos: ['rendiciones.ver', 'rendiciones.crear'],
    alias: ['rendir cuentas','pagarle al consignador','rendicion de lote','rendir consignacion','lote en consignacion'],
    pasos: [
      'En Rendiciones, hacé clic en "Generar rendición".',
      'Seleccioná el proveedor en el menú desplegable para cargar las ventas pendientes de liquidar.',
      'Revisá las líneas de productos vendidos en consignación y el subtotal a pagar.',
      'Ingresá opcionalmente anotaciones en el campo "Observaciones".',
      'Hacé clic en "Confirmar rendición" y luego en "Sí, generar" en el diálogo de confirmación.',
    ],
    detalles: [
      {
        tema: 'Ventas imputadas',
        texto: 'Solo se incluyen artículos vendidos de ese proveedor cuya rendición no haya sido generada ni excluida previamente.',
      },
    ],
  },
  {
    id: 'rendiciones-excluir-linea',
    titulo: 'Cómo excluir una venta de la rendición',
    ruta: '/rendiciones/nueva',
    permisos: ['rendiciones.ver', 'rendiciones.editar'],
    alias: ['sacar venta de la rendicion'],
    pasos: [
      'Desde la pantalla de Generar rendición, seleccioná el proveedor.',
      'En la tabla de ventas pendientes, localizá la línea del artículo.',
      'Hacé clic en "Excluir" en el extremo derecho de la fila.',
      'La línea se removerá del subtotal a pagar y no volverá a aparecer en futuras rendiciones.',
    ],
    detalles: [
      {
        tema: 'Exclusión definitiva',
        texto: 'Una línea excluida no volverá a aparecer en futuras propuestas de rendición salvo que sea reincluida a mano.',
      },
    ],
  },
  {
    id: 'rendiciones-marcar-pagada',
    titulo: 'Cómo registrar el pago de una rendición',
    ruta: '/rendiciones',
    permisos: ['rendiciones.ver', 'rendiciones.editar'],
    alias: ['pague la rendicion', 'pago a consignador'],
    pasos: [
      'En el listado de Rendiciones, buscá la rendición en estado pendiente y hacé clic en "Ver".',
      'En la esquina superior derecha de la ficha, hacé clic en "Marcar pagada".',
      'Indicá la fecha en el campo "Fecha de pago".',
      'Hacé clic en "Confirmar" para asentar el pago y cambiar el estado a pagada.',
    ],
  },
]
