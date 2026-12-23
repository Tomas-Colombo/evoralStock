/**
 * Redondeo monetario único, equivalente a `round(numeric, 2)` en Postgres
 * (mitad hacia afuera de cero).
 *
 * Opera con enteros escalados (`BigInt`) para evitar el error de punto
 * flotante binario al multiplicar montos por porcentajes (ej. 39551 * 10.5%
 * = 4152.855, que en IEEE 754 queda apenas por debajo de .855 y redondea mal
 * incluso sumando `Number.EPSILON`).
 */

function dividirRedondeando(numerador: bigint, divisor: bigint): bigint {
  if (numerador === BigInt(0)) return BigInt(0)
  const negativo = numerador < BigInt(0)
  const abs = negativo ? -numerador : numerador
  const cociente = abs / divisor
  const resto = abs % divisor
  const redondeado = resto * BigInt(2) >= divisor ? cociente + BigInt(1) : cociente
  return negativo ? -redondeado : redondeado
}

/**
 * Redondea un número a 2 decimales (centavos), mitad hacia afuera de cero.
 * Devuelve `0` si el valor no es finito.
 */
export function redondearCentavos(n: number): number {
  if (!Number.isFinite(n)) return 0
  const escalado = BigInt(Math.round(n * 1_000_000))
  const centavos = dividirRedondeando(escalado, BigInt(10_000))
  return centavos === BigInt(0) ? 0 : Number(centavos) / 100
}

/**
 * Calcula `round(monto * pct / 100, 2)` de Postgres sin error de flotante.
 * Soporta hasta 4 decimales en `monto` y en `pct` (aranceles, IVA y
 * retenciones usan `numeric(6,3)`; comisiones `numeric(5,2)`).
 */
export function porcentajeDe(monto: number, pct: number): number {
  if (!Number.isFinite(monto) || !Number.isFinite(pct)) return 0
  const m = BigInt(Math.round(monto * 10_000))
  const p = BigInt(Math.round(pct * 10_000))
  const centavos = dividirRedondeando(m * p, BigInt(100_000_000))
  return centavos === BigInt(0) ? 0 : Number(centavos) / 100
}
