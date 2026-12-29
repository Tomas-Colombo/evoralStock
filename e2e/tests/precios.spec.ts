import { expect, test, unique } from '../fixtures/test'

test.describe('Precios · reglas', () => {
  test('crea un descuento global y lo lista', async ({ page, reglas, shell }) => {
    const nombre = unique('Descuento E2E')

    await reglas.abrirNueva()
    await reglas.nombre.fill(nombre)
    await reglas.tipoRegla.selectOption({ label: 'Descuento' })
    await reglas.alcance.selectOption({ label: 'Global' })
    await reglas.tipoValor.selectOption({ label: 'Porcentaje' })
    await reglas.porcentaje.fill('10')
    await reglas.guardar.click()

    await shell.expectSuccessToast('Regla creada')
    await page.waitForURL(/\/precios\/reglas$/)
    await expect(reglas.fila(nombre)).toBeVisible()
  })

  test('crea un descuento acotado a una categoría', async ({ page, reglas, shell, seed }) => {
    const nombre = unique('Descuento categoría')

    await reglas.abrirNueva()
    await reglas.nombre.fill(nombre)
    await reglas.tipoRegla.selectOption({ label: 'Descuento' })
    await reglas.alcance.selectOption({ label: 'Categoría' })
    await reglas.categoria.selectOption({ label: seed.categoriaConTalles.nombre })
    await reglas.porcentaje.fill('5')
    await reglas.guardar.click()

    await shell.expectSuccessToast('Regla creada')
    await page.waitForURL(/\/precios\/reglas$/)
    await expect(reglas.fila(nombre)).toBeVisible()
  })

  test('rechaza un valor de cero', async ({ page, reglas }) => {
    await reglas.abrirNueva()
    await reglas.nombre.fill(unique('Regla inválida'))
    await reglas.porcentaje.fill('0')
    await reglas.guardar.click()

    await expect(reglas.error).toHaveText('El valor tiene que ser mayor a 0')
    await expect(page).toHaveURL(/\/precios\/reglas\/nueva$/)
  })

  test('rechaza un porcentaje por encima del máximo permitido', async ({ reglas }) => {
    await reglas.abrirNueva()
    await reglas.nombre.fill(unique('Regla absurda'))

    await reglas.tipoRegla.selectOption({ label: 'Descuento' })

    // Primero un valor válido: así se distingue "lo rechazó" de "nunca llegó al campo".
    await reglas.porcentaje.fill('10')
    await reglas.porcentaje.fill('900')

    await expect(reglas.porcentaje).toHaveValue('10')
  })

  // Desde 00063 el recargo por cuotas no es una regla de precio: vive en
  // `recargo_cuotas`, en Precios y Cuentas, donde se lo puede enfrentar con el
  // arancel que pretende cubrir. Que el tipo ya no se ofrezca ES el contrato:
  // si reaparece, vuelven a existir dos lugares para definir un recargo.
  test('el tipo Recargo ya no se ofrece como regla de precio', async ({ reglas }) => {
    await reglas.abrirNueva()

    const tipos = await reglas.tipoRegla
      .locator('option')
      .allTextContents()

    expect(tipos).toEqual(['Margen', 'Descuento'])
  })

  test('rechaza un alcance por categoría sin categoría elegida', async ({ reglas }) => {
    await reglas.abrirNueva()
    await reglas.nombre.fill(unique('Regla sin ref'))
    await reglas.alcance.selectOption({ label: 'Categoría' })
    await reglas.porcentaje.fill('10')
    await reglas.guardar.click()

    await expect(reglas.error).toHaveText('Elegí una categoría')
  })
})

test.describe('Precios · control', () => {
  test('recalcula el precio de venta de un producto nuevo', async ({
    nuevoProducto,
    controlPrecios,
    seed,
    page,
  }) => {
    const nombre = unique('Producto a tasar')

    await nuevoProducto.crear({ nombre, categoria: seed.categoriaSimple.nombre, costo: '10000' })
    await page.waitForURL(/\/inventario(\?|$)/)

    await controlPrecios.recalcular(nombre)

    // Recalculating drops the row out of the "sin precio" filter it was found
    // under, so the assertion has to look at the unfiltered list.
    await controlPrecios.estado.selectOption({ label: 'Todos' })

    const fila = controlPrecios.fila(nombre)
    // 10.000 cost + the seeded 60% margin rule → 16.000 list price.
    await expect(fila.getByText('$ 16.000').first()).toBeVisible()
    await expect(fila).toContainText('Al día')
  })
})

test.describe('Precios · número de regla', () => {
  test.use({ viewport: { width: 1280, height: 320 } })

  test('el número lleva a la regla a la vista y Volver conserva el filtro', async ({
    nuevoProducto,
    controlPrecios,
    seed,
    page,
  }) => {
    const nombre = unique('Producto con regla')
    await nuevoProducto.crear({ nombre, categoria: seed.categoriaSimple.nombre, costo: '10000' })
    await page.waitForURL(/\/inventario(\?|$)/)
    await controlPrecios.recalcular(nombre)

    const origen = `/precios?gq=${encodeURIComponent(nombre)}`
    await page.goto(origen)
    await page.getByRole('row', { name: nombre }).getByRole('link', { name: /^\d+$/ }).click()

    await page.waitForURL(/\/precios\/reglas\?regla=/)
    const fila = page.locator('tr[aria-current="true"]')
    await expect(fila).toContainText(seed.reglaMargen.nombre)
    await expect(fila).toBeInViewport()

    await page.getByRole('link', { name: 'Volver' }).click()
    await page.waitForURL((url) => url.pathname === '/precios' && url.searchParams.get('gq') === nombre)

    await page.goto(`/precios/control?filtro=todos&q=${encodeURIComponent(nombre)}`)
    await page.getByRole('row', { name: nombre }).getByRole('link', { name: seed.reglaMargen.nombre }).click()
    await expect(fila).toBeInViewport()
    await page.getByRole('link', { name: 'Volver' }).click()
    await page.waitForURL(
      (url) => url.pathname === '/precios/control' && url.searchParams.get('q') === nombre,
    )
  })
})
