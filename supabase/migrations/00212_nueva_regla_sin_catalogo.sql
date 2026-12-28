-- Slice 7 de precios-regla-unica (REQ-PRE-06):
--   1. interno.fn_especificidad_alcance: único lugar del orden producto > categoria > proveedor > global.
--   2. interno.fn_resolver_reglas_margen usa interno.fn_especificidad_alcance.
--   3. public.rf_conflictos_regla_margen: calcula conflictos en la base con fn_resolver_reglas_margen.
--
-- DOWN:
-- drop function if exists public.rf_conflictos_regla_margen(alcance_regla, uuid);
--
-- create or replace function interno.fn_resolver_reglas_margen(
--   p_tenant            uuid,
--   p_ids               uuid[],
--   p_excluir_regla     uuid default null,
--   p_simular_proveedor boolean default false,
--   p_id_proveedor      uuid default null,
--   p_fecha_ingreso     timestamptz default null
-- ) returns table (
--   id_producto uuid,
--   id_regla    uuid,
--   tipo_valor  tipo_valor_regla,
--   valor       numeric
-- )
-- language plpgsql
-- stable
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- #variable_conflict use_column
-- declare
--   v_ids         uuid[];
--   v_ahora       timestamptz := now();
--   v_fecha_sim   timestamptz := coalesce(p_fecha_ingreso, v_ahora);
-- begin
--   if p_tenant is null then
--     return;
--   end if;
--
--   select coalesce(array_agg(distinct u.id), '{}'::uuid[])
--     into v_ids
--     from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
--    where u.id is not null;
--
--   if coalesce(array_length(v_ids, 1), 0) = 0 then
--     return;
--   end if;
--
--   return query
--   with prov_real as (
--     select distinct on (ip.id_producto)
--       ip.id_producto,
--       im.id_proveedor,
--       im.fecha
--     from item_producto ip
--     join ingreso_mercaderia im on im.id_ingreso = ip.id_ingreso
--    where ip.id_tenant = p_tenant
--      and ip.id_producto = any(v_ids)
--    order by ip.id_producto, im.fecha desc
--   ),
--   prods as (
--     select
--       pr.id_producto,
--       pr.id_categoria,
--       case
--         when p_simular_proveedor and (pv.fecha is null or v_fecha_sim >= pv.fecha)
--           then p_id_proveedor
--         else pv.id_proveedor
--       end as id_proveedor
--     from producto pr
--     left join prov_real pv on pv.id_producto = pr.id_producto
--    where pr.id_tenant = p_tenant
--      and pr.id_producto = any(v_ids)
--   ),
--   reglas_activas as (
--     select
--       r.id_regla,
--       r.tipo_valor,
--       r.valor,
--       r.alcance,
--       r.id_producto,
--       r.id_categoria,
--       r.id_proveedor,
--       r.created_at
--     from regla_precio r
--    where r.id_tenant = p_tenant
--      and r.tipo_regla = 'margen'
--      and r.fecha_baja is null
--      and (p_excluir_regla is null or r.id_regla <> p_excluir_regla)
--      and (r.fecha_inicio is null or r.fecha_inicio <= v_ahora)
--      and (r.fecha_hasta  is null or r.fecha_hasta  >= v_ahora)
--   )
--   select distinct on (p.id_producto)
--     p.id_producto,
--     r.id_regla,
--     r.tipo_valor,
--     r.valor
--   from prods p
--   join reglas_activas r
--     on (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
--     or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
--     or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
--     or (r.alcance = 'global')
--   order by
--     p.id_producto,
--     case r.alcance
--       when 'producto' then 4
--       when 'categoria' then 3
--       when 'proveedor' then 2
--       when 'global' then 1
--     end desc,
--     r.created_at desc,
--     r.id_regla desc;
-- end;
-- $$;
--
-- drop function if exists interno.fn_especificidad_alcance(alcance_regla);

-- =====================================================================
-- 1. interno.fn_especificidad_alcance
-- =====================================================================

create or replace function interno.fn_especificidad_alcance(
  p_alcance alcance_regla
) returns integer
language sql
immutable
set search_path = public, interno, pg_temp
as $$
  select case p_alcance
    when 'producto' then 4
    when 'categoria' then 3
    when 'proveedor' then 2
    when 'global' then 1
  end;
$$;

revoke all on function interno.fn_especificidad_alcance(alcance_regla) from public, anon;
grant execute on function interno.fn_especificidad_alcance(alcance_regla) to authenticated;

-- =====================================================================
-- 2. interno.fn_resolver_reglas_margen usa interno.fn_especificidad_alcance
-- =====================================================================

create or replace function interno.fn_resolver_reglas_margen(
  p_tenant            uuid,
  p_ids               uuid[],
  p_excluir_regla     uuid default null,
  p_simular_proveedor boolean default false,
  p_id_proveedor      uuid default null,
  p_fecha_ingreso     timestamptz default null
) returns table (
  id_producto uuid,
  id_regla    uuid,
  tipo_valor  tipo_valor_regla,
  valor       numeric
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_ids         uuid[];
  v_ahora       timestamptz := now();
  v_fecha_sim   timestamptz := coalesce(p_fecha_ingreso, v_ahora);
begin
  if p_tenant is null then
    return;
  end if;

  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
   where u.id is not null;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with prov_real as (
    select distinct on (ip.id_producto)
      ip.id_producto,
      im.id_proveedor,
      im.fecha
    from item_producto ip
    join ingreso_mercaderia im on im.id_ingreso = ip.id_ingreso
   where ip.id_tenant = p_tenant
     and ip.id_producto = any(v_ids)
   order by ip.id_producto, im.fecha desc
  ),
  prods as (
    select
      pr.id_producto,
      pr.id_categoria,
      case
        when p_simular_proveedor and (pv.fecha is null or v_fecha_sim >= pv.fecha)
          then p_id_proveedor
        else pv.id_proveedor
      end as id_proveedor
    from producto pr
    left join prov_real pv on pv.id_producto = pr.id_producto
   where pr.id_tenant = p_tenant
     and pr.id_producto = any(v_ids)
  ),
  reglas_activas as (
    select
      r.id_regla,
      r.tipo_valor,
      r.valor,
      r.alcance,
      r.id_producto,
      r.id_categoria,
      r.id_proveedor,
      r.created_at
    from regla_precio r
   where r.id_tenant = p_tenant
     and r.tipo_regla = 'margen'
     and r.fecha_baja is null
     and (p_excluir_regla is null or r.id_regla <> p_excluir_regla)
     and (r.fecha_inicio is null or r.fecha_inicio <= v_ahora)
     and (r.fecha_hasta  is null or r.fecha_hasta  >= v_ahora)
  )
  select distinct on (p.id_producto)
    p.id_producto,
    r.id_regla,
    r.tipo_valor,
    r.valor
  from prods p
  join reglas_activas r
    on (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
    or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
    or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
    or (r.alcance = 'global')
  order by
    p.id_producto,
    interno.fn_especificidad_alcance(r.alcance) desc,
    r.created_at desc,
    r.id_regla desc;
end;
$$;

-- =====================================================================
-- 3. public.rf_conflictos_regla_margen
-- =====================================================================

create or replace function public.rf_conflictos_regla_margen(
  p_alcance     alcance_regla,
  p_id_objetivo uuid default null
) returns table (
  relacion  text,
  id_regla  uuid,
  nombre    text,
  alcance   alcance_regla,
  productos integer
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant uuid := auth_tenant_id();
  v_ids    uuid[];
  v_espec  integer;
begin
  if not (select auth_tiene_permiso('precios', 'ver_margenes'))
     or (auth_revendedora_id() is not null) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null or p_alcance is null or p_alcance = 'proveedor' then
    return;
  end if;

  if p_alcance in ('producto', 'categoria') and p_id_objetivo is null then
    return;
  end if;

  select coalesce(array_agg(p.id_producto), '{}'::uuid[])
    into v_ids
    from producto p
   where p.id_tenant = v_tenant
     and p.activo = true
     and (
       p_alcance = 'global'
       or (p_alcance = 'producto' and p.id_producto = p_id_objetivo)
       or (p_alcance = 'categoria' and p.id_categoria = p_id_objetivo)
     );

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  v_espec := interno.fn_especificidad_alcance(p_alcance);

  return query
  select
    case
      when v_espec >= interno.fn_especificidad_alcance(r.alcance) then 'pisa'
      else 'la_pisan'
    end as relacion,
    r.id_regla,
    r.nombre,
    r.alcance,
    count(*)::integer as productos
  from interno.fn_resolver_reglas_margen(v_tenant, v_ids) res
  join regla_precio r
    on r.id_regla = res.id_regla
   and r.id_tenant = v_tenant
  group by r.id_regla, r.nombre, r.alcance
  order by relacion asc, productos desc, r.nombre asc;
end;
$$;

revoke all on function public.rf_conflictos_regla_margen(alcance_regla, uuid) from public, anon;
grant execute on function public.rf_conflictos_regla_margen(alcance_regla, uuid) to authenticated;
