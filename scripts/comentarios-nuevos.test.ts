import { describe, expect, it } from 'vitest'
import { comentariosLargos, leerDiff } from './comentarios-nuevos.mts'

const todas = (fuente: string) => new Set(fuente.split('\n').map((_, i) => i + 1))
const revisar = (fuente: string, agregadas = todas(fuente), quitadas: string[] = []) =>
  comentariosLargos(fuente, agregadas, new Set(quitadas))

const LARGO = ['const a = 1', '/**', ' * Uno.', ' * Dos.', ' * Tres.', ' */', 'const b = 2'].join('\n')

describe('comentariosLargos', () => {
  it('rechaza más de dos líneas de texto en cada forma de comentario', () => {
    expect(revisar(LARGO)).toEqual([2])
    expect(revisar('// uno\n// dos\n// tres')).toEqual([1])
    expect(revisar('{/* uno\n    dos\n    tres */}\n<div />')).toEqual([1])
  })

  it('acepta hasta dos líneas, sin contar las que abren y cierran', () => {
    expect(revisar('/**\n * Uno.\n * Dos.\n */\nconst a = 1')).toEqual([])
    expect(revisar('// uno\n// dos\nconst a = 1\n// otro')).toEqual([])
  })

  it('no molesta por un comentario viejo si solo se toca el código de al lado', () => {
    expect(revisar(LARGO, new Set([1, 7]))).toEqual([])
  })

  it('pide podar un comentario viejo cuando se lo edita', () => {
    expect(revisar(LARGO, new Set([4]))).toEqual([2])
  })

  it('deja mover un comentario viejo sin cambiarlo', () => {
    expect(revisar(LARGO, todas(LARGO), ['* Uno.', '* Dos.', '* Tres.'])).toEqual([])
  })
})

describe('leerDiff', () => {
  it('ubica las líneas agregadas y las quitadas, con espacios en la ruta', () => {
    const { agregadas, quitadas } = leerDiff(
      [
        'diff --git a/app/(app)/mi ruta.ts b/app/(app)/mi ruta.ts',
        '--- a/app/(app)/mi ruta.ts\t',
        '+++ b/app/(app)/mi ruta.ts\t',
        '@@ -3,1 +3,2 @@ function x() {',
        '-// viejo',
        '+// nuevo',
        '+const a = 1',
        '@@ -20,0 +22 @@',
        '+const b = 2',
        'diff --git a/borrado.ts b/borrado.ts',
        '--- a/borrado.ts',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-// movido',
      ].join('\n'),
    )
    expect([...agregadas]).toEqual([['app/(app)/mi ruta.ts', new Set([3, 4, 22])]])
    expect(quitadas).toEqual(new Set(['// viejo', '// movido']))
  })
})
