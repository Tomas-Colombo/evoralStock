# Capas bajo `lib/<modulo>/`

Separa reglas puras, coordinación de pasos y acceso a datos para que cada pieza se pueda probar y cambiar sin arrastrar al resto.

## Qué va en cada capa

- **`lib/<modulo>/dominio/`**: lógica pura (cálculos, normalización, validaciones de negocio, decisiones). Sin `server-only`, sin `lib/dal`, sin `next/*`, `@supabase/*` ni `@google/genai`. Se testea directo sin mocks de red ni base de datos (`tests/arquitectura-dominio.test.ts`). Todo redondeo monetario y cálculo de porcentajes usa `lib/utils/redondeo.ts` (`redondearCentavos`, `porcentajeDe`); `app/`, `components/` y `lib/dal/` no redondean dinero a mano ni declaran helpers `redondear*` (`tests/arquitectura-redondeo.test.ts`).
- **`lib/<modulo>/aplicacion/`**: casos de uso que coordinan varios pasos (DAL + dominio + compensaciones/rollbacks). Empieza con `import 'server-only'`, sin `index.ts`. Recibe datos ya validados y devuelve `{ ok: true, data } | { ok: false, reason }`. Prohibido importar `next`, `react`, `@supabase/*`, `lib/dal/supabase*`, `app/` o `components/`, y prohibido llamar a `verifySession`, `requireModuleRole` o `requireSuperAdmin` (puede recibir `Session` y usar `hasModuleAccess`). Ni `lib/dal` ni `dominio/` importan `aplicacion/` (`tests/arquitectura-aplicacion.test.ts`).
- **`lib/dal/`**: único lugar que consulta Supabase o llama a `sp_*`.
- **Server Actions (`app/**`)**: autorizan (`requireModuleRole`), validan con Zod, llaman al caso de uso (o al DAL si es un solo paso) y ejecutan `revalidatePath` (`tests/server-actions-guarda.test.ts`).

## Ejemplo real: alta completa de ingreso

1. [`crearIngresoCompletoAction`](../app/(app)/inventario/_actions/ingresos.ts) autoriza (`inventario.crear` y `cargar_costos`), valida con Zod y revalida rutas al terminar.
2. [`crearIngresoCompleto`](../lib/inventario/aplicacion/crear-ingreso-completo.ts) coordina: normaliza líneas, convierte USD si aplica y llama a `spCrearIngresoCompleto`.
3. [`normalizarLineasRemito`](../lib/inventario/dominio/lineas-remito.ts) valida cantidades, talles y límites en memoria, sin tocar la base.
4. `lib/dal/inventario/ingreso.ts` ejecuta `sp_crear_ingreso_completo` en Supabase (creación de cabecera, importación de líneas y confirmación atómicas en una sola transacción).

## Cuándo NO crear un caso de uso

Si una Server Action solo autoriza, valida con Zod y hace **una sola llamada** al DAL más `revalidatePath` (ej. `updateProductoAction`, `crearRevendedoraAction`), no crees un archivo en `aplicacion/`: llamá al DAL directo desde la action.

## Excepción: `lib/ayuda`

`lib/ayuda` no tiene carpeta `aplicacion/` porque por invariante de aislamiento (`REQ-AYUDA-V2-14`, verificado en `lib/ayuda/imports.test.ts`) ningún archivo bajo `lib/ayuda/**` (salvo `config.ts` y tests) puede importar `lib/dal`. La decisión BM25 vive en [`lib/ayuda/dominio/recuperacion.ts`](../lib/ayuda/dominio/recuperacion.ts) y la coordinación con sesión y cuota vive en [`app/api/ayuda/chat/compuertas.ts`](../app/api/ayuda/chat/compuertas.ts).

## Módulos y prohibición de ciclos

Un módulo `<m>` bajo `lib/` agrupa todo lo que le pertenece por dominio, sin importar la carpeta: `lib/<m>/**`, `lib/<m>.ts`, `lib/dal/<m>/**`, `lib/dal/<m>.ts`, `lib/types/<m>.ts` y `lib/validation/<m>.ts` (`permisos` forma parte de `administracion`).

No se permiten dependencias circulares (ni siquiera de `import type`, re-exports o `import()` dinámicos) entre archivos de `app/`, `components/` y `lib/`, ni entre módulos de `lib/`. Lo controla [`tests/arquitectura-ciclos.test.ts`](../tests/arquitectura-ciclos.test.ts) sin excepciones.

## Puertas entre módulos

Un módulo de `lib/` no puede importar archivos internos de otro módulo: desde afuera (otro módulo o un neutral) solo se entra por `lib/<m>/publico.ts`, `lib/<m>/servidor.ts`, o los contratos `lib/types/<m>.ts` y `lib/validation/<m>.ts` (lo controla [`tests/arquitectura-puertas.test.ts`](../tests/arquitectura-puertas.test.ts) sin excepciones). Cada puerta usa solo re-exports con nombre, sin lógica propia ni `export *`, y expone únicamente lo que otro módulo o neutral consume; el propio módulo usa sus archivos directos.

Se separa en dos archivos porque `publico.ts` es puro y apto para el navegador (sin `lib/dal`, `server-only`, `next`, `@supabase` ni `aplicacion/`), mientras que `servidor.ts` empieza con `import 'server-only'` y re-exporta funciones del DAL para uso exclusivo del servidor. `app/` y `components/` quedan afuera porque son las capas consumidoras de la aplicación y necesitan importar directo tanto el DAL como el dominio para renderizar pantallas y ejecutar Server Actions.
