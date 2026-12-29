# Spec — numero-regla / precios

**Change**: `numero-regla` · **Requisitos**: `REQ-NR-01…04` · **Decisiones**: `DR-NR-01…10`

**Estado**: aprobada por la persona el 2026-12-29, con las correcciones de su revisión (`DR-NR-08…10`).

Pedido de la persona: ver en la tabla de `/precios` el número de la regla con la que se
calculó cada precio, a la izquierda de "Margen", y que al tocarlo lleve a esa regla.

Decisiones:
- `DR-NR-01` (persona): en la tabla de `/precios` va solo el número, con link, a la izquierda de "Margen".
- `DR-NR-02` (propuesta): una sola serie por tienda (`1, 2, 3…`) para margen, descuento y recargo.
- `DR-NR-03` (persona): las existentes se numeran por `created_at`, `id_regla`, **incluidas las dadas de baja**. Una baja conserva su número y no se reutiliza, así que la lista de activas tiene saltos.
- `DR-NR-04` (propuesta): la tabla muestra la regla **aplicada** (`producto.id_regla_margen_aplicada`), que es la que explica el precio y el margen de esa fila, no la que le tocaría si el precio está pendiente.
- `DR-NR-05` (propuesta): `id_regla` sigue siendo la identidad y la que viaja en la URL.
- `DR-NR-06` (propuesta): el nombre de la regla en `/precios/control` pasa a ser link. Ahí se sigue mostrando la regla que corresponde hoy, sin número.
- `DR-NR-07` (propuesta): si la regla aplicada está dada de baja, el número se ve sin link y con la aclaración "dada de baja".
- `DR-NR-08` (revisión): el link lleva `?from=` con la URL de origen y sus filtros; "Volver" en Reglas usa `safeBackHref`, con `/precios` por defecto.
- `DR-NR-09` (revisión): `?regla=` elige la fila a resaltar y el ancla `#regla-<id>` lleva la vista hasta ella, como el `#ganancia` existente.
- `DR-NR-10` (revisión): `?regla=` sale de la URL al cambiar un filtro o al dar de baja esa regla, para que el aviso no quede pegado.

## 1. Requisitos

### REQ-NR-01 — Número correlativo, único e inmutable por tienda

`regla_precio.numero integer not null check (numero > 0)`, único por `(id_tenant, numero)`.
Lo MUST asignar un trigger `BEFORE INSERT OR UPDATE` (`SECURITY INVOKER`) desde el contador
`interno.regla_numero_seq`, con el mismo mecanismo que `venta.numero` (00189).

- **Feliz**: la primera regla de una tienda recibe `1`; las siguientes, `2, 3…` sin importar el tipo.
- **N1**: un `numero` enviado en el `INSERT` se ignora; un `UPDATE` que lo cambia → `regla-numero-inmutable`.
- **N2**: dos tiendas tienen series independientes y ninguna lee ni altera el contador ajeno.
- **N3**: módulo apagado: no aplica, `precios` no agrega una guarda nueva; rige la de `sp_create_regla_precio`.
- **N4**: dos altas simultáneas reciben números distintos; un alta que falla no gasta número; dar de baja una regla conserva el suyo.

### REQ-NR-02 — Numeración de las reglas existentes

La migración MUST numerar todas las reglas de cada tienda por `created_at asc, id_regla asc`,
sin modificar `updated_at` (`regla_precio_touch` deshabilitado durante el backfill), y dejar el
contador en el máximo de cada tienda.

- **Feliz**: una tienda con N reglas queda numerada `1..N` y la próxima recibe `N + 1`.
- **N1–N3**: no aplica (ejecución única dentro de la migración).
- **N4**: una tienda sin reglas no tiene fila en el contador y su primera regla recibe `1`.

### REQ-NR-03 — Columna "Regla" en la tabla de `/precios`

Entre "Ganancia u." y "Margen" MUST haber una columna "Regla" con el número solo, que lleva a
`/precios/reglas?regla=<id_regla>&from=<url de origen>#regla-<id_regla>`.

- **Feliz**: producto con regla activa → `12` con link.
- **N1**: usuario sin `precios.ver_margenes` → no ve la tabla, como hoy; la RLS no le devuelve número ni id.
- **N2**: producto de otra tienda → 0 filas.
- **N3**: producto sin regla aplicada → "—".
- **N4**: regla aplicada dada de baja → `12` sin link y "dada de baja" debajo.

### REQ-NR-04 — Llegar a la regla en `/precios/reglas`

Cada fila MUST mostrar su número en la primera columna, "N°". Con `?regla=<id>` la página MUST
resaltar esa fila, que tiene el ancla `regla-<id>`. "Volver" MUST regresar a `?from=`.

- **Feliz**: tocar `12` abre Reglas de precios, con la fila 12 a la vista y resaltada; "Volver" regresa a la misma página, filtros y búsqueda.
- **N1**: `?regla=` con un valor que no es UUID → se ignora.
- **N2**: regla inexistente, de otra tienda, de baja o no visible por permisos → "Esa regla ya no está activa o no la podés ver.", sin distinguir el caso.
- **N3**: con filtro de tipo o alcance activo y la regla fuera del resultado → "Esa regla no aparece con los filtros elegidos."
- **N4**: al cambiar un filtro o dar de baja esa regla, `regla` sale de la URL y no aparece ningún aviso.
- **N5**: `?from=` externo o inválido → "Volver" va a `/precios`.
- **N6**: el link de `/precios/control` cumple lo mismo y "Volver" regresa a Control con sus filtros.

## 2. Matriz de permisos

| Función | Operador con permiso | Operador sin permiso | Revendedora | Módulo apagado | Otro tenant |
| --- | --- | --- | --- | --- | --- |
| `rf_ganancia_por_producto` (tres columnas más) | filas propias | sin `ver_margenes`: número e id en `null` | 0 filas | como hoy | 0 filas |
| `interno.regla_numero_seq` (vía trigger) | ok con `precios.crear` | rechazo RLS (`42501`) | rechazo | como hoy | rechazo |

`sp_create_regla_precio` y `sp_baja_regla_precio` no se modifican.

## 3. Cifras financieras

No aplica: el número es una referencia. No cambia precios, costos, márgenes ni totales.

## 4. INVOKER contra RLS restrictiva

- `interno.tg_asignar_numero_regla()` es `INVOKER`. Inserta en `regla_precio` solo `sp_create_regla_precio` (exige `precios.crear`) y `service_role` en tests y E2E.
- `rf_ganancia_por_producto` sigue `INVOKER`. El `left join` a `regla_precio` pasa por `rlsp_regla_precio_select`: sin `ver_margenes` las columnas nuevas llegan en `null`. **Filtra por diseño.** `id_regla_aplicada` MUST salir de `regla_precio.id_regla`, nunca de `producto.id_regla_margen_aplicada`, que esa policy no protege.
- El contador lleva RLS por tenant, exclusión de revendedora y `precios.crear` en select, insert y update; delete en `false`.

## 5. Migraciones

- Una sola, con el siguiente número libre al implementar.
- Agrega columna, contador, backfill, restricciones y trigger. Cambia el retorno de `rf_ganancia_por_producto` (`id_regla_aplicada`, `numero_regla`, `regla_de_baja`): requiere `drop function` y volver a crearla con sus grants, partiendo de `pnpm sp:last`.
- El slug `regla-numero-inmutable` no llega a la UI: va en `SIN_MENSAJE` de `slugs-migraciones.test.ts`.
- `-- DOWN:` ejecutable, con el cuerpo anterior completo de la función.
- La aplica la persona. En la base oficial va **antes** de publicar el código.

## 6. Ubicación del código

| Archivo | Quién lo consume | Por qué va ahí |
| --- | --- | --- |
| `lib/precios/dominio/link-regla.ts` | `/precios`, `/precios/control`, `/precios/reglas` | Arma el link y elige el aviso: regla pura compartida por tres pantallas. |
| `app/(app)/precios/_components/ReglaLink.tsx` | `/precios`, `/precios/control` | Un solo módulo: el link a la regla con el mismo aspecto en las dos tablas. |

Columnas y resaltado van en los componentes existentes. Se actualiza `lib/ayuda/guia/precios.ts`.

## 7. Estado de los datos al 2026-12-29 (solo lectura)

Base oficial en la migración 00203; el repo local llega a la 00212.

| Tienda | Reglas | Activas | De baja | Productos activos | Con regla aplicada |
| --- | --- | --- | --- | --- | --- |
| A | 15 | 8 | 7 | 111 | 109 |
| B | 70 | 52 | 18 | 34 | 34 |

- Ninguna tienda tiene reglas con `created_at` repetido dentro del mismo tipo y alcance.
- Ningún producto activo tiene aplicada una regla de baja, vencida o inexistente.
