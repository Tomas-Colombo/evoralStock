/**
 * Nombre estándar de una regla de comisión fija por revendedor.
 * Compartido entre el alta atómica y la edición individual de comisiones.
 */
export function nombreComisionFija(porcentaje: number): string {
  return `Comisión fija ${porcentaje}%`
}
