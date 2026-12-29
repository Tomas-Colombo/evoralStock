import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_VENTAS: readonly EntradaGuia[] = [
  {
    id: 'ventas-listado',
    titulo: 'Cómo consultar el listado de ventas',
    ruta: '/ventas',
    permisos: ['ventas.ver'],
    alias: [
      'historial de operaciones',
      'movimientos de venta',
      'ventas del mes',
      'numero de venta',
      'buscar venta por numero',
      'buscar venta por producto',
      'buscar venta por qr',
    ],
    pasos: [
      'Ingresá a Ventas desde el menú principal. Cada operación tiene un número corrido por tienda, visible en la columna "N°" de la tabla, en el título del detalle, en el ticket impreso, en el Excel exportado y en las fichas de cliente y revendedor.',
      'Si tu rol tiene permiso para ver historial, ajustá el filtro de período con las fechas desde y hasta para definir el rango a consultar.',
      'Sin permiso de historial, el listado muestra solo las ventas de hoy, pero con o sin ese permiso podés usar el buscador de ventas: escribí el número de venta (como "7", "#7", "N° 7", "Nº7" o "nro 7", sin mínimo de 3 caracteres), un número de comprobante, un cliente (mínimo 3 caracteres), un SKU o un QR, o elegí un producto de las sugerencias; también podés escanear con la cámara. Mientras buscás, la pantalla muestra solo las ventas encontradas, de cualquier fecha.',
      'Si tenés el módulo de revendedores activo, podés filtrar además por canal local o revendedor.',
      'Las ventas anuladas no aparecen en el listado: para verlas, elegí "Anuladas" o "Todas" en el filtro Estado. El Excel exporta lo mismo que muestra el listado, y el buscador encuentra también las anuladas.',
      'Revisá los indicadores de operaciones registradas y facturación del período en la cabecera.',
      'Hacé clic en "Ver" en la fila correspondiente para abrir el detalle completo de una venta.',
    ],
    detalles: [
      {
        tema: 'Número de venta vs. comprobante',
        texto: 'El número de venta es una referencia interna correlativa por tienda (compartida entre ventas locales y de revendedores) que no se puede editar ni se libera si se anula la operación. No reemplaza al número de comprobante fiscal o remito que emitís aparte desde el detalle de la venta.',
      },
    ],
  },
  {
    id: 'ventas-registrar-venta',
    titulo: 'Cómo registrar una venta',
    ruta: '/ventas/nueva',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: [
      'venta',
      'nueva venta',
      'cargar venta',
      'cobrar',
      'cobro',
      'pasar compra',
      'cobrar con tarjeta',
      'recargo',
      'cobro sin recargo',
    ],
    pasos: [
      'Ingresá a Ventas y hacé clic en "Nueva venta" para abrir el mostrador.',
      'Escaneá el código del producto o buscalo manualmente por nombre o código para sumarlo a la lista.',
      'Seleccioná el cliente si deseás asociar la compra o si vas a financiar en cuotas.',
      'Elegí la forma de pago principal entre efectivo, débito, crédito, transferencia o cuotas.',
      'Hacé clic en "Continuar al cobro" para desglosar importes, medios de pago y cuentas de destino.',
      'Hacé clic en "Confirmar venta" para asentar la operación y descontar el stock.',
    ],
    detalles: [
      {
        tema: 'Financiación en cuotas',
        texto: 'Elegí "No paga ahora" como medio de pago (o cobrá menos del total). Hay que vincular un cliente para generar su plan.',
      },
    ],
  },
  {
    id: 'ventas-emitir-comprobante',
    titulo: 'Cómo emitir un comprobante de venta',
    ruta: '/ventas',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: ['factura', 'factura fiscal', 'comprobante fiscal', 'numero de factura'],
    pasos: [
      'Desde el listado de Ventas, buscá la venta y hacé clic en "Ver" para abrir su ficha.',
      'En la tarjeta superior de datos de la venta, hacé clic en "Emitir comprobante".',
      'Seleccioná el tipo de comprobante en el desplegable (Factura A, Factura B, Factura C, Remito o Ticket).',
      'Ingresá el número de comprobante.',
      'Hacé clic en "Emitir" para asociar el comprobante a la venta.',
    ],
    detalles: [
      {
        tema: 'Comprobante único',
        texto: 'Solo se puede emitir un comprobante por venta y no está disponible si la venta se encuentra anulada.',
      },
    ],
  },
  {
    id: 'ventas-imprimir-ticket',
    titulo: 'Cómo imprimir el ticket de una venta',
    ruta: '/ventas',
    permisos: ['ventas.ver'],
    alias: ['ticket', 'imprimir comprobante', 'imprimir venta', 'recibo', 'ticketera', 'impresora termica'],
    pasos: [
      'Desde el listado de Ventas, buscá la venta y hacé clic en "Ver" para abrir su ficha.',
      'Hacé clic en "Imprimir ticket".',
      'En la ventana del navegador, elegí la ticketera (o "Guardar como PDF") y confirmá.',
    ],
    detalles: [
      {
        tema: 'Qué muestra el ticket',
        texto: 'El logo de la tienda, la fecha y la hora, el cliente, los productos con su talle, el total, cómo pagó y, si financió, el vencimiento de cada cuota. No incluye costos ni la nota interna de la venta. Si la tienda no tiene logo cargado, sale su nombre.',
      },
      {
        tema: 'Papel y validez',
        texto: 'Sale en rollo de 58 u 80 mm, según lo elegido en Configuración, tarjeta "Ticket de venta". No reemplaza a la factura. Las ventas anuladas no se pueden imprimir.',
      },
    ],
  },
  {
    id: 'ventas-editar-venta',
    titulo: 'Cómo corregir el cliente o la nota de una venta',
    ruta: '/ventas',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: [
      'editar venta',
      'corregir venta',
      'me olvide de poner el cliente',
      'cambiar el cliente de una venta',
      'agregar nota a una venta',
    ],
    pasos: [
      'En el listado de Ventas, localizá la operación y hacé clic en "Ver".',
      'En la parte superior derecha de la ficha, hacé clic en "Editar".',
      'Buscá el cliente por nombre o teléfono y elegilo de la lista, o crealo con "+ Nuevo".',
      'Si hace falta, completá o corregí la nota.',
      'Hacé clic en "Guardar".',
    ],
    detalles: [
      {
        tema: 'Qué no se puede editar',
        texto: 'El total, la fecha y el cobro no se editan: para eso hay que anular la venta y cargarla de nuevo. Para cambiar una prenda usá "Cambiar" en la línea.',
      },
      {
        tema: 'Cuotas y comprobantes',
        texto: 'Si la venta tiene cuotas, pasan a nombre del cliente nuevo y no puede quedar sin cliente. Si ya tiene un comprobante emitido, solo se puede editar la nota.',
      },
    ],
  },
  {
    id: 'ventas-anular-venta',
    titulo: 'Cómo anular una venta',
    ruta: '/ventas',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['cancelar venta', 'deshacer venta', 'revertir venta', 'venta mal cargada', 'borrar venta', 'eliminar venta'],
    pasos: [
      'En el listado de Ventas, localizá la operación y hacé clic en "Ver".',
      'En la parte superior derecha de la ficha, hacé clic en el botón "Anular venta".',
      'Ingresá opcionalmente el motivo de la anulación en el cuadro de texto.',
      'Hacé clic en "Confirmar" para asentar la anulación.',
    ],
    detalles: [
      {
        tema: 'Reintegro de stock y caja',
        texto: 'En ventas del local, las prendas vuelven a estar disponibles para vender; en ventas de revendedor, vuelven a su poder y si su consignación estaba cerrada se reabre automáticamente. Las líneas ya devueltas o cambiadas no se tocan, y se revierten los movimientos de fondos.',
      },
    ],
  },
  {
    id: 'ventas-cambiar-producto',
    titulo: 'Cómo registrar el cambio de un producto vendido',
    ruta: '/ventas',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: ['cambio de talle', 'cambiar prenda', 'cambio de articulo', 'cambiar por otro producto'],
    pasos: [
      'Desde el listado de Ventas, hacé clic en "Ver" sobre la venta original.',
      'En la tabla de líneas de venta, buscá el ítem a cambiar y hacé clic en "Cambiar".',
      'Escaneá el código o ingresá el código del producto entregado en reemplazo.',
      'Si el artículo nuevo tiene variantes, seleccioná el talle a entregar.',
      'En ventas del local, si la prenda que vuelve tiene una falla, marcá la casilla "La prenda que vuelve está fallada, dejar para revisar".',
      'Si hay diferencia de precio a favor del local, seleccioná el medio de cobro y la cuenta de destino.',
      'Hacé clic en "Confirmar cambio" para actualizar los ítems y asentar el cobro de la diferencia.',
    ],
    detalles: [
      {
        tema: 'Diferencia de precio',
        texto: 'No se permiten cambios con diferencia negativa (donde el nuevo producto cueste menos que el original).',
      },
      {
        tema: 'Destino de la prenda devuelta',
        texto: 'En el local, la prenda original vuelve a estar disponible para vender, o queda en revisión si la marcaste como fallada. En canal revendedor, vuelve a su poder y reabre la consignación si estaba cerrada.',
      },
    ],
  },
  {
    id: 'ventas-devolver-producto',
    titulo: 'Cómo registrar la devolución de un producto vendido',
    ruta: '/ventas',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['devolucion de plata', 'reintegrar dinero', 'prenda fallada'],
    pasos: [
      'En el listado de Ventas, hacé clic en "Ver" en la operación correspondiente.',
      'En la tabla de líneas de venta, buscá el ítem devuelto y hacé clic en "Devolver".',
      'Si la prenda tiene una falla y no debe volver a la venta, marcá "Está fallada, dejar para revisar".',
      'Si corresponde reintegrar dinero al cliente, seleccioná el medio de pago y la cuenta origen.',
      'Hacé clic en "Sí, devolver" para confirmar la operación.',
    ],
    detalles: [
      {
        tema: 'Estado del ítem',
        texto: 'La venta no se anula. Por defecto la prenda vuelve a estar disponible para vender; si marcaste que está fallada, queda en revisión hasta que la repongas o la des de baja desde su ficha (accesible desde el código en la línea).',
      },
    ],
  },
  {
    id: 'ventas-devoluciones-listado',
    titulo: 'Cómo ver los productos que devolvieron o cambiaron los clientes',
    ruta: '/ventas/devoluciones',
    permisos: ['ventas.ver'],
    alias: [
      'productos devueltos',
      'listado de devoluciones',
      'listado de cambios',
      'prendas falladas',
      'que productos vuelven',
    ],
    pasos: [
      'En Ventas, hacé clic en "Devoluciones y cambios".',
      'Si tu rol tiene permiso para ver historial, elegí el período. Sin ese permiso, ves solo lo de hoy.',
      'En "Tipo", elegí "Devoluciones" o "Cambios" para ver solo uno de los dos.',
      'Para saber cuántas veces volvió un producto, escribí su nombre o código en el buscador: los totales de arriba se ajustan a la búsqueda.',
      'Hacé clic en el número de venta para abrir la operación original.',
    ],
    detalles: [
      {
        tema: 'Fecha',
        texto: 'Es el día en que volvió la prenda, no el día en que se vendió.',
      },
      {
        tema: 'Devuelto y Cobrado',
        texto: '"Devuelto" es la plata que se le reintegró al cliente en una devolución. "Cobrado" es la diferencia que pagó en un cambio.',
      },
      {
        tema: 'Prendas falladas',
        texto: 'La marca "Fallada, para revisar" se mantiene hasta que repongas la prenda o la des de baja desde su ficha.',
      },
    ],
  },
  {
    id: 'ventas-reservas-listado',
    titulo: 'Cómo consultar el listado de reservas',
    ruta: '/ventas/reservas',
    permisos: ['ventas.ver'],
    alias: ['senas', 'apartados', 'reservas pendientes'],
    pasos: [
      'Ingresá a la sección Reservas desde el menú o desde el botón "Reservas" en Ventas.',
      'Revisá la lista con cliente, fecha de alta, fecha de vencimiento, cantidad de ítems y estado.',
      'Si una reserva activa está lista para cobrarse, hacé clic en "Vender" para cargarla directo en el mostrador.',
      'Hacé clic en "Abrir" en cualquier fila para revisar los ítems reservados o cancelarla.',
    ],
  },
  {
    id: 'ventas-reservas-purgar-vencidas',
    titulo: 'Cómo purgar reservas vencidas',
    ruta: '/ventas/reservas',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['limpiar reservas', 'senas vencidas', 'reservas viejas', 'liberar reservas vencidas'],
    pasos: [
      'Ingresá a la sección Reservas.',
      'En el extremo superior derecho, hacé clic en el botón "Purgar vencidas".',
      'El sistema buscará las reservas cuya fecha límite expiró y las marcará como vencidas.',
    ],
    detalles: [
      {
        tema: 'Liberación de ítems',
        texto: 'Al purgar reservas vencidas, todos los ítems asociados quedan liberados de inmediato para nuevas ventas.',
      },
    ],
  },
  {
    id: 'ventas-reservas-crear',
    titulo: 'Cómo crear una reserva de productos',
    ruta: '/ventas/reservas/nueva',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: ['seña', 'apartar', 'apartado de prenda', 'senar'],
    pasos: [
      'Desde el listado de Reservas, hacé clic en "Nueva reserva".',
      'Escaneá el código de cada ítem o buscalo por código para sumarlo a la reserva.',
      'Seleccioná el cliente en el desplegable, o hacé clic en "+ Nuevo" para darlo de alta en el momento.',
      'Ingresá la fecha de vencimiento hasta la cual se guardarán los productos.',
      'Escribí observaciones opcionales si necesitás dejar constancia de algún detalle.',
      'Hacé clic en "Crear reserva" para bloquear los ítems en inventario.',
    ],
    detalles: [
      {
        tema: 'Disponibilidad de stock',
        texto: 'Los productos reservados no pueden ser agregados a otras ventas ni a nuevas reservas mientras continúen activos.',
      },
    ],
  },
  {
    id: 'ventas-reservas-cancelar',
    titulo: 'Cómo cancelar una reserva',
    ruta: '/ventas/reservas',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['anular reserva', 'cancelar sena', 'anular sena', 'liberar reserva', 'desapartar'],
    pasos: [
      'Desde el listado de Reservas, hacé clic en "Abrir" en la reserva activa que quieras dar de baja.',
      'En la tarjeta superior con los datos de la reserva, hacé clic en "Cancelar reserva".',
      'En el cuadro de confirmación, hacé clic en "Sí, cancelar".',
    ],
    detalles: [
      {
        tema: 'Desbloqueo de stock',
        texto: 'Al cancelar la reserva, los ítems se liberan inmediatamente para volver a venderse o reservarse.',
      },
    ],
  },
  {
    id: 'ventas-reservas-convertir-venta',
    titulo: 'Cómo convertir una reserva en venta',
    ruta: '/ventas/reservas',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: ['completar sena', 'cobrar saldo de reserva', 'retirar apartado', 'pasar reserva a venta'],
    pasos: [
      'En el listado de Reservas hacé clic en "Vender", o hacé clic en "Abrir" y seleccioná "Convertir en venta".',
      'El sistema abrirá la pantalla de Nueva venta con los ítems, el cliente y las notas ya cargados.',
      'Verificá los productos en el carrito y hacé clic en "Continuar al cobro".',
      'Elegí los medios de pago y las cuentas correspondientes.',
      'Hacé clic en "Confirmar venta" para cerrar la operación.',
    ],
    detalles: [
      {
        tema: 'Cierre automático de la reserva',
        texto: 'Una vez confirmada la venta, la reserva pasa automáticamente a estado "convertida en venta".',
      },
    ],
  },
  {
    id: 'ventas-clientes-listado',
    titulo: 'Cómo consultar la cartera de clientes',
    ruta: '/clientes',
    permisos: ['ventas.ver'],
    alias: ['whatsapp', 'celular', 'telefono de cliente', 'comprador'],
    pasos: [
      'Ingresá a Clientes desde el menú principal de navegación.',
      'Buscá por nombre, apellido, teléfono o email en la barra de búsqueda y hacé clic en "Aplicar".',
      'Usá el filtro Estado para ver clientes activos (por defecto), de baja o todos.',
      'Utilizá el selector de orden para listar por apellido o nombre según necesites.',
      'Hacé clic sobre el nombre o apellido de cualquier cliente para acceder a su ficha detallada.',
    ],
  },
  {
    id: 'ventas-clientes-crear',
    titulo: 'Cómo registrar un nuevo cliente',
    ruta: '/clientes/nuevo',
    permisos: ['ventas.ver', 'ventas.crear'],
    alias: ['alta de cliente', 'nuevo comprador', 'agregar cliente', 'cargar clienta'],
    pasos: [
      'Ingresá a la pantalla de Nuevo cliente (o hacé clic en "Nuevo cliente" desde la cabecera del listado).',
      'Completá el apellido y el nombre del cliente (ambos son campos obligatorios).',
      'Ingresá el número de teléfono, correo electrónico o notas si contás con esos datos.',
      'Hacé clic en "Crear cliente" para guardar el nuevo registro en la cartera.',
    ],
    detalles: [
      {
        tema: 'Apellido obligatorio',
        texto: 'El apellido es requerido para poder indexar y localizar deudores en la cartera.',
      },
    ],
  },
  {
    id: 'ventas-clientes-editar',
    titulo: 'Cómo editar los datos de un cliente',
    ruta: '/clientes',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['modificar cliente', 'cambiar datos de cliente', 'actualizar telefono', 'corregir direccion'],
    pasos: [
      'En la tabla de Clientes, hacé clic en el botón "Editar" en la fila correspondiente (o hacelo desde su ficha con "Editar cliente").',
      'Modificá el apellido, nombre, teléfono, email o notas en el formulario.',
      'Hacé clic en "Guardar cambios" para actualizar la información.',
    ],
  },
  {
    id: 'ventas-clientes-toggle-activo',
    titulo: 'Cómo dar de baja o reactivar un cliente',
    ruta: '/clientes',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: [
      'dar de baja cliente',
      'reactivar cliente',
      'desactivar cliente',
      'activar cliente',
      'ocultar cliente',
    ],
    pasos: [
      'En la tabla de Clientes, localizá al cliente en el listado (si ya está dado de baja, cambiá el filtro Estado a "De baja" o "Todos").',
      'En la columna de acciones hacé clic en "Dar de baja" (o "Reactivar" si figura como "De baja").',
      'Al dar de baja, confirmá en el diálogo haciendo clic en "Sí, dar de baja".',
    ],
    detalles: [
      {
        tema: 'Efecto de la baja',
        texto: 'Un cliente dado de baja deja de aparecer en ventas y reservas nuevas, pero conserva su historial de compras y pagos y podés reactivarlo desde el filtro "De baja".',
      },
    ],
  },
  {
    id: 'ventas-cuotas-listado',
    titulo: 'Cómo consultar el panel de control de cuotas',
    ruta: '/cuotas',
    permisos: ['ventas.ver'],
    alias: ['deudores', 'cuotas fiadas', 'cuotas pendientes', 'quien debe'],
    pasos: [
      'Ingresá a Cuotas desde el menú de navegación.',
      'Revisá en la franja superior los indicadores de monto vencido, lo que vence hoy, lo que vence en el mes y el total a cobrar.',
      'Filtrá los deudores por estado de cuotas (con deuda, vencidas, al día o todas) o buscá por nombre.',
      'Hacé clic en el nombre del cliente para acceder a su ficha y revisar su cronograma de pagos.',
      'Usá el botón "WhatsApp" de la fila para enviarle al cliente un recordatorio ya redactado con su deuda.',
    ],
  },
  {
    id: 'ventas-cuotas-cobrar',
    titulo: 'Cómo registrar el cobro de una cuota',
    ruta: '/clientes',
    permisos: ['ventas.ver', 'ventas.editar'],
    alias: ['pagar cuota', 'abonar cuota', 'cliente paga cuota', 'cobrar cuota'],
    pasos: [
      'Accedé a Clientes (o a Cuotas) y hacé clic en el nombre del cliente para abrir su ficha.',
      'Desplazate hasta la sección Cuotas y localizá la cuota pendiente o parcial. La columna Venta muestra a qué venta pertenece; hacé clic en el número para abrirla.',
      'Hacé clic en el botón "Cobrar" de esa cuota.',
      'Ingresá el monto cobrado (puede ser total o parcial), el medio de pago y la cuenta de destino.',
      'Hacé clic en "Confirmar cobro" para registrar el ingreso en caja.',
    ],
    detalles: [
      {
        tema: 'Cobros parciales',
        texto: 'Si el cliente entrega un importe menor al total adeudado, el sistema descuenta el pago y mantiene la cuota en estado parcial.',
      },
      {
        tema: 'Cuotas anuladas',
        texto: 'La ficha del cliente no muestra cuotas anuladas (tampoco en "Todas"). Si necesitás consultarlas, podés verlas en el detalle de la venta.',
      },
    ],
  },
  {
    id: 'ventas-cuotas-marcar-incobrable',
    titulo: 'Cómo marcar una cuota como incobrable',
    ruta: '/clientes',
    permisos: ['ventas.ver', 'ventas.eliminar'],
    alias: ['deuda perdida', 'moroso', 'cliente que no paga', 'cuota impaga', 'deudor incobrable'],
    pasos: [
      'Ingresá a Clientes (o Cuotas) y hacé clic sobre el cliente para entrar a su ficha.',
      'En la sección Cuotas, ubicá la cuota adeudada y hacé clic en el botón "Incobrable".',
      'Revisá en el diálogo las cuotas posteriores del mismo plan de compra que se verán afectadas.',
      'Escribí obligatoriamente el motivo por el cual se da por perdida la deuda.',
      'Hacé clic en "Confirmar" para asentar la pérdida y dar de baja el saldo.',
    ],
    detalles: [
      {
        tema: 'Arrastre a cuotas posteriores',
        texto: 'Al declarar incobrable una cuota, el sistema da por perdidas de manera automática esa cuota y todas las siguientes de la misma compra financiada.',
      },
      {
        tema: 'Asiento contable de pérdida',
        texto: 'La operación genera automáticamente un asiento de gasto contable por el importe total impago.',
      },
    ],
  },
]
