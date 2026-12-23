# Golden — cuenta-corriente-proveedores

**Estado**: calculado a mano y aprobado por la persona el 2026-12-23. No se edita sin su OK.

## Escenario

Tenant con el paquete encendido, zona `America/Argentina/Buenos_Aires`. Sin ventas, gastos,
consignación ni otros movimientos. Cada compra es de un producto distinto. M = marzo, M+1 = abril.

| # | Fecha | Hecho |
| --- | --- | --- |
| 1 | 05/03 | Compra de **contado** a P1: 10 unidades a $ 10.000 |
| 2 | 10/03 | Compra a P2 en **cuenta corriente a 30 días, USD**: 10 unidades a US$ 20, cotización $ 1.400 |
| 3 | 20/03 | Compra a P2 en **cuenta corriente sin plazo, ARS**: 5 unidades a $ 12.000 |
| 4 | 25/03 | Pago a P2, deuda en USD: entrega $ 150.000 a $ 1.500 |
| 5 | 10/04 | Pago a P2, deuda en USD: entrega US$ 60 a $ 1.600 |
| 6 | 10/04 | Pago a P2, deuda en ARS: entrega $ 20.000 |
| 7 | 10/04 | Pago a P2 de $ 5.000, deuda en ARS, cargado por error y **anulado** |

## Cuentas previas

- Ingreso 2: total **US$ 200**; costo unitario en pesos 20 × 1.400 = 28.000; stock 280.000; vence el 09/04.
- Ingreso 3: total **$ 60.000**, sin vencimiento.
- Pago 4: 150.000 / 1.500 = **US$ 100** aplicados; $ 150.000.
- Pago 5: **US$ 60** aplicados; 60 × 1.600 = $ 96.000.

## Flujo (`rf_finanzas_flujo`)

| Cifra | Marzo | Abril | Cuenta |
| --- | --- | --- | --- |
| `compras_mercaderia` | **100.000** | **0** | Solo el ingreso 1 |
| `pagos_cuenta_corriente` | **150.000** | **116.000** | Abril: 96.000 + 20.000; el 7 no cuenta |
| `pagos_proveedores` | **0** | **0** | Sin consignación |
| `flujo_neto` | **−250.000** | **−116.000** | 0 − compras − pagos |

Con las reglas actuales, marzo daría compras por 440.000 (100.000 + 280.000 + 60.000) y
flujo neto −440.000, y abril daría 0.

## Saldo de P2

| Al | USD | ARS | Vencido |
| --- | --- | --- | --- |
| 25/03, después del pago 4 | **100** | **60.000** | Nada |
| 09/04 | **100** | **60.000** | Nada: vence hoy |
| 10/04, antes de los pagos | **100** | **60.000** | **US$ 100** |
| 10/04, después de todo | **40** | **40.000** | **US$ 40**; los pesos no vencen |

## Lo que no cambia

| Cifra | Valor | Cuenta |
| --- | --- | --- |
| `capital_propio`, sin ventas | **440.000** | 100.000 + 280.000 + 60.000, antes y después de pagar |
| `deuda_proveedores` | **0** | Es solo consignación |

Diferencia de cambio, informativa y fuera de la ganancia: por US$ 160 se pagaron
150.000 + 96.000 = 246.000; al costo registrado eran 160 × 1.400 = 224.000. Son $ 22.000 más.

## Variantes sobre el estado final

| Variante | Resultado |
| --- | --- |
| Corregir el ingreso 2 a US$ 15 por unidad | Total US$ 150; pagado US$ 160; **US$ 10 a favor** |
| Eliminar el ingreso 2 | `cargo-con-pagos`: el saldo quedaría en −160 |
| Pasar el ingreso 1 a cuenta corriente sin plazo | Marzo: compras **0**, flujo neto **−150.000**. P1 debe **$ 100.000** |
| Ingreso nuevo a P2 sin costo, en cuenta corriente | Saldos sin cambios; **1** ingreso sin valorizar |

## Imputación

Proveedor con tres cargos en ARS: A (01/03) 100, B (05/03) 100, C (10/03) 100.
Pagos: 50 dirigido a C y 120 a cuenta.

| Cargo | Dirigido | A cuenta | Resta |
| --- | --- | --- | --- |
| A | 0 | 100 | **0** |
| B | 0 | 20 | **80** |
| C | 50 | 0 | **50** |

Saldo: 300 − 170 = **130** = 0 + 80 + 50.
