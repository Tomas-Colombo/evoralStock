# Golden — precios-regla-unica

**Estado**: calculado a mano, aprobado por la persona en chat (2026-12-28).
G4 bis y G7 se sumaron el mismo día tras la revisión externa: falta que la persona mire sus cifras, antes del slice 4.

Cifras en ARS salvo indicación. "Regla 200%" = costo × 3.

## G0 — Fórmula única

| Tipo de valor | Costo | Valor | Precio |
| --- | --- | --- | --- |
| Porcentaje | 10.000 | 200% | **30.000** |
| Porcentaje | 1.234,50 | 35% | **1.666,58** (1.666,575 redondeado) |
| Monto fijo | 10.000 | 5.000 | **15.000** |
| Precio fijo | 10.000 | 29.990 | **29.990** |
| Precio fijo | 40.000 | 29.990 | **29.990** |

## G1 — Quedar sin regla

Producto con costo 10.000, regla de categoría 200%, precio 30.000.

| Caso | Hecho | Precio | Hoy |
| --- | --- | --- | --- |
| a | Baja de la regla, sin otra que lo cubra | 30.000, motivo "sin regla" | 30.000 |
| b | Después de (a), recalcular | **30.000** | 10.000 ❌ |
| c | Después de (a), el costo pasa a 12.000 con la casilla tildada | **30.000** | — |
| d | Baja de la regla, con una global de 100% | 30.000, pendiente a **20.000** | igual |
| e | Después de (d), aplicar | **20.000** | 20.000 |
| f | Producto sin regla y sin precio, recalcular | **sin precio** | 10.000 ❌ |

## G2 — Precio fijo

Producto con costo 10.000 y regla de categoría 200%. Se crea la regla de precio fijo 30.000.

| Hecho | Precio | Ganancia | "Precio final" de hoy |
| --- | --- | --- | --- |
| Costo 10.000 | 30.000 | 20.000 | 30.000 |
| Costo 8.000 | **30.000** | 22.000 | 28.000 ❌ |
| Costo 12.000 | **30.000** | 18.000 | 32.000 ❌ |
| Costo 32.000 | **30.000** | **−2.000**, avisa | 52.000 ❌ |

En ninguno queda marcado como desactualizado.

Con el costo en 12.000 se crea otra regla de precio fijo, 34.990, y se aplica: **34.990**
(gana la última). Al darla de baja, vuelve a resolver la de 30.000: el precio sigue en 34.990,
pendiente a 30.000. Al dar de baja también esa, resuelve la de categoría: pendiente a **36.000**.

## G3 — Corregir un costo

Costo 10.000, regla 200%, precio 30.000. Se corrige a 8.000.

| Casilla | Costo | Precio | Estado |
| --- | --- | --- | --- |
| Tildada | 8.000 | **24.000** | al día |
| Destildada | 8.000 | 30.000 | pendiente a 24.000 |
| Sin permiso de precios | 8.000 | 30.000 | pendiente a 24.000 |

## G4 — Confirmar un ingreso

| Producto | Regla | Costo | Precio antes | Precio después |
| --- | --- | --- | --- | --- |
| A | 200% | 10.000 → 11.000 | 30.000 | **33.000** |
| B | precio fijo 30.000 | 10.000 → 12.000 | 30.000 | 30.000 |
| C | ninguna | 5.000 → 6.000 | 15.000 | 15.000 |
| D | 100%, nunca tuvo precio | → 4.000 | sin precio | **8.000** (sellado, como hoy) |
| E | 200% | 7.000 → 7.000 | 21.000 | 21.000 |
| F | global 100%; el ingreso es de P, con regla de proveedor 150% | 10.000 → 10.000 | 20.000 | **25.000** |

La lista previa muestra **A y F** como cambios y D como primer precio. F prueba que la
vista previa usa el proveedor de este ingreso. Con la casilla destildada: A queda en 30.000
y F en 20.000, pendientes; D recibe igual su primer precio.

## G4 bis — Ingreso sin proveedor

Producto H: costo 10.000, regla del proveedor P de 150%, regla global de 100%, precio 25.000.

| Ingreso nuevo, al mismo costo | Regla que resuelve | Vista previa | Precio después |
| --- | --- | --- | --- |
| De P | proveedor 150% | sin cambios | 25.000 |
| **Sin proveedor** | global 100% | 25.000 → **20.000** | **20.000** |

## G5 — Dólar de 1.000 a 1.200

| Producto | US$ | Regla | Costo | Precio antes | Precio después |
| --- | --- | --- | --- | --- | --- |
| U1 | 10 | 200% | 10.000 → 12.000 | 30.000 | **36.000** |
| U2 | 20 | precio fijo 50.000 | 20.000 → 24.000 | 50.000 | 50.000 (ganancia 30.000 → 26.000) |
| U3 | 5 | ninguna | 5.000 → 6.000 | 12.000 | 12.000 |
| U4 | 10 | precio fijo 11.000 | 10.000 → 12.000 | 11.000 | 11.000 (ganancia **−1.000**) |
| U5 | sin original | 200% | 9.000 | 27.000 | sin cambios, omitido |
| U6 | 10 | monto fijo 5.000 | 10.000 → 12.000 | 15.000 | **17.000** |
| P1 | en pesos | 200% | 7.000 | 21.000 | sin cambios |

Resumen previo: 5 costos cambian; 2 precios suben y 0 bajan; 2 con precio fijo; 1 sin regla;
1 queda por debajo del costo; 1 omitido.

## G6 — Regla con fecha

Costo 10.000, regla de categoría 100% permanente, precio 20.000. El 5/1 se crea una regla de
la misma categoría, 200%, vigente del 10/1 00:00 al 20/1 23:59, hora de la tienda.

| Fecha | Regla que resuelve | Precio | Control |
| --- | --- | --- | --- |
| 9/1 | 100% | 20.000 | nada pendiente |
| 10/1 | 200% | 20.000 | "regla que empezó", a 30.000 |
| 10/1, aplicado | 200% | **30.000** | nada pendiente |
| 21/1 | 100% | 30.000 | "regla que venció", a 20.000 |

## G7 — Cambió mientras miraba

| Caso | Resumen que vio | Qué cambió antes de confirmar | Al confirmar | Resumen nuevo |
| --- | --- | --- | --- | --- |
| a. Corregir costo de 10.000 a 8.000, regla 200% | 30.000 → 24.000 | Otra persona crea una regla de 150% que gana | Se rechaza: costo 10.000, precio 30.000 | 30.000 → **20.000** |
| b. Dólar de 1.000 a 1.200 (G5, U1) | 30.000 → 36.000 | El dólar pasa a 1.300 | Se rechaza: costo 10.000, precio 30.000 | costo 13.000, 30.000 → **39.000** |
| c. Como (a) | 30.000 → 24.000 | Otra persona cambia el nombre del producto | Se aplica: costo 8.000, precio **24.000** | — |
| d. Como (a), con la casilla destildada | 30.000 → 24.000 | Otra persona crea la regla de 150% | Se guarda el costo 8.000; precio 30.000, pendiente a **20.000** | — |
