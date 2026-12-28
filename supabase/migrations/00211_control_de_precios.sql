-- Slice 6 de precios-regla-unica (REQ-PRE-06):
--   1. interno.fn_estado_precios: única fuente de motivo y tipo por producto activo.
--   2. interno.fn_control_precios_filtrados: filtros compartidos entre lista, resumen y aplicación.
--   3. rf_control_precios: listado paginado, ordenado y con total_count.
--   4. rf_resumen_aplicar_precios_filtrados y sp_aplicar_precios_filtrados ("Aplicar a todos" con huella).
--   5. sp_precios_resumen y rf_ganancia_por_producto consumiendo fn_estado_precios.
--   6. sp_marcar_precio_desactualizado_by_regla usa fn_resolver_reglas_margen en lote.
--
-- DOWN:
-- drop function if exists public.sp_aplicar_precios_filtrados(text, uuid, uuid, uuid, text, text, inet);
-- drop function if exists public.rf_resumen_aplicar_precios_filtrados(text, uuid, uuid, uuid, text);
-- drop function if exists public.rf_control_precios(text, uuid, uuid, uuid, text, integer, integer);
-- drop function if exists public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer);
-- drop function if exists interno.fn_control_precios_filtrados(uuid, text, uuid, uuid, uuid, text);
-- drop function if exists interno.fn_estado_precios(uuid);
--
-- create or replace function public.sp_precios_resumen()
-- returns table (
--   productos_activos integer,
--   desactualizados   integer,
--   sin_precio        integer,
--   con_regla         integer
-- ) language sql stable as $$
--   select
--     count(*)::integer,
--     count(*) filter (where p.precio_venta_desactualizado)::integer,
--     count(*) filter (where p.precio_venta is null)::integer,
--     count(*) filter (where p.id_regla_margen_aplicada is not null)::integer
--   from producto p
--   where p.id_tenant = auth_tenant_id()
--     and p.activo;
-- $$;
--
-- create or replace function public.sp_marcar_precio_desactualizado_by_regla(
--   p_id_regla uuid
-- ) returns integer language plpgsql as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_regla  regla_precio;
--   v_ids    uuid[];
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'crear'))
--     or (select auth_tiene_permiso('precios', 'eliminar'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   select * into v_regla from regla_precio
--    where id_regla = p_id_regla and id_tenant = v_tenant;
--   if v_regla.id_regla is null then return 0; end if;
--
--   if v_regla.tipo_regla <> 'margen' then return 0; end if;
--
--   if v_regla.fecha_baja is null then
--     select array_agg(p.id_producto)
--       into v_ids
--       from producto p
--      where p.id_tenant = v_tenant
--        and p.activo = true
--        and (select r.id_regla from resolver_regla_margen(p.id_producto) r) = v_regla.id_regla;
--   else
--     select array_agg(p.id_producto)
--       into v_ids
--       from producto p
--      where p.id_tenant = v_tenant
--        and p.activo = true
--        and (
--          p.id_regla_margen_aplicada = v_regla.id_regla
--          or p.precio_venta_desactualizado = true
--        );
--   end if;
--
--   return interno.fn_refrescar_marca_precio(v_tenant, v_ids);
-- end $$;

-- =====================================================================
-- 1. interno.fn_estado_precios(p_tenant)
-- =====================================================================

create or replace function interno.fn_estado_precios(
  p_tenant uuid
) returns table (
  id_producto                 uuid,
  motivo                      text,
  tipo                        text,
  estado                      text,
  costo_vigente               numeric,
  precio_venta                numeric,
  proyectado                  numeric,
  id_regla_margen_resuelta    uuid,
  id_regla_margen_aplicada    uuid,
  precio_venta_desactualizado boolean
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_ids   uuid[];
  v_ahora timestamptz := now();
begin
  if p_tenant is null then
    return;
  end if;

  select coalesce(array_agg(p.id_producto), '{}'::uuid[])
    into v_ids
    from producto p
   where p.id_tenant = p_tenant
     and p.activo = true;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with proj as (
    select
      fp.id_producto,
      fp.costo_vigente,
      fp.id_regla_margen_resuelta,
      fp.proyectado,
      fp.estado
    from interno.fn_precios_proyectados(p_tenant, v_ids) fp
  ),
  base as (
    select
      p.id_producto,
      fp.estado,
      case when fp.estado = 'sin-permiso' then null::numeric else fp.costo_vigente end as costo_vigente,
      p.precio_venta,
      fp.proyectado,
      case when fp.estado = 'sin-permiso' then null::uuid else fp.id_regla_margen_resuelta end as id_regla_margen_resuelta,
      p.id_regla_margen_aplicada,
      p.precio_venta_desactualizado,
      (
        fp.estado = 'calculado'
        and (p.precio_venta is null or round(p.precio_venta, 2) is distinct from round(fp.proyectado, 2))
      ) as difiere,
      r_apl.fecha_hasta as regla_aplicada_hasta,
      r_res.fecha_inicio as regla_resuelta_inicio,
      p.precio_venta_resuelto_at
    from producto p
    join proj fp
      on fp.id_producto = p.id_producto
    left join regla_precio r_apl
      on fp.estado <> 'sin-permiso'
     and r_apl.id_regla = p.id_regla_margen_aplicada
     and r_apl.id_tenant = p_tenant
    left join regla_precio r_res
      on fp.estado <> 'sin-permiso'
     and r_res.id_regla = fp.id_regla_margen_resuelta
     and r_res.id_tenant = p_tenant
   where p.id_tenant = p_tenant
     and p.activo = true
  ),
  clasificado as (
    select
      b.*,
      case
        when b.estado = 'sin-permiso' then
          case
            when b.precio_venta is null or b.precio_venta = 0 then 'sin-precio'
            when b.precio_venta_desactualizado then 'cambio'
            else null::text
          end
        when b.precio_venta is null or b.precio_venta = 0 then 'sin-precio'
        when b.difiere
         and b.regla_aplicada_hasta is not null
         and b.regla_aplicada_hasta < v_ahora then 'regla-vencio'
        when b.difiere
         and b.regla_resuelta_inicio is not null
         and b.regla_resuelta_inicio <= v_ahora
         and (b.precio_venta_resuelto_at is null or b.regla_resuelta_inicio > b.precio_venta_resuelto_at) then 'regla-empezo'
        when b.difiere or b.precio_venta_desactualizado then 'cambio'
        when b.costo_vigente is not null and b.precio_venta < b.costo_vigente then 'bajo-costo'
        when b.id_regla_margen_resuelta is null then 'sin-regla'
        else null::text
      end as motivo_calc
    from base b
  )
  select
    c.id_producto,
    c.motivo_calc as motivo,
    case
      when c.motivo_calc in ('sin-precio', 'regla-vencio', 'regla-empezo', 'cambio') then 'pendiente'
      when c.motivo_calc in ('bajo-costo', 'sin-regla') then 'aviso'
      else 'nada'
    end as tipo,
    c.estado,
    c.costo_vigente,
    c.precio_venta,
    c.proyectado,
    c.id_regla_margen_resuelta,
    c.id_regla_margen_aplicada,
    c.precio_venta_desactualizado
  from clasificado c;
end;
$$;

revoke all on function interno.fn_estado_precios(uuid) from public, anon;
grant execute on function interno.fn_estado_precios(uuid) to authenticated;

-- =====================================================================
-- 2. interno.fn_control_precios_filtrados: filtro único compartido
-- =====================================================================

create or replace function interno.fn_control_precios_filtrados(
  p_tenant       uuid,
  p_q            text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_id_regla     uuid default null,
  p_filtro       text default 'pendientes'
) returns table (
  id_producto                 uuid,
  id_categoria                uuid,
  nombre                      text,
  sku                         text,
  categoria_nombre            text,
  costo_vigente               numeric,
  precio_venta                numeric,
  precio_venta_resuelto_at    timestamptz,
  precio_venta_desactualizado boolean,
  regla_margen_nombre         text,
  id_regla_margen_resuelta    uuid,
  precio_proyectado           numeric,
  diferencia_pct              numeric,
  estado                      text,
  motivo                      text,
  tipo                        text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_q          text := nullif(trim(coalesce(p_q, '')), '');
  v_q_like     text;
  v_filtro     text := case
    when p_filtro in (
      'pendientes', 'sin-precio', 'regla-vencio', 'regla-empezo', 'cambio',
      'regla-no-aplicada', 'avisos', 'bajo-costo', 'sin-regla', 'todos'
    ) then p_filtro
    else 'pendientes'
  end;
begin
  if p_tenant is null
     or not (select auth_tiene_permiso('precios', 'ver'))
     or (select auth_revendedora_id() is not null) then
    return;
  end if;

  if v_q is not null then
    v_q_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select
    p.id_producto,
    p.id_categoria,
    p.nombre,
    p.sku,
    c.nombre as categoria_nombre,
    ep.costo_vigente,
    ep.precio_venta,
    p.precio_venta_resuelto_at,
    ep.precio_venta_desactualizado,
    case when ep.estado = 'sin-permiso' then null::text else rr.nombre end as regla_margen_nombre,
    ep.id_regla_margen_resuelta,
    ep.proyectado as precio_proyectado,
    case
      when ep.proyectado is not null and ep.precio_venta is not null and ep.precio_venta > 0
        then round(((ep.proyectado - ep.precio_venta) / ep.precio_venta * 100)::numeric, 2)
      else null::numeric
    end as diferencia_pct,
    ep.estado,
    ep.motivo,
    ep.tipo
  from interno.fn_estado_precios(p_tenant) ep
  join producto p
    on p.id_producto = ep.id_producto
   and p.id_tenant = p_tenant
  left join categoria c
    on c.id_categoria = p.id_categoria
   and c.id_tenant = p_tenant
  left join regla_precio rr
    on ep.estado <> 'sin-permiso'
   and rr.id_regla = ep.id_regla_margen_resuelta
   and rr.id_tenant = p_tenant
  where (p_id_producto is null or p.id_producto = p_id_producto)
    and (p_id_categoria is null or p.id_categoria = p_id_categoria)
    and (p_id_regla is null or ep.id_regla_margen_resuelta = p_id_regla)
    and (
      v_q_like is null
      or p.nombre ilike v_q_like escape '\'
      or coalesce(p.sku, '') ilike v_q_like escape '\'
      or coalesce(c.nombre, '') ilike v_q_like escape '\'
    )
    and (
      case v_filtro
        when 'todos' then true
        when 'pendientes' then ep.tipo = 'pendiente'
        when 'avisos' then ep.tipo = 'aviso'
        when 'regla-no-aplicada' then
          ep.estado = 'calculado'
          and (ep.precio_venta is null or round(ep.precio_venta, 2) is distinct from round(ep.proyectado, 2))
        else ep.motivo = v_filtro
      end
    );
end;
$$;

revoke all on function interno.fn_control_precios_filtrados(uuid, text, uuid, uuid, uuid, text) from public, anon;
grant execute on function interno.fn_control_precios_filtrados(uuid, text, uuid, uuid, uuid, text) to authenticated;

-- =====================================================================
-- 3. rf_control_precios: paginado y ordenado
-- =====================================================================

create or replace function public.rf_control_precios(
  p_q            text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_id_regla     uuid default null,
  p_filtro       text default 'pendientes',
  p_pagina       integer default 1,
  p_tamano       integer default 50
) returns table (
  id_producto                 uuid,
  id_categoria                uuid,
  nombre                      text,
  sku                         text,
  categoria_nombre            text,
  costo_vigente               numeric,
  precio_venta                numeric,
  precio_venta_resuelto_at    timestamptz,
  precio_venta_desactualizado boolean,
  regla_margen_nombre         text,
  id_regla_margen_resuelta    uuid,
  precio_proyectado           numeric,
  diferencia_pct              numeric,
  estado                      text,
  motivo                      text,
  tipo                        text,
  total_count                 bigint
)
language sql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
  select
    f.id_producto,
    f.id_categoria,
    f.nombre,
    f.sku,
    f.categoria_nombre,
    f.costo_vigente,
    f.precio_venta,
    f.precio_venta_resuelto_at,
    f.precio_venta_desactualizado,
    f.regla_margen_nombre,
    f.id_regla_margen_resuelta,
    f.precio_proyectado,
    f.diferencia_pct,
    f.estado,
    f.motivo,
    f.tipo,
    count(*) over() as total_count
  from interno.fn_control_precios_filtrados(
    auth_tenant_id(),
    p_q,
    p_id_producto,
    p_id_categoria,
    p_id_regla,
    p_filtro
  ) f
  order by f.categoria_nombre asc nulls last, f.nombre asc, f.id_producto asc
  limit greatest(1, least(coalesce(p_tamano, 50), 200))
  offset (greatest(1, coalesce(p_pagina, 1)) - 1) * greatest(1, least(coalesce(p_tamano, 50), 200));
$$;

revoke all on function public.rf_control_precios(text, uuid, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.rf_control_precios(text, uuid, uuid, uuid, text, integer, integer) to authenticated;

-- =====================================================================
-- 4. rf_resumen_aplicar_precios_filtrados y sp_aplicar_precios_filtrados
-- =====================================================================

create or replace function public.rf_resumen_aplicar_precios_filtrados(
  p_q            text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_id_regla     uuid default null,
  p_filtro       text default 'pendientes'
) returns table (
  total_pendientes         integer,
  suben                    integer,
  bajan                    integer,
  primer_precio            integer,
  sin_cambio_regla_o_costo integer,
  huella                   text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
    and not (select auth_revendedora_id() is not null)
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  return query
  with pend as (
    select
      f.id_producto,
      f.estado,
      f.precio_venta,
      f.precio_proyectado,
      coalesce(f.precio_venta, 0) as ant,
      case
        when f.estado = 'calculado' then f.precio_proyectado
        else coalesce(f.precio_venta, 0)
      end as nvo
    from interno.fn_control_precios_filtrados(
      v_tenant,
      p_q,
      p_id_producto,
      p_id_categoria,
      p_id_regla,
      p_filtro
    ) f
    where f.tipo = 'pendiente'
  )
  select
    count(*)::integer as total_pendientes,
    count(*) filter (
      where pend.estado = 'calculado'
        and pend.precio_venta is not null
        and pend.precio_venta > 0
        and round(pend.precio_proyectado, 2) > round(pend.precio_venta, 2)
    )::integer as suben,
    count(*) filter (
      where pend.estado = 'calculado'
        and pend.precio_venta is not null
        and pend.precio_venta > 0
        and round(pend.precio_proyectado, 2) < round(pend.precio_venta, 2)
    )::integer as bajan,
    count(*) filter (
      where pend.estado = 'calculado'
        and (pend.precio_venta is null or pend.precio_venta = 0)
    )::integer as primer_precio,
    count(*) filter (
      where pend.estado in ('sin-costo', 'sin-regla')
    )::integer as sin_cambio_regla_o_costo,
    interno.fn_huella_precios(
      coalesce(array_agg(pend.id_producto order by pend.id_producto), '{}'::uuid[]),
      coalesce(array_agg(pend.ant order by pend.id_producto), '{}'::numeric[]),
      coalesce(array_agg(pend.nvo order by pend.id_producto), '{}'::numeric[])
    ) as huella
  from pend;
end;
$$;

revoke all on function public.rf_resumen_aplicar_precios_filtrados(text, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.rf_resumen_aplicar_precios_filtrados(text, uuid, uuid, uuid, text) to authenticated;

create or replace function public.sp_aplicar_precios_filtrados(
  p_q            text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_id_regla     uuid default null,
  p_filtro       text default 'pendientes',
  p_huella       text default null,
  p_ip           inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant      uuid := auth_tenant_id();
  v_ids         uuid[];
  v_ant_ids     uuid[];
  v_ant_precios numeric[];
  v_nvo_precios numeric[];
  v_huella_real text;
  v_cambiados   integer := 0;
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
    and not (select auth_revendedora_id() is not null)
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_huella is null then
    raise exception 'precios-cambiaron' using errcode = '22023';
  end if;

  select coalesce(array_agg(f.id_producto order by f.id_producto), '{}'::uuid[])
    into v_ids
    from interno.fn_control_precios_filtrados(
      v_tenant,
      p_q,
      p_id_producto,
      p_id_categoria,
      p_id_regla,
      p_filtro
    ) f
   where f.tipo = 'pendiente';

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    v_huella_real := interno.fn_huella_precios(null, null, null);
    if v_huella_real is distinct from p_huella then
      raise exception 'precios-cambiaron' using errcode = '22023';
    end if;
    return 0;
  end if;

  perform interno.fn_bloquear_costos_y_productos(v_tenant, v_ids);

  select
    coalesce(array_agg(p.id_producto order by p.id_producto), '{}'::uuid[]),
    coalesce(array_agg(coalesce(p.precio_venta, 0) order by p.id_producto), '{}'::numeric[])
    into v_ant_ids, v_ant_precios
    from producto p
   where p.id_tenant = v_tenant
     and p.id_producto = any(v_ids);

  with aplicados as (
    select ap.id_producto, coalesce(ap.precio, 0) as precio
      from interno.fn_aplicar_precios(v_tenant, v_ids, p_ip, null) ap
  )
  select
    coalesce(array_agg(a.precio order by u.id), '{}'::numeric[])
    into v_nvo_precios
    from unnest(v_ant_ids) as u(id)
    join aplicados a on a.id_producto = u.id;

  v_huella_real := interno.fn_huella_precios(v_ant_ids, v_ant_precios, v_nvo_precios);
  if v_huella_real is distinct from p_huella then
    raise exception 'precios-cambiaron' using errcode = '22023';
  end if;

  select coalesce(array_length(v_ids, 1), 0) into v_cambiados;
  return v_cambiados;
end;
$$;

revoke all on function public.sp_aplicar_precios_filtrados(text, uuid, uuid, uuid, text, text, inet) from public, anon;
grant execute on function public.sp_aplicar_precios_filtrados(text, uuid, uuid, uuid, text, text, inet) to authenticated;

-- =====================================================================
-- 5. sp_precios_resumen y rf_ganancia_por_producto
-- =====================================================================

create or replace function public.sp_precios_resumen()
returns table (
  productos_activos integer,
  desactualizados   integer,
  sin_precio        integer,
  con_regla         integer
)
language sql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
  select
    case when auth_revendedora_id() is not null then 0 else count(*)::integer end,
    case when auth_revendedora_id() is not null then 0 else count(*) filter (where ep.tipo = 'pendiente')::integer end,
    case when auth_revendedora_id() is not null then 0 else count(*) filter (where ep.precio_venta is null or ep.precio_venta = 0)::integer end,
    case when auth_revendedora_id() is not null then 0 else count(*) filter (where ep.id_regla_margen_aplicada is not null)::integer end
  from interno.fn_estado_precios(auth_tenant_id()) ep;
$$;

create or replace function public.rf_ganancia_por_producto(
  p_busqueda     text default null,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_filtro       text default '',
  p_pagina       integer default 1,
  p_tamano       integer default 20
) returns table (
  id_producto                 uuid,
  nombre                      text,
  sku                         text,
  id_categoria                uuid,
  categoria_nombre            text,
  costo_vigente               numeric,
  moneda                      text,
  precio_venta                numeric,
  ganancia_unitaria           numeric,
  margen_pct                  numeric,
  precio_venta_desactualizado boolean,
  pendiente                   boolean,
  total_count                 bigint
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant uuid := auth_tenant_id();
  v_q      text := nullif(trim(coalesce(p_busqueda, '')), '');
  v_q_like text;
begin
  if v_tenant is null or (select auth_revendedora_id() is not null) then
    return;
  end if;

  if v_q is not null then
    v_q_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select
    v.id_producto,
    v.nombre,
    v.sku,
    v.id_categoria,
    v.categoria_nombre,
    v.costo_vigente,
    v.moneda,
    v.precio_venta,
    v.ganancia_unitaria,
    v.margen_pct,
    v.precio_venta_desactualizado,
    (ep.tipo = 'pendiente') as pendiente,
    count(*) over() as total_count
  from v_ganancia_por_producto v
  join interno.fn_estado_precios(v_tenant) ep
    on ep.id_producto = v.id_producto
  where (v_q_like is null or v.nombre ilike v_q_like escape '\' or coalesce(v.sku, '') ilike v_q_like escape '\')
    and (p_id_producto is null or v.id_producto = p_id_producto)
    and (p_id_categoria is null or v.id_categoria = p_id_categoria)
    and (
      case coalesce(p_filtro, '')
        when 'desactualizado' then ep.tipo = 'pendiente'
        when 'sin_precio' then v.precio_venta is null or v.precio_venta = 0
        else true
      end
    )
  order by v.margen_pct desc nulls last, v.nombre asc, v.id_producto asc
  limit greatest(1, least(coalesce(p_tamano, 20), 200))
  offset (greatest(1, coalesce(p_pagina, 1)) - 1) * greatest(1, least(coalesce(p_tamano, 20), 200));
end;
$$;

revoke all on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.rf_ganancia_por_producto(text, uuid, uuid, text, integer, integer) to authenticated;

-- =====================================================================
-- 6. sp_marcar_precio_desactualizado_by_regla: lote con fn_resolver_reglas_margen
-- =====================================================================

create or replace function public.sp_marcar_precio_desactualizado_by_regla(
  p_id_regla uuid
) returns integer language plpgsql security invoker set search_path = public, interno, pg_temp as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_regla  regla_precio;
  v_ids    uuid[];
begin
  if not (
    (select auth_tiene_permiso('precios', 'crear'))
    or (select auth_tiene_permiso('precios', 'eliminar'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select * into v_regla from regla_precio
   where id_regla = p_id_regla and id_tenant = v_tenant;
  if v_regla.id_regla is null then return 0; end if;

  if v_regla.tipo_regla <> 'margen' then return 0; end if;

  if v_regla.fecha_baja is null then
    select array_agg(res.id_producto)
      into v_ids
      from interno.fn_resolver_reglas_margen(
        v_tenant,
        array(
          select p.id_producto
            from producto p
           where p.id_tenant = v_tenant
             and p.activo = true
        )
      ) res
     where res.id_regla = v_regla.id_regla;
  else
    select array_agg(p.id_producto)
      into v_ids
      from producto p
     where p.id_tenant = v_tenant
       and p.activo = true
       and (
         p.id_regla_margen_aplicada = v_regla.id_regla
         or p.precio_venta_desactualizado = true
       );
  end if;

  return interno.fn_refrescar_marca_precio(v_tenant, v_ids);
end $$;
