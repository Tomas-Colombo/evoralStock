# Golden — correcciones-negocio

**Estado**: calculado a mano y aprobado por la persona en chat (2026-12-28). Cifras en ARS. "Hoy" = lo que da el código actual.

## G1 — Fechas en Reportes

Hoy es 15/1/2027. Cuotas impagas: A $ 11.500 vence 15/1 · B $ 8.000 vence 10/1 · C $ 6.000 vence 31/1 · D $ 9.000 vence 1/2.

| Cifra | Correcto | Hoy |
| --- | --- | --- |
| Vencido | **8.000** (B), 1 cuota | 19.500 (A y B), 2 cuotas ❌ |
| Vence este mes | **17.500** (A y C) | 34.500 (A, B, C y D) ❌ |
| Total de cuotas a cobrar | **34.500** | 34.500 |

El 16/1, vencido = **19.500**. Un cobro que se acredita el 16/1, visto el 15/1, está
**por acreditar** (hoy ya no aparece: se da por acreditado un día antes ❌).

## G2 — Deuda de revendedores

| | Vendido | Comisión liquidada | Pagado | Debe |
| --- | --- | --- | --- | --- |
| María: 2 remeras de 10.000, en ventas separadas; una se cambia por una de 12.000 | 22.000 | 0 | 5.000 | **17.000** |
| Laura: 30.000 | 30.000 | 6.000 | 40.000 | **0** (pagó 16.000 de más) |
| **Total** | | | | **17.000** |

Hoy: (10.000 × 3 + 30.000) − 6.000 − 45.000 = 9.000 ❌. Lo que Laura pagó de más no achica lo que debe María.

Con una venta más de María por 10.000, dada por pérdida entera: sigue en **17.000**.

María anula la venta de la remera cambiada (12.000): debe **5.000** (10.000 − 5.000). Hoy la cuenta corriente y el panel
dicen 7.000 ❌, porque la diferencia de 2.000 sigue sumando.

## G3 — Ficha del proveedor

Proveedor Norte, prendas de costo 8.000: 2 vendidas sin rendir, 1 vendida y devuelta por el cliente (ya está en el local),
una rendición de 20.000 sin pagar y 5 prendas en el local contando la devuelta.

| Dato | Correcto | Hoy |
| --- | --- | --- |
| Le debés por consignación | 16.000 + 20.000 = **36.000** | 24.000 + 40.000 = 64.000 ❌ |
| Mercadería suya sin vender | **40.000** | 40.000 |
| Reportes, "deuda con proveedores" | **36.000** | 36.000 |

## G4 — Cambio y proveedor

Remera de Norte: costo 6.000, vendida a 10.000. Se cambia por una de Sur: costo 7.000, precio 12.000.

| | Antes | Después | Hoy, después |
| --- | --- | --- | --- |
| Se le debe a Norte | 6.000 | **0** | 6.000 ❌ |
| Se le debe a Sur | 0 | **7.000** | 0 ❌ |
| Paga el cliente | — | **2.000** | 2.000 |

Si la que sale es de compra propia: Norte 0 y nadie más. Si la que vuelve es de compra propia y sale la de Sur: Sur 7.000.

## G5 — Cuánto se cobra

| Caso | Pagó | Precio hoy | Diferencia | Hoy |
| --- | --- | --- | --- | --- |
| a. Mismo producto, otro talle, comprado con descuento | 16.000 | 20.000 | **0** | 4.000 ❌ |
| b. Mismo producto, bajó de precio | 16.000 | 14.000 | **0** | bloqueado ❌ |
| c. Otro producto | 16.000 | 25.000 | **9.000** | 9.000 |
| d. Otro producto más barato | 16.000 | 15.000 | bloqueado | bloqueado |
| e. Segundo cambio: pagó 10.000 + 2.000 | 12.000 | 15.000 | **3.000** | 5.000 ❌ |
| f. Segundo cambio, mismo producto que tiene en la mano | 12.000 | 12.000 | **0** | 2.000 ❌ |
| g. Segundo cambio, por uno de 10.000 | 12.000 | 10.000 | bloqueado | 0 ❌ |
| h. Tercer cambio: pagó 10.000 + 2.000, después cambió el talle sin cargo | 12.000 | 15.000 | **3.000** | 5.000 ❌ |

## G6 — Cobro de la diferencia

Caso G5-c con tarjeta, arancel 5% sin IVA ni retenciones, acredita a 10 días, el 5/1:
monto **9.000**, comisión **450**, neto **8.550**, acredita **15/1**. Hoy: comisión 0, neto y fecha vacíos ❌.
En efectivo sin tarifario: comisión 0, neto 9.000, acredita el mismo día.

## G7 — Devolver en una venta con cambio

Dos remeras de 10.000 (total 20.000). Una se cambia por una de 12.000: el cliente pagó 22.000.

| Orden | Reintegro correcto | Hoy |
| --- | --- | --- |
| Devuelve primero la que no cambió | **10.000** | 12.000 ❌ |
| Después devuelve la del cambio | **12.000** | 10.000 ❌ |
| Total | **22.000** | 22.000 |

En Reportes, después de devolver las dos: vendido 22.000, devuelto **22.000**, neto **0**. Hoy: devuelto 20.000, neto 2.000 ❌.

### G7 bis — Cadena de tres pasos

Una remera de 10.000. La cambia por una de 12.000 y paga 2.000. Después cambia el talle. Al final la devuelve.

| | Correcto | Hoy |
| --- | --- | --- |
| Paga por el cambio de talle | **0** | 2.000 ❌ |
| Pagó en total | **12.000** | 14.000 ❌ |
| Reintegro | **12.000** | 14.000 |
| Reportes: vendido, devuelto y neto | 12.000 − 12.000 = **0** | 14.000 − 10.000 = 4.000 ❌ |

## G8 — Precio de una reserva

Reservada a 20.000.

| Caso | Precio hoy | Se cobra | Hoy |
| --- | --- | --- | --- |
| a. Vigente, subió | 24.000 | **20.000** | 24.000 ❌ |
| b. Vigente, bajó | 18.000 | **18.000** | 18.000 |
| c. Vencida, subió | 24.000 | **24.000** | 24.000 |
| d. Vigente, con recargo del 10% | 24.000 | **22.000** | 26.400 ❌ |
| e. Vigente, con descuento del 10% | 24.000 | **18.000** | 21.600 ❌ |
| f. Reservada cuando no tenía precio | 15.000 | **15.000** | 15.000 |
