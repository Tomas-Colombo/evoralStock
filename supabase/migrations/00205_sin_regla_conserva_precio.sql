-- REQ-PRE-02 (Slice 2): Quedar sin regla o sin costo conserva precio_venta;
-- sp_marcar_precio_desactualizado_by_producto delega en interno.fn_refrescar_marca_precio;
-- sp_impacto_baja_regla simula la baja excluyendo la regla en resolver_regla_margen
-- e interno.fn_precios_proyectados.

-- DOWN:
-- drop function if exists sp_impacto_baja_regla(uuid);
-- drop function if exists interno.fn_precios_proyectados(uuid, uuid[], uuid);
-- drop function if exists resolver_regla_margen(uuid, uuid);
-- create or replace function resolver_regla_margen(
--   p_id_producto uuid
-- ) returns regla_precio language sql stable as $$
--   with p as (
--     select pr.id_producto, pr.id_categoria, pr.id_tenant,
--            (select id_proveedor
--               from ingreso_mercaderia im
--               join item_producto ip on ip.id_ingreso = im.id_ingreso
--              where ip.id_producto = pr.id_producto
--              order by im.fecha desc
--              limit 1) as id_proveedor
--       from producto pr
--      where pr.id_producto = p_id_producto
--   )
--   select r.*
--     from regla_precio r, p
--    where r.id_tenant = auth_tenant_id()
--      and r.tipo_regla = 'margen'
--      and r.fecha_baja is null
--      and (r.fecha_inicio is null or r.fecha_inicio <= now())
--      and (r.fecha_hasta  is null or r.fecha_hasta  >= now())
--      and (
--        (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
--        or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
--        or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
--        or (r.alcance = 'global')
--      )
--    order by
--      case r.alcance
--        when 'producto' then 4
--        when 'categoria' then 3
--        when 'proveedor' then 2
--        when 'global' then 1
--      end desc,
--      r.created_at desc,
--      r.id_regla desc
--    limit 1;
-- $$;
-- create or replace function interno.fn_precios_proyectados(
--   p_tenant uuid,
--   p_ids    uuid[]
-- ) returns table (
--   id_producto              uuid,
--   costo_vigente            numeric,
--   id_regla_margen_resuelta uuid,
--   regla_tipo_valor         tipo_valor_regla,
--   regla_valor              numeric,
--   proyectado               numeric,
--   estado                   text
-- )
-- language plpgsql
-- stable
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_ver_costos     boolean := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_ver_margenes   boolean := (select auth_tiene_permiso('precios', 'ver_margenes'));
--   v_puede_comparar boolean := v_ver_costos and v_ver_margenes;
-- begin
--   if p_tenant is null or p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
--     return;
--   end if;
--   return query
--   with ids as (
--     select distinct u.id
--       from unnest(p_ids) as u(id)
--   )
--   select
--     p.id_producto,
--     case when v_ver_costos then cp.costo else null::numeric end as costo_vigente,
--     case when v_ver_margenes then r.id_regla else null::uuid end as id_regla_margen_resuelta,
--     case when v_ver_margenes then r.tipo_valor else null::tipo_valor_regla end as regla_tipo_valor,
--     case when v_ver_margenes then r.valor else null::numeric end as regla_valor,
--     case
--       when not v_puede_comparar then null::numeric
--       when cp.costo is null then null::numeric
--       when r.id_regla is null then round(cp.costo, 2)
--       else fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor)
--     end as proyectado,
--     case
--       when not v_puede_comparar then 'sin-permiso'
--       when cp.costo is null then 'sin-costo'
--       when r.id_regla is null then 'sin-regla'
--       else 'calculado'
--     end as estado
--   from ids
--   join producto p
--     on p.id_producto = ids.id
--    and p.id_tenant = p_tenant
--   left join costo_producto cp
--     on v_ver_costos
--    and cp.id_producto = p.id_producto
--    and cp.id_tenant = p_tenant
--    and cp.vigente_hasta is null
--   left join lateral resolver_regla_margen(p.id_producto) r
--     on v_ver_margenes;
-- end;
-- $$;
-- revoke all on function interno.fn_precios_proyectados(uuid, uuid[]) from public, anon;
-- grant execute on function interno.fn_precios_proyectados(uuid, uuid[]) to authenticated;
-- create or replace function interno.fn_aplicar_precios(
--   p_tenant uuid,
--   p_ids    uuid[],
--   p_ip     inet default null
-- ) returns table (
--   id_producto uuid,
--   precio      numeric
-- )
-- language plpgsql
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_actor uuid := auth.uid();
--   v_ids   uuid[];
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'editar'))
--     and (select auth_tiene_permiso('inventario', 'ver_costos'))
--     and (select auth_tiene_permiso('precios', 'ver_margenes'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if p_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
--     into v_ids
--     from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id);
--   if coalesce(array_length(v_ids, 1), 0) = 0 then
--     return;
--   end if;
--   perform 1
--     from costo_producto cp
--    where cp.id_tenant = p_tenant
--      and cp.id_producto = any(v_ids)
--      and cp.vigente_hasta is null
--    order by cp.id_producto asc
--    for update;
--   perform 1
--     from producto p
--    where p.id_tenant = p_tenant
--      and p.id_producto = any(v_ids)
--    order by p.id_producto asc
--    for update;
--   return query
--   with proj as (
--     select
--       fp.id_producto,
--       fp.costo_vigente,
--       fp.id_regla_margen_resuelta,
--       fp.regla_tipo_valor,
--       fp.regla_valor,
--       fp.proyectado,
--       fp.estado,
--       p.precio_venta as precio_anterior,
--       p.id_regla_margen_aplicada as regla_anterior,
--       p.precio_venta_desactualizado as marca_anterior,
--       case when fp.estado = 'sin-costo' then null::numeric else fp.proyectado end as nuevo_precio,
--       case when fp.estado = 'sin-costo' then null::uuid else fp.id_regla_margen_resuelta end as nueva_regla,
--       case when fp.estado = 'sin-costo' then true else false end as nueva_marca
--     from interno.fn_precios_proyectados(p_tenant, v_ids) fp
--     join producto p
--       on p.id_producto = fp.id_producto
--      and p.id_tenant = p_tenant
--   ),
--   upd as (
--     update producto p
--        set precio_venta = proj.nuevo_precio,
--            id_regla_margen_aplicada = proj.nueva_regla,
--            precio_venta_resuelto_at = now(),
--            precio_venta_desactualizado = proj.nueva_marca
--       from proj
--      where p.id_producto = proj.id_producto
--        and p.id_tenant = p_tenant
--        and (
--          p.precio_venta is distinct from proj.nuevo_precio
--          or p.id_regla_margen_aplicada is distinct from proj.nueva_regla
--          or p.precio_venta_desactualizado is distinct from proj.nueva_marca
--        )
--     returning
--       p.id_producto,
--       proj.precio_anterior,
--       proj.nuevo_precio,
--       proj.costo_vigente,
--       proj.nueva_regla,
--       proj.regla_tipo_valor,
--       proj.regla_valor,
--       proj.estado
--   ),
--   aud as (
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     select
--       p_tenant,
--       v_actor,
--       'producto',
--       upd.id_producto::text,
--       'recalcular_precio',
--       jsonb_build_object(
--         'precio_anterior', upd.precio_anterior,
--         'precio_nuevo', upd.nuevo_precio,
--         'costo', upd.costo_vigente,
--         'id_regla_margen', upd.nueva_regla,
--         'tipo_valor', upd.regla_tipo_valor,
--         'valor', upd.regla_valor
--       ),
--       p_ip
--     from upd
--     where upd.estado <> 'sin-costo'
--   )
--   select
--     proj.id_producto,
--     proj.nuevo_precio as precio
--   from proj
--   order by proj.id_producto asc;
-- end;
-- $$;
-- revoke all on function interno.fn_aplicar_precios(uuid, uuid[], inet) from public, anon;
-- grant execute on function interno.fn_aplicar_precios(uuid, uuid[], inet) to authenticated;
-- create or replace function interno.fn_refrescar_marca_precio(
--   p_tenant uuid,
--   p_ids    uuid[]
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_marcados integer := 0;
--   v_activos  uuid[];
-- begin
--   if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
--     return 0;
--   end if;
--   select coalesce(array_agg(p.id_producto), '{}'::uuid[])
--     into v_activos
--     from producto p
--    where p.id_tenant = p_tenant
--      and p.id_producto = any(p_ids)
--      and p.activo = true;
--   if coalesce(array_length(v_activos, 1), 0) = 0 then
--     return 0;
--   end if;
--   with calc as (
--     select
--       fp.id_producto,
--       case
--         when fp.estado = 'sin-permiso' then true
--         when fp.estado = 'sin-costo' then p.precio_venta_desactualizado
--         else p.precio_venta is distinct from fp.proyectado
--       end as nueva_marca
--     from interno.fn_precios_proyectados(p_tenant, v_activos) fp
--     join producto p
--       on p.id_producto = fp.id_producto
--      and p.id_tenant = p_tenant
--   ),
--   upd as (
--     update producto p
--        set precio_venta_desactualizado = calc.nueva_marca
--       from calc
--      where p.id_producto = calc.id_producto
--        and p.precio_venta_desactualizado is distinct from calc.nueva_marca
--     returning calc.nueva_marca
--   )
--   select count(*) filter (where nueva_marca = true)
--     into v_marcados
--     from upd;
--   return coalesce(v_marcados, 0);
-- end;
-- $$;
-- create or replace function sp_marcar_precio_desactualizado_by_producto(
--   p_id_producto uuid
-- ) returns void language plpgsql as $$
-- begin
--   if not (
--     (select auth_tiene_permiso('inventario', 'crear'))
--     or (select auth_tiene_permiso('precios', 'editar_cotizacion'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   update producto
--      set precio_venta_desactualizado = true
--    where id_producto = p_id_producto and id_tenant = auth_tenant_id();
-- end;
-- $$;

drop function if exists interno.fn_precios_proyectados(uuid, uuid[]);
drop function if exists resolver_regla_margen(uuid);

create or replace function resolver_regla_margen(
  p_id_producto   uuid,
  p_excluir_regla uuid default null
) returns regla_precio
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with p as (
    select pr.id_producto, pr.id_categoria, pr.id_tenant,
           (select id_proveedor
              from ingreso_mercaderia im
              join item_producto ip on ip.id_ingreso = im.id_ingreso
             where ip.id_producto = pr.id_producto
             order by im.fecha desc
             limit 1) as id_proveedor
      from producto pr
     where pr.id_producto = p_id_producto
  )
  select r.*
    from regla_precio r, p
   where r.id_tenant = auth_tenant_id()
     and r.tipo_regla = 'margen'
     and r.fecha_baja is null
     and (p_excluir_regla is null or r.id_regla <> p_excluir_regla)
     and (r.fecha_inicio is null or r.fecha_inicio <= now())
     and (r.fecha_hasta  is null or r.fecha_hasta  >= now())
     and (
       (r.alcance = 'producto'  and r.id_producto  = p.id_producto)
       or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria)
       or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor)
       or (r.alcance = 'global')
     )
   order by
     case r.alcance
       when 'producto' then 4
       when 'categoria' then 3
       when 'proveedor' then 2
       when 'global' then 1
     end desc,
     r.created_at desc,
     r.id_regla desc
   limit 1;
$$;

revoke all on function resolver_regla_margen(uuid, uuid) from public, anon;
grant execute on function resolver_regla_margen(uuid, uuid) to authenticated;

create or replace function interno.fn_precios_proyectados(
  p_tenant        uuid,
  p_ids           uuid[],
  p_excluir_regla uuid default null
) returns table (
  id_producto              uuid,
  costo_vigente            numeric,
  id_regla_margen_resuelta uuid,
  regla_tipo_valor         tipo_valor_regla,
  regla_valor              numeric,
  proyectado               numeric,
  estado                   text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_ver_costos     boolean := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_ver_margenes   boolean := (select auth_tiene_permiso('precios', 'ver_margenes'));
  v_puede_comparar boolean := v_ver_costos and v_ver_margenes;
begin
  if p_tenant is null or p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with ids as (
    select distinct u.id
      from unnest(p_ids) as u(id)
  )
  select
    p.id_producto,
    case when v_ver_costos then cp.costo else null::numeric end as costo_vigente,
    case when v_ver_margenes then r.id_regla else null::uuid end as id_regla_margen_resuelta,
    case when v_ver_margenes then r.tipo_valor else null::tipo_valor_regla end as regla_tipo_valor,
    case when v_ver_margenes then r.valor else null::numeric end as regla_valor,
    case
      when not v_puede_comparar then null::numeric
      when cp.costo is null then null::numeric
      when r.id_regla is null then null::numeric
      else fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor)
    end as proyectado,
    case
      when not v_puede_comparar then 'sin-permiso'
      when cp.costo is null then 'sin-costo'
      when r.id_regla is null then 'sin-regla'
      else 'calculado'
    end as estado
  from ids
  join producto p
    on p.id_producto = ids.id
   and p.id_tenant = p_tenant
  left join costo_producto cp
    on v_ver_costos
   and cp.id_producto = p.id_producto
   and cp.id_tenant = p_tenant
   and cp.vigente_hasta is null
  left join lateral resolver_regla_margen(p.id_producto, p_excluir_regla) r
    on v_ver_margenes;
end;
$$;

revoke all on function interno.fn_precios_proyectados(uuid, uuid[], uuid) from public, anon;
grant execute on function interno.fn_precios_proyectados(uuid, uuid[], uuid) to authenticated;

create or replace function interno.fn_aplicar_precios(
  p_tenant uuid,
  p_ids    uuid[],
  p_ip     inet default null
) returns table (
  id_producto uuid,
  precio      numeric
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_ids   uuid[];
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id);

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  perform 1
    from costo_producto cp
   where cp.id_tenant = p_tenant
     and cp.id_producto = any(v_ids)
     and cp.vigente_hasta is null
   order by cp.id_producto asc
   for update;

  perform 1
    from producto p
   where p.id_tenant = p_tenant
     and p.id_producto = any(v_ids)
   order by p.id_producto asc
   for update;

  return query
  with proj as (
    select
      fp.id_producto,
      fp.costo_vigente,
      fp.id_regla_margen_resuelta,
      fp.regla_tipo_valor,
      fp.regla_valor,
      fp.proyectado,
      fp.estado,
      p.precio_venta as precio_anterior,
      case
        when fp.estado in ('sin-costo', 'sin-regla') then p.precio_venta
        else fp.proyectado
      end as nuevo_precio,
      case
        when fp.estado = 'sin-costo' then p.id_regla_margen_aplicada
        when fp.estado = 'sin-regla' then null::uuid
        else fp.id_regla_margen_resuelta
      end as nueva_regla,
      case
        when fp.estado = 'sin-costo' then p.precio_venta_desactualizado
        else false
      end as nueva_marca
    from interno.fn_precios_proyectados(p_tenant, v_ids) fp
    join producto p
      on p.id_producto = fp.id_producto
     and p.id_tenant = p_tenant
  ),
  upd as (
    update producto p
       set precio_venta = proj.nuevo_precio,
           id_regla_margen_aplicada = proj.nueva_regla,
           precio_venta_resuelto_at = now(),
           precio_venta_desactualizado = proj.nueva_marca
      from proj
     where p.id_producto = proj.id_producto
       and p.id_tenant = p_tenant
       and (
         p.precio_venta is distinct from proj.nuevo_precio
         or p.id_regla_margen_aplicada is distinct from proj.nueva_regla
         or p.precio_venta_desactualizado is distinct from proj.nueva_marca
       )
    returning
      p.id_producto,
      proj.precio_anterior,
      proj.nuevo_precio,
      proj.costo_vigente,
      proj.nueva_regla,
      proj.regla_tipo_valor,
      proj.regla_valor,
      proj.estado
  ),
  aud as (
    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    select
      p_tenant,
      v_actor,
      'producto',
      upd.id_producto::text,
      'recalcular_precio',
      jsonb_build_object(
        'precio_anterior', upd.precio_anterior,
        'precio_nuevo', upd.nuevo_precio,
        'costo', upd.costo_vigente,
        'id_regla_margen', upd.nueva_regla,
        'tipo_valor', upd.regla_tipo_valor,
        'valor', upd.regla_valor
      ),
      p_ip
    from upd
    where upd.estado <> 'sin-costo'
  )
  select
    proj.id_producto,
    proj.nuevo_precio as precio
  from proj
  order by proj.id_producto asc;
end;
$$;

revoke all on function interno.fn_aplicar_precios(uuid, uuid[], inet) from public, anon;
grant execute on function interno.fn_aplicar_precios(uuid, uuid[], inet) to authenticated;

create or replace function interno.fn_refrescar_marca_precio(
  p_tenant uuid,
  p_ids    uuid[]
) returns integer
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_marcados integer := 0;
  v_activos  uuid[];
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  select coalesce(array_agg(p.id_producto), '{}'::uuid[])
    into v_activos
    from producto p
   where p.id_tenant = p_tenant
     and p.id_producto = any(p_ids)
     and p.activo = true;

  if coalesce(array_length(v_activos, 1), 0) = 0 then
    return 0;
  end if;

  with calc as (
    select
      fp.id_producto,
      case
        when fp.estado = 'sin-permiso' then true
        when fp.estado = 'sin-costo' then p.precio_venta_desactualizado
        when fp.estado = 'sin-regla' then false
        else p.precio_venta is distinct from fp.proyectado
      end as nueva_marca
    from interno.fn_precios_proyectados(p_tenant, v_activos) fp
    join producto p
      on p.id_producto = fp.id_producto
     and p.id_tenant = p_tenant
  ),
  upd as (
    update producto p
       set precio_venta_desactualizado = calc.nueva_marca
      from calc
     where p.id_producto = calc.id_producto
       and p.precio_venta_desactualizado is distinct from calc.nueva_marca
    returning calc.nueva_marca
  )
  select count(*) filter (where nueva_marca = true)
    into v_marcados
    from upd;

  return coalesce(v_marcados, 0);
end;
$$;

create or replace function sp_marcar_precio_desactualizado_by_producto(
  p_id_producto uuid
) returns void
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
begin
  if not (
    (select auth_tiene_permiso('inventario', 'crear'))
    or (select auth_tiene_permiso('precios', 'editar_cotizacion'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  perform interno.fn_refrescar_marca_precio(v_tenant, array[p_id_producto]);
end;
$$;

create or replace function sp_impacto_baja_regla(
  p_id_regla uuid
)
returns table (
  quedan_sin_regla integer,
  pasan_a_otra     integer,
  suben            integer,
  bajan            integer
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant           uuid := auth_tenant_id();
  v_regla            regla_precio;
  v_puede_ver_costos boolean;
  v_ids_afectados    uuid[];
begin
  if not (select auth_tiene_permiso('precios', 'ver_margenes')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select * into v_regla
    from regla_precio
   where id_regla = p_id_regla and id_tenant = v_tenant;

  if v_regla.id_regla is null then
    raise exception 'regla-not-found' using errcode = '42704';
  end if;

  if v_regla.tipo_regla <> 'margen' then
    raise exception 'regla-no-es-margen' using errcode = '22023';
  end if;

  v_puede_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));

  select coalesce(array_agg(fp.id_producto), '{}'::uuid[])
    into v_ids_afectados
    from interno.fn_precios_proyectados(
      v_tenant,
      array(select id_producto from producto where id_tenant = v_tenant and activo)
    ) fp
   where fp.id_regla_margen_resuelta = p_id_regla;

  return query
  select
    count(*) filter (where fp.id_regla_margen_resuelta is null)::integer as quedan_sin_regla,
    count(*) filter (where fp.id_regla_margen_resuelta is not null)::integer as pasan_a_otra,
    case
      when v_puede_ver_costos then
        count(*) filter (
          where fp.estado = 'calculado'
            and p.precio_venta is not null
            and fp.proyectado > p.precio_venta
        )::integer
      else null::integer
    end as suben,
    case
      when v_puede_ver_costos then
        count(*) filter (
          where fp.estado = 'calculado'
            and p.precio_venta is not null
            and fp.proyectado < p.precio_venta
        )::integer
      else null::integer
    end as bajan
  from interno.fn_precios_proyectados(v_tenant, v_ids_afectados, p_id_regla) fp
  join producto p
    on p.id_producto = fp.id_producto
   and p.id_tenant = v_tenant;
end;
$$;

revoke all on function sp_impacto_baja_regla(uuid) from public, anon;
grant execute on function sp_impacto_baja_regla(uuid) to authenticated;
