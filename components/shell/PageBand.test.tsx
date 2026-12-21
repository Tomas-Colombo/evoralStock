import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PageBand } from './PageBand'

/**
 * A KPI value never runs over the next cell of the band.
 *
 * This broke twice with nothing failing: a redesign swapped the wrapping rule
 * for `whitespace-nowrap` (880c158), and the follow-up sized the text by column
 * count but not by text length (4db303d), so "$ 255.442,04" still overflowed.
 *
 * jsdom has no layout, so the test does the arithmetic the browser would: it
 * reads the font size and the columns off the rendered markup, resolves them
 * for each strip width, and compares against the real glyph widths of Archivo.
 */

const REM = 16

/**
 * Advance widths in `em`, measured in Chromium with app/fonts/archivo-latin.woff2
 * at weight 700, stretch 100%, letter-spacing -0.03em, tabular figures.
 */
const GLYPH_EM: Record<string, number> = {
  '$': 0.527, ' ': 0.167, '.': 0.278, ',': 0.278, '-': 0.304, '%': 0.944, '—': 0.97,
}
const DIGIT_EM = 0.569
const TEXT_EM: Record<string, number> = { 'Sin permiso': 5.314 }

function realWidthEm(text: string): number {
  if (text in TEXT_EM) return TEXT_EM[text]
  return [...text].reduce((sum, c) => {
    const em = /\d/.test(c) ? DIGIT_EM : GLYPH_EM[c]
    if (em === undefined) throw new Error(`Measure the width of "${c}" before using it here`)
    return sum + em
  }, 0)
}

/** Tailwind classes that apply at the given layout, without the `lg:` prefix. */
function activeClasses(el: Element, wide: boolean): string[] {
  const all = [...el.classList]
  const base = all.filter((c) => !c.includes(':') || c.startsWith('['))
  const lg = all.filter((c) => c.startsWith('lg:')).map((c) => c.slice(3))
  return wide ? [...base, ...lg] : base
}

/** Evaluates a CSS length (`clamp`/`min`/`calc`, `cqi`, `rem`, `px`) to pixels. */
function toPx(dl: HTMLElement, expr: string, stripWidth: number, wide: boolean): number {
  let css = expr
  for (let depth = 0; css.includes('var('); depth++) {
    if (depth > 10) throw new Error(`Unresolved variable in ${expr}`)
    css = css.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const fromClass = activeClasses(dl, wide).filter((c) => c.startsWith(`[${name}:`)).at(-1)
      const value = fromClass ? fromClass.slice(name.length + 2, -1) : dl.style.getPropertyValue(name)
      if (!value) throw new Error(`${name} is not defined on the KPI strip`)
      return `(${value})`
    })
  }
  const js = css
    .replace(/([\d.]+)cqi/g, (_, n) => `(${n}*${stripWidth / 100})`)
    .replace(/([\d.]+)rem/g, (_, n) => `(${n}*${REM})`)
    .replace(/([\d.]+)px/g, '$1')
    .replace(/calc\(/g, '(')
  return new Function('clamp', 'min', 'max', `return ${js}`)(
    (lo: number, v: number, hi: number) => Math.max(lo, Math.min(v, hi)),
    Math.min,
    Math.max,
  ) as number
}

/** Share of the strip each column takes, read from the rendered template. */
function columnShares(dl: HTMLElement, count: number, wide: boolean): number[] {
  if (!wide) return Array(count).fill(1 / 2)
  const template = dl.style.getPropertyValue('--kpi-cols')
  const [, first, times, rest] =
    template.match(/^minmax\(0,\s*([\d.]+)fr\) repeat\((\d+),\s*minmax\(0,\s*([\d.]+)fr\)\)$/) ?? []
  const frs = [Number(first), ...Array(Number(times)).fill(Number(rest))]
  const total = frs.reduce((a, b) => a + b, 0)
  return frs.map((fr) => fr / total)
}

/** Values that end up past the right edge of their cell, one line per case. */
function overflows(values: string[], stripWidth: number, wide: boolean): string[] {
  const { container, unmount } = render(
    <PageBand breadcrumb={['X']} title="X" kpis={values.map((value, i) => ({ label: `KPI ${i}`, value }))} />,
  )
  const dl = container.querySelector('dl')!
  const shares = columnShares(dl, values.length, wide)
  const found = [...dl.querySelectorAll('dd')].flatMap((dd, i) => {
    const size = [...dd.classList].map((c) => c.match(/^text-\[(.*\(.*\))\]$/)?.[1]).find(Boolean)
    if (!size) throw new Error('The KPI value no longer sets a computed font size')
    const fontSize = toPx(dl, size, stripWidth, wide)
    // From `lg`, every cell but the first one has a 1px separator and pl-5.
    const start = wide && i > 0 ? 21 : 0
    const over = start + fontSize * realWidthEm(values[i]) - stripWidth * shares[i]
    return over > 0 ? [`"${values[i]}" overflows ${over.toFixed(0)}px in a ${stripWidth}px strip`] : []
  })
  unmount()
  return found
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)

// 320px phone minus the gutters, up to the last width before `lg`.
const NARROW = range(288, 976, 16)
// `lg` (1024px) minus the open sidebar, the gutters and a scrollbar, up to a large monitor.
const WIDE = range(705, 1905, 25)

describe('PageBand KPIs', () => {
  it.each([
    ['tablero financiero, con centavos', ['$ 886.800,00', '$ 255.442,04', '$ 231.782,04', '$ 649.560,00']],
    ['tablero financiero, en millones', ['$ 88.886.800,00', '-$ 12.255.442,04', '$ 23.231.782,04', '$ 64.649.560,00']],
    ['tablero financiero, sin permiso de costos', ['$ 886.800,00', 'Sin permiso', '$ 231.782,04', '—']],
    ['cuotas, en millones', ['$ 1.255.442', '$ 855.442', '$ 12.855.442', '$ 22.255.442']],
    ['mi cuenta, cinco KPIs', ['12', '$ 1.255.442', '$ 2.255.442', '$ 955.442', '30%']],
  ])('%s: every value fits its cell at any width', (_, values) => {
    expect([
      ...NARROW.flatMap((w) => overflows(values, w, false)),
      ...WIDE.flatMap((w) => overflows(values, w, true)),
    ]).toEqual([])
  })

  it('keeps the values on one line, in the font the widths were measured with', () => {
    const { container } = render(
      <PageBand breadcrumb={['X']} title="X" kpis={[{ label: 'Vendiste', value: '$ 1' }]} />,
    )
    // Changing any of these changes how wide a value is: measure again and
    // update GLYPH_EM here and `valueWidthEm` in PageBand.
    expect(container.querySelector('dd')).toHaveClass(
      'font-figure', 'font-bold', '[font-stretch:100%]', 'whitespace-nowrap',
    )
  })
})
