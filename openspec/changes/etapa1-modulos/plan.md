# Plan ETAPA 1 — Estructura de carpetas de los módulos restantes

> **Estado**: SOLO PLAN (sin mover, crear ni borrar archivos de código).
> **Alcance**: Todos los dominios DAL de `docs/modulos.md` excepto `inventario`/`proveedores` (`administracion`, `clientes`, `consignaciones`, `cuotas`, `gastos`, `precios`, `rendiciones`, `reportes`, `revendedoras`, `reservas`, `ventas`) más `plataforma` y `ayuda`.
> **Reglas fijas**:
> 1. `dominio/` = solo lógica pura (sin I/O, sin `server-only`, sin librerías de infraestructura, sin imports de `lib/dal`). Quien no cumpla queda donde está y va a la lista «infraestructura fuera de lugar, para 1b».
> 2. `aplicacion/` se crea vacía.
> 3. `actions.ts` de menos de 500 líneas no se mueve.
> 4. `'use server'` de más de 500 líneas con exports independientes se parte en `_actions/<agregado>.ts` con `guarded` local (`tests/server-actions-guarda.test.ts`) y `_actions/helpers.ts` sin `'use server'` y con `import 'server-only'`.
> 5. Componentes monolíticos (función principal > 500 líneas) no se parten: van a `NECESITA DESCOMPOSICIÓN`.
> 6. `_components/` es opcional y se ejecuta al final, en subsección separada por módulo.
> 7. Barrels `index.ts` puros se eliminan; `index.ts` con código se dividen por agrupación de funciones (< 500 líneas en `plataforma`).
> 8. Todos los `vi.mock(...)` con ruta literal se actualizan junto con cada movimiento.

---

## 0. Orden de ejecución, dependencias y clasificación de núcleo

### Orden recomendado (menor a mayor riesgo)

| Orden | Módulo | Justificación |
| --- | --- | --- |
| 1 | `gastos` | Sin `lib/gastos/`, sin barrel (0 importadores) y `actions.ts` < 500 líneas; solo `_components/` opcional. |
| 2 | `rendiciones` | Sin `lib/rendiciones/`, sin barrel (0 importadores) y `actions.ts` < 500 líneas; solo `_components/` opcional. |
| 3 | `consignaciones` | Sin `lib/consignaciones/`, sin barrel (0 importadores) y `actions.ts` < 500 líneas; 1 componente > 500 líneas anotado. |
| 4 | `reservas` | Sin ruta propia ni `lib/reservas/`; solo elimina `lib/dal/reservas/index.ts` (4 importadores en APIs de `consignaciones` y `ventas`). |
| 5 | `clientes` | `lib/clientes/actions.ts` es compartida y se queda; barrel con 0 importadores; 1 componente > 500 líneas anotado. |
| 6 | `reportes` | Mueve 4 archivos puros a `lib/reportes/dominio/` y elimina barrel con 1 importador (`app/(app)/reportes/page.tsx`). |
| 7 | `administracion` | Sin `lib/administracion/`; `actions.ts` < 500 líneas se queda; barrel con 0 importadores; 1 componente > 500 líneas anotado. |
| 8 | `cuotas` | Mueve 4 archivos puros a `lib/cuotas/dominio/`; `clientes` y `ventas` importan `@/lib/cuotas/*`. |
| 9 | `plataforma` | Divide `lib/dal/plataforma/index.ts` (514 líneas) y su test (766 líneas) en `< 500` líneas por archivo; 6 importadores + `vi.mock`. |
| 10 | `ayuda` | Mueve lógica pura a `lib/ayuda/dominio/` (excluye `config.ts` y `gemini.ts`), reemplaza `lib/dal/ayuda/index.ts` y `lib/ayuda/guia/index.ts`; `app/(app)/layout.tsx` importa `permisos`. |
| 11 | `precios` | Mueve 7 archivos a `lib/precios/dominio/`, parte `actions.ts` (604 líneas) en `_actions/*` con `guarded` local y actualiza 5 tests con `vi.mock`. |
| 12 | `ventas` | Mueve `lib/ventas/*` a `lib/ventas/dominio/`; alto acoplamiento con `reservas`, `cuotas`, `precios`, `clientes` y 3 componentes > 500 líneas (hasta 2451 líneas). |
| 13 | `revendedoras` | Máximo riesgo: absorbe `lib/comisiones/` en `dominio/`, divide `lib/dal/revendedoras/index.ts` (36 importadores en 6 módulos + portal `mi-cuenta`), y tiene `consignacion.ts` (841 líneas). |

### Dependencias cruzadas entre módulos

- **`cuotas` → `clientes`, `ventas`**: `lib/cuotas/{agrupar,generar-plan}` es importado por `app/(app)/clientes/[id]/{CuotasClienteView.tsx,page.tsx}` y `app/(app)/ventas/{nueva/NuevaVentaView.tsx,[id]/VentaDetalleView.tsx}`. Ejecutar `cuotas` antes de `ventas` (o actualizar esos 4 imports al mover `cuotas`).
- **`reservas` → `consignaciones`, `ventas`**: `lib/dal/reservas/index.ts` es importado por `app/api/consignaciones/lookup-item/route.ts` (+ `.test.ts`) y `app/api/ventas/lookup-item/route.ts` (+ `.test.ts`).
- **`reportes` → `components/reportes`**: `components/reportes/GraficoTendencia.tsx` importa `@/lib/reportes/mes`.
- **`ayuda` → `app/(app)/layout.tsx`**: importa `@/lib/ayuda/permisos`.
- **`revendedoras` → `administracion`, `inventario`, `precios`, `ayuda`, `mi-cuenta`, `tests/`**: `lib/dal/revendedoras/index.ts` tiene 36 importadores distribuidos en todos esos directorios; `lib/comisiones/` es importado por `app/(app)/revendedoras/comisiones/ReglasComisionView.tsx` y `tests/db/comisiones.test.ts`.
- **`clientes` → `ventas`**: `app/(app)/ventas/ClienteQuickCreate.tsx` importa `@/lib/clientes/actions` (no cambia de ruta).

### Núcleo compartido vs. módulo (clasificación con evidencia)

| Carpeta | Archivos (líneas) | Importadores (`app/`, `components/`, `lib/`, `tests/`) | Decisión |
| --- | --- | --- | --- |
| `lib/cobros` | `calcular-costo.ts` (146), `.test.ts` (230), `medios.ts` (21) | `precios/cuentas/*` (4) y `ventas/nueva/CobranzaPanel.tsx` (1) | **Núcleo** (compartido `precios` + `ventas`) |
| `lib/comisiones` | `resolver-comision.ts` (140), `.test.ts` (71), `__fixtures__/escalas.ts` (217) | `app/(app)/revendedoras/comisiones/ReglasComisionView.tsx` y `tests/db/comisiones.test.ts` | **`lib/revendedoras/dominio/`** (solo `revendedoras`) |
| `lib/cotizacion` | `bcra.ts` (97), `.test.ts` (262), `convertir.ts` (16), `.test.ts` (24) | `inventario/actions.ts`, `inventario/paginasSinBcra.test.ts`, `lib/dal/precios/cotizacion.ts` (+ `.test.ts`) | **Núcleo** (compartido `inventario` + `precios`, `bcra.ts` hace `fetch`) |
| `lib/etiquetas` | `ean13.ts` (50), `layout.ts` (200), `limites.ts` (64), `simbologias.ts` (119) + 3 tests | `administracion/*` (2), `inventario/*` (2), `components/etiquetas/*` (2), `lib/dal/etiquetas/*` (2), `lib/validation/etiquetas.ts`, `tests/db/etiquetas.test.ts` | **Núcleo** (compartido `administracion` + `inventario` + `components/etiquetas`) |
| `lib/acceso` | `whatsapp.ts` (22) | `components/acceso/CompartirAccesoModal.tsx` | **Núcleo** (soporte de componente compartido) |
| `lib/auth` | `actions.ts` (19) | `no-autorizado/page.tsx`, `app/(plataforma)/layout.tsx`, `app/(revendedora)/mi-cuenta/layout.tsx` (+ `.test.tsx`), `components/shell/SidebarClient.tsx` | **Núcleo** (`logoutAction` en `SIN_GUARDA` de `tests/server-actions-guarda.test.ts`) |
| `lib/export` | `descargarExcel.ts` (12), `excel.ts` (356), `.test.ts` (164) | `revendedoras/RevendedorasPanelView.tsx`, `app/api/ventas/export/route.ts`, `components/reportes/*` (3) | **Núcleo** (compartido `revendedoras` + `ventas` + `reportes`) |
| `lib/tenant` | `logo.ts` (51), `password.ts` (13), `subdominio.ts` (66) + 2 tests | `administracion/*` (2), `lib/dal/administracion`, `lib/dal/plataforma`, `lib/validation/{administracion,plataforma}` | **Núcleo** (compartido `administracion` + `plataforma` + `validation`) |
| `lib/design-tokens` | `dark.ts` (43), `tokens.ts` (55) + 2 tests | `tests/a11y/design-system-contrast.test.tsx` | **Núcleo** (sistema de diseño global) |

*(Allowlist `tests/server-actions-guarda.test.ts`: las 3 entradas de `SIN_GUARDA` — `lib/auth/actions.ts#logoutAction`, `app/(auth)/login/actions.ts#loginAction`, `app/(auth)/settings/password-actions.ts#changePasswordAction` — conservan su ruta; ninguna cambia.)*

---

## 1. Módulo GASTOS

> **Permiso**: `gastos` · **Dominio DAL**: `gastos`.

### 1.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/gastos/`: `gasto.ts` (273), `index.ts` (1) — barrel puro.
- `components/gastos/`: carpeta vacía (0 archivos).
- `app/(app)/gastos/`:
  - `actions.ts` (163), `layout.tsx` (23), `loading.tsx` (15), `page.tsx` (106)
  - `GastosTableClient.tsx` (185), `NuevaCategoriaGastoInline.tsx` (154), `NuevoGastoModalButton.tsx` (44), `PresupuestosMesTable.tsx` (110)
  - `nuevo/NuevoGastoForm.tsx` (168), `nuevo/page.tsx` (24)
  - `presupuestos/PresupuestosView.tsx` (245), `presupuestos/page.tsx` (25)

### 1.2 Árbol propuesto
- **Obligatorio**:
  - `lib/gastos/dominio/` (vacía), `lib/gastos/aplicacion/` (vacía)
  - `lib/dal/gastos/gasto.ts` (sin `index.ts`)
  - `app/(app)/gastos/actions.ts` (sin cambios, < 500 líneas)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/gastos/_components/{GastosTableClient,NuevaCategoriaGastoInline,NuevoGastoModalButton,PresupuestosMesTable}.tsx`
  - `app/(app)/gastos/nuevo/_components/NuevoGastoForm.tsx`
  - `app/(app)/gastos/presupuestos/_components/PresupuestosView.tsx`

### 1.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/gastos/index.ts` | *(eliminar)* | 0 |
| *(opcional)* `app/(app)/gastos/{GastosTableClient,NuevaCategoriaGastoInline,NuevoGastoModalButton,PresupuestosMesTable}.tsx` | `app/(app)/gastos/_components/*.tsx` | `gastos/page.tsx`, `NuevoGastoForm.tsx`, `GastosTableClient.tsx` |
| *(opcional)* `app/(app)/gastos/nuevo/NuevoGastoForm.tsx` | `app/(app)/gastos/nuevo/_components/NuevoGastoForm.tsx` | `gastos/nuevo/page.tsx`, `NuevoGastoModalButton.tsx` |
| *(opcional)* `app/(app)/gastos/presupuestos/PresupuestosView.tsx` | `app/(app)/gastos/presupuestos/_components/PresupuestosView.tsx` | `gastos/presupuestos/page.tsx` |

### 1.4 Archivos de más de 500 líneas
- Ninguno.

### 1.5 Barrels
- `lib/dal/gastos/index.ts` (1 línea, barrel puro): **0 importadores**. Se elimina directo.

### 1.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/gastos/presupuestos/PresupuestosView.tsx:62-63` — paginación en memoria (`Math.ceil(visibles.length / PAGE_SIZE)`).
- `app/(app)/gastos/PresupuestosMesTable.tsx:52` — clamping visual de porcentaje gastado (`Math.min(p.gastado_pct ?? 0, 100)`).

### 1.7 Riesgos y tests sensibles a rutas
- Sin riesgos críticos ni `vi.mock(...)` afectados.

---

## 2. Módulo RENDICIONES

> **Permiso**: `rendiciones` · **Dominio DAL**: `rendiciones`.

### 2.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/rendiciones/`: `index.ts` (1) — barrel puro, `rendicion.ts` (160).
- `app/(app)/rendiciones/`:
  - `actions.ts` (97), `layout.tsx` (21), `loading.tsx` (13), `page.tsx` (113)
  - `nueva/NuevaRendicionView.tsx` (266), `nueva/page.tsx` (35)
  - `[id]/RendicionActions.tsx` (77), `[id]/page.tsx` (133)

### 2.2 Árbol propuesto
- **Obligatorio**:
  - `lib/rendiciones/dominio/` (vacía), `lib/rendiciones/aplicacion/` (vacía)
  - `lib/dal/rendiciones/rendicion.ts` (sin `index.ts`)
  - `app/(app)/rendiciones/actions.ts` (sin cambios, < 500 líneas)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/rendiciones/nueva/_components/NuevaRendicionView.tsx`
  - `app/(app)/rendiciones/[id]/_components/RendicionActions.tsx`

### 2.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/rendiciones/index.ts` | *(eliminar)* | 0 |
| *(opcional)* `app/(app)/rendiciones/nueva/NuevaRendicionView.tsx` | `app/(app)/rendiciones/nueva/_components/NuevaRendicionView.tsx` | `rendiciones/nueva/page.tsx` |
| *(opcional)* `app/(app)/rendiciones/[id]/RendicionActions.tsx` | `app/(app)/rendiciones/[id]/_components/RendicionActions.tsx` | `rendiciones/[id]/page.tsx` |

### 2.4 Archivos de más de 500 líneas
- Ninguno.

### 2.5 Barrels
- `lib/dal/rendiciones/index.ts` (1 línea, barrel puro): **0 importadores**. Se elimina directo.

### 2.6 Reglas fuera del dominio (solo relevamiento)
- Ninguna relevante detectada en etapa 1.

### 2.7 Riesgos y tests sensibles a rutas
- Sin riesgos ni `vi.mock(...)` afectados.

---

## 3. Módulo CONSIGNACIONES

> **Permiso**: `consignaciones` · **Dominio DAL**: `consignaciones`.

### 3.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/consignaciones/`: `consignacion.ts` (323), `index.ts` (1) — barrel puro.
- `app/api/consignaciones/`: `items-elegibles/route.ts` (38), `lookup-item/route.ts` (110), `lookup-item/route.test.ts` (144).
- `app/(app)/consignaciones/`:
  - `actions.ts` (185), `layout.tsx` (21), `loading.tsx` (13), `page.tsx` (163), `ConsignacionesTableClient.tsx` (218)
  - `nueva/NuevaConsignacionForm.tsx` (486), `nueva/page.tsx` (35)
  - `[id]/ConsignacionDetalleView.tsx` (512), `[id]/page.tsx` (58)

### 3.2 Árbol propuesto
- **Obligatorio**:
  - `lib/consignaciones/dominio/` (vacía), `lib/consignaciones/aplicacion/` (vacía)
  - `lib/dal/consignaciones/consignacion.ts` (sin `index.ts`)
  - `app/(app)/consignaciones/actions.ts` (sin cambios, < 500 líneas)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/consignaciones/_components/ConsignacionesTableClient.tsx`
  - `app/(app)/consignaciones/nueva/_components/NuevaConsignacionForm.tsx`
  - `app/(app)/consignaciones/[id]/_components/ConsignacionDetalleView.tsx`

### 3.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/consignaciones/index.ts` | *(eliminar)* | 0 |
| *(opcional)* `app/(app)/consignaciones/ConsignacionesTableClient.tsx` | `app/(app)/consignaciones/_components/ConsignacionesTableClient.tsx` | `consignaciones/page.tsx` |
| *(opcional)* `app/(app)/consignaciones/nueva/NuevaConsignacionForm.tsx` | `app/(app)/consignaciones/nueva/_components/NuevaConsignacionForm.tsx` | `consignaciones/nueva/page.tsx` |
| *(opcional)* `app/(app)/consignaciones/[id]/ConsignacionDetalleView.tsx` | `app/(app)/consignaciones/[id]/_components/ConsignacionDetalleView.tsx` | `consignaciones/[id]/page.tsx` |

### 3.4 Archivos de más de 500 líneas
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/consignaciones/[id]/ConsignacionDetalleView.tsx` (512 líneas) — función principal `ConsignacionDetalleView`: líneas 54–512.

### 3.5 Barrels
- `lib/dal/consignaciones/index.ts` (1 línea, barrel puro): **0 importadores**. Se elimina directo.

### 3.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/consignaciones/nueva/NuevaConsignacionForm.tsx:235` — clamping de cantidad devolución (`Math.max(0, Math.min(max, Math.floor(nueva)))`).

### 3.7 Riesgos y tests sensibles a rutas
- `app/api/consignaciones/lookup-item/route.test.ts` mockea `@/lib/dal/reservas` (se actualiza al ejecutar el módulo `reservas`).

---

## 4. Módulo RESERVAS

> **Permiso**: `ventas` (`docs/modulos.md`) · **Dominio DAL**: `reservas`.

### 4.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/reservas/`: `index.ts` (1) — barrel puro, `reserva.ts` (178), `reserva.test.ts` (68).
- `app/(app)/ventas/reservas/`: *(rutas viven bajo `ventas/` — ver sección Ventas)* `page.tsx` (28), `ReservasClient.tsx` (123), `nueva/page.tsx` (29), `nueva/NuevaReservaView.tsx` (539), `[id]/page.tsx` (104), `[id]/ReservaDetalleActions.tsx` (49).

### 4.2 Árbol propuesto
- `lib/reservas/dominio/` (vacía), `lib/reservas/aplicacion/` (vacía).
- `lib/dal/reservas/reserva.ts` (+ `.test.ts`) (sin `index.ts`).

### 4.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/reservas/index.ts` | *(eliminar)* | 4 archivos (`app/api/consignaciones/lookup-item/route.ts` + `.test.ts`, `app/api/ventas/lookup-item/route.ts` + `.test.ts`, incluyendo `vi.mock('@/lib/dal/reservas')` en ambos tests) |

### 4.4 Archivos de más de 500 líneas
- *(Listados en sección Ventas: `app/(app)/ventas/reservas/nueva/NuevaReservaView.tsx`)*

### 4.5 Barrels
- `lib/dal/reservas/index.ts` (1 línea, barrel puro): **4 importadores** (2 routes + 2 `vi.mock` en tests). Reemplazar `@/lib/dal/reservas` por `@/lib/dal/reservas/reserva` y eliminar `index.ts`.

### 4.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/ventas/reservas/nueva/NuevaReservaView.tsx:62` — vencimiento por defecto `+3 días` (`d.setDate(d.getDate() + 3)`).

### 4.7 Riesgos y tests sensibles a rutas
- **`vi.mock('@/lib/dal/reservas')`** en `app/api/consignaciones/lookup-item/route.test.ts:43` y `app/api/ventas/lookup-item/route.test.ts:49`.

---

## 5. Módulo CLIENTES

> **Permiso**: `ventas` (`docs/modulos.md`) · **Dominio DAL**: `clientes`.

### 5.1 Árbol actual del módulo (líneas medidas)
- `lib/clientes/`: `actions.ts` (61) — Server Action compartida (`clientes` y `ventas`).
- `lib/dal/clientes/`: `cliente.ts` (122), `index.ts` (1) — barrel puro.
- `components/clientes/`: `ClienteFields.tsx` (111) — solo usado dentro de `app/(app)/clientes/` (2 archivos).
- `app/(app)/clientes/`:
  - `actions.ts` (140), `layout.tsx` (23), `loading.tsx` (13), `page.tsx` (49)
  - `ClientesTable.tsx` (204), `EditarClienteModal.tsx` (129), `NuevoClienteModalButton.tsx` (35)
  - `nuevo/NuevoClienteForm.tsx` (80), `nuevo/page.tsx` (18)
  - `[id]/ClienteDetalleView.tsx` (172), `[id]/CuotasClienteView.tsx` (638), `[id]/page.tsx` (121)

### 5.2 Árbol propuesto
- **Obligatorio**:
  - `lib/clientes/dominio/` (vacía), `lib/clientes/aplicacion/` (vacía), `lib/clientes/actions.ts` (sin cambios).
  - `lib/dal/clientes/cliente.ts` (sin `index.ts`).
  - `app/(app)/clientes/actions.ts` (sin cambios, < 500 líneas).
- **Opcional (`_components/`, al final)**:
  - `app/(app)/clientes/_components/{ClientesTable,EditarClienteModal,NuevoClienteModalButton,ClienteFields}.tsx`
  - `app/(app)/clientes/nuevo/_components/NuevoClienteForm.tsx`
  - `app/(app)/clientes/[id]/_components/{ClienteDetalleView,CuotasClienteView}.tsx`

### 5.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/clientes/index.ts` | *(eliminar)* | 0 |
| *(opcional)* `components/clientes/ClienteFields.tsx` | `app/(app)/clientes/_components/ClienteFields.tsx` | 2 (`EditarClienteModal.tsx`, `NuevoClienteForm.tsx`) |
| *(opcional)* `app/(app)/clientes/{ClientesTable,EditarClienteModal,NuevoClienteModalButton}.tsx` | `app/(app)/clientes/_components/*.tsx` | `clientes/page.tsx`, `ClientesTable.tsx` |
| *(opcional)* `app/(app)/clientes/nuevo/NuevoClienteForm.tsx` | `app/(app)/clientes/nuevo/_components/NuevoClienteForm.tsx` | `clientes/nuevo/page.tsx`, `NuevoClienteModalButton.tsx` |
| *(opcional)* `app/(app)/clientes/[id]/{ClienteDetalleView,CuotasClienteView}.tsx` | `app/(app)/clientes/[id]/_components/*.tsx` | `clientes/[id]/page.tsx` |

### 5.4 Archivos de más de 500 líneas
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/clientes/[id]/CuotasClienteView.tsx` (638 líneas) — función principal `CuotasClienteView`: líneas 53–595.

### 5.5 Barrels
- `lib/dal/clientes/index.ts` (1 línea, barrel puro): **0 importadores**. Se elimina directo.

### 5.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/clientes/[id]/CuotasClienteView.tsx:597-619` — `coincide` y `esDeuda` (reglas de estado y filtrado de cuotas en vista de cliente).

### 5.7 Riesgos y tests sensibles a rutas
- `lib/clientes/actions.ts` es importado por `app/(app)/ventas/ClienteQuickCreate.tsx`; no moverlo.

---

## 6. Módulo REPORTES

> **Permiso**: `reportes` · **Dominio DAL**: `reportes`.

### 6.1 Árbol actual del módulo (líneas medidas)
- `lib/reportes/`: `bloques.ts` (49), `bloques.test.ts` (137), `mes.ts` (19), `mes.test.ts` (43).
- `lib/dal/reportes/`: `finanzas.ts` (164), `finanzas.test.ts` (174), `index.ts` (3) — barrel puro, `reportes.ts` (162), `revendedoras.ts` (101).
- `components/reportes/`: 13 archivos (`BloqueCobrar.tsx` 64, `BloqueError.tsx` 27, `BloqueGanancia.tsx` 120, `BloqueGastos.tsx` 96, `BloqueMercaderia.tsx` 75, `BloqueMovimientoPlata.tsx` 114, `BloqueProveedores.tsx` 46, `BloqueRanking.tsx` 142, `BloqueResumen.tsx` 69, `BloqueRevendedoras.tsx` 232, `GraficoTendencia.tsx` 180, `VariacionBadge.tsx` 35, `reportes.test.tsx` 256) — consumidos solo por `app/(app)/reportes/page.tsx`.
- `app/(app)/reportes/`: `error.tsx` (28), `layout.tsx` (21), `loading.tsx` (38), `page.tsx` (220).

### 6.2 Árbol propuesto
- **Obligatorio**:
  - `lib/reportes/dominio/`: `mes.ts` (+ `.test.ts`)
  - `lib/reportes/aplicacion/` (vacía)
  - `lib/reportes/bloques.ts` (+ `.test.ts`) — **se queda fuera de `dominio/`** (Regla 1: importa `../dal/guard` y `../dal/session`; candidato a `aplicacion/` en 1b).
  - `lib/dal/reportes/`: `finanzas.ts` (+ `.test.ts`), `reportes.ts`, `revendedoras.ts` (sin `index.ts`)
  - `components/reportes/*` — **sin cambios** (`_components/` es solo para componentes que ya están dentro de `app/`).

### 6.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/reportes/mes.ts` (+ `.test.ts`) | `lib/reportes/dominio/mes.ts` (+ `.test.ts`) | 1 (`components/reportes/GraficoTendencia.tsx`) |
| `lib/dal/reportes/index.ts` | *(eliminar)* | 1 (`app/(app)/reportes/page.tsx`) |

### 6.4 Archivos de más de 500 líneas
- Ninguno.

### 6.5 Barrels
- `lib/dal/reportes/index.ts` (3 líneas, barrel puro): **1 importador** (`app/(app)/reportes/page.tsx`). Se reemplaza por imports directos a `finanzas`, `reportes`, `revendedoras` y se elimina `index.ts`.

### 6.6 Infraestructura fuera de lugar (para etapa 1b) y reglas fuera del dominio
- **Infraestructura fuera de lugar (para 1b, Regla 1)**:
  - `lib/reportes/bloques.ts` (+ `.test.ts`) — importa `../dal/guard` (`hasModuleAccess`) y `../dal/session` (candidato a `aplicacion/`).
- **Reglas fuera del dominio (solo relevamiento)**:
  - `app/(app)/reportes/page.tsx:70` — chequeo directo de módulo (`session.modulosHabilitados.includes('gastos')`) en lugar de `capacidades(...)`.

### 6.7 Riesgos y tests sensibles a rutas
- `vitest.config.mts` incluye `lib/reportes/**`; no requiere cambios al mover a `lib/reportes/dominio/`.

---

## 7. Módulo ADMINISTRACIÓN

> **Permiso**: `administracion` · **Dominio DAL**: `administracion`.

### 7.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/administracion/`: `acceso.ts` (38), `administracion.ts` (325), `administracion.test.ts` (33), `index.ts` (1) — barrel puro.
- `components/administracion/`: `PermisosEditor.tsx` (138), `PermisosEditor.test.tsx` (100) — solo usado por `RolesModal.tsx`.
- `app/(app)/administracion/`:
  - `achicarLogo.ts` (48), `actions.ts` (358), `actions.test.ts` (312), `layout.tsx` (25), `loading.tsx` (86), `page.tsx` (77)
  - `CambiarPasswordCard.tsx` (110) (+ `.test.tsx` 29), `ConfiguracionEtiquetasCard.tsx` (293) (+ `.test.tsx` 103), `ConfiguracionLogoCard.tsx` (182) (+ `.test.tsx` 31), `PlantillasEtiquetaCard.tsx` (590) (+ `.test.tsx` 213), `RolesModal.tsx` (335) (+ `.test.tsx` 26), `TarjetaAcceso.tsx` (24)
  - `auditoria/AuditoriaView.tsx` (158), `auditoria/page.tsx` (49)
  - `usuarios/actions.ts` (25), `usuarios/InvitarUsuarioModalButton.tsx` (64), `usuarios/page.tsx` (38), `usuarios/revendedorasLibres.ts` (45), `usuarios/UsuariosView.tsx` (270)
  - `usuarios/nuevo/InvitarUsuarioForm.tsx` (213), `usuarios/nuevo/page.tsx` (28)

### 7.2 Árbol propuesto
- **Obligatorio**:
  - `lib/administracion/dominio/` (vacía), `lib/administracion/aplicacion/` (vacía)
  - `lib/dal/administracion/`: `acceso.ts`, `administracion.ts` (+ `.test.ts`) (sin `index.ts`)
  - `app/(app)/administracion/actions.ts` y `usuarios/actions.ts` (sin cambios, < 500 líneas)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/administracion/_components/`: las 6 cards/modales (+ sus tests) + `PermisosEditor.tsx` (+ `.test.tsx`)
  - `app/(app)/administracion/auditoria/_components/AuditoriaView.tsx`
  - `app/(app)/administracion/usuarios/_components/{InvitarUsuarioModalButton,UsuariosView}.tsx`
  - `app/(app)/administracion/usuarios/nuevo/_components/InvitarUsuarioForm.tsx`

### 7.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/administracion/index.ts` | *(eliminar)* | 0 |
| *(opcional)* `components/administracion/PermisosEditor.tsx` (+ `.test.tsx`) | `app/(app)/administracion/_components/PermisosEditor.tsx` (+ `.test.tsx`) | 1 (`RolesModal.tsx`) |
| *(opcional)* cards/modales de `app/(app)/administracion/*.tsx` (+ `.test.tsx`) | `app/(app)/administracion/_components/*.tsx` | `administracion/page.tsx`, `RolesModal.tsx`, `PlantillasEtiquetaCard.test.tsx`, `ConfiguracionEtiquetasCard.test.tsx` |
| *(opcional)* `auditoria/AuditoriaView.tsx`, `usuarios/*.tsx`, `usuarios/nuevo/InvitarUsuarioForm.tsx` | respectivas carpetas `_components/` | `auditoria/page.tsx`, `usuarios/page.tsx`, `usuarios/nuevo/page.tsx`, `InvitarUsuarioModalButton.tsx` |

### 7.4 Archivos de más de 500 líneas
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/administracion/PlantillasEtiquetaCard.tsx` (590 líneas) — función principal `PlantillasEtiquetaCard`: líneas 71–590.

### 7.5 Barrels
- `lib/dal/administracion/index.ts` (1 línea, barrel puro): **0 importadores**. Se elimina directo.

### 7.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/administracion/auditoria/page.tsx:22` — cálculo de fin de día inclusivo (`setHours(23, 59, 59, 999)`).
- `app/(app)/administracion/ConfiguracionEtiquetasCard.tsx:107-111` y `PlantillasEtiquetaCard.tsx:175,189-190,210-211` — redondeo a 2 decimales de medidas en mm.

### 7.7 Riesgos y tests sensibles a rutas
- Si se ejecuta `_components/` opcional, actualizar los mocks relativos `vi.mock('./actions')` en `ConfiguracionEtiquetasCard.test.tsx` y `PlantillasEtiquetaCard.test.tsx` a `vi.mock('../actions')` (o `@/app/(app)/administracion/actions`).

---

## 8. Módulo CUOTAS

> **Permiso**: `ventas` (`docs/modulos.md`) · **Dominio DAL**: `cuotas`.

### 8.1 Árbol actual del módulo (líneas medidas)
- `lib/cuotas/`: `agrupar.ts` (136), `agrupar.test.ts` (215), `generar-plan.ts` (147), `generar-plan.test.ts` (250). *(Puros: sin DB, sin `Date.now()`, sin `server-only`.)*
- `lib/dal/cuotas/`: `cuota.ts` (362). *(Sin `index.ts`.)*
- `app/(app)/cuotas/`: `CuotasView.tsx` (253), `layout.tsx` (25), `loading.tsx` (26), `page.tsx` (98).

### 8.2 Árbol propuesto
- **Obligatorio**:
  - `lib/cuotas/dominio/`: `agrupar.ts` (+ `.test.ts`), `generar-plan.ts` (+ `.test.ts`)
  - `lib/cuotas/aplicacion/` (vacía)
  - `lib/dal/cuotas/cuota.ts` (sin cambios)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/cuotas/_components/CuotasView.tsx`

### 8.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/cuotas/agrupar.ts` (+ `.test.ts`) | `lib/cuotas/dominio/agrupar.ts` (+ `.test.ts`) | 2 (`app/(app)/clientes/[id]/CuotasClienteView.tsx`, `app/(app)/clientes/[id]/page.tsx`) |
| `lib/cuotas/generar-plan.ts` (+ `.test.ts`) | `lib/cuotas/dominio/generar-plan.ts` (+ `.test.ts`) | 2 (`app/(app)/ventas/nueva/NuevaVentaView.tsx`, `app/(app)/ventas/[id]/VentaDetalleView.tsx`) |
| *(opcional)* `app/(app)/cuotas/CuotasView.tsx` | `app/(app)/cuotas/_components/CuotasView.tsx` | 1 (`app/(app)/cuotas/page.tsx`) |

### 8.4 Archivos de más de 500 líneas
- Ninguno.

### 8.5 Barrels
- No tiene `index.ts`.

### 8.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/cuotas/CuotasView.tsx:233-244` — cálculo de atraso en días/semanas/meses respecto de hoy.

### 8.7 Riesgos y tests sensibles a rutas
- Afecta imports en `clientes` y `ventas`; actualizar los 4 archivos externos en el mismo commit del movimiento.

---

## 9. Módulo PLATAFORMA

> **Permiso**: `requireSuperAdmin` (`lib/dal/plataforma/guard.ts`) · **Dominio DAL**: `plataforma`.

### 9.1 Árbol actual del módulo (líneas medidas)
- `lib/dal/plataforma/`: `guard.ts` (97), `guard.test.ts` (319), `index.ts` (514) — con código, `index.test.ts` (766).
- `app/(plataforma)/`:
  - `layout.tsx` (72), `layout.test.tsx` (74)
  - `plataforma/`: `actions.ts` (220), `actions.test.ts` (349), `NuevoTenantModal.tsx` (309) (+ `.test.tsx` 137), `TenantsView.tsx` (257) (+ `.test.tsx` 202), `page.tsx` (56) (+ `.test.tsx` 160)
  - `plataforma/[id]/`: `HistorialTable.tsx` (195), `NuevoCargoModal.tsx` (120), `NuevoPagoModal.tsx` (152), `PaquetesCard.tsx` (65), `TenantDetalleView.tsx` (365) (+ `.test.tsx` 342), `page.tsx` (36) (+ `.test.tsx` 124)

### 9.2 Árbol propuesto (ejecutado)
- **Obligatorio**:
  - `lib/dal/plataforma/`:
    - `guard.ts` (+ `.test.ts`)
    - `slug-error.ts` (`MutationResult` exportado y `extraerSlugError`)
    - `tenants.ts` (382 líneas: `calcularPaquetesHabilitados` privada, `listarTenantsPaginado`, `obtenerTenantDetalle`, `togglePaquete`, `altaTenant`, `cambiarEstadoTenant`)
    - `movimientos.ts` (81 líneas: `registrarCargo`, `registrarPago`, `anularMovimiento`)
    - `plataforma.test.ts` (766 líneas, renombrado desde `index.test.ts` sin partir)
    - *(sin `index.ts`)*
  - `app/(plataforma)/plataforma/actions.ts` (imports nombrados desde `tenants` y `movimientos`, sin prefijo `dal.`)
- **Opcional (`_components/`, ejecutado)**:
  - `app/(plataforma)/plataforma/_components/{NuevoTenantModal,TenantsView}.tsx` (+ `.test.tsx`)
  - `app/(plataforma)/plataforma/[id]/_components/{HistorialTable,NuevoCargoModal,NuevoPagoModal,PaquetesCard,TenantDetalleView}.tsx` (+ `.test.tsx`)

### 9.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/dal/plataforma/index.ts` (514) | `lib/dal/plataforma/{tenants,movimientos}.ts` | 6 (`app/(plataforma)/plataforma/{actions,page,[id]/page}.ts*` + sus `.test.*`) |
| `lib/dal/plataforma/index.test.ts` (766) | `lib/dal/plataforma/{tenants,movimientos}.test.ts` | 0 externos |
| *(opcional)* componentes de `plataforma/` y `plataforma/[id]/` | `_components/` respectivos | `plataforma/page.tsx` (+ `.test.tsx`), `plataforma/[id]/page.tsx` (+ `.test.tsx`) |

### 9.4 Archivos de más de 500 líneas
- **PARTIBLE MOVIENDO / RENOMBRANDO (Regla 7)**:
  - `lib/dal/plataforma/index.ts` (514 líneas) → `tenants.ts` + `movimientos.ts` (ambos < 500 líneas).
  - `lib/dal/plataforma/index.test.ts` (766 líneas) → `tenants.test.ts` + `movimientos.test.ts` (ambos < 500 líneas).

### 9.5 Barrels
- `lib/dal/plataforma/index.ts` (con código, 514 líneas): **6 importadores** (incl. 4 `vi.mock('@/lib/dal/plataforma')` en `plataforma/actions.test.ts`, `plataforma/page.test.tsx`, `plataforma/[id]/page.test.tsx`, y 3 imports de producción). Se divide en `tenants.ts` y `movimientos.ts`.

### 9.6 Reglas fuera del dominio (solo relevamiento)
- `lib/dal/plataforma/index.ts:36-119` — `extraerSlugError` y `calcularPaquetesHabilitados` (lógica pura candidata a `lib/plataforma/dominio/` en etapa 1b).

### 9.7 Riesgos y tests sensibles a rutas
- **`vi.mock('@/lib/dal/plataforma')`** en `plataforma/actions.test.ts:23`, `plataforma/page.test.tsx:5`, `plataforma/[id]/page.test.tsx:12`.
- **`vi.mock('./TenantDetalleView')`** en `plataforma/[id]/page.test.tsx:16` y **`vi.mock('./TenantsView')`** en `plataforma/page.test.tsx:9` (si se aplica `_components/`).
- `tests/server-actions-guarda.test.ts` incluye `'lib/dal/plataforma/guard'` en `DAL_PREVIO_A_AUTORIZAR` (no cambia).

---

## 10. Módulo AYUDA

> **Permiso**: `ayuda.consultar` (`docs/modulos.md`) · **Dominio DAL**: `ayuda`.

### 10.1 Árbol actual del módulo (líneas medidas)
- `lib/ayuda/`:
  - Puros: `bm25.ts` (274) (+ `.test.ts` 186), `filtrar.ts` (24) (+ `.test.ts` 65), `normalizar.ts` (137) (+ `.test.ts` 85), `permisos.ts` (44) (+ `.test.ts` 66), `prompt.ts` (55) (+ `.test.ts` 94), `stopwords.ts` (64), `stream.ts` (140) (+ `.test.ts` 208), `tipos.ts` (44), `evaluacion.test.ts` (566), `imports.test.ts` (63).
  - `lib/ayuda/guia/`: `administracion.ts` (272), `ayuda.ts` (15), `cobertura.test.ts` (247), `consignaciones.ts` (204), `gastos.ts` (145), `index.ts` (22 — exporta `GUIA`), `inventario.ts` (642), `precios.ts` (444), `reportes.ts` (75), `revendedoras.ts` (192), `ventas.ts` (345).
  - Infraestructura (`server-only` / `@google/genai`): `config.ts` (66) (+ `.test.ts` 165), `gemini.ts` (307) (+ `.test.ts` 355).
- `lib/dal/ayuda/`: `cuota.ts` (28), `index.ts` (98) — con código, `index.test.ts` (347).
- `app/api/ayuda/chat/`: `compuertas.ts` (170), `route.ts` (260), `route.test.ts` (707).
- `app/(app)/ayuda/`: `actions.ts` (30), `actions.test.ts` (105), `PanelAyuda.tsx` (656), `PanelAyuda.test.tsx` (845).

### 10.2 Árbol propuesto (ejecutado)
- **Obligatorio**:
  - `lib/ayuda/dominio/`: `bm25.ts`, `filtrar.ts`, `normalizar.ts`, `permisos.ts`, `prompt.ts`, `stopwords.ts`, `stream.ts`, `tipos.ts` (+ sus `.test.ts`) y `evaluacion.test.ts`.
  - `lib/ayuda/guia/` (sin mover de carpeta, con `catalogo.ts` en lugar de `index.ts`).
  - `lib/ayuda/config.ts` (+ `.test.ts`), `lib/ayuda/gemini.ts` (+ `.test.ts`) e `imports.test.ts` — **se quedan fuera de `dominio/`** (Regla 1 / `__dirname`).
  - `lib/dal/ayuda/`: `cuota.ts`, `consultas.ts` (+ `consultas.test.ts`) (sin `index.ts`, sin re-export de `cuota`).
  - `app/(app)/ayuda/actions.ts` (import directo a `consultas`).
- **Opcional (`_components/`, ejecutado)**:
  - `app/(app)/ayuda/_components/PanelAyuda.tsx` (+ `.test.tsx`).

### 10.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/ayuda/{bm25,filtrar,normalizar,permisos,prompt,stopwords,stream,tipos}.ts` (+ tests) | `lib/ayuda/dominio/*.ts` (+ tests) | 6 (`PanelAyuda.tsx`, `app/(app)/layout.tsx`, `compuertas.ts`, `route.ts`, `route.test.ts`, `lib/types/administracion.test.ts`) |
| `lib/ayuda/guia/*` (`index.ts` → `catalogo.ts`) | `lib/ayuda/dominio/guia/*` | `route.ts`, `bm25.ts`, `evaluacion.test.ts` |
| `lib/dal/ayuda/index.ts` (+ `.test.ts`) | `lib/dal/ayuda/consultas.ts` (+ `.test.ts`) | 5 (`ayuda/actions.ts` + `.test.ts`, `compuertas.ts`, `route.ts`, `route.test.ts`) |
| *(opcional)* `app/(app)/ayuda/PanelAyuda.tsx` (+ `.test.tsx`) | `app/(app)/ayuda/_components/PanelAyuda.tsx` (+ `.test.tsx`) | 1 (`app/(app)/layout.tsx`) |

### 10.4 Archivos de más de 500 líneas
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/ayuda/PanelAyuda.tsx` (656 líneas) — función principal `PanelAyuda`: líneas 51–656.
- *(Solo datos/tests > 500 líneas, no funciones monolíticas)*: `lib/ayuda/guia/inventario.ts` (642), `lib/ayuda/evaluacion.test.ts` (566), `app/api/ayuda/chat/route.test.ts` (707), `app/(app)/ayuda/PanelAyuda.test.tsx` (845).

### 10.5 Barrels
- `lib/dal/ayuda/index.ts` (98 líneas, con código): renombrar a `consultas.ts` y mover su re-export de `cuota.ts` a imports directos en `compuertas.ts` / `route.ts` / `route.test.ts`.
- `lib/ayuda/guia/index.ts` (22 líneas, agrega `GUIA`): renombrar a `catalogo.ts` dentro de `lib/ayuda/dominio/guia/`.

### 10.6 Infraestructura fuera de lugar (para etapa 1b) y reglas fuera del dominio
- **Infraestructura fuera de lugar (Regla 1)**:
  - `lib/ayuda/config.ts` (66 líneas) — usa `import 'server-only'` y variables de entorno.
  - `lib/ayuda/gemini.ts` (307 líneas) — usa `import 'server-only'` y `@google/genai`.
- **Reglas fuera del dominio**:
  - `app/api/ayuda/chat/compuertas.ts:1-170` — orquestación de compuertas y cuota (candidata a `aplicacion/` en etapa 1b).

### 10.7 Riesgos y tests sensibles a rutas
- **`vi.mock('@/lib/dal/ayuda')`** en `app/(app)/ayuda/actions.test.ts:27` y `app/api/ayuda/chat/route.test.ts:43`.
- **`lib/ayuda/guia/cobertura.test.ts`** escanea `app/(app)/**/page.tsx`; no se ve afectado porque no se mueven `page.tsx`.
- **`lib/ayuda/imports.test.ts`**: actualizar ruta si hace referencia relativa a `config.ts`.

---

## 11. Módulo PRECIOS *(ejecutado — Lote D)*

> **Permiso**: `precios` · **Dominio DAL**: `precios`.

### 11.1 Árbol actual del módulo (líneas medidas)
- `lib/precios/`: `agrupar.ts` (51) (+ `.test.ts` 57), `conflictosRegla.ts` (73), `proyeccion.ts` (35) (+ `.test.ts` 74), `resolver-recargo.ts` (145), `vistaPreviaRegla.ts` (54). *(Todos puros.)*
- `lib/dal/precios/`: `cotizacion.ts` (288) (+ `.test.ts` 421), `cuotas.ts` (50), `index.ts` (3) — barrel puro, `recargo.ts` (111), `regla.ts` (162), `resolucion.ts` (188).
- `components/precios/`: `GuiaReglas.tsx` (237) — solo usado por `app/(app)/precios/reglas/nueva/page.tsx`.
- `app/(app)/precios/`:
  - `actions.ts` (604), `actions.test.ts` (171), `GananciaProyectadaClient.tsx` (126), `layout.tsx` (21), `loading.tsx` (38), `page.tsx` (136), `PlanesCuotasModal.tsx` (126)
  - `control/`: `ControlDePreciosView.tsx` (514) (+ `.test.tsx` 378), `page.tsx` (93) (+ `.test.tsx` 143)
  - `cotizacion/`: `actions.ts` (168) (+ `.test.ts` 222), `CotizacionView.tsx` (273) (+ `.test.tsx` 115), `page.tsx` (30), `revaluar.test.ts` (128)
  - `cuentas/`: `ArancelesPanel.tsx` (760), `CuentasView.tsx` (512), `page.tsx` (51), `RecargoForm.tsx` (218), `RecargosPanel.tsx` (240), `RetencionesFields.tsx` (73)
  - `reglas/`: `impactoEnUrl.ts` (15), `ImpactoReglaDialog.tsx` (254) (+ `.test.tsx` 234), `NuevaReglaForm.tsx` (448) (+ `.test.tsx` 86), `NuevaReglaModalButton.tsx` (208) (+ `.test.tsx` 90), `page.tsx` (64), `ReglasEnConflicto.tsx` (107), `reglasMargenVigentes.ts` (9), `ReglasView.tsx` (216), `nueva/NuevaReglaView.tsx` (157) (+ `.test.tsx` 91), `nueva/page.tsx` (65)

### 11.2 Árbol propuesto
- **Obligatorio**:
  - `lib/precios/dominio/`: `agrupar.ts` (+ `.test.ts`), `conflictosRegla.ts`, `proyeccion.ts` (+ `.test.ts`), `resolver-recargo.ts`, `vistaPreviaRegla.ts`
  - `lib/precios/aplicacion/` (vacía)
  - `lib/dal/precios/`: sin `index.ts`
  - `app/(app)/precios/_actions/` *(ejecutado en 3 archivos `'use server'` + `helpers.ts`)*:
    - `helpers.ts` (sin `'use server'`, `import 'server-only'`): `export type ActionResult`, `export type Guarded`
    - `reglas.ts` (`'use server'` + `guarded` local): `createReglaAction`, `bajaReglaAction`, `extenderVigenciaReglaAction`, `impactoReglaAction`, `aplicarReglaAction`, `recalcularPrecioAction`, `recalcularBatchAction`
    - `cuentas.ts` (`'use server'` + `guarded` local): `crearCuentaDestinoAction`, `actualizarCuentaDestinoAction`, `marcarCuentaPredeterminadaAction`, `crearArancelCobroAction`, `actualizarArancelCobroAction`, `cerrarVigenciaArancelAction`
    - `planes-cuotas.ts` (`'use server'` + `guarded` local): `crearPlanCuotasAction`, `setPlanCuotasActivoAction`, `crearRecargoCuotasAction`, `actualizarRecargoCuotasAction`, `cerrarVigenciaRecargoAction`
    - `reglas.test.ts` (renombrado desde `actions.test.ts`, actualizado a `./reglas`)
  - `app/(app)/precios/cotizacion/actions.ts` (sin cambios, 168 líneas)
- **Opcional (`_components/`, ejecutado)**:
  - `app/(app)/precios/_components/{GananciaProyectadaClient,PlanesCuotasModal}.tsx`
  - `app/(app)/precios/control/_components/ControlDePreciosView.tsx` (+ `.test.tsx`)
  - `app/(app)/precios/cotizacion/_components/CotizacionView.tsx` (+ `.test.tsx`)
  - `app/(app)/precios/cuentas/_components/{ArancelesPanel,CuentasView,RecargoForm,RecargosPanel,RetencionesFields}.tsx`
  - `app/(app)/precios/reglas/_components/{ImpactoReglaDialog,NuevaReglaForm,NuevaReglaModalButton,ReglasEnConflicto,ReglasView}.tsx` (+ tests; `components/precios/GuiaReglas.tsx` no se mueve) y `reglas/nueva/_components/NuevaReglaView.tsx` (+ `.test.tsx`)

### 11.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/precios/*` (7 archivos) | `lib/precios/dominio/*` | 7 (`ControlDePreciosView.tsx`, `control/page.tsx`, `NuevaReglaView.tsx`, `NuevaReglaForm.tsx`, `NuevaReglaModalButton.tsx`, `ReglasEnConflicto.tsx`, `reglasMargenVigentes.ts`) |
| `lib/dal/precios/index.ts` | *(eliminar)* | 0 |
| `app/(app)/precios/actions.ts` (604) | `app/(app)/precios/_actions/{helpers,reglas,planes-cuotas,recalculo,cuentas,aranceles,recargos}.ts` | 13 archivos (componentes de `precios/`, `control/`, `cuentas/`, `reglas/` y 5 `vi.mock` en tests) |
| `app/(app)/precios/actions.test.ts` | `app/(app)/precios/_actions/actions.test.ts` | 0 externos |
| *(opcional)* `components/precios/GuiaReglas.tsx` y vistas de `precios/**` | `_components/` respectivos | `page.tsx` y tests de cada subruta |

### 11.4 Archivos de más de 500 líneas
- **PARTIBLE MOVIENDO**: `app/(app)/precios/actions.ts` (604 líneas) → 6 archivos `'use server'` + `helpers.ts` en `_actions/`.
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/precios/cuentas/ArancelesPanel.tsx` (760 líneas) — función principal `ArancelesPanel`: líneas 49–748.
  - `app/(app)/precios/control/ControlDePreciosView.tsx` (514 líneas) — función principal `ControlDePreciosView`: líneas 31–492.
  - `app/(app)/precios/cuentas/CuentasView.tsx` (512 líneas) — función principal `CuentasView`: líneas 74–512.

### 11.5 Barrels
- `lib/dal/precios/index.ts` (3 líneas, barrel puro): **0 importadores**. Se elimina directo.

### 11.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/precios/cuentas/ArancelesPanel.tsx:749-759` — `retencionesDe` y `redondear` (cálculo de retenciones e IVA a 3 decimales).
- `app/(app)/precios/actions.ts:386,595` — `porcentajeValido` y `recargoValido` (validaciones de rango de negocio).

### 11.7 Riesgos y tests sensibles a rutas
- **`vi.mock('@/app/(app)/precios/actions')`** en `ImpactoReglaDialog.test.tsx:22`, `NuevaReglaForm.test.tsx:21`, `NuevaReglaModalButton.test.tsx:24`, `NuevaReglaView.test.tsx:25`, y **`vi.mock('../actions')`** en `ControlDePreciosView.test.tsx:25`.
- **`tests/server-actions-guarda.test.ts`**: cada archivo en `_actions/*.ts` con `'use server'` debe definir su `guarded` local (no importarlo de `helpers.ts`).

---

## 12. Módulo VENTAS *(ejecutado — Lote D)*

> **Permiso**: `ventas` · **Dominio DAL**: `ventas`.

### 12.1 Árbol actual del módulo (líneas medidas)
- `lib/ventas/`: `busqueda.ts` (72) (+ `.test.ts` 83), `periodo.ts` (45) (+ `.test.ts` 46).
- `lib/dal/ventas/`: `arancel.ts` (96), `comprobante.ts` (19), `cuenta-destino.ts` (129), `index.ts` (2) — barrel puro, `venta.ts` (444).
- `components/ventas/`: `carrito.ts` (38) (+ `.test.ts` 49), `SelectorTalleMulti.tsx` (239) — **compartidos** por `consignaciones`, `revendedoras`, `ventas` y `mi-cuenta` (no mover).
- `app/api/ventas/`: `descuentos-disponibles/route.ts` (38), `export/route.ts` (89), `lookup-item/route.ts` (247) (+ `.test.ts` 132), `stock-disponible/route.ts` (43) (+ `.test.ts` 63).
- `app/(app)/ventas/`:
  - `actions.ts` (252) (+ `.test.ts` 295), `BuscadorVentas.tsx` (114), `ClienteQuickCreate.tsx` (115), `layout.tsx` (21), `loading.tsx` (24), `page.tsx` (423), `TablaVentas.tsx` (78)
  - `nueva/`: `CobranzaPanel.tsx` (801), `NuevaVentaView.tsx` (2451), `page.tsx` (92)
  - `[id]/`: `page.tsx` (38), `VentaDetalleView.tsx` (896)
  - `reservas/`: `page.tsx` (28), `ReservasClient.tsx` (123), `nueva/NuevaReservaView.tsx` (539), `nueva/page.tsx` (29), `[id]/page.tsx` (104), `[id]/ReservaDetalleActions.tsx` (49)

### 12.2 Árbol propuesto
- **Obligatorio**:
  - `lib/ventas/dominio/`: `periodo.ts` (+ `.test.ts`) *(pendiente para 1b: `lib/ventas/busqueda.ts` (+ `.test.ts`) NO se movió porque usa `import type` de `lib/dal/inventario/codigo`, incumpliendo la regla 1; mover ese tipo a `lib/types/` en 1b antes de pasarlo a `dominio/`)*
  - `lib/ventas/aplicacion/` (vacía)
  - `lib/dal/ventas/`: `arancel.ts`, `comprobante.ts`, `cuenta-destino.ts`, `venta.ts` (sin `index.ts`)
  - `app/(app)/ventas/actions.ts` (sin cambios, 252 líneas)
  - `components/ventas/` (sin cambios: compartido entre 4 módulos)
- **Opcional (`_components/`, al final)**:
  - `app/(app)/ventas/_components/{BuscadorVentas,ClienteQuickCreate,TablaVentas}.tsx`
  - `app/(app)/ventas/nueva/_components/{CobranzaPanel,NuevaVentaView}.tsx`
  - `app/(app)/ventas/[id]/_components/VentaDetalleView.tsx`
  - `app/(app)/ventas/reservas/_components/ReservasClient.tsx`, `reservas/nueva/_components/NuevaReservaView.tsx`, `reservas/[id]/_components/ReservaDetalleActions.tsx`

### 12.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/ventas/busqueda.ts` (+ `.test.ts`) | `lib/ventas/dominio/busqueda.ts` (+ `.test.ts`) | 2 (`app/(app)/ventas/page.tsx`, `lib/dal/ventas/venta.ts`) |
| `lib/ventas/periodo.ts` (+ `.test.ts`) | `lib/ventas/dominio/periodo.ts` (+ `.test.ts`) | 2 (`app/(app)/ventas/page.tsx`, `app/api/ventas/export/route.ts`) |
| `lib/dal/ventas/index.ts` | *(eliminar)* | 0 |
| *(opcional)* componentes en `ventas/**` y `ventas/reservas/**` | `_components/` respectivos | `ventas/page.tsx`, `ventas/nueva/page.tsx`, `ventas/[id]/page.tsx`, `reservas/page.tsx`, `reservas/nueva/page.tsx`, `reservas/[id]/page.tsx` |

### 12.4 Archivos de más de 500 líneas
- **NECESITA DESCOMPOSICIÓN (no partir en esta etapa)**:
  - `app/(app)/ventas/nueva/NuevaVentaView.tsx` (2451 líneas) — función principal `NuevaVentaView`: líneas 123–2108.
  - `app/(app)/ventas/[id]/VentaDetalleView.tsx` (896 líneas) — función principal `VentaDetalleView`: líneas 51–871.
  - `app/(app)/ventas/nueva/CobranzaPanel.tsx` (801 líneas) — función principal `CobranzaPanel`: líneas 260–745.
  - `app/(app)/ventas/reservas/nueva/NuevaReservaView.tsx` (539 líneas) — función principal `NuevaReservaView`: líneas 44–539.

### 12.5 Barrels
- `lib/dal/ventas/index.ts` (2 líneas, barrel puro): **0 importadores**. Se elimina directo.

### 12.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/ventas/nueva/CobranzaPanel.tsx:64-259` — funciones puras de cobranza (`mediosDisponibles`, `cuentasPara`, `nuevoPago`, `planesDeCuenta`, `normalizarPagos`, `costoDePago`, `sumaPagos`, `cobranzaCuadra`).
- `app/(app)/ventas/nueva/NuevaVentaView.tsx:522,2427-2448` — cálculo de unidades libres (`stock_disponible - reservadas`), `esReasonDeReserva`, `enUnMes`, `redondear2`.

### 12.7 Riesgos y tests sensibles a rutas
- `vitest.config.mts` ya cubre `lib/ventas/**`; sin impacto al mover a `lib/ventas/dominio/`.
- `components/ventas/` no debe moverse dentro de `app/(app)/ventas/` porque lo importan `consignaciones`, `revendedoras` y `mi-cuenta`.

---

## 13. Módulo REVENDEDORAS *(ejecutado — Lote E)*

> **Permiso**: `revendedoras` (`ver_propio`, `vender` en portal `mi-cuenta`) · **Dominio DAL**: `revendedoras`.

### 13.1 Árbol actual del módulo (líneas medidas)
- `lib/comisiones/`: `resolver-comision.ts` (140) (+ `.test.ts` 71), `__fixtures__/escalas.ts` (217). *(Puro, solo usado por `revendedoras`.)*
- `lib/revendedoras/`: `actions.ts` (40) — Server Action compartida (`administracion` y `revendedoras`).
- `lib/dal/revendedoras/`: `comisiones.ts` (249), `consignacion.ts` (841) (+ `.test.ts` 471), `index.ts` (251) — con código, `liquidacion.ts` (330), `panel.ts` (184) (+ `.test.ts` 128), `portal.ts` (301), `slug-error.ts` (58) (+ `.test.ts` 70).
- `app/api/revendedoras/`: `lookup-item/route.ts` (84) (+ `.test.ts` 284).
- `app/(revendedora)/mi-cuenta/`: `actions.ts` (95) (+ `.test.ts` 288), `filtros.ts` (45), `layout.tsx` (90) (+ `.test.tsx` 96), `page.tsx` (111), `VenderBandAction.tsx` (21), `VenderModal.tsx` (425), `liquidaciones/{LiquidacionesRevendedoraView.tsx (113),page.tsx (105)}`, `stock/{page.tsx (73),StockRevendedoraView.tsx (107)}`, `ventas/{page.tsx (118),VentasRevendedoraView.tsx (298)}`.
- `app/(app)/revendedoras/`:
  - `actions.ts` (196) (+ `.test.ts` 318), `layout.tsx` (22) (+ `.test.tsx` 89), `page.tsx` (115), `permisos.ts` (22), `NuevaRevendedoraModalButton.tsx` (69), `RevendedorasFiltrosBar.tsx` (116), `RevendedorasPanelView.tsx` (300), `RevendedorasView.tsx` (68)
  - `comisiones/`: `actions.ts` (91) (+ `.test.ts` 167), `page.tsx` (30), `ReglasComisionView.tsx` (367)
  - `nuevo/`: `NuevaRevendedoraForm.tsx` (226), `page.tsx` (31)
  - `[id]/`: `ComisionPropiaCard.tsx` (350), `EditarRevendedoraForm.tsx` (198), `page.tsx` (47), `RevendedoraTabs.tsx` (47), `cuenta/page.tsx` (129), `en-poder/{ItemsEnPoderTable.tsx (44),page.tsx (82)}`, `ventas/{page.tsx (55),RevendedoraVentasTable.tsx (62)}`
  - `[id]/consignaciones/`: `actions.ts` (160) (+ `.test.ts` 217), `ConsignacionesRevendedoraTable.tsx` (92), `page.tsx` (74), `nueva/{NuevaConsignacionRevendedoraForm.tsx (498),page.tsx (51)}`, `[idConsignacion]/{ConsignacionRevendedoraDetalleView.tsx (472),page.tsx (39)}`
  - `[id]/devolucion/`: `actions.ts` (31) (+ `.test.ts` 74), `buscarEnPoder.ts` (45) (+ `.test.ts` 48), `DevolucionRevendedoraForm.tsx` (291), `page.tsx` (51)
  - `[id]/liquidaciones/`: `actions.ts` (115) (+ `.test.ts` 262), `LiquidacionesRevendedoraTable.tsx` (91), `page.tsx` (59), `nueva/{NuevaLiquidacionView.tsx (377),page.tsx (82)}`, `[idLiquidacion]/{LiquidacionDetalleView.tsx (184),page.tsx (45),PagoLiquidacionModal.tsx (150)}`

### 13.2 Árbol propuesto *(ejecutado)*
- **Obligatorio**:
  - `lib/revendedoras/dominio/`: `resolver-comision.ts` (+ `.test.ts`), `__fixtures__/escalas.ts` *(absorbe `lib/comisiones/`)*
  - `lib/revendedoras/aplicacion/` (vacía)
  - `lib/revendedoras/actions.ts` (sin cambios, compartida con `administracion`)
  - `lib/dal/revendedoras/`:
    - `revendedora.ts` (94 líneas: `listarRevendedoras`, `obtenerRevendedora`, `crearRevendedora`, `editarRevendedora`, `bajaRevendedora`)
    - `acceso.ts` (145 líneas: `inviteRevendedora`, `reactivarAccesoRevendedora` privada, `revocarAccesoRevendedora`)
    - `lookup.ts` (473 líneas: `lookupItemParaConsignacionRevendedora`, `lookupItemParaVentaRevendedora`, `getProductoParaLookup`, `motivosDeBloqueo`)
    - `consignacion.ts` (369 líneas: `listConsignacionesRevendedora`, `obtenerStockPorTenencia`, CRUD de consignaciones y devoluciones)
    - Resto sin cambios (`comisiones.ts`, `liquidacion.ts`, `panel.ts`, `portal.ts`, `slug-error.ts`) — **sin `index.ts`**.
  - Los 6 `actions.ts` (`revendedoras/`, `comisiones/`, `consignaciones/`, `devolucion/`, `liquidaciones/`, `mi-cuenta/`) se quedan en su lugar (< 500 líneas cada uno).
- **Opcional (`_components/`, ejecutado)**:
  - Mover componentes cliente de `app/(app)/revendedoras/**` y `app/(revendedora)/mi-cuenta/**` a sus respectivos `_components/`.

### 13.3 Tabla de movimientos

| Origen | Destino | Imports que cambian |
| --- | --- | --- |
| `lib/comisiones/*` (3 archivos) | `lib/revendedoras/dominio/*` | 2 (`ReglasComisionView.tsx`, `tests/db/comisiones.test.ts`) |
| `lib/dal/revendedoras/index.ts` (251) | `lib/dal/revendedoras/{revendedora,acceso}.ts` | **36 archivos** (en `administracion`, `inventario`, `precios`, `revendedoras`, `mi-cuenta`, `api/revendedoras`, `lib/dal/ayuda`, `lib/revendedoras/actions.ts`, `tests/`) |

### 13.4 Archivos de más de 500 líneas
- **PARTIDO EN LOTE E**:
  - `lib/dal/revendedoras/consignacion.ts` (841 → `lookup.ts` 473 + `consignacion.ts` 369).

### 13.5 Barrels
- `lib/dal/revendedoras/index.ts` (251 líneas, con código): **36 importadores**. Se divide en `revendedora.ts` (CRUD) y `acceso.ts` (invitación/reactivación/revocación).

### 13.6 Reglas fuera del dominio (solo relevamiento)
- `app/(app)/revendedoras/[id]/consignaciones/nueva/NuevaConsignacionRevendedoraForm.tsx:160` — clamping de cantidades (`Math.max(0, Math.min(max, Math.floor(nueva || 0)))`).
- `app/(revendedora)/mi-cuenta/filtros.ts:27` — normalización de paginación.

### 13.7 Riesgos y tests sensibles a rutas
- **`vi.mock('@/lib/dal/revendedoras')`** en **8 archivos de test**: `revendedoras/actions.test.ts`, `[id]/consignaciones/actions.test.ts`, `[id]/devolucion/actions.test.ts`, `[id]/liquidaciones/actions.test.ts`, `mi-cuenta/actions.test.ts`, `api/revendedoras/lookup-item/route.test.ts`, `tests/acc-42-revendedoras-actions.test.ts`, `tests/req-rv-mod-matrix.test.ts`. Cada uno debe actualizarse a `revendedora` / `acceso` / `consignacion` / `portal` según lo que mockee.
- `app/(app)/inventario/ficha/[qr]/page.test.tsx` y `paginasSinBcra.test.ts` también importan `@/lib/dal/revendedoras`: coordinar con la ejecución de `inventario`.

---

## 14. Violaciones vistas al pasar (solo relevamiento)

1. **Regla de capacidades (`docs/modulos.md`)**:
   - `app/(app)/reportes/page.tsx:70` usa `session.modulosHabilitados.includes('gastos')` directamente en lugar de `capacidades(...)`.
2. **Filtros / parámetros de URL fuera de `components/filtros/` y `FiltroPeriodo`**:
   - `app/(app)/precios/reglas/impactoEnUrl.ts:7` lee `window.location.search` con `new URLSearchParams(...)` directamente.
   - `app/(revendedora)/mi-cuenta/filtros.ts:39` construye `URLSearchParams` fuera de `components/filtros/`.
3. **SQL / Supabase fuera de `lib/dal/`**:
   - Ninguna nueva fuera de las excepciones documentadas en `AGENTS.md` (`app/(auth)/login/actions.ts`, `app/(auth)/settings/password-actions.ts`, `components/theming/persistThemePreference.ts`).
