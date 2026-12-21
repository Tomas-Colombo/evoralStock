/** Ancho en píxeles: 50 mm a 300 dpi, más de lo que resuelve una térmica. */
const ANCHO_PX = 600
const ALTO_PX = 260
const ESPERA_MS = 4000
/** Luminancia promedio a la que se oscurece un logo recortado para que la térmica lo marque. */
const TINTA = 0.25

/**
 * Pasa los píxeles (RGBA, se modifican en el lugar) a grises sobre papel blanco.
 *
 * El logo se carga pensado para el menú lateral, que es oscuro: suele ser claro
 * y con fondo transparente, y así impreso no se vería. Si es claro se invierte;
 * si es una imagen con fondo propio, se invierte sólo cuando ese fondo es
 * oscuro, para no imprimir un bloque negro. Devuelve `false` si no hay nada
 * visible para imprimir.
 */
export function aTintaSobrePapel(px: Uint8ClampedArray): boolean {
  let suma = 0
  let peso = 0
  for (let i = 0; i < px.length; i += 4) {
    const alfa = px[i + 3] / 255
    suma += luminancia(px, i) * alfa
    peso += alfa
  }
  if (peso === 0) return false

  const promedio = suma / peso
  const recortado = peso / (px.length / 4) < 0.95
  const invertir = recortado ? promedio > 0.5 : promedio < 0.4
  const promedioFinal = invertir ? 1 - promedio : promedio
  // Recortado: se oscurece el dibujo. Con fondo propio: el fondo, que domina el
  // promedio, se lleva a blanco; un gris parejo la térmica lo imprime punteado.
  const factor = recortado ? Math.min(1, TINTA / promedioFinal) : 1 / promedioFinal

  for (let i = 0; i < px.length; i += 4) {
    const alfa = px[i + 3] / 255
    const l = luminancia(px, i)
    const gris = Math.min(1, (invertir ? 1 - l : l) * factor)
    const v = Math.round((gris * alfa + (1 - alfa)) * 255)
    px[i] = px[i + 1] = px[i + 2] = v
    px[i + 3] = 255
  }
  return true
}

function luminancia(px: Uint8ClampedArray, i: number): number {
  return (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
}

/**
 * El logo de la tienda listo para papel, como data URL. `null` si no se pudo
 * traer o leer a tiempo: quien imprime usa el nombre de la tienda, porque un
 * logo caído no puede frenar un ticket.
 */
export async function logoParaImprimir(url: string): Promise<string | null> {
  let objeto: string | null = null
  try {
    // Con `fetch` y no con un `<img crossorigin>`: el menú ya dejó el logo en
    // caché sin permiso para leer sus píxeles, y el navegador lo rechazaría.
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ESPERA_MS) })
    if (!res.ok) return null
    objeto = URL.createObjectURL(await res.blob())
    const img = new Image()
    img.src = objeto
    await img.decode()

    // Un SVG sin medidas propias informa 0: se dibuja al ancho completo.
    const w = img.naturalWidth || ANCHO_PX
    const h = img.naturalHeight || ALTO_PX
    const escala = Math.min(ANCHO_PX / w, ALTO_PX / h)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * escala))
    canvas.height = Math.max(1, Math.round(h * escala))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const datos = ctx.getImageData(0, 0, canvas.width, canvas.height)
    if (!aTintaSobrePapel(datos.data)) return null
    ctx.putImageData(datos, 0, 0)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  } finally {
    if (objeto) URL.revokeObjectURL(objeto)
  }
}
