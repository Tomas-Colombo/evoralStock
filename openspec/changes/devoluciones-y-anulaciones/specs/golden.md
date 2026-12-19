# Golden — devoluciones-y-anulaciones

**Estado**: calculado a mano, aprobado por la persona (2026-12-18).

Todas las cifras en ARS. Precio = costo × 3. Mercadería de compra, ventas en efectivo sin
costo de cobro y, salvo G7, todo en el mismo mes. "Hoy" es lo que da el código actual según su
lectura; el Slice 1 y el Slice 2 lo confirman con el test en rojo.

| Producto | Costo | Precio |
| --- | --- | --- |
| Campera | 10.000 | 30.000 |
| Jean | 8.000 | 24.000 |
| Anillo | 1.000 | 3.000 |

## G1 — Se anula una venta que ya tenía una devolución (local)

Stock inicial: 1 campera y 1 jean.

| Paso | Hecho | Campera | Jean |
| --- | --- | --- | --- |
| 1 | Ana compra las dos: $54.000 | vendida (Ana) | vendido (Ana) |
| 2 | Ana devuelve la campera, sana: se le devuelven $30.000 | **disponible** | vendido (Ana) |
| 3 | Bea compra la campera: $30.000 | vendida (Bea) | vendido (Ana) |
| 4 | Se anula la venta de Ana: se le devuelven $24.000 | **vendida (Bea)** | **disponible** |

| Cifra al final | Esperado | Hoy |
| --- | --- | --- |
| Campera | vendida | disponible ❌ |
| `total_reintegrado` del paso 4 | 24.000 | 24.000 |
| Ventas brutas | 54.000 + 30.000 = 84.000 | 84.000 |
| Anulaciones | 54.000 − 30.000 = **24.000** | 54.000 ❌ |
| Devoluciones | 30.000 | 30.000 |
| Ventas netas | 84.000 − 24.000 − 30.000 = **30.000** | 0 ❌ |
| Costo de mercadería | 28.000 − 8.000 − 10.000 = **10.000** | 0 ❌ |
| Ganancia sobre ventas | 30.000 − 10.000 = **20.000** | 0 ❌ |

Control: lo único que quedó vendido es la campera de Bea: 30.000 − 10.000 = 20.000.

## G2 — Se anula una venta que ya tenía un cambio (local)

Stock inicial: 2 camperas iguales, C1 y C2.

| Paso | Hecho | C1 | C2 |
| --- | --- | --- | --- |
| 1 | Ana compra C1: $30.000 | vendida (Ana) | disponible |
| 2 | Ana la cambia por C2, sana y sin diferencia | disponible | vendida (Ana) |
| 3 | Bea compra C1: $30.000 | vendida (Bea) | vendida (Ana) |
| 4 | Se anula la venta de Ana: se le devuelven $30.000 | **vendida (Bea)** | **disponible** |

| Cifra al final | Esperado | Hoy |
| --- | --- | --- |
| C1 | vendida | disponible ❌ |
| Ventas netas | 60.000 − 30.000 = 30.000 | 30.000 |
| Costo de mercadería | 30.000 − 10.000 (cambio) − 10.000 (anulación) = **10.000** | 0 ❌ |
| Ganancia sobre ventas | **20.000** | 30.000 ❌ |

## G3 — Se anula una venta de revendedora con cambio previo y consignación cerrada

Consignación K1 de la revendedora Clara: anillos A1 y A2.

| Paso | Hecho | A1 | A2 | K1 |
| --- | --- | --- | --- | --- |
| 1 | Clara vende A1: $3.000 | vendido | en poder | abierta |
| 2 | Cambio de A1 por A2, sin diferencia | en poder | vendido | abierta |
| 3 | Clara devuelve A1 al local | disponible | vendido | abierta |
| 4 | El local le vende A1 a Bea: $3.000 | vendido (Bea) | vendido | abierta |
| 5 | Se cierra K1 | vendido (Bea) | vendido | cerrada |
| 6 | Se anula la venta de Clara | **vendido (Bea)** | **en poder** | **abierta** |
| 7 | Clara devuelve A2 al local | vendido (Bea) | disponible | se puede cerrar |

| Cifra | Esperado | Hoy |
| --- | --- | --- |
| A1 después del paso 6 | vendido | en poder de Clara ❌ |
| `consignaciones_reabiertas` del paso 6 | 1 | no existe |
| `total_reintegrado` del paso 6 | 0 (la plata de Clara no pasa por caja) | 0 |
| Paso 7 | funciona | `consignacion-no-activa` ❌ |
| Ventas netas | 6.000 − 3.000 = 3.000 | 3.000 |
| Costo de mercadería | 3.000 − 1.000 − 1.000 = **1.000** | 0 ❌ |
| Ganancia sobre ventas | **2.000** | 3.000 ❌ |

## G4 — Cambio sobre una consignación cerrada

Clara tiene K1 con el anillo A1 y, más tarde, K2 con el anillo A3.

| Paso | Hecho | A1 | A3 | K1 | K2 |
| --- | --- | --- | --- | --- | --- |
| 1 | Clara vende A1: $3.000 | vendido | — | abierta | — |
| 2 | Se cierra K1 y se le entrega K2 | vendido | en poder | cerrada | abierta |
| 3 | Cambio de A1 por A3, sin diferencia | **en poder** | vendido | **abierta** | abierta |
| 4 | Clara devuelve A1 al local | disponible | vendido | se puede cerrar | abierta |

Hoy K1 queda cerrada en el paso 3 y el paso 4 responde `consignacion-no-activa` ❌.

## G5 — Devolución de una prenda fallada

Stock inicial: 1 campera.

| Paso | Hecho | Campera | Stock para vender |
| --- | --- | --- | --- |
| 1 | Ana la compra: $30.000 | vendida | 0 |
| 2 | La devuelve **fallada**: se le devuelven $30.000 | en revisión | 0 |
| 3a | Se da de baja | baja | 0 |
| 3b | O se repone | disponible | 1 |

| Cifra | Después de 2 | Después de 3a | Después de 3b |
| --- | --- | --- | --- |
| Ventas netas | 0 | 0 | 0 |
| Costo de mercadería | 0 | 0 | 0 |
| Bajas de inventario | 0 | 10.000 | 0 |
| Ganancia después de costos | 0 | **−10.000** | 0 |
| Mercadería propia (al costo) | 0 | 0 | 10.000 |
| Devueltos por clientes (al costo) | 10.000 | 0 | 0 |

Si en el paso 2 no se marca "fallada", queda directamente como 3b. Hoy toda devolución queda como
en el paso 2.

## G6 — Cambio por falla (local)

Stock inicial: camperas C1 (fallada) y C2.

| Paso | Hecho | C1 | C2 |
| --- | --- | --- | --- |
| 1 | Ana compra C1: $30.000 | vendida | disponible |
| 2 | La cambia por C2, marcando **fallada** | en revisión | vendida |
| 3 | Se da de baja C1 | baja | vendida |

| Cifra | Después de 2 | Después de 3 |
| --- | --- | --- |
| Ventas netas | 30.000 | 30.000 |
| Costo de mercadería | 20.000 − 10.000 = 10.000 | 10.000 |
| Ganancia sobre ventas | 20.000 | 20.000 |
| Bajas de inventario | 0 | 10.000 |
| Ganancia después de costos | 20.000 | **10.000** |

## G7 — G1 repartido en dos meses

Los pasos 1 a 3 de G1 ocurren en el mes 1; la anulación (paso 4), en el mes 2.

| Cifra | Mes 1 | Mes 2 | Suma |
| --- | --- | --- | --- |
| Ventas brutas | 84.000 | 0 | 84.000 |
| Anulaciones | 0 | **24.000** | 24.000 |
| Devoluciones | 30.000 | 0 | 30.000 |
| Ventas netas | 54.000 | **−24.000** | 30.000 |
| Costo de mercadería | 28.000 − 10.000 = 18.000 | **−8.000** | 10.000 |
| Ganancia sobre ventas | 36.000 | **−16.000** | **20.000** |

La suma da lo mismo que G1. Hoy el mes 2 resta 54.000 de ventas y 18.000 de costo ❌.
