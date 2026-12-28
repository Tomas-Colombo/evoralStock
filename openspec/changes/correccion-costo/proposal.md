# Propuesta — correccion-costo

**Estado**: aprobado por la persona en chat (2026-12-17). Ampliado tras revisar el Slice 1 (2026-12-18): DR-CORR-01, 02 y 05 ajustadas, DR-CORR-06 y 07 nuevas, y arreglo de Cancelar ingreso.

## 1. Problema

Detectado con la clienta Glam en la etapa de prueba: si un costo se carga mal
(al crear un producto o en un ingreso), **no hay forma de corregirlo desde la
pantalla**.

| Camino | Qué existe hoy | Por qué no alcanza |
| --- | --- | --- |
| Costo del producto | `sp_set_costo_producto` (`00145:164`) versiona `costo_producto`, sincroniza unidades de compra sin vender, marca el precio desactualizado y audita | Su único llamador es el alta de producto (`app/(app)/inventario/_actions/productos.ts:108`, motivo "costo inicial"). `EditarProductoForm` no toca costo (`lib/dal/inventario/producto.ts:313`) |
| Línea de un ingreso confirmado | `sp_completar_costo_ingreso` (`00157:1431`) | Solo completa líneas **sin** costo; las que ya tienen se saltean (`00157:1500`). `ingreso_detalle_costo_inmutable` (`00157:970`) bloquea UPDATE/DELETE |
| Deshacer el ingreso | `sp_cancelar_ingreso` | Solo si ninguna unidad se movió, y además hoy falla siempre en un ingreso confirmado: el trigger de `00051` impide borrar sus líneas (REQ-CORR-08) |

## 2. Decisión del negocio

Contablemente un registro mal hecho **no se borra: se corrige con otro**
registro que deja el anterior a la vista. Las ventas y rendiciones cerradas no
se reescriben.

## 3. Por qué dos caminos y no uno

El costo del producto es uno solo (decisión de `costo-unico`): es el último
costo de reposición y las unidades **de compra** sin vender son una copia de él.

En **consignación** el costo de cada unidad es lo que se le debe a **ese**
proveedor por **ese** ingreso. El mismo producto puede estar consignado por dos
proveedores a precios distintos. Por eso `sp_aplicar_ultimo_costo` no sincroniza
unidades de consignación (`00166:613`, `00157:1577`), y una corrección por
producto **no puede** tocarlas.

Cada unidad sabe de qué línea vino (`item_producto.id_ingreso_detalle`,
`00015:20`). Entonces:

| Camino | Para qué | Qué toca |
| --- | --- | --- |
| **A. Corregir costo del producto** | Producto sin ingreso, o mercadería de compra | Reusa `sp_set_costo_producto` sin cambios: nueva versión de `costo_producto` + unidades de compra sin vender + precio desactualizado |
| **B. Corregir costo de un producto en un ingreso** | Consignación, o un ingreso puntual mal cargado | SP nuevo: registro de corrección por cada línea (talle) del producto + unidades de **ese ingreso** sin vender (consignación) + costo del producto si el ingreso es el más reciente |

## 4. Qué NO cambia (no-objetivos)

- Ventas ya hechas: `detalle_venta_costo`, `detalle_venta_rendicion` y
  `devolucion_venta_costo` son inmutables (`00156:2434-2466`). Una unidad
  vendida conserva el costo con que se vendió.
- Rendiciones a proveedor: lo devengado por unidades ya vendidas no se ajusta.
  Un ajuste (nota de crédito al proveedor) queda fuera de este cambio.
- El trigger `ingreso_detalle_costo_inmutable` queda como está.
- El único `sp_*` existente que se modifica es `sp_cancelar_ingreso` (REQ-CORR-08), y solo en el orden de borrado.
- Precio de venta: no se recalcula solo; queda **desactualizado** y se aplica
  desde Control de precios, como hoy.
  Reemplazado por `precios-regla-unica` (REQ-PRE-04, slice 4): puede aplicarse junto con el costo.

## 5. Patrón de la fase 1

El cambio respeta la estructura de `etapa1-inventario/plan.md §2` y los tests
de arquitectura de main:

- Actions en `app/(app)/inventario/_actions/`, componentes en `_components/`.
- Lógica pura en `lib/inventario/dominio/` con su `.test.ts`.
- DAL en `lib/dal/inventario/`, sin barrel.
- Ningún archivo pasa de 500 líneas ni de su tope histórico
  (`tests/arquitectura-tamano.test.ts`). `IngresoDetalleView.tsx` está en su
  tope (549): para sumar la acción primero se extrae la tabla de líneas.
- Reutilizar antes de escribir: un solo formulario de corrección para los dos
  caminos.

## 6. Decisiones que necesitan el OK de la persona

- **DR-CORR-01**: todo ingreso confirmado se puede corregir. Las unidades sin
  vender (y por lo tanto sin rendir) de una **consignación** cambian siempre,
  sea el ingreso nuevo o viejo. El costo del producto solo lo actualiza el
  **ingreso más reciente con costo cargado** (por `ingreso_mercaderia.fecha`,
  desempate `created_at`): un ingreso posterior con costo pendiente no cuenta.
  En **compra** se mantiene el costo único: un ingreso viejo solo corrige su
  registro, porque sus unidades ya siguen al costo de la última compra.
  Confirmado por la persona en chat (2026-12-17); ajustado con su OK (2026-12-18).
- **DR-CORR-02**: la corrección se carga en la **moneda original**: en dólares
  si se cargó en dólares, en pesos si se cargó en pesos. Se corrige el monto,
  no la cotización (DR-CORR-07). Decidido por la persona en chat (2026-12-17).
- **DR-CORR-03**: motivo **opcional**, hasta 200 caracteres. Decidido por la
  persona en chat (2026-12-17).
- **DR-CORR-04**: unidades que se corrigen: estados `disponible`, `reservado`
  y `en_revendedora`, el mismo conjunto que usa `sp_aplicar_ultimo_costo`.
  Aprobado por la persona en chat (2026-12-17).
- **DR-CORR-05**: los **dos** caminos piden `inventario.crear` + `cargar_costos` +
  `ver_costos`. Marcar el precio desactualizado ya exige `crear`: sin pedirlo en
  el camino B, la corrección fallaba o no según el ingreso. Un rol que solo
  carga costos no ve los botones. Aceptado por la persona en chat (2026-12-17 y 2026-12-18).
- **DR-CORR-06**: se corrige el **producto completo dentro del ingreso**, con
  todos sus talles, no una línea suelta. Aprobado por la persona en chat (2026-12-18).
- **DR-CORR-07**: el registro del ingreso y la consignación usan la cotización
  del ingreso; el costo del producto conserva la que ya tiene vigente. Corregir
  después de revaluar no lo devuelve a la cotización vieja. Aprobado por la
  persona en chat (2026-12-18).
