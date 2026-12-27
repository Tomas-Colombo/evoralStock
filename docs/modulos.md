# Mapa de módulos

"Módulo" significa tres cosas distintas. Esta tabla las une. Fuente de verdad
de los permisos: `CATALOGO_PERMISOS` en `lib/types/administracion.ts` y el seed
de la tabla `modulo`. Si cambia el mapeo, se actualiza acá en el mismo commit.

| Ruta `app/(app)/` | Permiso que exige el layout (`ver`) | Dominio DAL `lib/dal/` |
| --- | --- | --- |
| `administracion` | `administracion` | `administracion` |
| `clientes` | `ventas` | `clientes` |
| `consignaciones` | `consignaciones` | `consignaciones` |
| `cuenta-corriente` | `cuenta_corriente` | `cuenta-corriente` |
| `cuotas` | `ventas` | `cuotas` |
| `gastos` | `gastos` | `gastos` |
| `inventario` | `inventario` (`ingresos`: `inventario.ver_ingresos`; `ingresos/nuevo`: + `inventario.crear`) | `inventario` |
| `precios` | `precios` (`descuentos`: + `ventas.ver_historial`) | `precios` (`descuentos`: `ventas`) |
| `proveedores` | `inventario.ver_proveedores` | (dentro de `inventario`) |
| `rendiciones` | `rendiciones` | `rendiciones` |
| `reportes` | `reportes` | `reportes` |
| `revendedores` | `revendedoras` | `revendedoras` |
| `app/(revendedora)/mi-cuenta` | `revendedoras` (`ver_propio`, `vender`) | `revendedoras` (portal) |
| `ventas` | `ventas` | `ventas` |
| — (sin ruta propia) | — | `reservas` |


Permisos existentes (11 módulos, 42 acciones en total en `CATALOGO_PERMISOS`): administracion, ayuda, consignaciones, cuenta_corriente, gastos, inventario, precios, rendiciones, reportes, revendedoras, ventas (incluye `inventario.ver_ingresos`, `inventario.ver_proveedores`, `ventas.eliminar`, `ventas.ver_historial`, `ayuda.consultar`, `precios.editar_cotizacion`, y `cuenta_corriente.{ver,pagar,editar}`). **No existen** `clientes`, `cuotas` ni `proveedores` como permiso.

La acción `precios.editar_cotizacion` es un **guard de aplicación** (`requireModuleRole`) que permite configurar el modo de cotización (automático/manual), fijar el valor manual del dólar y revaluar costos en lote en Control de Precios, separando esta potestad del permiso general `precios.editar`. Al igual que el resto de los permisos del sistema, a nivel de base de datos las funciones son INVOKER y validan aislamiento por tenant (`auth_tenant_id()`), no restricciones por usuario.

Esto es deliberado: clientes y cuotas viven bajo el permiso de ventas;
proveedores bajo el de inventario.

Verificado contra los `layout.tsx` el 2026-10-06. La columna DAL sale del
listado de `lib/dal/`; el vínculo `proveedores` → `inventario` en DAL no está
verificado (revisar antes de afirmarlo).

## Provisión de nuevos clientes (Tenants)

Al ejecutar el script de provisión de tenants (`pnpm provision-tenant`), el comportamiento por defecto (sin pasar la opción `--modulos`) habilita **todo** el catálogo de módulos.
Es importante notar que **Revendedores** es un módulo opcional y vendible por separado. Si un cliente no contrata este módulo, se debe aprovisionar pasando explícitamente la bandera `--modulos` con la lista exacta de módulos que sí contrató, excluyendo a `revendedoras` (por ejemplo: `--modulos ventas,inventario,administracion,precios`).


## Núcleo y paquetes opcionales

El sistema divide los módulos en **núcleo** (siempre habilitado, no apagable) y **paquetes opcionales** (contratables por separado):

### Núcleo (siempre activo)
Los 6 módulos base del sistema:
- `administracion`
- `inventario`
- `ventas`
- `precios`
- `gastos`
- `reportes`

### Paquetes opcionales
Cada paquete agrupa uno o más códigos de módulo de `tenant_modulo`:
- **`revendedoras`**: código `['revendedoras']`. Portal de revendedores, stock en poder, venta directa y liquidaciones.
- **`consignacionProveedor`**: códigos `['consignaciones', 'rendiciones']`. Ingreso de mercadería por consignación, tipo de proveedor consignatario, devoluciones a proveedor y rendiciones de ventas. Se habilitan y apagan siempre de a par (invariante en DB).
- **`ayuda`**: código `['ayuda']`. Panel flotante de consulta con asistente IA (permiso `ayuda.consultar`). Sin ruta propia: es un panel flotante y sus actions viven en `app/(app)/ayuda/actions.ts` sin `page.tsx`.
- **`cuentaCorriente`**: código `['cuenta_corriente']`. Condiciones de pago a proveedores, saldos iniciales, cargos, imputación y pagos por moneda (permisos `cuenta_corriente.{ver,pagar,editar}`, ruta `/cuenta-corriente`).

### Regla de capacidades en la UI
La UI y los Server Actions **nunca** chequean códigos de módulos sueltos directamente (`session.modulosHabilitados.includes(...)` está prohibido en `app/` y `components/`). Toda consulta funcional deriva de **capacidades**:

```ts
import { capacidades, modulosDePermisoVisibles } from '@/lib/modulos/capacidades'

const cap = capacidades(session.modulosHabilitados)
// cap.revendedoras: boolean
// cap.consignacionProveedor: boolean (true solo si están consignaciones Y rendiciones)
```

Los puntos de extensión del núcleo (selectores de tipo en ingresos y proveedores, KPIs y tablas en la ficha de proveedor, filas y bloques en reportes, opciones del editor de roles) preguntan siempre por la capacidad correspondiente.
