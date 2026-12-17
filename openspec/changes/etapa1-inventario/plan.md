# Plan ETAPA 1 — Estructura de carpetas del módulo INVENTARIO

> **Estado**: EJECUTADO (Etapa 1 completa; ver registro de commits al final).
> **Alcance**: Dominio DAL `inventario` (`docs/modulos.md`), incluyendo `proveedores` (`app/(app)/proveedores/**`). El núcleo compartido (`lib/errores`, `lib/validation`, `lib/types`, `lib/utils`, `lib/fechas`, `lib/modulos`, `lib/permisos`) y `components/inventario/**` (compartidos por `ventas`, `consignaciones`, `revendedoras` y `proveedores`) no se mueven.

---

## 1. Árbol actual del módulo (líneas medidas)

### `lib/inventario/` (15 archivos)
- `lib/inventario/cantidades.test.ts` (79)
- `lib/inventario/cantidades.ts` (53)
- `lib/inventario/categoria-match.ts` (43)
- `lib/inventario/codigo.test.ts` (154)
- `lib/inventario/codigo.ts` (208)
- `lib/inventario/etiquetas.test.ts` (182)
- `lib/inventario/etiquetas.ts` (158)
- `lib/inventario/limites.ts` (73)
- `lib/inventario/producto-match.test.ts` (33)
- `lib/inventario/producto-match.ts` (72)
- `lib/inventario/proyeccion-costos.test.ts` (119)
- `lib/inventario/proyeccion-costos.ts` (127)
- `lib/inventario/remito-pdf.server.ts` (21)
- `lib/inventario/remito-pdf.test.ts` (96)
- `lib/inventario/remito-pdf.ts` (219)

### `lib/dal/inventario/` (11 archivos)
- `lib/dal/inventario/categoria.ts` (96)
- `lib/dal/inventario/codigo.test.ts` (182)
- `lib/dal/inventario/codigo.ts` (74)
- `lib/dal/inventario/index.ts` (7) — barrel puro
- `lib/dal/inventario/ingreso.ts` (444)
- `lib/dal/inventario/item.test.ts` (322)
- `lib/dal/inventario/item.ts` (479)
- `lib/dal/inventario/producto.test.ts` (121)
- `lib/dal/inventario/producto.ts` (330)
- `lib/dal/inventario/proveedor.test.ts` (62)
- `lib/dal/inventario/proveedor.ts` (252)

### `lib/proveedores/` (1 archivo — Server Action compartida)
- `lib/proveedores/actions.ts` (60)

### `app/(app)/inventario/` (43 archivos)
- `app/(app)/inventario/actions.conversion-usd.test.ts` (355)
- `app/(app)/inventario/actions.costo-permisos.test.ts` (273)
- `app/(app)/inventario/actions.ts` (895)
- `app/(app)/inventario/AlertasReposicion.tsx` (109)
- `app/(app)/inventario/CategoriaForm.tsx` (151)
- `app/(app)/inventario/EditarProductoForm.tsx` (158)
- `app/(app)/inventario/EditarProductoModal.tsx` (46)
- `app/(app)/inventario/layout.tsx` (29)
- `app/(app)/inventario/loading.tsx` (38)
- `app/(app)/inventario/NuevoProductoModalButton.tsx` (96)
- `app/(app)/inventario/page.tsx` (187)
- `app/(app)/inventario/paginasSinBcra.test.ts` (151)
- `app/(app)/inventario/ProductosTableClient.tsx` (344)
- `app/(app)/inventario/buscar/[codigo]/page.tsx` (135)
- `app/(app)/inventario/categorias/CategoriasView.tsx` (154)
- `app/(app)/inventario/categorias/page.tsx` (17)
- `app/(app)/inventario/ficha/page.tsx` (19)
- `app/(app)/inventario/ficha/[qr]/AjusteInventarioAction.tsx` (167)
- `app/(app)/inventario/ficha/[qr]/EscanearOtro.tsx` (33)
- `app/(app)/inventario/ficha/[qr]/FichaActions.tsx` (156)
- `app/(app)/inventario/ficha/[qr]/page.test.tsx` (167)
- `app/(app)/inventario/ficha/[qr]/page.tsx` (246)
- `app/(app)/inventario/imprimir-etiquetas/ImprimirEtiquetasClient.test.tsx` (195)
- `app/(app)/inventario/imprimir-etiquetas/ImprimirEtiquetasClient.tsx` (253)
- `app/(app)/inventario/imprimir-etiquetas/page.test.tsx` (179)
- `app/(app)/inventario/imprimir-etiquetas/page.tsx` (199)
- `app/(app)/inventario/imprimir-etiquetas/SelectorPlantilla.test.tsx` (72)
- `app/(app)/inventario/imprimir-etiquetas/SelectorPlantilla.tsx` (31)
- `app/(app)/inventario/ingresos/guards.test.tsx` (116)
- `app/(app)/inventario/ingresos/IngresosTable.tsx` (180)
- `app/(app)/inventario/ingresos/layout.tsx` (26)
- `app/(app)/inventario/ingresos/page.tsx` (48)
- `app/(app)/inventario/ingresos/nuevo/NuevaCategoriaModal.tsx` (27)
- `app/(app)/inventario/ingresos/nuevo/NuevoIngresoView.test.tsx` (221)
- `app/(app)/inventario/ingresos/nuevo/NuevoIngresoView.tsx` (856)
- `app/(app)/inventario/ingresos/nuevo/page.tsx` (98)
- `app/(app)/inventario/ingresos/[id]/IngresoDetalleView.tsx` (549)
- `app/(app)/inventario/ingresos/[id]/page.tsx` (79)
- `app/(app)/inventario/ingresos/[id]/RemitoImportPanel.test.tsx` (164)
- `app/(app)/inventario/ingresos/[id]/RemitoImportPanel.tsx` (501)
- `app/(app)/inventario/productos/AsignarTallesModal.tsx` (115)
- `app/(app)/inventario/productos/page.tsx` (18)
- `app/(app)/inventario/productos/nuevo/NuevoProductoForm.test.tsx` (159)
- `app/(app)/inventario/productos/nuevo/NuevoProductoForm.tsx` (342)
- `app/(app)/inventario/productos/nuevo/page.tsx` (42)
- `app/(app)/inventario/productos/[id]/page.tsx` (46)
- `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx` (546)
- `app/(app)/inventario/productos/[id]/ficha/page.tsx` (68)

### `app/(app)/proveedores/` (12 archivos)
- `app/(app)/proveedores/actions.test.ts` (111)
- `app/(app)/proveedores/actions.ts` (114)
- `app/(app)/proveedores/layout.test.tsx` (50)
- `app/(app)/proveedores/layout.tsx` (23)
- `app/(app)/proveedores/loading.tsx` (13)
- `app/(app)/proveedores/NuevoProveedorModalButton.tsx` (40)
- `app/(app)/proveedores/page.tsx` (56)
- `app/(app)/proveedores/ProveedoresTableClient.tsx` (69)
- `app/(app)/proveedores/nuevo/page.tsx` (21)
- `app/(app)/proveedores/[id]/BajaProveedorButton.tsx` (37)
- `app/(app)/proveedores/[id]/EditarProveedorButton.tsx` (114)
- `app/(app)/proveedores/[id]/page.tsx` (441)

### `components/inventario/` (10 archivos — compartidos entre módulos, sin cambios)
- `components/inventario/BuscadorFicha.tsx` (178)
- `components/inventario/BuscadorProductos.tsx` (165)
- `components/inventario/CalculadoraCostoPorPeso.tsx` (116)
- `components/inventario/NuevoProveedorForm.tsx` (121)
- `components/inventario/NuevoProveedorModal.tsx` (32)
- `components/inventario/ProductoNombreCombobox.tsx` (114)
- `components/inventario/ProveedorFields.tsx` (137)
- `components/inventario/QrScanner.tsx` (114)
- `components/inventario/StockTalleLoader.tsx` (155)
- `components/inventario/TallesEditor.tsx` (96)

---

## 2. Árbol propuesto

```text
lib/inventario/
  remito-pdf.server.ts                 # infraestructura (unpdf), se queda en lib/inventario/ para 1b
  dominio/
    cantidades.ts (+ .test.ts)
    categoria-match.ts
    codigo.ts (+ .test.ts)
    etiquetas.ts (+ .test.ts)
    limites.ts
    producto-match.ts (+ .test.ts)
    proyeccion-costos.ts (+ .test.ts)
    remito-pdf.ts (+ .test.ts)
  aplicacion/                          # vacía en etapa 1

lib/dal/inventario/                    # sin index.ts
  categoria.ts
  codigo.ts (+ .test.ts)
  ingreso.ts
  item.ts (+ .test.ts)
  producto.ts (+ .test.ts)
  proveedor.ts (+ .test.ts)

lib/proveedores/
  actions.ts                           # sin cambios (action compartida)

app/(app)/inventario/
  layout.tsx, loading.tsx, page.tsx
  paginasSinBcra.test.ts
  _actions/
    helpers.ts                         # import 'server-only', ActionResult, resolverConversionCarga, normalizarTalles (sin 'use server')
    categorias.ts                      # 'use server'
    productos.ts                       # 'use server'
    items.ts                           # 'use server'
    ingresos.ts                        # 'use server'
    actions.conversion-usd.test.ts
    actions.costo-permisos.test.ts
  _components/
    AlertasReposicion.tsx
    CategoriaForm.tsx
    EditarProductoForm.tsx
    EditarProductoModal.tsx
    NuevoProductoModalButton.tsx
    ProductosTableClient.tsx
  buscar/[codigo]/page.tsx
  categorias/
    page.tsx
    _components/CategoriasView.tsx
  ficha/
    page.tsx
    [qr]/
      page.tsx (+ page.test.tsx)
      _components/
        AjusteInventarioAction.tsx
        EscanearOtro.tsx
        FichaActions.tsx
  imprimir-etiquetas/
    page.tsx (+ page.test.tsx)
    _components/
      ImprimirEtiquetasClient.tsx (+ .test.tsx)
      SelectorPlantilla.tsx (+ .test.tsx)
  ingresos/
    layout.tsx, page.tsx, guards.test.tsx
    _components/IngresosTable.tsx
    nuevo/
      page.tsx
      _components/
        NuevaCategoriaModal.tsx
        NuevoIngresoView.tsx (+ .test.tsx)
    [id]/
      page.tsx
      _components/
        IngresoDetalleView.tsx
        RemitoImportPanel.tsx (+ .test.tsx)
  productos/
    page.tsx
    _components/AsignarTallesModal.tsx
    nuevo/
      page.tsx
      _components/NuevoProductoForm.tsx (+ .test.tsx)
    [id]/
      page.tsx
      ficha/
        page.tsx
        _components/FichaProductoView.tsx

app/(app)/proveedores/
  layout.tsx (+ layout.test.tsx), loading.tsx, page.tsx
  actions.ts (+ .test.ts)              # sin cambios (no se mueve a _actions/)
  _components/
    NuevoProveedorModalButton.tsx
    ProveedoresTableClient.tsx
  nuevo/page.tsx
  [id]/
    page.tsx
    _components/
      BajaProveedorButton.tsx
      EditarProveedorButton.tsx
```

---

## 3. Tabla de movimientos

| Origen | Destino(s) | Imports que cambian (`rg`) |
| --- | --- | --- |
| `lib/inventario/cantidades.ts` (+ `.test.ts`) | `lib/inventario/dominio/cantidades.ts` (+ `.test.ts`) | 3 externos (`app/api/revendedoras/lookup-item/route.ts`, `app/api/ventas/lookup-item/route.ts`, `app/api/ventas/stock-disponible/route.ts`) |
| `lib/inventario/categoria-match.ts` | `lib/inventario/dominio/categoria-match.ts` | 1 externo (`NuevoIngresoView.tsx`) |
| `lib/inventario/codigo.ts` (+ `.test.ts`) | `lib/inventario/dominio/codigo.ts` (+ `.test.ts`) | 4 externos (`buscar/[codigo]/page.tsx`, `app/api/ventas/lookup-item/route.ts`, `lib/dal/plataforma/index.ts`, `lib/dal/revendedoras/portal.ts`) |
| `lib/inventario/etiquetas.ts` (+ `.test.ts`) | `lib/inventario/dominio/etiquetas.ts` (+ `.test.ts`) | 4 externos (`imprimir-etiquetas/page.tsx`, `IngresoDetalleView.tsx`, `ingresos/[id]/page.tsx`, `FichaProductoView.tsx`) |
| `lib/inventario/limites.ts` | `lib/inventario/dominio/limites.ts` | 5 externos (`NuevoIngresoView.tsx`, `RemitoImportPanel.tsx`, `actions.ts`, `StockTalleLoader.tsx`, `lib/dal/inventario/item.ts`) |
| `lib/inventario/producto-match.ts` (+ `.test.ts`) | `lib/inventario/dominio/producto-match.ts` (+ `.test.ts`) | 16 externos (módulos `consignaciones`, `inventario`, `precios`, `revendedoras`, `ventas`, `components/inventario`) |
| `lib/inventario/proyeccion-costos.ts` (+ `.test.ts`) | `lib/inventario/dominio/proyeccion-costos.ts` (+ `.test.ts`) | 9 externos (incluye `vi.mock` en `ficha/[qr]/page.test.tsx`, `consignaciones/[id]/page.tsx`, `proveedores/[id]/page.tsx`, `lib/dal/inventario/producto.ts`, `app/api/consignaciones/lookup-item/route.ts`) |
| `lib/inventario/remito-pdf.ts` (+ `.test.ts`) | `lib/inventario/dominio/remito-pdf.ts` (+ `.test.ts`) | 1 externo (`actions.ts`) |
| `lib/inventario/remito-pdf.server.ts` | *(se queda en `lib/inventario/`, actualiza import a `./dominio/remito-pdf`)* | 0 externos (`actions.ts` → `_actions/ingresos.ts` mantiene `@/lib/inventario/remito-pdf.server`) |
| `lib/dal/inventario/index.ts` | *(eliminar)* | 0 |
| `app/(app)/inventario/actions.ts` | `app/(app)/inventario/_actions/{helpers,categorias,productos,items,ingresos}.ts` | 15 archivos (3 con `@/app/(app)/inventario/actions`, 12 relativos incl. 3 `vi.mock('../../actions')` y 2 tests propios) |
| `app/(app)/inventario/actions.conversion-usd.test.ts` | `app/(app)/inventario/_actions/actions.conversion-usd.test.ts` | 0 externos (actualiza su import interno a `_actions/*`) |
| `app/(app)/inventario/actions.costo-permisos.test.ts` | `app/(app)/inventario/_actions/actions.costo-permisos.test.ts` | 0 externos (actualiza su import interno a `_actions/*`) |
| `app/(app)/inventario/{AlertasReposicion,CategoriaForm,EditarProductoForm,EditarProductoModal,NuevoProductoModalButton,ProductosTableClient}.tsx` | `app/(app)/inventario/_components/*.tsx` | 7 archivos (`page.tsx`, `CategoriasView.tsx`, `NuevaCategoriaModal.tsx`, `productos/[id]/page.tsx`, `FichaProductoView.tsx`, `ProductosTableClient.tsx`, `EditarProductoModal.tsx`) |
| `app/(app)/inventario/categorias/CategoriasView.tsx` | `app/(app)/inventario/categorias/_components/CategoriasView.tsx` | 1 (`categorias/page.tsx`) |
| `app/(app)/inventario/ficha/[qr]/{AjusteInventarioAction,EscanearOtro,FichaActions}.tsx` | `app/(app)/inventario/ficha/[qr]/_components/*.tsx` | 1 (`ficha/[qr]/page.tsx`) |
| `app/(app)/inventario/imprimir-etiquetas/{ImprimirEtiquetasClient,SelectorPlantilla}.tsx` (+ `.test.tsx`) | `app/(app)/inventario/imprimir-etiquetas/_components/*.tsx` (+ `.test.tsx`) | 2 (`imprimir-etiquetas/page.tsx` y `vi.mock` en `imprimir-etiquetas/page.test.tsx`) |
| `app/(app)/inventario/ingresos/IngresosTable.tsx` | `app/(app)/inventario/ingresos/_components/IngresosTable.tsx` | 2 (`ingresos/page.tsx` y `vi.mock` en `ingresos/guards.test.tsx`) |
| `app/(app)/inventario/ingresos/nuevo/{NuevaCategoriaModal,NuevoIngresoView}.tsx` (+ `.test.tsx`) | `app/(app)/inventario/ingresos/nuevo/_components/*.tsx` (+ `.test.tsx`) | 2 (`ingresos/nuevo/page.tsx` y `vi.mock` en `ingresos/guards.test.tsx`) |
| `app/(app)/inventario/ingresos/[id]/{IngresoDetalleView,RemitoImportPanel}.tsx` (+ `.test.tsx`) | `app/(app)/inventario/ingresos/[id]/_components/*.tsx` (+ `.test.tsx`) | 1 (`ingresos/[id]/page.tsx`) |
| `app/(app)/inventario/productos/AsignarTallesModal.tsx` | `app/(app)/inventario/productos/_components/AsignarTallesModal.tsx` | 1 (`FichaProductoView.tsx`) |
| `app/(app)/inventario/productos/nuevo/NuevoProductoForm.tsx` (+ `.test.tsx`) | `app/(app)/inventario/productos/nuevo/_components/NuevoProductoForm.tsx` (+ `.test.tsx`) | 2 (`productos/nuevo/page.tsx`, `NuevoProductoModalButton.tsx`) |
| `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx` | `app/(app)/inventario/productos/[id]/ficha/_components/FichaProductoView.tsx` | 1 (`productos/[id]/ficha/page.tsx`) |
| `app/(app)/proveedores/actions.ts` (+ `.test.ts`) | *(sin cambios — no se mueve)* | 2 (`BajaProveedorButton.tsx`, `EditarProveedorButton.tsx` en `[id]/_components/` ajustan a `../../actions`) |
| `app/(app)/proveedores/{NuevoProveedorModalButton,ProveedoresTableClient}.tsx` | `app/(app)/proveedores/_components/*.tsx` | 1 (`proveedores/page.tsx`) |
| `app/(app)/proveedores/[id]/{BajaProveedorButton,EditarProveedorButton}.tsx` | `app/(app)/proveedores/[id]/_components/*.tsx` | 1 (`proveedores/[id]/page.tsx`) |

---

## 4. Archivos de más de 500 líneas

### PARTIBLE MOVIENDO
- **`app/(app)/inventario/actions.ts`** (895 líneas):
  - `_actions/helpers.ts` (sin `'use server'`): `ActionResult`, `resolverConversionCarga`, `normalizarTalles`.
  - `_actions/categorias.ts` (`'use server'` + `guarded` local): `createCategoriaAction`, `updateCategoriaAction`, `toggleCategoriaActivaAction`.
  - `_actions/productos.ts` (`'use server'` + `guarded` local): `createProductoAction`, `updateProductoAction`, `asignarTallesProductoAction`, `leerCotizacionVigenteAction`.
  - `_actions/items.ts` (`'use server'` + `guarded` local): `transicionItemAction`, `registrarAjusteInventarioAction`.
  - `_actions/ingresos.ts` (`'use server'` + `guarded` local): `removeIngresoDetalleAction`, `cancelarIngresoAction`, `confirmarIngresoAction`, `parseRemitoPdfAction`, `normalizarLineasRemito` (local), `importarRemitoAction`, `crearIngresoCompletoAction`, `completarCostoIngresoAction`.

### NECESITA DESCOMPOSICIÓN (no partir en esta etapa)
- `app/(app)/inventario/ingresos/nuevo/NuevoIngresoView.tsx` (856 líneas) — función principal `NuevoIngresoView`: líneas 67–856.
- `app/(app)/inventario/ingresos/[id]/IngresoDetalleView.tsx` (549 líneas) — función principal `IngresoDetalleView`: líneas 44–549.
- `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx` (546 líneas) — función principal `FichaProductoView`: líneas 74–526.
- `app/(app)/inventario/ingresos/[id]/RemitoImportPanel.tsx` (501 líneas) — función principal `RemitoImportPanel`: líneas 43–501.

---

## 5. `lib/dal/inventario/index.ts` (barrel puro)

Búsqueda completa en `app/`, `components/`, `lib/`, `tests/`, `e2e/`, `scripts/`: **0 importadores**.
Todos los consumidores ya importan el submódulo específico (`categoria`, `codigo`, `ingreso`, `item`, `producto`, `proveedor`). Se elimina en un commit aparte sin reescribir imports.

---

## 6. Reglas fuera del dominio (solo relevamiento)

- `app/(app)/inventario/ingresos/nuevo/NuevoIngresoView.tsx:680` — cálculo estimado ARS por línea en USD (`Math.round(Number(f.costoUnitario) * cotizacion.valor)`).
- `app/(app)/inventario/ingresos/nuevo/NuevoIngresoView.tsx:792` — cálculo total estimado ARS en USD (`Math.round(totalCosto * cotizacion.valor)`).
- `app/(app)/inventario/ingresos/[id]/RemitoImportPanel.tsx:174` — cálculo total estimado ARS del remito en USD (`Math.round(totalMonto * cotizacion.valor)`).
- `app/(app)/inventario/ingresos/[id]/RemitoImportPanel.tsx:283` — cálculo estimado ARS por línea del remito en USD (`Math.round(costoNum * cotizacion.valor)`).
- `app/(app)/inventario/productos/nuevo/NuevoProductoForm.tsx:80` — cálculo estimado ARS del costo inicial en USD (`Math.round(costoNum * cotizacion.valor * 100) / 100`).
- `app/(app)/inventario/productos/nuevo/NuevoProductoForm.tsx:110-118` — regla de asignación del excedente de stock declarado como líneas sin talle.
- `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx:29-31` — `esImprimible(estado, incluirReservados)`: decisión de qué estados permiten imprimir etiqueta.
- `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx:35-47` — `fechaRelevante(it)`: regla de fecha significativa según `estado_item`.
- `app/(app)/inventario/productos/[id]/ficha/FichaProductoView.tsx:50-68` — `agrupar(items)`: agregación de stock por `(talle, estado)`.
- `app/(app)/inventario/actions.ts:88-154` — `resolverConversionCarga`: orquestación de cotización + conversión USD→ARS y error `sin-cotizacion-dolar` (candidata a `aplicacion/` en etapa 1b).
- `app/(app)/inventario/actions.ts:155-169` — `normalizarTalles`: normalización y deduplicación de talles.
- `app/(app)/inventario/actions.ts:598-655` — `normalizarLineasRemito`: normalización y validación estructural de líneas importadas.
- `app/(app)/proveedores/[id]/page.tsx:64-75` — cálculo de rango inclusivo de fechas (`setHours(23, 59, 59, 999)`). Arma un rango de fechas a mano; verificar si `FiltroPeriodo` / `components/filtros` ya lo resuelve (regla de `AGENTS.md`).
- `lib/inventario/remito-pdf.server.ts` — infraestructura fuera de lugar (`unpdf`), para etapa 1b.
- `components/inventario/CalculadoraCostoPorPeso.tsx:55` — cálculo de costo por peso (`Math.round(p * c * 100) / 100`).

---

## 7. Riesgos y tests sensibles a rutas

- **`tests/server-actions-guarda.test.ts`**: exige que cada función exportada en un archivo `'use server'` llame a `requireModuleRole` o a un helper **local del mismo archivo** (`helpersDeGuarda`). Al partir `actions.ts`, cada archivo en `_actions/` con `'use server'` debe definir su propio `guarded` local (no importarlo de `helpers.ts`), y `helpers.ts` no debe tener `'use server'`.
- **`tests/arquitectura-imports.test.ts`**: valida `app/** -> components/** -> lib/**` y aislamiento entre módulos de `app/(app)/`. Los movimientos propuestos respetan las fronteras; `components/inventario/` no debe moverse dentro de `app/(app)/inventario/` porque es consumido por `ventas`, `consignaciones`, `revendedoras` y `proveedores`.
- **`lib/ayuda/guia/cobertura.test.ts`**: escanea `page.tsx` bajo `app/(app)/`. Como no se mueven ni crean `page.tsx`, ni cambia ninguna ruta URL (las carpetas `_*/` quedan fuera del ruteo de Next 16), no se ve afectado.
- **`vitest.config.mts`**: `coverage.include` ya usa `'lib/inventario/**'` y `coverage.exclude` excluye `'**/*.test.ts'`, `'**/*.test.tsx'` y `'**/*.server.ts'`. Mover `lib/inventario/*` a `lib/inventario/dominio/*` no requiere tocar `vitest.config.mts`.
- **`vi.mock(...)` con rutas literales**: actualizar las rutas en `ficha/[qr]/page.test.tsx` (`@/lib/inventario/proyeccion-costos`), `imprimir-etiquetas/page.test.tsx` (`./ImprimirEtiquetasClient`), `ingresos/guards.test.tsx` (`./IngresosTable`, `./nuevo/NuevoIngresoView`), `NuevoIngresoView.test.tsx`, `RemitoImportPanel.test.tsx` y `NuevoProductoForm.test.tsx` (`../../actions`).

---

## 8. Registro de ejecución (Etapa 1)

- [x] **Paso 1** (`c03908a`): Eliminar `lib/dal/inventario/index.ts` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 2** (`ae1b0b5`): Mover `lib/inventario/*` (salvo `remito-pdf.server.ts`) a `lib/inventario/dominio/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 3** (`804721b`): Partir `actions.ts` en `_actions/{helpers,categorias,productos,items,ingresos}.ts` + tests — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4a** (`5ca15e8`): Mover componentes raíz de `inventario/` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4b** (`b6d454c`): Mover `categorias/CategoriasView.tsx` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4c** (`8f61cbb`): Mover `ficha/[qr]/*` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4d** (`a261714`): Mover `imprimir-etiquetas/*` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4e** (`3a0e305`): Mover `ingresos/**` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4f** (`cd76997`): Mover `productos/**` a `_components/` — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Paso 4g** (`619875c`): Mover `proveedores/**` a `_components/` (manteniendo `proveedores/actions.ts` sin mover) — no verificado individualmente; verificado en conjunto en `d1eaa61`.
- [x] **Comentario restaurado** (`d1eaa61`): Restaurar comentario sobre `addIngresoDetalleAction` en `_actions/ingresos.ts` — `pnpm gate`: OK (exit 0; typecheck: OK; lint: OK, 0 errors, 22 warnings; unit: OK, 174 files / 1634 tests).
