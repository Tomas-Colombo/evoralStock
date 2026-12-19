# Golden — correccion-costo

**Estado**: calculado a mano y aprobado por la persona en chat: G1…G5 (2026-12-17),
G6 y G7 (2026-12-18). No se implementa sin ese OK (`openspec/templates/spec.md §3`).

Todas las cifras en ARS. Regla de margen vigente del producto: 200% sobre costo
(precio = costo × 3).

## G1 — Consignación de dos proveedores, se corrige una línea (camino B)

Producto **Anillo plata**.

| Paso | Hecho | `item_costo` de las unidades |
| --- | --- | --- |
| 1 | Ingreso **A**, consignación, proveedor P1, 01/12: 5 u a $1.000 (lo acordado era $800) | A1..A5 = 1.000 |
| 2 | Ingreso **B**, consignación, proveedor P2, 05/12: 3 u a $1.000 (correcto) | B1..B3 = 1.000 |
| 3 | Se venden A1 y A2 a $3.000 c/u | A1, A2 vendidas |
| 4 | Se corrige la línea de **A** a $800, motivo "precio acordado con P1" | A3..A5 = **800**; B1..B3 = 1.000 |
| 5 | Se vende A3 a $3.000 | A3 vendida |

| Cifra | Valor esperado |
| --- | --- |
| Respuesta del SP en paso 4 | `unidades_actualizadas: 3`, `unidades_vendidas: 2`, `costo_producto_actualizado: false` (B es posterior, DR-CORR-01) |
| `monto_proveedor` de A1, A2 | 1.000 c/u (no cambia: venta cerrada) |
| `monto_proveedor` de A3 | **800** |
| Ganancia de A1, A2 / A3 | 2.000 c/u / **2.200** |
| Deuda devengada con P1 tras paso 5 | 1.000 + 1.000 + 800 = **2.800** |
| Stock consignado valuado P1 / P2 tras paso 5 | 2 × 800 = **1.600** / 3 × 1.000 = **3.000** |
| `costo_producto` vigente | 1.000 (sin cambios) |
| Registro de corrección | 1 fila: anterior 1.000, nuevo 800, motivo, usuario, fecha |

Los $400 de más devengados por A1 y A2 quedan fuera del cambio (nota de crédito
a P1, `proposal.md §4`). La pantalla avisa "2 unidades ya vendidas conservan el
costo anterior".

## G2 — Compra, la línea más reciente se corrige (camino B → producto)

Producto **Remera básica**. Precio antes: $15.000.

| Paso | Hecho |
| --- | --- |
| 1 | Ingreso **C**, compra, 10/12: 10 u a $5.000 (real $4.000) → `costo_producto` 5.000 |
| 2 | Se venden 4 |
| 3 | Se corrige la línea de **C** a $4.000 |

| Cifra | Valor esperado |
| --- | --- |
| Respuesta del SP | `unidades_actualizadas: 6`, `unidades_vendidas: 4`, `costo_producto_actualizado: true` |
| `costo_producto` | fila 5.000 cerrada; fila nueva **4.000** vigente |
| Unidades sin vender | 6 × **4.000** |
| Ganancia de las 4 vendidas | 10.000 c/u (snapshot 5.000, no cambia) |
| `precio_venta_desactualizado` | **true**; precio sigue en 15.000 hasta aplicar |
| Precio al aplicar desde Control de precios | 4.000 × 3 = **12.000** |

## G3 — Compra, se corrige una línea vieja

Mismo producto que G2 después de un ingreso **D**, compra, 15/12: 5 u a $4.500
(`costo_producto` 4.500, las 11 unidades sin vender en 4.500 por costo único).
Se corrige la línea de **C** a $4.200.

| Cifra | Valor esperado |
| --- | --- |
| Respuesta del SP | `unidades_actualizadas: 0`, `costo_producto_actualizado: false` |
| Unidades sin vender | 11 × 4.500 (siguen al costo vigente) |
| Registro de corrección | 1 fila sobre C: anterior 4.000, nuevo 4.200 |

## G4 — Producto sin ingreso (camino A)

Producto **Collar** creado con costo $2.000, sin unidades. Se corrige a $1.800.

| Cifra | Valor esperado |
| --- | --- |
| `costo_producto` | fila 2.000 cerrada; fila 1.800 vigente, motivo "corrección: …" |
| Auditoría | `costo_producto/crear` con anterior 2.000 y nuevo 1.800 |
| Precio | desactualizado; al aplicar, 1.800 × 3 = **5.400** |

## G5 — Costos en dólares: se corrige en dólares (REQ-CORR-07)

Producto **Aros oro**. Cotización guardada al cargar: 1.000. Cotización del día
de la corrección: 1.200 (no se usa).

| Paso | Hecho |
| --- | --- |
| 1 | Ingreso **E**, consignación, proveedor P1: 4 u a **US$ 10** (lo acordado era US$ 8) → línea ARS 10.000, cotización 1.000; `costo_producto` US$ 10 / ARS 10.000 |
| 2 | Se vende 1 |
| 3 | Se corrige la línea de **E** a **US$ 8**, sin motivo |

| Cifra | Valor esperado |
| --- | --- |
| Registro de corrección | moneda USD; US$ 10 → **US$ 8**; ARS 10.000 → **8.000**; cotización 1.000; motivo `null` |
| Unidades sin vender (3) | ARS **8.000** c/u |
| Unidad vendida | conserva 10.000 (`monto_proveedor` 10.000) |
| `costo_producto` (E es la línea más reciente) | fila nueva USD, `costo_original_usd` 8, cotización 1.000, costo ARS **8.000** |
| Revaluación USD posterior a 1.200 | `costo_producto` pasa a 8 × 1.200 = **9.600**; las unidades de consignación no cambian (como hoy) |

Mismo producto en pesos: si la línea se hubiera cargado en ARS 10.000, la
corrección se pide en pesos y los campos USD del registro quedan nulos.

## G6 — Talles: un producto en varias líneas del mismo ingreso (DR-CORR-06)

Producto **Remera con talles**. Ingreso **F**, compra: 3 S, 4 M y 2 L, todas a
$5.000 (real $4.000). Precio antes: $15.000. Se corrige el producto a $4.000.

| Cifra | Valor esperado |
| --- | --- |
| Respuesta del SP | `lineas_corregidas: 3`, `unidades_actualizadas: 9`, `unidades_vendidas: 0`, `costo_producto_actualizado: true` |
| Registro de corrección | 3 filas (S, M, L): anterior 5.000, nuevo **4.000** |
| Unidades sin vender | 9 × **4.000** |
| Precio al aplicar desde Control de precios | 4.000 × 3 = **12.000** |

La misma carga en consignación: también 9 × 4.000. No queda ningún talle que le
deba $5.000 al proveedor.

## G7 — Dólar ya revaluado antes de corregir (DR-CORR-07)

Producto **Aros plata**. Ingreso **H**, consignación: 3 u a **US$ 10**, cotización 1.000.

| Paso | Hecho | `costo_producto` |
| --- | --- | --- |
| 1 | Se confirma **H** | US$ 10 × 1.000 = 10.000 |
| 2 | Se revalúa a 1.200 | US$ 10 × 1.200 = 12.000 |
| 3 | Se corrige a **US$ 8** | US$ 8 × 1.200 = **9.600**, cotización 1.200 |

| Cifra | Valor esperado |
| --- | --- |
| Registro de corrección | US$ 10 → **US$ 8**; ARS 10.000 → **8.000**; cotización 1.000 |
| Unidades sin vender (3, consignación) | ARS **8.000** c/u |
| Precio al aplicar desde Control de precios | 9.600 × 3 = **28.800** |

La misma carga en compra: las unidades siguen al costo del producto, 3 × **9.600**.
