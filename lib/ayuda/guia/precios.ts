import type { EntradaGuia } from '../dominio/tipos'

export const GUIA_PRECIOS: readonly EntradaGuia[] = [
  {
    id: 'precios-resumen',
    titulo: 'Cómo consultar el panel de precios y ganancia proyectada',
    ruta: '/precios',
    permisos: ['precios.ver'],
    alias: ['ganancia', 'margen', 'panel de precios', 'productos sin precio'],
    pasos: [
      'Ingresá a Precios desde el menú principal de navegación.',
      'Revisá en la cabecera los indicadores de reglas activas, precios pendientes, productos sin precio y con margen aplicado.',
      'En la sección Ganancia proyectada por producto, buscá por nombre, SKU o QR, o escaneá el código con la cámara.',
      'Filtrá por categoría, o elegí "Precios pendientes" o "Sin precio de venta" para ver lo que hay que revisar.',
      'Verificá el costo vigente, precio de venta, ganancia en pesos y margen porcentual de cada artículo.',
      'En la columna "Regla" tocá el número para ir a la regla con la que se calculó ese precio. "Volver" te trae de nuevo a la misma vista.',
    ],
    detalles: [
      {
        tema: 'Permiso de márgenes',
        texto: 'La sección de ganancia proyectada por producto aparece si tu rol tiene permiso para ver márgenes.',
      },
      {
        tema: 'Regla de un precio pendiente',
        texto: 'La columna "Regla" muestra la que se aplicó al precio actual. Si el precio está pendiente, en Control de precios ves la regla que corresponde hoy. Si dice "dada de baja", esa regla ya no está en la lista.',
      },
    ],
  },
  {
    id: 'precios-control-listado',
    titulo: 'Cómo consultar el control de precios',
    ruta: '/precios/control',
    permisos: ['precios.ver'],
    alias: ['precios pendientes', 'precios desactualizados', 'revisar precios'],
    pasos: [
      'Ingresá a Precios y hacé clic en "Control de precios" en la barra de cabecera.',
      'Filtrá por estado (Pendientes, Sin precio, Regla que venció, Regla que empezó, Cambio sin aplicar, Regla no aplicada, Avisos, Precio menor al costo, Sin regla o Todos), por categoría o por regla vigente.',
      'Utilizá el buscador para encontrar por nombre, SKU, categoría o código QR (también con la cámara).',
      'Compará el costo vigente con el precio actual, el precio proyectado, la variación porcentual y el motivo de cada producto (50 por página).',
    ],
    detalles: [
      {
        tema: 'Permiso de costos y márgenes',
        texto: 'La columna de costo aparece si tu rol tiene permiso para ver costos, y las columnas de margen y regla aparecen si contás con permiso para ver márgenes.',
      },
    ],
  },
  {
    id: 'precios-control-recalcular-individual',
    titulo: 'Cómo recalcular el precio de un producto',
    ruta: '/precios/control',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['actualizar precio de un producto', 'cambiar precio'],
    pasos: [
      'Desde Control de precios, localizá el producto que tenga el precio desactualizado.',
      'En el extremo derecho de la fila, hacé clic en el botón "Recalcular".',
      'El sistema aplicará las reglas de margen vigentes sobre el costo y actualizará el precio de venta.',
    ],
    detalles: [
      {
        tema: 'Costo vigente requerido',
        texto: 'El recálculo exige que el producto tenga un costo vigente registrado en el sistema.',
      },
    ],
  },
  {
    id: 'precios-control-recalcular-lote',
    titulo: 'Cómo recalcular precios de forma masiva',
    ruta: '/precios/control',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['aumentar precios', 'actualizar todos los precios', 'subir precios', 'remarcar'],
    pasos: [
      'Para aplicar una selección puntual, tildá la casilla de cada producto de la página actual o hacé clic en "Seleccionar visibles" y luego en "Recalcular".',
      'Para aplicar todos los pendientes que coinciden con el filtro actual sin tope de cantidad, hacé clic en "Aplicar a todos".',
      'Antes de confirmar, revisá en el resumen cuántos precios suben, cuántos bajan, cuántos reciben su primer precio y cuántos quedan igual por no tener regla o costo.',
    ],
    detalles: [
      {
        tema: 'Verificación de cambios',
        texto: 'Si otro usuario modifica costos o reglas mientras mirás el resumen, el sistema te avisa y vuelve a mostrarte el resumen actualizado antes de guardar.',
      },
    ],
  },
  {
    id: 'precios-control-revaluar-usd',
    titulo: 'Cómo actualizar costos y precios en dólares al tipo de cambio vigente',
    ruta: '/precios/control',
    permisos: ['precios.ver', 'precios.editar_cotizacion'],
    alias: ['productos en dolares', 'actualizar por dolar', 'costos en dolares'],
    pasos: [
      'Ingresá a Precios y seleccioná "Control de precios".',
      'En la barra superior de acciones, hacé clic en "Actualizar por el dólar".',
      'Revisá el resumen con los costos que cambian, los precios que suben o bajan, los de precio fijo, los sin regla, los que quedarían debajo del costo y los omitidos.',
      'Si tenés permisos de precio y hay cambios, dejá tildada la casilla "Actualizar precio de venta" para aplicarlos en el mismo paso (o destildala para dejarlos pendientes).',
      'Hacé clic en "Confirmar actualización" y revisá el resultado.',
    ],
    detalles: [
      {
        tema: 'Productos alcanzados',
        texto: 'La actualización toma solo los productos activos con costo vigente en USD, calcula su nuevo costo en pesos al tipo de cambio oficial actual y, si confirmás con la casilla tildada, aplica el nuevo precio de venta en un solo paso. Los productos dados de baja se saltean y se actualizan al reactivarlos.',
      },
      {
        tema: 'Productos omitidos',
        texto: 'Los productos omitidos corresponden a costos que fueron cargados en USD antes de implementar este mecanismo y que carecen de su costo original registrado, por lo que no pueden convertirse automáticamente.',
      },
      {
        tema: 'Costo de las unidades en stock',
        texto: 'La revaluación masiva actualiza el costo de catálogo y también sincroniza el costo de ingreso de las unidades compradas que siguen disponibles, reservadas o en poder de un revendedor.',
      },
    ],
  },
  {
    id: 'precios-control-productos-regla',
    titulo: 'Cómo ver los productos de una regla y aplicar precios',
    ruta: '/precios/control',
    permisos: ['precios.ver'],
    alias: ['aplicar regla de precio'],
    pasos: [
      'Ingresá a Control de precios desde el enlace "Ver detalle" del pop-up al crear una regla de margen.',
      'Revisá los productos alcanzados por la regla, organizados en tablas por categoría con su precio proyectado y variación.',
      'Hacé clic en el botón "Aplicar a todos" para actualizar el precio de venta de todos los productos de la regla en un solo paso.',
      'Verificá el mensaje de confirmación con el total de productos recalculados.',
    ],
    detalles: [
      {
        tema: 'Permisos requeridos para aplicar',
        texto: 'Para utilizar "Aplicar a todos" necesitás contar con permisos de edición de precios, visualización de costos y visualización de márgenes.',
      },
      {
        tema: 'Filtro automático',
        texto: 'Si llegás desde "Ver detalle" y podés ver costos, el filtro comienza en "Regla no aplicada": solo los productos que todavía no tienen el precio de la regla. Cambialo a "Todos" para ver también los que ya están al día. Con "atrás" volvés al pop-up de la regla.',
      },
    ],
  },
  {
    id: 'precios-cotizacion-consultar',
    titulo: 'Cómo consultar la cotización oficial del dólar',
    ruta: '/precios/cotizacion',
    permisos: ['precios.ver'],
    alias: ['valor del dolar', 'cotizacion'],
    pasos: [
      'Ingresá a Precios y hacé clic en la tarjeta "Cotización USD".',
      'Verificá el tipo de cambio vigente, el origen (Oficial BCRA o Manual) y la fecha del valor oficial reportado.',
      'Si la cotización figura como desactualizada, revisá el aviso de advertencia.',
      'Si contás con permiso de edición, podés conmutar entre modo Automático (BCRA) o Manual.',
    ],
    detalles: [
      {
        tema: 'Dólar oficial vs. billete',
        texto: 'La cotización automática toma la cotización oficial publicada por el BCRA al cierre del último día hábil, no el dólar billete ni cotizaciones financieras. Para operar con dólar billete o fijar un tipo de cambio comercial propio, cambiá a modo manual.',
      },
      {
        tema: 'Modo manual',
        texto: 'En modo manual podés ingresar cualquier tipo de cambio mayor a cero y guardarlo para que rija en las conversiones de costos.',
      },
      {
        tema: 'Reintento de sincronización',
        texto: 'Si el servicio del BCRA no respondió o la cotización quedó desactualizada, hacé clic en "Reintentar" para forzar una nueva consulta al servidor del Banco Central.',
      },
    ],
  },
  {
    id: 'precios-cotizacion-editar',
    titulo: 'Cómo cambiar el modo o fijar una cotización manual',
    ruta: '/precios/cotizacion',
    permisos: ['precios.ver', 'precios.editar_cotizacion'],
    alias: ['dolar','dolar blue','cambiar cotizacion','tipo de cambio','precio del dolar','actualizar listas'],
    pasos: [
      'Desde Cotización USD, hacé clic en el botón "Manual" en la sección de configuración de modo.',
      'Ingresá el valor en pesos por cada dólar en el campo "Cotización manual del dólar".',
      'Hacé clic en "Guardar" para registrar la cotización y conmutar el modo.',
      'Para volver al valor del Banco Central, hacé clic en "Automático (BCRA)".',
    ],
    detalles: [
      {
        tema: 'Impacto en nuevos registros',
        texto: 'El cambio de modo y valor manual impacta de inmediato en las nuevas cargas de productos, ingresos y remitos en dólares.',
      },
      {
        tema: 'Permiso requerido',
        texto: 'Solo los usuarios con el permiso dedicado precios.editar_cotizacion pueden alternar el modo o modificar el tipo de cambio.',
      },
    ],
  },
  {
    id: 'precios-reglas-listado',
    titulo: 'Cómo consultar las reglas de precios',
    ruta: '/precios/reglas',
    permisos: ['precios.ver'],
    alias: ['margenes', 'markup', 'reglas de margen'],
    pasos: [
      'Ingresá a Precios y hacé clic en la tarjeta "Reglas de precios".',
      'Revisá las reglas agrupadas por tipo: Margen, Descuento y Recargo.',
      'Para acotar la lista usá los filtros "Tipo" (Margen, Descuento o Recargo) y "Alcance" (Global, Categoría, Proveedor o Producto). Se pueden combinar.',
      'Las reglas aparecen de la más nueva a la más vieja: entre dos reglas de margen del mismo alcance gana la más nueva.',
      'Consultá el alcance, forma de pago aplicable, valor y período de vigencia de cada regla.',
    ],
    detalles: [
      {
        tema: 'Número de regla',
        texto: 'Cada regla tiene un número que no cambia ni se reutiliza. Por eso puede haber saltos: son reglas dadas de baja.',
      },
    ],
  },
  {
    id: 'precios-reglas-crear',
    titulo: 'Cómo crear una regla de precio',
    ruta: '/precios/reglas/nueva',
    permisos: ['precios.ver', 'precios.crear'],
    alias: ['nuevo margen', 'definir margen', 'porcentaje de ganancia'],
    pasos: [
      'Ingresá a Reglas de precios y hacé clic en "Nueva regla" (o ingresá a Nueva regla de precio).',
      'Escribí un nombre descriptivo para identificar la regla.',
      'Elegí el tipo de regla entre Margen sobre costo, Descuento o Recargo.',
      'Definí el alcance (Global, Por categoría, Por proveedor o Por producto). Si elegís Por producto, buscá el producto por nombre o SKU, o escaneá su código con la cámara.',
      'Ingresá el valor según el tipo elegido: en porcentaje (en un margen se suma al costo: 100% duplica el costo y 200% lo triplica), en monto fijo en pesos sobre el costo o el precio, como precio fijo (en margen por un producto: fija el precio de lista y no cambia aunque cambie el costo) o como precio final (en descuento por un producto: calcula el monto fijo a descontar). Opcionalmente definí el rango de vigencia.',
      'Hacé clic en "Crear regla" para guardar la configuración.',
      'Si creaste una regla de margen sobre costo, se abrirá el pop-up de confirmación mostrando el impacto de productos que suben o bajan de precio por categoría.',
      'Desde el pop-up disponés de tres opciones: "Aplicar a N productos" para actualizar los precios en el momento (el pop-up se cierra solo), "Ver detalle" para examinar los artículos alcanzados en Control de precios, o "Deshacer regla" para cancelarla de inmediato (pide confirmación). Si cerrás sin aplicar, te avisa que la regla queda guardada y que los precios se aplican desde Control de precios.',
    ],
    detalles: [
      {
        tema: 'Confirmación de impacto de regla de margen',
        texto: 'El pop-up de confirmación consulta el impacto proyectado sin exponer montos y permite aplicar el recálculo masivo en el momento si contás con los permisos de edición, costos y márgenes.',
      },
      {
        tema: 'Sin permiso para ver costos',
        texto: 'Si no contás con permiso para ver costos no vas a poder aplicar los precios desde el pop-up; la regla queda guardada y otra persona con dicho permiso podrá aplicar los precios desde Control de precios.',
      },
      {
        tema: 'Regla para un solo producto',
        texto: 'Al elegir el alcance Por producto, el formulario muestra el costo vigente (si tenés permiso para ver costos), el precio actual y en cuánto queda el producto con la regla. En margen aparece la opción "Precio fijo": escribís el precio de venta y no cambia aunque cambie el costo (si el producto todavía no tiene costo, se aplica al cargarlo). En descuento aparece "Precio final": escribís a cuánto querés vender y el sistema guarda la diferencia como monto fijo.',
      },
      {
        tema: 'Qué regla gana',
        texto: 'Primero gana la más específica (producto, después categoría, proveedor y global). Ante dos reglas de margen del mismo alcance gana la última creada. Al crear una regla de margen, el formulario muestra a qué reglas reemplaza y cuáles le siguen ganando.',
      },
    ],
  },
  {
    id: 'precios-reglas-dar-de-baja',
    titulo: 'Cómo dar de baja una regla de precio',
    ruta: '/precios/reglas',
    permisos: ['precios.ver', 'precios.eliminar'],
    alias: ['eliminar regla de precio', 'borrar regla'],
    pasos: [
      'En el listado de Reglas de precios, localizá la regla a eliminar.',
      'Hacé clic en el botón "Dar de baja" en el extremo derecho de la fila.',
      'En el cuadro de confirmación, hacé clic en "Sí, dar de baja".',
    ],
    detalles: [
      {
        tema: 'Productos desactualizados',
        texto: 'Al crear o dar de baja una regla de margen, solo se marcan como desactualizados los productos activos cuyo precio proyectado cambia respecto de su precio de venta actual.',
      },
    ],
  },
  {
    id: 'precios-cuotas-agregar-plan',
    titulo: 'Cómo agregar un plan de cuotas',
    ruta: '/precios/reglas',
    permisos: ['precios.ver', 'precios.crear'],
    alias: ['cuotas sin interes', 'nuevo plan de cuotas', 'financiacion'],
    pasos: [
      'Desde Reglas de precios, hacé clic en el botón "Editar cuotas".',
      'En el campo "Agregar plan", ingresá la cantidad de cuotas deseada.',
      'Hacé clic en "Agregar" para habilitar el plan de pagos.',
    ],
    detalles: [
      {
        tema: 'Rango de cuotas permitido',
        texto: 'Solo se pueden configurar planes de cuotas enteros en el rango de 2 a 60 cuotas.',
      },
    ],
  },
  {
    id: 'precios-cuotas-alternar-plan',
    titulo: 'Cómo activar o desactivar un plan de cuotas',
    ruta: '/precios/reglas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['desactivar cuotas', 'pausar plan de cuotas'],
    pasos: [
      'En Reglas de precios, hacé clic en "Editar cuotas".',
      'En la lista de planes, ubicá la cantidad de cuotas a modificar.',
      'Hacé clic en "Quitar" para desactivarlo (o "Reactivar" si estaba inactivo).',
    ],
    detalles: [
      {
        tema: 'Baja lógica',
        texto: 'Desactivar un plan de cuotas no afecta las ventas históricas ni las reglas de recargo ya asociadas.',
      },
    ],
  },
  {
    id: 'precios-cuentas-listado',
    titulo: 'Cómo consultar las cuentas de cobro y recargos',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver'],
    alias: ['medios de pago', 'formas de pago', 'billeteras', 'cuentas bancarias'],
    pasos: [
      'Ingresá a Precios y hacé clic en la tarjeta "Cuentas de cobro".',
      'Revisá la tabla de cuentas destino con su tipo, identificador y estado.',
      'Verificá qué cuenta se encuentra marcada como Predeterminada para los cobros.',
      'Desplazate hacia abajo para consultar el panel de Recargos por cuotas y márgenes frente al arancel.',
    ],
  },
  {
    id: 'precios-cuentas-crear',
    titulo: 'Cómo crear una cuenta de cobro',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.crear'],
    alias: ['agregar medio de pago', 'nueva billetera', 'nueva cuenta bancaria'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Nueva cuenta".',
      'Ingresá el nombre de la cuenta (como Caja, Banco o billetera virtual).',
      'Seleccioná el tipo de cuenta entre efectivo, banco o billetera virtual.',
      'Completá opcionalmente el titular y el identificador como CBU o alias.',
      'Si cobra comisiones, desplegá "+ Cargar costo de cobro" para cargar aranceles y retenciones.',
      'Hacé clic en "Crear cuenta" para guardar el registro.',
    ],
    detalles: [
      {
        tema: 'Cuentas en efectivo',
        texto: 'Las cuentas de tipo efectivo no pagan aranceles ni comisiones a procesadores.',
      },
    ],
  },
  {
    id: 'precios-cuentas-alternar-activa',
    titulo: 'Cómo activar o desactivar una cuenta de cobro',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['desactivar medio de pago'],
    pasos: [
      'En el listado de Cuentas y recargos, ubicá la cuenta en la tabla.',
      'En la columna de acciones, hacé clic en "Desactivar" (o "Activar" si estaba inactiva).',
      'La cuenta se actualizará de inmediato para no aparecer en los selectores de cobro del mostrador.',
    ],
    detalles: [
      {
        tema: 'Cuenta predeterminada',
        texto: 'La cuenta predeterminada no se puede desactivar para evitar ventas sin destino de cobro.',
      },
    ],
  },
  {
    id: 'precios-cuentas-cargar-arancel',
    titulo: 'Cómo cargar un arancel de cobro para una cuenta',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.crear'],
    alias: ['comision del medio de pago', 'arancel', 'porcentaje que cobra el banco'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Costo de cobro" en la fila de la cuenta deseada.',
      'En el bloque Aranceles vigentes, hacé clic en "+ Arancel".',
      'Seleccioná el medio de pago y las cuotas correspondientes si es tarjeta de crédito.',
      'Ingresá el arancel en porcentaje, el IVA sobre arancel y los días de acreditación.',
      'Hacé clic en "Cargar arancel" para registrar la comisión del procesador.',
    ],
    detalles: [
      {
        tema: 'Arancel sin cargar',
        texto: 'Si un medio de pago no tiene arancel configurado, el sistema asume costo cero en sus liquidaciones.',
      },
    ],
  },
  {
    id: 'precios-cuentas-editar-arancel',
    titulo: 'Cómo editar un arancel de cobro',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['modificar arancel', 'cambiar comision del banco'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Costo de cobro" sobre la cuenta correspondiente.',
      'En la tabla de aranceles vigentes, localizá la fila del medio y hacé clic en "Editar".',
      'Modificá el porcentaje de arancel, el IVA o los días de acreditación.',
      'Hacé clic en "Guardar" para asentar los cambios en el tarifario.',
    ],
  },
  {
    id: 'precios-cuentas-dar-de-baja-arancel',
    titulo: 'Cómo dar de baja un arancel de cobro',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['eliminar arancel'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Costo de cobro" sobre la cuenta correspondiente.',
      'En la tabla de aranceles vigentes, ubicá el medio y hacé clic en "Dar de baja".',
      'En el cuadro de confirmación, hacé clic en "Sí, dar de baja".',
    ],
    detalles: [
      {
        tema: 'Cierre de vigencia',
        texto: 'Dar de baja un arancel cierra su fecha de vigencia sin eliminar el registro histórico del tarifario.',
      },
    ],
  },
  {
    id: 'precios-cuentas-editar-retenciones',
    titulo: 'Cómo configurar retenciones fiscales en una cuenta',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['retenciones', 'impuestos del cobro', 'percepciones'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Costo de cobro" sobre la cuenta a configurar.',
      'En la sección Retenciones fiscales, hacé clic en "Editar retenciones".',
      'Ingresá las alícuotas porcentuales de Retención IVA, Ganancias, Ingresos Brutos e Impuesto al Débito/Crédito.',
      'Hacé clic en "Guardar retenciones" para actualizar la posición fiscal de la cuenta.',
    ],
  },
  {
    id: 'precios-recargos-crear',
    titulo: 'Cómo crear un recargo por cuotas',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.crear'],
    alias: ['interes por cuotas', 'recargo en cuotas'],
    pasos: [
      'En Cuentas y recargos, desplazate al panel Recargo por cuotas y hacé clic en "Nuevo recargo".',
      'Seleccioná la cantidad de cuotas entre los planes activos.',
      'Elegí si aplica a cualquier procesador o filtrá por cuenta destino y medio de pago específico.',
      'Ingresá el valor del recargo porcentual a cobrar al cliente.',
      'Hacé clic en "Crear recargo" para aplicar el interés a las ventas financiadas.',
    ],
    detalles: [
      {
        tema: 'Financiación propia',
        texto: 'Si el recargo corresponde a crédito de la casa, no se puede asociar a una cuenta de destino ni a un procesador externo.',
      },
    ],
  },
  {
    id: 'precios-recargos-editar',
    titulo: 'Cómo editar un recargo por cuotas',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['modificar recargo', 'cambiar interes'],
    pasos: [
      'En Cuentas y recargos, hacé clic en "Costo de cobro" sobre la cuenta correspondiente.',
      'Desplazate hasta el bloque Recargo por cuotas.',
      'Ubicá la fila del plan a modificar y hacé clic en "Editar".',
      'Modificá el valor porcentual del recargo en el campo de texto.',
      'Hacé clic en "Guardar" para asentar el nuevo recargo.',
    ],
  },
  {
    id: 'precios-recargos-dar-de-baja',
    titulo: 'Cómo dar de baja un recargo por cuotas',
    ruta: '/precios/cuentas',
    permisos: ['precios.ver', 'precios.editar'],
    alias: ['eliminar recargo', 'quitar interes'],
    pasos: [
      'En el panel Recargo por cuotas de Cuentas y recargos, buscá la fila correspondiente.',
      'Hacé clic en el botón "Dar de baja".',
      'El recargo finalizará su vigencia en la fecha actual y dejará de sumarse en las ventas.',
    ],
  },
  {
    id: 'precios-descuentos-otorgados',
    titulo: 'Cómo ver cuánto se otorgó en descuentos',
    ruta: '/precios/descuentos',
    permisos: ['precios.ver', 'ventas.ver', 'ventas.ver_historial'],
    alias: [
      'descuentos aplicados',
      'cuanto descontamos',
      'precio de lista contra vendido',
      'descuentos por vendedor',
      'bonificaciones',
    ],
    pasos: [
      'En Precios y Cuentas, hacé clic en "Descuentos otorgados". El botón aparece solo si tu rol puede ver el historial de ventas.',
      'Elegí el período. Se cuenta por el día de la venta.',
      'Compará "A precio de lista" con "Vendido": la diferencia es lo que se descontó.',
      'En "Por descuento", mirá cuál se otorga más. Hacé clic en su nombre para ver solo esas prendas en el detalle.',
      'Buscá por producto o código y, si tu rol puede ver los usuarios de Administración, filtrá por vendedor: los totales se ajustan a esos filtros.',
    ],
    detalles: [
      {
        tema: 'Qué se cuenta',
        texto: 'Las prendas vendidas, con el precio de lista del día de la venta. No se cuentan las ventas anuladas ni las prendas devueltas.',
      },
      {
        tema: 'Recargo por cuotas',
        texto: 'Va aparte y no se suma en "Vendido", para que no tape lo que se descontó.',
      },
      {
        tema: 'Descuentos de palabra',
        texto: 'Solo aparecen los descuentos cargados en Precios y elegidos al vender. Si el precio se arregló por fuera del sistema, no figura acá.',
      },
    ],
  },
]
