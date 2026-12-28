import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_INVENTARIO: readonly EntradaGuia[] = [
  {
    id: 'inventario-listado',
    titulo: 'Cómo consultar el inventario de productos',
    ruta: '/inventario',
    permisos: ['inventario.ver'],
    alias: ['prendas cargadas','catalogo de ropa','ropa en stock','articulos'],
    pasos: [
      'Ingresá a Inventario desde el menú principal.',
      'Revisá los indicadores de stock disponible, productos activos, productos bajo mínimo y cantidad de proveedores.',
      'Revisá los paneles de Reposición urgente y Rotación vencida en caso de requerir reponer mercadería o devolver unidades.',
      'Utilizá el buscador para filtrar por nombre o código SKU, o seleccioná una categoría y el estado (Activos, De baja o Todos) en los filtros.',
      'En el filtro de stock, elegí "Sin stock" para ver lo que se agotó, o "En stock hace 30, 90, 150 días o 1 año" para encontrar mercadería que no rota. En la misma lista, "Sin precio de venta" muestra los productos que todavía no tienen precio.',
      'Hacé clic en cualquier producto de la tabla para abrir su ficha y ver el detalle.',
    ],
    detalles: [
      {
        tema: 'Cómo se cuenta la antigüedad',
        texto: 'Se cuentan los días desde que ingresó cada unidad que sigue disponible. Si repusiste un producto, aparece igual mientras le queden unidades viejas, y la tabla indica cuántas son. Primero se listan los que hace más tiempo no se venden.',
      },
      {
        tema: 'Productos sin stock',
        texto: 'El filtro "Sin stock" muestra los productos sin unidades disponibles, aunque no tengan un stock mínimo configurado. Las unidades reservadas o en poder de revendedores no cuentan como disponibles.',
      },
    ],
  },
  {
    id: 'inventario-producto-crear',
    titulo: 'Cómo registrar un nuevo producto',
    ruta: '/inventario/productos/nuevo',
    permisos: ['inventario.ver', 'inventario.crear'],
    alias: ['alta de prenda', 'prenda', 'remera', 'vestido', 'ropa', 'articulo', 'producto'],
    pasos: [
      'En Inventario, hacé clic en "Nuevo producto" (o ingresá desde el acceso directo).',
      'Ingresá el Nombre del producto y seleccioná su Categoría.',
      'Definí opcionalmente el Stock mínimo y el Costo inicial con su moneda (ARS o USD).',
      'Si cargás stock inicial y hay proveedores disponibles, elegí un Proveedor o marcá "Sin proveedor" (alta directa).',
      'Indicá el stock inicial cargando unidades por talle (elegí cantidad y talle y tocá "Agregar" en cada uno) o el stock total si la categoría no maneja talles.',
      'Hacé clic en "Crear producto" para registrar el artículo y generar sus ítems físicos.',
    ],
    detalles: [
      {
        tema: 'Tipo de ingreso según el proveedor',
        texto: 'Si elegís un proveedor consignatario y la tienda tiene consignación habilitada, el stock inicial entra en consignación (se paga al vender); en cualquier otro caso entra como compra.',
      },
      {
        tema: 'Máximo de unidades por carga',
        texto: 'El stock inicial admite hasta 500 unidades. Cuando quedan 50 o menos aparece un aviso. Si tenés más, creá el producto y sumá el resto con un nuevo ingreso.',
      },
      {
        tema: 'Generación automática de SKU',
        texto: 'El código SKU se autogenera en el sistema al guardar; no es necesario cargarlo manualmente.',
      },
      {
        tema: 'Control de nombres duplicados',
        texto: 'El sistema no permite crear un producto con el mismo nombre que otro ya existente en el catálogo.',
      },
      {
        tema: 'Costo en dólares y conversión oficial',
        texto: 'Si seleccionás moneda USD para el costo inicial, el sistema muestra la cotización oficial del BCRA y un estimado en pesos. Al guardar, el costo se convierte a pesos al tipo de cambio vigente y se preserva el importe original en dólares.',
      },
      {
        tema: 'Peso en gramos y cálculo por peso',
        texto: 'Si la categoría tiene marcado "Lleva peso", podés cargar opcionalmente el peso en gramos del producto y usar el toggle "Calcular por peso" (peso × costo por gramo) para completar el costo inicial en la moneda elegida.',
      },
      {
        tema: 'Condición de pago y moneda del proveedor',
        texto: 'Si la tienda tiene Cuenta corriente habilitada y elegís un proveedor para una compra con stock inicial, el sistema propone su moneda habitual y aplica su condición de pago (contado o cuenta corriente). Con permiso de editar cuenta corriente podés cambiar la condición y el plazo antes de guardar.',
      },
    ],
  },
  {
    id: 'inventario-producto-ficha',
    titulo: 'Cómo consultar la ficha de un producto',
    ruta: '/inventario',
    permisos: ['inventario.ver'],
    alias: ['detalle de producto', 'ver producto', 'datos del articulo'],
    pasos: [
      'Ingresá a Inventario desde el menú de navegación.',
      'Buscá el producto en la tabla y hacé clic en su fila.',
      'Consultá en la cabecera los indicadores de stock disponible, stock total, stock mínimo y precio de venta.',
      'Revisá la tabla de stock por talle para verificar cantidades disponibles, reservadas y vendidas.',
      'Si trabajás con revendedores y alguno tiene unidades del producto, mirá en "En poder de revendedores" quién las tiene y cuántas.',
      'Si necesitás analizar un período histórico puntual, ajustá los filtros de fecha Desde y Hasta.',
      'Consultá el listado de códigos individuales para reimprimir etiquetas o rastrear unidades.',
    ],
  },
  {
    id: 'inventario-producto-editar',
    titulo: 'Cómo editar un producto',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['modificar producto', 'cambiar nombre de producto', 'corregir articulo', 'editar prenda'],
    pasos: [
      'En el listado de Inventario, hacé clic en "Editar" en la fila del producto (o abrí su ficha y usá "Editar" arriba a la derecha).',
      'Modificá el Nombre, la Categoría, el Stock mínimo, el Peso en gramos (si la categoría lleva peso) o la Descripción en el formulario.',
      'Hacé clic en "Guardar cambios" para actualizar el producto.',
    ],
    detalles: [
      {
        tema: 'Costo',
        texto: 'Si tu rol puede corregir costos, el formulario muestra también el costo vigente. Al cambiarlo aparecen un motivo opcional y las unidades afectadas, y se guarda junto con los demás datos.',
      },
    ],
  },
  {
    id: 'inventario-producto-baja',
    titulo: 'Cómo dar de baja o reactivar un producto',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['desactivar producto', 'reactivar producto', 'producto inactivo', 'dejar de vender producto', 'producto activo'],
    pasos: [
      'En el listado de Inventario, hacé clic sobre el producto para abrir su ficha (si estaba dado de baja, primero cambiá el filtro de estado a "De baja" o "Todos" para encontrarlo).',
      'En la parte superior derecha, hacé clic en "Dar de baja" (o "Reactivar" si estaba dado de baja).',
      'Leé la advertencia y hacé clic en "Sí, dar de baja" para confirmar.',
    ],
    detalles: [
      {
        tema: 'Efecto de la baja',
        texto: 'Un producto dado de baja no se puede vender, reservar ni ingresar con stock nuevo, y deja de aparecer en reglas de precio y alertas de reposición. Si tiene unidades disponibles, al darlo de baja elegís si fue por error de carga (salen del stock sin afectar la ganancia) o por pérdida (salen del stock y su costo resta en bajas de inventario). Si tiene unidades reservadas, en consignación o devueltas por un cliente, primero tenés que resolverlas. Si después vuelve una unidad por anulación o devolución de una venta previa, podés reactivar el producto y volver a darlo de baja para sacarla del stock.',
      },
    ],
  },
  {
    id: 'inventario-producto-asignar-talles',
    titulo: 'Cómo asignar talles a stock ingresado sin talle',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['talles', 'cargar talles', 'stock sin talle'],
    pasos: [
      'Desde Inventario, hacé clic en el producto para acceder a su ficha.',
      'Si hay unidades disponibles sin talle, localizá el bloque "Productos sin talle" y hacé clic en "Asignar talles".',
      'Distribuí la cantidad de unidades disponibles entre los talles de la categoría, tocando "Agregar" en cada talle.',
      'Hacé clic en "Asignar talles" para confirmar la actualización.',
    ],
    detalles: [
      {
        tema: 'Unidades modificables',
        texto: 'La asignación retroactiva se aplica empezando por los artículos que ingresaron primero, únicamente sobre los artículos que siguen en estado disponible; los ítems vendidos o reservados no se modifican.',
      },
    ],
  },
  {
    id: 'inventario-producto-restock',
    titulo: 'Cómo reponer stock de un producto existente',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.crear'],
    alias: ['reponer', 'reponer mercaderia', 'sumar unidades', 'volver a cargar stock', 'producto agotado'],
    pasos: [
      'En Inventario, localizá el producto y hacé clic en su fila para abrir la ficha.',
      'En la cabecera de la ficha, hacé clic en el botón "Restock".',
      'El sistema abrirá la pantalla de nuevo ingreso con el producto, su proveedor habitual y su costo anterior ya cargados.',
      'Ingresá la cantidad de unidades recibidas y desglosá las cantidades por talle en "Cargar talles".',
      'Hacé clic en "Guardar" y confirmá la operación para generar los ítems con sus códigos.',
    ],
    detalles: [
      {
        tema: 'Proveedor habitual fijado',
        texto: 'En el modo restock el proveedor queda bloqueado porque cada producto en el sistema está vinculado a un único proveedor.',
      },
      {
        tema: 'Actualización de costo y precio',
        texto: 'Al confirmar el ingreso, el costo del producto y de todas las unidades propias en stock se actualiza al nuevo valor de compra. Si dejás tildada la casilla de actualización, el precio de venta también se actualiza en el mismo paso; si no, queda pendiente para revisarlo en Control de precios.',
      },
    ],
  },
  {
    id: 'inventario-costo-precio-restock',
    titulo: 'Qué pasa con el costo y el precio al reestockear',
    ruta: '/inventario',
    permisos: ['inventario.ver'],
    alias: ['costo promedio', 'precio al reponer'],
    pasos: [
      'Al confirmar un nuevo ingreso de mercadería, el costo vigente del producto pasa a ser el costo de esa última compra.',
      'Todas las unidades propias en stock (disponibles, reservadas o en revendedor) se sincronizan automáticamente al nuevo costo de reposición.',
      'Las unidades ya vendidas, dadas de baja o devueltas conservan su costo histórico para preservar la ganancia real registrada.',
      'Si el nuevo costo o el proveedor cambian el precio calculado según tus reglas de margen, al confirmar podés dejar tildada la casilla "Actualizar precio de venta" para aplicarlo en el mismo paso.',
      'Si destildás la casilla, o si tu rol no tiene permisos de precios, el precio queda pendiente de actualización para revisarlo después en Precios > Control de precios.',
    ],
    detalles: [
      {
        tema: 'Ingresos en consignación',
        texto: 'En mercadería en consignación, el costo vigente del producto se actualiza para fijar el precio de venta, pero las unidades en stock no modifican su costo de ingreso porque representan la deuda acordada con el proveedor.',
      },
      {
        tema: 'Confirmación del precio',
        texto: 'El sistema muestra antes de confirmar qué precios van a cambiar; nunca actualiza un precio sin tu confirmación o sin una regla vigente.',
      },
    ],
  },
  {
    id: 'inventario-categorias-listado',
    titulo: 'Cómo consultar las categorías de inventario',
    ruta: '/inventario/categorias',
    permisos: ['inventario.ver'],
    alias: ['rubros de productos', 'tipos de producto'],
    pasos: [
      'Ingresá a Inventario desde el menú principal.',
      'En los accesos de arriba a la derecha, hacé clic en "Categorías".',
      'Revisá la tabla de categorías existentes con su lista de talles asociados y su estado (Activa o Inactiva).',
    ],
  },
  {
    id: 'inventario-categorias-crear',
    titulo: 'Cómo registrar una nueva categoría',
    ruta: '/inventario/categorias',
    permisos: ['inventario.ver', 'inventario.crear'],
    alias: ['nuevo rubro de productos', 'agregar categoria'],
    pasos: [
      'En la pantalla de Categorías, hacé clic en "Nueva categoría".',
      'Completá el Nombre de la categoría (con al menos 2 caracteres).',
      'Ingresá una Descripción opcional.',
      'Agregá los talles correspondientes escribiendo cada uno y presionando la opción para sumarlo.',
      'Si los productos de la categoría se costean por peso, marcá la casilla "Lleva peso".',
      'Hacé clic en "Crear categoría" para guardar el registro.',
    ],
    detalles: [
      {
        tema: 'Talles para productos',
        texto: 'Los talles definidos en la categoría estarán disponibles para desglosar el stock al crear productos o ingresar mercadería.',
      },
    ],
  },
  {
    id: 'inventario-categorias-editar',
    titulo: 'Cómo editar una categoría',
    ruta: '/inventario/categorias',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['renombrar categoria', 'modificar categoria'],
    pasos: [
      'Desde la pantalla de Categorías, localizá la categoría en la lista y hacé clic en "Editar".',
      'Modificá el Nombre, la Descripción, el check "Lleva peso" o agregá y quitá talles según corresponda.',
      'Hacé clic en "Guardar cambios" para actualizar la información.',
    ],
  },
  {
    id: 'inventario-categorias-toggle-activa',
    titulo: 'Cómo activar o desactivar una categoría',
    ruta: '/inventario/categorias',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['dar de baja categoria', 'reactivar categoria'],
    pasos: [
      'Ingresá a la sección de Categorías.',
      'En la fila de la categoría correspondiente, hacé clic en "Desactivar" (o "Activar" si se encuentra inactiva).',
      'El estado se actualizará de inmediato reflejándose en la columna Estado.',
    ],
    detalles: [
      {
        tema: 'Efecto de desactivar',
        texto: 'Una categoría inactiva no se ofrece al crear nuevos productos o ingresos, pero preserva los productos asociados existentes.',
      },
    ],
  },
  {
    id: 'inventario-ficha-escanear',
    titulo: 'Cómo escanear o buscar la ficha de un ítem',
    ruta: '/inventario',
    permisos: ['inventario.ver'],
    alias: ['escanear codigo', 'lector de codigo de barras', 'buscar por codigo', 'pistola lectora'],
    pasos: [
      'Desde Inventario, ubicá el buscador "Buscar producto".',
      'Para escanear con la cámara, tocá el botón de cámara al lado del buscador y apuntá al código de la etiqueta.',
      'Si usás pistola lectora o no tenés cámara, escribí el código QR o EAN en el buscador y presioná Enter para abrir su ficha; un nombre o SKU filtra la lista.',
      'El sistema abrirá la ficha del ítem mostrando su producto, talle, estado actual, proveedor e historial.',
    ],
    detalles: [
      {
        tema: 'Permiso de costos',
        texto: 'El bloque de costo de ingreso aparece si tu rol tiene permiso para ver costos.',
      },
    ],
  },
  {
    id: 'inventario-ficha-transicionar-item',
    titulo: 'Cómo cambiar el estado de un ítem desde su ficha',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['fallada','ropa rota','sacar de venta','dar de baja prenda'],
    pasos: [
      'Accedé a la ficha del ítem escaneando su código o buscándolo por código.',
      'En la sección "Acciones", hacé clic en el botón según el estado ("Devolver al proveedor", "Dar de baja", "Liberar reserva" o "Reponer a disponible").',
      'Si la acción requiere confirmación, leé la advertencia y hacé clic en "Sí, continuar".',
      'El sistema actualizará el estado del ítem y registrará el movimiento correspondiente en el Historial.',
    ],
    detalles: [
      {
        tema: 'Baja permanente',
        texto: 'La baja de un ítem es definitiva e irreversible; se utiliza ante roturas, pérdidas o robo de mercadería.',
      },
      {
        tema: 'Devolución al proveedor',
        texto: 'Solo se pueden devolver al proveedor ítems que se encuentren en estado disponible.',
      },
    ],
  },
  {
    id: 'inventario-ficha-ajuste-inventario',
    titulo: 'Cómo registrar un ajuste de inventario en un ítem',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.editar'],
    alias: ['corregir stock', 'ajustar stock', 'faltante', 'sobrante'],
    pasos: [
      'Ingresá a la ficha del ítem escaneando su código.',
      'En la tarjeta "Ajuste de inventario", hacé clic en el botón "Ajuste de inventario".',
      'Revisá la Cantidad en sistema e ingresá la Cantidad contada según el relevamiento físico.',
      'Si el ítem físico no se encuentra, marcá la opción "Dar de baja el ítem".',
      'Escribí obligatoriamente el motivo del desvío en el campo Observaciones.',
      'Hacé clic en "Registrar ajuste" para guardar el movimiento auditable.',
    ],
    detalles: [
      {
        tema: 'Diferencia obligatoria',
        texto: 'No se puede guardar un ajuste si la cantidad contada coincide con la del sistema, a menos que se marque la opción de dar de baja el ítem.',
      },
    ],
  },
  {
    id: 'inventario-etiquetas-imprimir',
    titulo: 'Cómo imprimir etiquetas de productos',
    ruta: '/inventario/imprimir-etiquetas',
    permisos: ['inventario.ver'],
    alias: ['stickers','etiquetas de precio','codigos adhesivos','imprimir stickers'],
    pasos: [
      'Accedé a la pantalla de impresión desde un ingreso confirmado ("Imprimir etiquetas" para todo el ingreso, o "Imprimir (n)" / "Todos los talles (n)" en la tabla de líneas para imprimir por producto y talle) o desde la ficha de un producto o ítem.',
      'Verificá en la cabecera qué se está por imprimir (producto, talle y cantidad de etiquetas).',
      'Si la cantidad de etiquetas supera el límite por tanda, navegá entre tandas con "← Anterior" o "Siguiente →".',
      'Elegí la plantilla de etiqueta adecuada en el selector de plantillas.',
      'Hacé clic en "Imprimir" para enviar la tanda a la impresora.',
    ],
    detalles: [
      {
        tema: 'Criterio de pegado',
        texto: 'Cada etiqueta puede pegarse en cualquier artículo del mismo producto y variante; no importa en cuál.',
      },
      {
        tema: 'Artículos imprimibles',
        texto: 'Solo se generan etiquetas para unidades en estado disponible o reservado.',
      },
      {
        tema: 'Perfil de impresora',
        texto: 'La impresión se adapta automáticamente al perfil configurado (hoja A4 en grilla o rollo continuo con una etiqueta por página).',
      },
      {
        tema: 'Selector de plantilla',
        texto: 'Permite seleccionar el tamaño y los campos visibles (nombre, talle, SKU o código legible) según las plantillas configuradas.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-listado',
    titulo: 'Cómo consultar el listado de ingresos de mercadería',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos'],
    alias: ['compras a proveedores', 'remitos cargados', 'historial de ingresos'],
    pasos: [
      'Ingresá a Ingresos desde el menú principal de navegación (o hacé clic en "Nuevo ingreso" en Inventario).',
      'Arriba ves cuántos ingresos hay, cuántos están confirmados y cuántos siguen en borrador, según los filtros elegidos.',
      'Revisá la lista con fecha, proveedor, tipo de ingreso, remito, líneas, unidades, costo total y estado.',
      'Usá los filtros de arriba para acotar por fecha, proveedor, tipo o estado, o buscá por número de remito.',
      'Hacé clic en "Abrir" para consultar o continuar la carga de un ingreso.',
    ],
    detalles: [
      {
        tema: 'Permiso de costos',
        texto: 'La columna de costo total aparece si tu rol tiene permiso para ver costos.',
      },
      {
        tema: 'Costo pendiente',
        texto: 'Si un ingreso confirmado tiene renglones sin costo asignado, se indica como "Costo pendiente" en la columna de costo total. Una prenda con costo pendiente no se puede vender hasta que se complete su valor.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-crear',
    titulo: 'Cómo registrar un ingreso de mercadería',
    ruta: '/inventario/ingresos/nuevo',
    permisos: ['inventario.ver', 'inventario.crear'],
    alias: ['cargar mercaderia', 'entrada de mercaderia', 'compra a proveedor', 'recibir mercaderia', 'cargar remito'],
    pasos: [
      'Desde Inventario hacé clic en "Nuevo ingreso" (o en "Restock" sobre un producto).',
      'Seleccioná el Proveedor en el desplegable (opcional para compras; obligatorio para consignación).',
      'Ingresá opcionalmente el Número de remito y las Observaciones.',
      'Si tenés el remito en PDF, hacé clic en "Importar PDF", o hacé clic en "+ Agregar producto" para cargar líneas a mano.',
      'En cada línea definí si el producto es "Nuevo" o "Reestock" (buscando por nombre/SKU o escaneando el código con la cámara), su cantidad, costo y talles (tocando "Agregar" en cada talle).',
      'Hacé clic en "Guardar" y luego en "Confirmar" en el diálogo para generar los ítems físicos con código único.',
    ],
    detalles: [
      {
        tema: 'Destino después de guardar',
        texto: 'Si tu rol tiene permiso para ver ingresos, al confirmar se abre el detalle del ingreso; si no, volvés a la pantalla anterior o a Inventario con la confirmación.',
      },
      {
        tema: 'Proveedor en consignación',
        texto: 'Las compras pueden cargarse sin proveedor, pero una consignación siempre requiere elegir un proveedor.',
      },
      {
        tema: 'Número de remito y carga por partes',
        texto: 'Si ya existe un ingreso confirmado con ese número de remito para el mismo proveedor, el sistema te ofrece agregar los productos como una nueva parte de la misma factura (parte 2, parte 3, etc.). Si existe un borrador con ese número, podés abrirlo si tenés permiso para ver ingresos. Los ingresos sin número de remito no admiten agregar partes.',
      },
      {
        tema: 'Máximo de unidades por carga',
        texto: 'Cada ingreso admite hasta 500 unidades en total, sumando todas las líneas. Cuando quedan 50 o menos aparece un aviso, y si te pasás no se puede guardar. Si el remito trae más, dividilo en varias cargas con el mismo número de remito.',
      },
      {
        tema: 'Moneda del comprobante y conversión',
        texto: 'Podés elegir si el comprobante está expresado en ARS o USD. Si elegís un proveedor con moneda habitual definida, se propone automáticamente salvo que ya hayas elegido otra. Al agregar una parte a una factura existente, la moneda y la condición quedan fijas.',
      },
      {
        tema: 'Condición de pago en compras',
        texto: 'Si la tienda tiene Cuenta corriente habilitada y el ingreso es una compra con proveedor, ves la condición de pago aplicada (contado o cuenta corriente con su vencimiento). Con permiso para editar cuenta corriente podés cambiarla antes de confirmar. Si ponés un plazo en días, al pasar esa fecha la deuda se marca como vencida en Cuenta corriente; sin plazo, nunca vence.',
      },
      {
        tema: 'Cálculo de costo por peso en líneas',
        texto: 'En productos cuya categoría tiene marcado "Lleva peso", cada línea muestra el toggle "Calcular por peso" para calcular el costo multiplicando gramos por costo por gramo. Con "Unitario" va el peso de una sola unidad, precargado si el producto ya lo tiene. Con "Total" va el peso de todas juntas y el costo se reparte en partes iguales según la cantidad. Si las unidades pesan distinto y querés el costo real de cada una, cargalas en líneas separadas.',
      },
      {
        tema: 'Costo unitario o total',
        texto: 'En cada línea podés elegir si cargás el costo "Unitario" (lo que vale cada unidad) o "Total" (lo que pagaste por todas). Con "Total", el sistema lo divide por la cantidad y guarda el costo unitario, redondeado a centavos.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-consignacion',
    alias: ['ropa a porcentaje', 'comision de terceros', 'consignacion de ropa', 'ingreso a porcentaje', 'producto a porcentaje', 'articulo a porcentaje'],
    titulo: 'Cómo registrar un ingreso de mercadería en consignación',
    ruta: '/inventario/ingresos/nuevo',
    permisos: ['inventario.ver', 'inventario.crear', 'consignaciones.ver'],
    pasos: [
      'Desde Inventario hacé clic en "Nuevo ingreso".',
      'Seleccioná el proveedor consignatario en el desplegable Proveedor (es obligatorio para consignación).',
      'En Tipo de ingreso elegí "Consignación (paga al vender)".',
      'Completá el número de remito opcional y cargá los productos a ingresar con sus cantidades, talles y costos pactados.',
      'Hacé clic en "Guardar".',
      'En el diálogo de confirmación, hacé clic en "Confirmar" para asentar el ingreso y generar los códigos.',
    ],
    detalles: [
      {
        tema: 'Proveedor obligatorio',
        texto: 'La consignación necesita un proveedor asociado. Si tu rol no puede ver proveedores, pedile a un administrador que cargue la consignación.',
      },
      {
        tema: 'Pago al vender',
        texto: 'La mercadería ingresada por consignación no genera deuda inmediata al local; la deuda se acumula recién cuando los artículos se venden y se liquidan en una rendición.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-importar-pdf',
    titulo: 'Cómo importar un remito PDF en un ingreso',
    ruta: '/inventario/ingresos/nuevo',
    permisos: ['inventario.ver', 'inventario.crear'],
    alias: ['subir remito', 'factura en pdf', 'importar factura'],
    pasos: [
      'En la pantalla de Nuevo ingreso (o en un ingreso borrador), hacé clic en "Importar PDF".',
      'Seleccioná el archivo PDF del remito provisto por el proveedor.',
      'El sistema extraerá las líneas de productos, cantidades y costos unitarios automáticamente.',
      'Revisá cada línea para confirmar si es un producto "Nuevo" con su categoría o "Reestock" a un artículo existente (podés buscarlo por nombre/SKU o escanearlo con la cámara).',
      'Si los artículos cuentan con talles, hacé clic en "Cargar talles" y tocá "Agregar" en cada talle para desglosar las unidades.',
      'Hacé clic en "Guardar" y confirmá la operación para dar de alta los ítems.',
    ],
    detalles: [
      {
        tema: 'Tope de archivo PDF',
        texto: 'El remito en formato PDF debe pesar como máximo 5 MB.',
      },
      {
        tema: 'Renglones no interpretados',
        texto: 'Si el lector no puede interpretar algún renglón del remito, mostrará una lista de advertencias para que puedas cargarlo a mano.',
      },
      {
        tema: 'Moneda del remito y conversión',
        texto: 'En la parte superior de las líneas importadas podés seleccionar si los costos leídos del remito están en ARS o USD. Si están en USD, el sistema calcula el equivalente en pesos según la cotización oficial del día.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-confirmar-borrador',
    titulo: 'Cómo confirmar un ingreso borrador',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.crear'],
    alias: ['finalizar ingreso', 'cerrar ingreso'],
    pasos: [
      'Desde Ingresos, hacé clic en "Abrir" sobre un ingreso que se encuentre en estado Borrador.',
      'Verificá que todas las líneas de productos, talles y costos estén correctamente cargadas.',
      'En la tarjeta inferior, hacé clic en "Confirmar ingreso".',
      'En el diálogo de confirmación, hacé clic en "Confirmar".',
      'El sistema generará los ítems con código único y el ingreso pasará a estado Confirmado.',
    ],
    detalles: [
      {
        tema: 'Permiso de costos',
        texto: 'Al consultar un ingreso confirmado, las columnas de costo unitario y subtotal aparecen si tu rol tiene permiso para ver costos.',
      },
      {
        tema: 'Confirmación irreversible y agregado por partes',
        texto: 'Una vez confirmado el ingreso se generan los ítems físicos en stock y no se pueden agregar nuevas líneas a ese comprobante. Si tiene número de remito, podés usar "Agregar productos" para cargar una nueva parte de la misma factura; sin número de remito no se pueden agregar partes.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-completar-costo',
    titulo: 'Cómo completar el costo pendiente de un ingreso',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.cargar_costos'],
    alias: ['falta el costo', 'costo pendiente', 'cargar costo'],
    pasos: [
      'Desde el listado de Ingresos de mercadería, hacé clic en "Abrir" sobre un ingreso confirmado que tenga costo pendiente.',
      'En la tabla de productos, localizá la línea con costo pendiente.',
      'Ingresá el costo unitario correspondiente en el campo de texto.',
      'Hacé clic en "Guardar" para asentar el costo en el ingreso y actualizar las prendas físicas asociadas.',
    ],
    detalles: [
      {
        tema: 'Prendas con costo pendiente',
        texto: 'Si un ingreso se confirmó sin costo o con costo incompleto, las prendas generadas quedan bloqueadas y no se pueden vender hasta que cargues su costo.',
      },
      {
        tema: 'Moneda al completar el costo',
        texto: 'Si el ingreso fue cargado en dólares (USD), el campo pide el costo en USD y lo convierte a pesos con la cotización vigente del servidor al guardar.',
      },
      {
        tema: 'Permiso requerido',
        texto: 'Solo los usuarios que tienen asignado el permiso de cargar costos pueden ver el formulario y completar los costos pendientes.',
      },
    ],
  },
  {
    id: 'inventario-ingresos-agregar-linea',
    titulo: 'Cómo agregar productos a un ingreso borrador',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.crear'],
    alias: ['sumar productos al ingreso', 'agregar articulo al ingreso'],
    pasos: [
      'En Ingresos, hacé clic en "Abrir" sobre el ingreso borrador.',
      'En el formulario "Agregar producto a mano", seleccioná si el artículo "Es nuevo" o "Del inventario".',
      'Ingresá o elegí el nombre del producto, la categoría (si es nuevo), el talle, la cantidad y el costo (unitario o total).',
      'Hacé clic en "Agregar línea" para sumarlo a la tabla del ingreso.',
    ],
  },
  {
    id: 'inventario-ingresos-quitar-linea',
    titulo: 'Cómo quitar una línea de un ingreso borrador',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.editar'],
    alias: ['sacar producto del ingreso', 'borrar linea', 'eliminar articulo del ingreso', 'producto mal cargado'],
    pasos: [
      'Desde la lista de Ingresos, hacé clic en "Abrir" en el ingreso borrador.',
      'En la tabla de productos del ingreso, localizá la fila que deseás eliminar.',
      'En el extremo derecho de la fila, hacé clic en "Quitar".',
      'La línea se eliminará del ingreso y se recalcularán las unidades y el costo total.',
    ],
  },
  {
    id: 'inventario-ingresos-cancelar',
    titulo: 'Cómo eliminar un ingreso de mercadería',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.eliminar'],
    alias: ['cancelar ingreso', 'anular ingreso', 'borrar ingreso', 'deshacer ingreso'],
    pasos: [
      'En el listado de Ingresos de mercadería, localizá el ingreso que querés borrar.',
      'En la columna de acciones hacé clic en "Eliminar".',
      'Revisá en el aviso qué ingreso es y cuántas unidades salen del stock.',
      'Hacé clic en "Eliminar" para confirmar.',
    ],
    detalles: [
      {
        tema: 'Condición para eliminar ingresos confirmados',
        texto: 'Solo se puede eliminar un ingreso confirmado si ninguna de sus unidades fue vendida, reservada o apartada. Las unidades salen del stock y el ingreso desaparece de la lista; no se puede deshacer.',
      },
    ],
  },
  {
    id: 'proveedores-listado',
    titulo: 'Cómo consultar el listado de proveedores',
    ruta: '/proveedores',
    permisos: ['inventario.ver_proveedores'],
    alias: ['mayoristas', 'fabricantes', 'contactos de proveedores'],
    pasos: [
      'Ingresá a Proveedores desde el menú de navegación.',
      'Revisá la lista de proveedores con nombre, tipo, teléfono, días de rotación y estado.',
      'Buscá por nombre, CUIT o teléfono, o filtrá por tipo y estado. Al entrar se muestran solo los activos; para ver los demás, elegí "De baja" o "Todos".',
      'Si el proveedor tiene teléfono cargado, podés hacer clic en el enlace para iniciar un chat de WhatsApp.',
      'Hacé clic en "Ver" en la fila correspondiente para acceder al perfil y movimientos del proveedor.',
    ],
  },
  {
    id: 'proveedores-crear',
    titulo: 'Cómo registrar un nuevo proveedor',
    ruta: '/proveedores/nuevo',
    permisos: ['inventario.ver_proveedores', 'inventario.crear'],
    alias: ['alta de proveedor', 'nuevo mayorista', 'agregar proveedor'],
    pasos: [
      'Ingresá a Proveedores y hacé clic en "Nuevo proveedor" (o accedé a la pantalla de nuevo proveedor).',
      'Ingresá el Nombre del proveedor (mínimo 2 caracteres).',
      'Seleccioná el Tipo: Mayorista, Particular o, si la tienda trabaja con consignación, Consignatario.',
      'Completá opcionalmente Teléfono, Email, CUIT y Notas. Si es Consignatario, también podés indicar los Días de rotación esperados.',
      'Si la tienda usa Cuenta corriente y tu rol puede editarla, elegí opcionalmente la Condición habitual: moneda, contado o cuenta corriente, y plazo. En un Consignatario no aparece, porque la mercadería se paga al vender.',
      'Hacé clic en "Crear proveedor" para guardar el registro.',
    ],
    detalles: [
      {
        tema: 'Condición habitual',
        texto: 'Es solo para cargar más rápido: viene elegida al ingresar mercadería de ese proveedor y en cada ingreso podés cambiarla. Después se edita desde su cuenta corriente.',
      },
    ],
  },
  {
    id: 'proveedores-editar',
    titulo: 'Cómo editar los datos de un proveedor',
    ruta: '/proveedores',
    permisos: ['inventario.ver_proveedores', 'inventario.editar'],
    alias: ['modificar proveedor', 'cambiar datos de proveedor'],
    pasos: [
      'Entrá a Proveedores desde el menú de navegación.',
      'Hacé clic en "Ver" en la fila del proveedor a consultar.',
      'Hacé clic en "Editar" en la cabecera del perfil.',
      'Modificá los datos en el formulario.',
      'Hacé clic en "Guardar cambios" para actualizar el proveedor.',
    ],
    detalles: [
      {
        tema: 'Tipo de proveedor',
        texto: 'El tipo de proveedor no se puede cambiar desde esta pantalla.',
      },
    ],
  },
  {
    id: 'proveedores-consignatario',
    titulo: 'Cómo registrar un proveedor de tipo consignatario',
    ruta: '/proveedores/nuevo',
    permisos: ['inventario.ver_proveedores', 'inventario.crear', 'consignaciones.ver'],
    alias: ['proveedor en consignacion', 'consignador'],
    pasos: [
      'Desde Proveedores, hacé clic en "Nuevo proveedor".',
      'Completá el Nombre del proveedor.',
      'En el desplegable Tipo seleccioná "Consignatario".',
      'Ingresá los datos de contacto como teléfono, correo electrónico, CUIT o notas adicionales.',
      'Hacé clic en "Crear proveedor" para guardarlo en la nómina.',
    ],
    detalles: [
      {
        tema: 'Módulo de consignaciones',
        texto: 'Los proveedores consignatarios permiten ingresar mercadería bajo modalidad de consignación y liquidar las ventas correspondientes en rendiciones periódicas.',
      },
    ],
  },
  {
    id: 'proveedores-perfil',
    titulo: 'Cómo consultar el perfil de un proveedor',
    ruta: '/proveedores',
    permisos: ['inventario.ver_proveedores'],
    alias: ['ficha de proveedor', 'compras a un proveedor'],
    pasos: [
      'En el listado de Proveedores, hacé clic en "Ver" sobre el proveedor a consultar.',
      'Revisá los datos de contacto, CUIT, días de rotación y notas en la cabecera.',
      'Si tu rol tiene permiso para ver ingresos, ajustá el filtro de período con fechas Desde y Hasta y revisá el historial de ingresos de mercadería asociados al proveedor.',
    ],
    detalles: [
      {
        tema: 'Permiso de ingresos y costos',
        texto: 'El historial de ingresos requiere permiso para ver ingresos, y la columna de costo total aparece si tu rol tiene permiso para ver costos.',
      },
      {
        tema: 'Saldo en cuenta corriente',
        texto: 'Si el módulo de cuenta corriente está activo y tu rol tiene permiso para verlo, la ficha muestra el saldo por moneda y un enlace directo a su cuenta corriente.',
      },
    ],
  },
  {
    id: 'proveedores-perfil-consignacion',
    titulo: 'Cómo consultar el estado de cuenta y consignaciones de un proveedor',
    ruta: '/proveedores',
    permisos: ['inventario.ver_proveedores', 'consignaciones.ver', 'rendiciones.ver'],
    alias: ['cuenta corriente de proveedor', 'saldo con proveedor'],
    pasos: [
      'Desde Proveedores, hacé clic en "Ver" sobre el proveedor consignatario.',
      'Según tus permisos, revisá los indicadores de deuda por consignación, valor de stock en consignación, monto pendiente de rendir, rendiciones pendientes de pago y consignaciones activas.',
      'Ajustá el filtro de período con fechas Desde y Hasta para acotar los movimientos visibles.',
      'Revisá las tablas de consignaciones recibidas (con permiso de consignaciones) y rendiciones generadas (con permiso de costos o rendiciones).',
    ],
    detalles: [
      {
        tema: 'Cálculo de deuda por consignación',
        texto: 'La deuda por consignación suma el monto de ventas pendientes de rendir más el valor a costo de todos los ítems en consignación que siguen en stock. No se suma con la cuenta corriente.',
      },
      {
        tema: 'Permisos por sección',
        texto: 'El indicador de valor de stock en consignación requiere ver costos; las consignaciones activas y su tabla requieren ver consignaciones; y la tabla de rendiciones junto a los montos a proveedor requieren ver costos o ver rendiciones.',
      },
    ],
  },
  {
    id: 'proveedores-toggle-activo',
    titulo: 'Cómo dar de baja o reactivar un proveedor',
    ruta: '/proveedores',
    permisos: ['inventario.ver_proveedores', 'inventario.editar'],
    alias: ['desactivar proveedor', 'reactivar proveedor', 'proveedor inactivo', 'dejar de comprarle al proveedor'],
    pasos: [
      'Ingresá al listado de Proveedores y hacé clic en "Ver" en la fila del proveedor.',
      'En la cabecera de la ficha, hacé clic en "Dar de baja" (o "Reactivar" si estaba inactivo).',
      'Revisá el mensaje de confirmación y hacé clic en "Sí, dar de baja" o "Sí, reactivar".',
    ],
    detalles: [
      {
        tema: 'Efecto de la baja',
        texto: 'Un proveedor dado de baja no se muestra en los selectores de nuevos ingresos ni altas de productos, pero conserva todo su historial y deudas.',
      },
    ],
  },
  {
    id: 'inventario-producto-corregir-costo',
    titulo: 'Cómo corregir el costo de un producto',
    ruta: '/inventario',
    permisos: ['inventario.ver', 'inventario.crear', 'inventario.cargar_costos', 'inventario.ver_costos'],
    alias: ['corregir costo', 'cambiar costo de producto', 'error de costo', 'editar costo'],
    pasos: [
      'Ingresá a Inventario y hacé clic en "Editar" en la fila del producto. También podés abrir su ficha y usar "Corregir costo".',
      'Ingresá el costo nuevo en la moneda original del producto (pesos o dólares) y, si querés, un motivo.',
      'Revisá el resumen de unidades afectadas y, si tenés permisos de precios y el precio cambia, elegí si querés actualizarlo en el mismo paso con la casilla "Actualizar precio de venta".',
      'Hacé clic en "Guardar cambios" (o "Guardar corrección" desde la ficha). Si dejaste la casilla destildada o no tenés permiso de precios, el precio queda pendiente.',
    ],
    detalles: [
      {
        tema: 'Unidades en consignación',
        texto: 'Corregir desde "Editar" o desde la ficha actualiza las unidades de compra sin vender; las unidades en consignación se corrigen desde su ingreso.',
      },
    ],
  },
  {
    id: 'inventario-ingreso-corregir-costo',
    titulo: 'Cómo corregir el costo de un producto en un ingreso confirmado',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'inventario.crear', 'inventario.cargar_costos', 'inventario.ver_costos'],
    alias: ['corregir costo ingreso', 'corregir remito', 'costo mal cargado en ingreso', 'consignacion costo'],
    pasos: [
      'Ingresá a Inventario → Ingresos y abrí el ingreso confirmado.',
      'En la fila del producto que querés corregir, hacé clic en "Corregir costo".',
      'Cargá el costo nuevo en la moneda original del ingreso y un motivo opcional.',
      'Confirmá con "Guardar corrección": se corrigen todos los talles del producto en ese ingreso.',
    ],
    detalles: [
      {
        tema: 'Historial y ventas cerradas',
        texto: 'El registro anterior queda visible tachado junto al nuevo valor. Las unidades ya vendidas conservan el costo con el que se vendieron.',
      },
    ],
  },
  {
    id: 'inventario-ingreso-cambiar-condicion',
    titulo: 'Cómo cambiar la condición de pago de un ingreso confirmado',
    ruta: '/inventario/ingresos',
    permisos: ['inventario.ver', 'inventario.ver_ingresos', 'cuenta_corriente.editar'],
    alias: ['pasar compra a cuenta corriente', 'cambiar condicion de pago ingreso'],
    pasos: [
      'Abrí el detalle de una compra confirmada con proveedor.',
      'Hacé clic en "Cambiar condición" y elegí Contado o Cuenta corriente con su plazo opcional.',
      'Confirmá el cambio: se aplica a todas las partes de la factura y actualiza los movimientos de dinero del mes de la compra.',
    ],
  },
]
