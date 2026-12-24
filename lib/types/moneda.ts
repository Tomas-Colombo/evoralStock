/**
 * Catálogo único de monedas soportadas por cuenta corriente y compras.
 * DR-CCP-04: código de texto con check, sin booleanos ni columnas por moneda.
 */

export const MONEDAS = ['ARS', 'USD'] as const

export type Moneda = (typeof MONEDAS)[number]

export const MONEDA_LABEL: Record<Moneda, string> = {
  ARS: 'Pesos (ARS)',
  USD: 'Dólares (USD)',
}

export const MONEDA_SIMBOLO: Record<Moneda, string> = {
  ARS: '$',
  USD: 'US$',
}
