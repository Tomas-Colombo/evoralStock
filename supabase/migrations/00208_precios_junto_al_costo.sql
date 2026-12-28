-- Slice 4 (REQ-PRE-04): el precio acompaña al costo en la misma transacción.
-- Agrega simulación a resolver_regla_margen y fn_precios_proyectados, huella optimista,
-- bloqueo ordenado costos -> productos, cierre único y p_actualizar_precio/p_huella_precios
-- en las seis funciones de costo e ingreso, más rf_previsualizar_precios.

-- =====================================================================
-- 1. resolver_regla_margen con simulación de proveedor y fecha
-- =====================================================================

drop function if exists public.resolver_regla_margen(uuid, uuid);

create or replace function public.resolver_regla_margen(
  p_id_producto       uuid,
  p_excluir_regla     uuid default null,
  p_simular_proveedor boolean default false,
  p_id_proveedor      uuid default null,
  p_fecha_ingreso     timestamptz default null
) returns regla_precio
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with p as (
    select pr.id_producto, pr.id_categoria, pr.id_tenant,
           (select cand.id_proveedor
              from (
                select im.id_proveedor, im.fecha, 0 as prioridad_sim
                  from ingreso_mercaderia im
                  join item_producto ip on ip.id_ingreso = im.id_ingreso
                 where ip.id_producto = pr.id_producto
                union all
                select p_id_proveedor, coalesce(p_fecha_ingreso, now()), 1 as prioridad_sim
                 where p_simular_proveedor
              ) cand
             order by cand.fecha desc, cand.prioridad_sim desc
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

revoke all on function public.resolver_regla_margen(uuid, uuid, boolean, uuid, timestamptz) from public, anon;
grant execute on function public.resolver_regla_margen(uuid, uuid, boolean, uuid, timestamptz) to authenticated;

-- =====================================================================
-- 2. interno.fn_precios_proyectados con costos y proveedor simulados
-- =====================================================================

drop function if exists interno.fn_precios_proyectados(uuid, uuid[], uuid);

create or replace function interno.fn_precios_proyectados(
  p_tenant            uuid,
  p_ids               uuid[],
  p_excluir_regla     uuid default null,
  p_costos            numeric[] default null,
  p_simular_proveedor boolean default false,
  p_id_proveedor      uuid default null,
  p_fecha_ingreso     timestamptz default null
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
    select distinct on (u.id)
      u.id,
      case
        when p_costos is not null and u.idx <= coalesce(array_length(p_costos, 1), 0)
          then p_costos[u.idx]
        else null::numeric
      end as costo_simulado
      from unnest(p_ids) with ordinality as u(id, idx)
     order by u.id, u.idx
  )
  select
    p.id_producto,
    case when v_ver_costos then coalesce(ids.costo_simulado, cp.costo) else null::numeric end as costo_vigente,
    case when v_ver_margenes then r.id_regla else null::uuid end as id_regla_margen_resuelta,
    case when v_ver_margenes then r.tipo_valor else null::tipo_valor_regla end as regla_tipo_valor,
    case when v_ver_margenes then r.valor else null::numeric end as regla_valor,
    case
      when not v_puede_comparar then null::numeric
      when coalesce(ids.costo_simulado, cp.costo) is null then null::numeric
      when r.id_regla is null then null::numeric
      else fn_calcular_precio_con_margen(coalesce(ids.costo_simulado, cp.costo), r.tipo_valor, r.valor)
    end as proyectado,
    case
      when not v_puede_comparar then 'sin-permiso'
      when coalesce(ids.costo_simulado, cp.costo) is null then 'sin-costo'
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
  left join lateral resolver_regla_margen(
    p.id_producto,
    p_excluir_regla,
    p_simular_proveedor,
    p_id_proveedor,
    p_fecha_ingreso
  ) r
    on v_ver_margenes;
end;
$$;

revoke all on function interno.fn_precios_proyectados(uuid, uuid[], uuid, numeric[], boolean, uuid, timestamptz) from public, anon;
grant execute on function interno.fn_precios_proyectados(uuid, uuid[], uuid, numeric[], boolean, uuid, timestamptz) to authenticated;

-- =====================================================================
-- 3. Bloqueo único y huella única
-- =====================================================================

create or replace function interno.fn_bloquear_costos_y_productos(
  p_tenant uuid,
  p_ids    uuid[]
) returns void
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_ids uuid[];
begin
  if p_tenant is null then
    return;
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
   where u.id is not null;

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
   for no key update;
end;
$$;

revoke all on function interno.fn_bloquear_costos_y_productos(uuid, uuid[]) from public, anon;
grant execute on function interno.fn_bloquear_costos_y_productos(uuid, uuid[]) to authenticated;

create or replace function interno.fn_huella_precios(
  p_ids        uuid[],
  p_anteriores numeric[],
  p_nuevos     numeric[]
) returns text
language sql
immutable
set search_path = public, interno, pg_temp
as $$
  select md5(
    coalesce(
      string_agg(
        u.id::text || ':' || to_char(round(u.ant, 2), 'FM999999999990.00') || '>' || to_char(round(u.nvo, 2), 'FM999999999990.00'),
        '|' order by u.id asc
      ),
      ''
    )
  )
  from unnest(
    coalesce(p_ids, '{}'::uuid[]),
    coalesce(p_anteriores, '{}'::numeric[]),
    coalesce(p_nuevos, '{}'::numeric[])
  ) as u(id, ant, nvo)
  where u.ant is not null
    and u.nvo is not null
    and round(u.ant, 2) is distinct from round(u.nvo, 2);
$$;

revoke all on function interno.fn_huella_precios(uuid[], numeric[], numeric[]) from public, anon;
grant execute on function interno.fn_huella_precios(uuid[], numeric[], numeric[]) to authenticated;

-- =====================================================================
-- 4. interno.fn_aplicar_precios con p_huella e interno.fn_cerrar_precios
-- =====================================================================

drop function if exists interno.fn_aplicar_precios(uuid, uuid[], inet);

create or replace function interno.fn_aplicar_precios(
  p_tenant uuid,
  p_ids    uuid[],
  p_ip     inet default null,
  p_huella text default null
) returns table (
  id_producto uuid,
  precio      numeric
)
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_actor       uuid := auth.uid();
  v_ids         uuid[];
  v_res_ids     uuid[] := '{}'::uuid[];
  v_res_ant     numeric[] := '{}'::numeric[];
  v_res_nvo     numeric[] := '{}'::numeric[];
  v_huella_real text;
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
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
   where u.id is not null;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    if p_huella is not null then
      v_huella_real := interno.fn_huella_precios(null, null, null);
      if v_huella_real is distinct from p_huella then
        raise exception 'precios-cambiaron' using errcode = '22023';
      end if;
    end if;
    return;
  end if;

  perform interno.fn_bloquear_costos_y_productos(p_tenant, v_ids);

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
    coalesce(array_agg(proj.id_producto order by proj.id_producto), '{}'::uuid[]),
    coalesce(array_agg(proj.precio_anterior order by proj.id_producto), '{}'::numeric[]),
    coalesce(array_agg(proj.nuevo_precio order by proj.id_producto), '{}'::numeric[])
    into v_res_ids, v_res_ant, v_res_nvo
    from proj;

  if p_huella is not null then
    v_huella_real := interno.fn_huella_precios(v_res_ids, v_res_ant, v_res_nvo);
    if v_huella_real is distinct from p_huella then
      raise exception 'precios-cambiaron' using errcode = '22023';
    end if;
  end if;

  return query
  select u.id, u.precio
    from unnest(v_res_ids, v_res_nvo) as u(id, precio)
   order by u.id asc;
end;
$$;

revoke all on function interno.fn_aplicar_precios(uuid, uuid[], inet, text) from public, anon;
grant execute on function interno.fn_aplicar_precios(uuid, uuid[], inet, text) to authenticated;

create or replace function interno.fn_cerrar_precios(
  p_tenant     uuid,
  p_ids        uuid[],
  p_actualizar boolean default false,
  p_huella     text default null,
  p_ip         inet default null
) returns void
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_ids             uuid[];
  v_ids_con_precio  uuid[];
  v_tiene_permisos  boolean := (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  );
begin
  if not v_tiene_permisos then
    return;
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id)
   where u.id is not null;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  if not coalesce(p_actualizar, false) then
    perform interno.fn_refrescar_marca_precio(p_tenant, v_ids);
    return;
  end if;

  if p_huella is null then
    raise exception 'precios-cambiaron' using errcode = '22023';
  end if;

  select coalesce(array_agg(p.id_producto order by p.id_producto), '{}'::uuid[])
    into v_ids_con_precio
    from producto p
   where p.id_tenant = p_tenant
     and p.id_producto = any(v_ids)
     and p.precio_venta is not null;

  perform interno.fn_aplicar_precios(p_tenant, v_ids_con_precio, p_ip, p_huella);
end;
$$;

revoke all on function interno.fn_cerrar_precios(uuid, uuid[], boolean, text, inet) from public, anon;
grant execute on function interno.fn_cerrar_precios(uuid, uuid[], boolean, text, inet) to authenticated;

-- =====================================================================
-- 5. fn_sellar_precio_inicial: for no key update sobre producto
-- =====================================================================

create or replace function public.fn_sellar_precio_inicial(
  p_id_producto uuid
) returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant        uuid := auth_tenant_id();
  v_actor         uuid := auth.uid();
  v_precio_actual numeric;
  v_costo         numeric;
  v_regla         regla_precio;
  v_precio_nuevo  numeric;
begin
  if not (
    (select auth_tiene_permiso('inventario', 'cargar_costos'))
    or (
      (select auth_tiene_permiso('precios', 'editar_cotizacion'))
      and (select auth_tiene_permiso('inventario', 'ver_costos'))
    )
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select precio_venta
    into v_precio_actual
    from producto
   where id_producto = p_id_producto
     and id_tenant = v_tenant
   for no key update;

  if not found or v_precio_actual is not null then
    return;
  end if;

  if exists (
    select 1
      from ingreso_mercaderia_detalle d
      join ingreso_mercaderia im on im.id_ingreso = d.id_ingreso
     where d.id_tenant = v_tenant
       and d.id_producto = p_id_producto
       and im.id_tenant = v_tenant
       and im.confirmado = false
  ) then
    return;
  end if;

  select costo
    into v_costo
    from costo_producto
   where id_tenant = v_tenant
     and id_producto = p_id_producto
     and vigente_hasta is null
   limit 1;

  if v_costo is null or v_costo <= 0 then
    return;
  end if;

  select * into v_regla from resolver_regla_margen(p_id_producto);

  if v_regla.id_regla is null then
    return;
  end if;

  v_precio_nuevo := fn_calcular_precio_con_margen(v_costo, v_regla.tipo_valor, v_regla.valor);

  update producto
     set precio_venta = v_precio_nuevo,
         id_regla_margen_aplicada = v_regla.id_regla,
         precio_venta_resuelto_at = now(),
         precio_venta_desactualizado = false
   where id_producto = p_id_producto
     and id_tenant = v_tenant
     and precio_venta is null;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'producto', p_id_producto::text, 'sellar_precio_inicial',
          jsonb_build_object(
            'precio_anterior', null,
            'precio_nuevo', v_precio_nuevo,
            'costo', v_costo,
            'id_regla_margen', v_regla.id_regla,
            'tipo_valor', v_regla.tipo_valor,
            'valor', v_regla.valor
          ),
          null);
end;
$$;

-- =====================================================================
-- 6. rf_previsualizar_precios
-- =====================================================================

create or replace function public.rf_previsualizar_precios(
  p_ids               uuid[] default null,
  p_costos            numeric[] default null,
  p_simular_proveedor boolean default false,
  p_id_proveedor      uuid default null,
  p_fecha_ingreso     timestamptz default null,
  p_id_ingreso        uuid default null,
  p_costos_usd        numeric[] default null,
  p_cotizacion        numeric default null,
  p_revaluar_usd      boolean default false
) returns table (
  id_producto              uuid,
  nombre                   text,
  precio_anterior          numeric,
  precio_nuevo             numeric,
  costo_nuevo              numeric,
  id_regla_margen_resuelta uuid,
  estado                   text,
  es_primer_precio         boolean,
  cambia                   boolean,
  huella                   text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant          uuid := auth_tenant_id();
  v_ids             uuid[] := p_ids;
  v_costos          numeric[] := p_costos;
  v_simular_prov    boolean := coalesce(p_simular_proveedor, false);
  v_id_prov         uuid := p_id_proveedor;
  v_fecha           timestamptz := p_fecha_ingreso;
  v_ing             record;
  v_es_mas_reciente boolean := false;
  v_linea           record;
  v_cp              record;
  v_prod_cotiz      numeric;
  v_costo_ars       numeric;
  v_cotiz           jsonb;
  v_valor_cotiz     numeric;
  v_fecha_valor     date;
  v_desact          boolean;
  v_cargar_costos   boolean := (select auth_tiene_permiso('inventario', 'cargar_costos'));
begin
  if v_tenant is null or auth_revendedora_id() is not null then
    return;
  end if;

  if p_id_ingreso is not null and coalesce(array_length(v_ids, 1), 0) = 0 then
    -- Borrador: costos, proveedor y fecha salen de la base.
    select im.id_proveedor, im.fecha
      into v_ing
      from ingreso_mercaderia im
     where im.id_ingreso = p_id_ingreso
       and im.id_tenant = v_tenant;

    if not found then
      return;
    end if;

    v_simular_prov := true;
    v_id_prov := v_ing.id_proveedor;
    v_fecha := v_ing.fecha;

    select
      coalesce(array_agg(s.id_producto order by s.id_producto), '{}'::uuid[]),
      case when v_cargar_costos
        then coalesce(array_agg(s.costo_unitario order by s.id_producto), '{}'::numeric[])
        else null::numeric[]
      end
      into v_ids, v_costos
      from (
        select distinct on (d.id_producto)
               d.id_producto,
               c.costo_unitario
          from ingreso_mercaderia_detalle d
          left join ingreso_detalle_costo c
            on c.id_detalle = d.id_detalle
           and c.id_tenant = v_tenant
         where d.id_ingreso = p_id_ingreso
           and d.id_tenant = v_tenant
         order by d.id_producto, d.id_detalle
      ) s;
  elsif p_id_ingreso is not null and v_simular_prov and v_id_prov is null then
    -- Agregar a un ingreso: toma el proveedor del ingreso de origen en el servidor.
    select im.id_proveedor
      into v_ing
      from ingreso_mercaderia im
     where im.id_ingreso = p_id_ingreso
       and im.id_tenant = v_tenant;

    if not found then
      return;
    end if;
    v_id_prov := v_ing.id_proveedor;
  elsif p_id_ingreso is not null and not v_simular_prov and coalesce(array_length(v_ids, 1), 0) = 1
        and coalesce(array_length(v_costos, 1), 0) = 1 and v_costos[1] is not null then
    -- Corregir costo desde un ingreso: solo si es el ingreso con costo más reciente.
    select im.id_ingreso, im.confirmado, im.fecha, im.created_at
      into v_ing
      from ingreso_mercaderia im
     where im.id_ingreso = p_id_ingreso
       and im.id_tenant = v_tenant;

    if not found or not coalesce(v_ing.confirmado, false) then
      return;
    end if;

    select not exists (
      select 1
        from ingreso_mercaderia_detalle d2
        join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso
        join ingreso_detalle_costo idc2 on idc2.id_detalle = d2.id_detalle
       where d2.id_tenant = v_tenant
         and d2.id_producto = v_ids[1]
         and im2.id_ingreso <> p_id_ingreso
         and im2.confirmado = true
         and (
           im2.fecha > v_ing.fecha
           or (im2.fecha = v_ing.fecha and im2.created_at > v_ing.created_at)
           or (im2.fecha = v_ing.fecha and im2.created_at = v_ing.created_at and im2.id_ingreso > v_ing.id_ingreso)
         )
    ) into v_es_mas_reciente;

    if not v_es_mas_reciente then
      return;
    end if;

    select idc.costo_original_usd, idc.cotizacion_aplicada
      into v_linea
      from ingreso_mercaderia_detalle d
      join ingreso_detalle_costo idc
        on idc.id_detalle = d.id_detalle
       and idc.id_tenant = v_tenant
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = v_ids[1]
       and d.id_tenant = v_tenant
     order by d.id_detalle
     limit 1;

    if v_linea.costo_original_usd is not null and v_linea.cotizacion_aplicada is not null then
      select cp.moneda, cp.cotizacion_aplicada
        into v_cp
        from costo_producto cp
       where cp.id_tenant = v_tenant
         and cp.id_producto = v_ids[1]
         and cp.vigente_hasta is null;

      if v_cp.moneda = 'USD' and v_cp.cotizacion_aplicada is not null then
        v_prod_cotiz := v_cp.cotizacion_aplicada;
      else
        v_prod_cotiz := v_linea.cotizacion_aplicada;
      end if;
      v_costo_ars := round(round(v_costos[1], 2) * v_prod_cotiz, 2);
    else
      v_costo_ars := round(v_costos[1], 2);
    end if;

    v_costos := array[v_costo_ars];
  elsif coalesce(p_revaluar_usd, false) and coalesce(array_length(v_ids, 1), 0) = 1 then
    -- Reactivar producto con costo en USD.
    select cp.moneda, cp.costo_original_usd, cp.cotizacion_aplicada
      into v_cp
      from costo_producto cp
     where cp.id_tenant = v_tenant
       and cp.id_producto = v_ids[1]
       and cp.vigente_hasta is null;

    if not found or v_cp.moneda <> 'USD' or v_cp.costo_original_usd is null then
      return;
    end if;

    v_cotiz := sp_get_cotizacion_vigente();
    v_valor_cotiz := nullif(v_cotiz->>'valor', '')::numeric;
    v_fecha_valor := nullif(v_cotiz->>'fecha_valor', '')::date;
    v_desact := coalesce((v_cotiz->>'desactualizada')::boolean, true);

    if v_valor_cotiz is null or v_valor_cotiz <= 0 or v_fecha_valor is null
       or v_desact or v_cp.cotizacion_aplicada is not distinct from v_valor_cotiz then
      return;
    end if;

    v_costos := array[round(v_cp.costo_original_usd * v_valor_cotiz, 2)];
  elsif p_costos_usd is not null and p_cotizacion is not null and p_cotizacion > 0 then
    -- Completar costo pendiente en dólares.
    select coalesce(
      array_agg(
        case
          when u.idx <= coalesce(array_length(p_costos_usd, 1), 0) and p_costos_usd[u.idx] is not null
            then round(round(p_costos_usd[u.idx], 2) * p_cotizacion, 2)
          else null::numeric
        end
        order by u.idx
      ),
      '{}'::numeric[]
    )
      into v_costos
      from unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality as u(id, idx);
  end if;

  if v_ids is null or coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  return query
  with filas as (
    select
      fp.id_producto,
      p.nombre,
      p.precio_venta as precio_anterior,
      case
        when fp.estado = 'calculado' then fp.proyectado
        else null::numeric
      end as precio_nuevo,
      fp.costo_vigente as costo_nuevo,
      fp.id_regla_margen_resuelta,
      fp.estado,
      (fp.estado = 'calculado' and p.precio_venta is null) as es_primer_precio,
      case
        when fp.estado <> 'calculado' then false
        when p.precio_venta is null then true
        else round(p.precio_venta, 2) is distinct from round(fp.proyectado, 2)
      end as cambia
    from interno.fn_precios_proyectados(
      v_tenant,
      v_ids,
      null,
      v_costos,
      v_simular_prov,
      v_id_prov,
      v_fecha
    ) fp
    join producto p
      on p.id_producto = fp.id_producto
     and p.id_tenant = v_tenant
  ),
  h as (
    select interno.fn_huella_precios(
      coalesce(array_agg(f.id_producto order by f.id_producto), '{}'::uuid[]),
      coalesce(array_agg(f.precio_anterior order by f.id_producto), '{}'::numeric[]),
      coalesce(array_agg(f.precio_nuevo order by f.id_producto), '{}'::numeric[])
    ) as val
    from filas f
  )
  select
    f.id_producto,
    f.nombre,
    f.precio_anterior,
    f.precio_nuevo,
    f.costo_nuevo,
    f.id_regla_margen_resuelta,
    f.estado,
    f.es_primer_precio,
    f.cambia,
    h.val as huella
  from filas f, h
  order by f.nombre asc, f.id_producto asc;
end;
$$;

revoke all on function public.rf_previsualizar_precios(uuid[], numeric[], boolean, uuid, timestamptz, uuid, numeric[], numeric, boolean) from public, anon;
grant execute on function public.rf_previsualizar_precios(uuid[], numeric[], boolean, uuid, timestamptz, uuid, numeric[], numeric, boolean) to authenticated;

-- =====================================================================
-- 7. Las seis funciones de REQ-PRE-04
-- =====================================================================

-- 7.1 sp_set_costo_producto
drop function if exists public.sp_set_costo_producto(uuid, numeric, text, text, inet, numeric, numeric, date);

create or replace function public.sp_set_costo_producto(
  p_id_producto            uuid,
  p_costo                  numeric,
  p_moneda                 text default 'ARS',
  p_motivo                 text default null,
  p_ip                     inet default null,
  p_costo_original_usd     numeric default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_actualizar_precio      boolean default false,
  p_huella_precios         text default null
) returns uuid
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_id_costo uuid;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  v_id_costo := sp_aplicar_ultimo_costo(
    p_id_producto,
    p_costo,
    p_moneda,
    p_costo_original_usd,
    p_cotizacion_aplicada,
    p_cotizacion_fecha_valor,
    p_motivo,
    p_ip,
    true
  );

  perform interno.fn_cerrar_precios(
    v_tenant,
    array[p_id_producto],
    p_actualizar_precio,
    p_huella_precios,
    p_ip
  );

  return v_id_costo;
end;
$$;

revoke all on function public.sp_set_costo_producto(uuid, numeric, text, text, inet, numeric, numeric, date, boolean, text) from public, anon;
grant execute on function public.sp_set_costo_producto(uuid, numeric, text, text, inet, numeric, numeric, date, boolean, text) to authenticated;

-- 7.2 sp_corregir_costo_ingreso_producto
drop function if exists public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet);

create or replace function public.sp_corregir_costo_ingreso_producto(
  p_id_ingreso        uuid,
  p_id_producto       uuid,
  p_costo             numeric,
  p_motivo            text default null,
  p_ip                inet default null,
  p_actualizar_precio boolean default false,
  p_huella_precios    text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, interno, extensions, pg_temp
as $$
declare
  v_tenant                     uuid := auth_tenant_id();
  v_actor                      uuid := auth.uid();
  v_id_prov                    uuid;
  v_motivo                     text;
  v_ing                        record;
  v_linea                      record;
  v_ult                        record;
  v_moneda_ref                 text;
  v_cotiz_ref                  numeric(14, 4);
  v_fecha_val_ref              date;
  v_tiene_ref                  boolean := false;
  v_moneda                     text;
  v_cotizacion                 numeric(14, 4);
  v_costo_anterior_ars         numeric(14, 2);
  v_costo_nuevo_ars            numeric(14, 2);
  v_costo_anterior_usd         numeric(14, 2);
  v_costo_nuevo_usd            numeric(14, 2);
  v_id_correccion              uuid;
  v_lineas_total               integer := 0;
  v_lineas_corregidas          integer := 0;
  v_es_mas_reciente            boolean := false;
  v_unidades_actualizadas      integer := 0;
  v_unidades_vendidas          integer := 0;
  v_costo_producto_actualizado boolean := false;
  v_motivo_producto            text;
  v_cp                         record;
  v_prod_cotizacion            numeric(14, 4);
  v_prod_fecha_valor           date;
  v_prod_costo_ars             numeric(14, 2);
  v_id_costo_despues           uuid;
begin
  if not (
    (select auth_tiene_permiso('inventario', 'crear'))
    and (select auth_tiene_permiso('inventario', 'cargar_costos'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_costo is null or p_costo = 'NaN'::numeric or p_costo <= 0 then
    raise exception 'costo-invalido' using errcode = '22023';
  end if;

  v_motivo := nullif(btrim(p_motivo), '');
  if v_motivo is not null and char_length(v_motivo) > 200 then
    raise exception 'motivo-invalido' using errcode = '22023';
  end if;

  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso
     and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select im.id_ingreso, im.confirmado, im.tipo_ingreso, im.fecha, im.created_at
    into v_ing
    from ingreso_mercaderia im
   where im.id_ingreso = p_id_ingreso
     and im.id_tenant = v_tenant
     for update;

  if v_ing.id_ingreso is null then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if not exists (
    select 1
      from ingreso_mercaderia_detalle d
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
  ) then
    raise exception 'ingreso-detalle-not-found' using errcode = '42704';
  end if;

  if not coalesce(v_ing.confirmado, false) then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  for v_linea in
    select d.id_detalle,
           idc.id_detalle as id_detalle_costo,
           idc.costo_unitario,
           idc.costo_original_usd,
           idc.cotizacion_aplicada,
           idc.cotizacion_fecha_valor
      from ingreso_mercaderia_detalle d
      left join ingreso_detalle_costo idc
        on idc.id_detalle = d.id_detalle
       and idc.id_tenant = v_tenant
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
     order by d.id_detalle
  loop
    v_lineas_total := v_lineas_total + 1;

    if v_linea.id_detalle_costo is null then
      raise exception 'costo-pendiente' using errcode = '22023';
    end if;

    if v_linea.costo_original_usd is not null and v_linea.cotizacion_aplicada is not null then
      v_moneda := 'USD';
      v_cotizacion := v_linea.cotizacion_aplicada;
    else
      v_moneda := 'ARS';
      v_cotizacion := null;
    end if;

    if not v_tiene_ref then
      v_moneda_ref := v_moneda;
      v_cotiz_ref := v_cotizacion;
      v_fecha_val_ref := v_linea.cotizacion_fecha_valor;
      v_tiene_ref := true;
    else
      if v_moneda <> v_moneda_ref or v_cotizacion is distinct from v_cotiz_ref then
        raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
      end if;
    end if;
  end loop;

  if v_moneda_ref = 'USD' then
    v_costo_nuevo_usd := round(p_costo, 2);
    if v_costo_nuevo_usd <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
    v_costo_nuevo_ars := round(v_costo_nuevo_usd * v_cotiz_ref, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
  else
    v_costo_nuevo_usd := null;
    v_costo_nuevo_ars := round(p_costo, 2);
    if v_costo_nuevo_ars <= 0 then
      raise exception 'costo-invalido' using errcode = '22023';
    end if;
  end if;

  for v_linea in
    select d.id_detalle,
           idc.costo_unitario,
           idc.costo_original_usd,
           idc.cotizacion_aplicada
      from ingreso_mercaderia_detalle d
      join ingreso_detalle_costo idc
        on idc.id_detalle = d.id_detalle
       and idc.id_tenant = v_tenant
     where d.id_ingreso = p_id_ingreso
       and d.id_producto = p_id_producto
       and d.id_tenant = v_tenant
     order by d.id_detalle
  loop
    select moneda, costo_nuevo, costo_nuevo_usd
      into v_ult
      from ingreso_detalle_costo_correccion
     where id_detalle = v_linea.id_detalle
       and id_tenant = v_tenant
     order by created_at desc, id_correccion desc
     limit 1;

    if v_moneda_ref = 'USD' then
      v_costo_anterior_usd := coalesce(v_ult.costo_nuevo_usd, v_linea.costo_original_usd);
      v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
      if v_costo_nuevo_usd = v_costo_anterior_usd then
        continue;
      end if;
    else
      v_costo_anterior_usd := null;
      v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
      if v_costo_nuevo_ars = v_costo_anterior_ars then
        continue;
      end if;
    end if;

    insert into ingreso_detalle_costo_correccion (
      id_tenant, id_detalle, moneda,
      costo_anterior, costo_nuevo,
      costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada,
      motivo, id_usuario, created_at
    )
    values (
      v_tenant, v_linea.id_detalle, v_moneda_ref,
      v_costo_anterior_ars, v_costo_nuevo_ars,
      v_costo_anterior_usd, v_costo_nuevo_usd, v_cotiz_ref,
      v_motivo, v_actor, clock_timestamp()
    )
    returning id_correccion into v_id_correccion;

    v_lineas_corregidas := v_lineas_corregidas + 1;

    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (
      v_tenant, v_actor, 'ingreso_detalle_costo_correccion', v_id_correccion::text, 'crear',
      jsonb_build_object(
        'id_detalle', v_linea.id_detalle,
        'id_ingreso', p_id_ingreso,
        'id_producto', p_id_producto,
        'moneda', v_moneda_ref,
        'costo_anterior', v_costo_anterior_ars,
        'costo_nuevo', v_costo_nuevo_ars,
        'costo_anterior_usd', v_costo_anterior_usd,
        'costo_nuevo_usd', v_costo_nuevo_usd,
        'cotizacion_aplicada', v_cotiz_ref,
        'motivo', v_motivo
      ),
      p_ip
    );
  end loop;

  if v_lineas_corregidas = 0 then
    raise exception 'costo-sin-cambios' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_unidades_vendidas
    from item_producto ip
   where ip.id_tenant = v_tenant
     and ip.id_ingreso = p_id_ingreso
     and ip.id_producto = p_id_producto
     and ip.estado_item = 'vendido';

  if v_ing.tipo_ingreso = 'consignacion' then
    with upserted as (
      insert into item_costo(id_item, id_tenant, costo_ingreso)
      select ip.id_item, v_tenant, v_costo_nuevo_ars
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_ingreso = p_id_ingreso
         and ip.id_producto = p_id_producto
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
      on conflict (id_item) do update
        set costo_ingreso = excluded.costo_ingreso,
            updated_at = now()
      returning id_item
    )
    select count(*)::integer into v_unidades_actualizadas from upserted;
  end if;

  select not exists (
    select 1
      from ingreso_mercaderia_detalle d2
      join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso
      join ingreso_detalle_costo idc2 on idc2.id_detalle = d2.id_detalle
     where d2.id_tenant = v_tenant
       and d2.id_producto = p_id_producto
       and im2.id_ingreso <> p_id_ingreso
       and im2.confirmado = true
       and (
         im2.fecha > v_ing.fecha
         or (im2.fecha = v_ing.fecha and im2.created_at > v_ing.created_at)
         or (im2.fecha = v_ing.fecha and im2.created_at = v_ing.created_at and im2.id_ingreso > v_ing.id_ingreso)
       )
  ) into v_es_mas_reciente;

  if v_es_mas_reciente then
    select id_costo, moneda, cotizacion_aplicada, cotizacion_fecha_valor
      into v_cp
      from costo_producto
     where id_tenant = v_tenant
       and id_producto = p_id_producto
       and vigente_hasta is null;

    if v_moneda_ref = 'USD' then
      if v_cp.id_costo is not null and v_cp.moneda = 'USD' and v_cp.cotizacion_aplicada is not null then
        v_prod_cotizacion := v_cp.cotizacion_aplicada;
        v_prod_fecha_valor := v_cp.cotizacion_fecha_valor;
      else
        v_prod_cotizacion := v_cotiz_ref;
        v_prod_fecha_valor := v_fecha_val_ref;
      end if;
      v_prod_costo_ars := round(v_costo_nuevo_usd * v_prod_cotizacion, 2);
    else
      v_prod_cotizacion := null;
      v_prod_fecha_valor := null;
      v_prod_costo_ars := v_costo_nuevo_ars;
    end if;

    v_motivo_producto := case
      when v_motivo is not null then 'corrección ingreso: ' || v_motivo
      else 'corrección ingreso'
    end;

    v_id_costo_despues := sp_aplicar_ultimo_costo(
      p_id_producto,
      v_prod_costo_ars,
      v_moneda_ref,
      v_costo_nuevo_usd,
      v_prod_cotizacion,
      v_prod_fecha_valor,
      v_motivo_producto,
      p_ip,
      v_ing.tipo_ingreso <> 'consignacion'
    );

    v_costo_producto_actualizado := (v_id_costo_despues is not null and v_id_costo_despues is distinct from v_cp.id_costo);

    if v_ing.tipo_ingreso <> 'consignacion' then
      select count(*)::integer
        into v_unidades_actualizadas
        from item_producto ip
       where ip.id_tenant = v_tenant
         and ip.id_producto = p_id_producto
         and ip.tipo_ingreso = 'compra'
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
    end if;
  end if;

  if v_costo_producto_actualizado then
    perform interno.fn_cerrar_precios(
      v_tenant,
      array[p_id_producto],
      p_actualizar_precio,
      p_huella_precios,
      p_ip
    );
  end if;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  return jsonb_build_object(
    'lineas_corregidas', v_lineas_corregidas,
    'unidades_actualizadas', v_unidades_actualizadas,
    'unidades_vendidas', v_unidades_vendidas,
    'costo_producto_actualizado', v_costo_producto_actualizado
  );
end;
$$;

revoke all on function public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet, boolean, text) from public, anon;
grant execute on function public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet, boolean, text) to authenticated;

-- 7.3 sp_confirmar_ingreso
drop function if exists public.sp_confirmar_ingreso(uuid, inet);

create or replace function public.sp_confirmar_ingreso(
  p_id_ingreso        uuid,
  p_ip                inet default null,
  p_actualizar_precio boolean default false,
  p_huella_precios    text default null
) returns integer
language plpgsql
security invoker
set search_path = public, interno, extensions, pg_temp
as $$
declare
  v_tenant      uuid := auth_tenant_id();
  v_actor       uuid := auth.uid();
  v_id_prov     uuid;
  v_confirmado  boolean;
  v_tipo        tipo_ingreso;
  v_count       integer := 0;
  v_detalle     record;
  v_i           integer;
  v_qr          text;
  v_new_item    uuid;
  v_prod        record;
  v_all_prods   uuid[];
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select confirmado, tipo_ingreso into v_confirmado, v_tipo
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;

  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_confirmado then
    return 0;
  end if;

  select coalesce(array_agg(distinct d.id_producto order by d.id_producto), '{}'::uuid[])
    into v_all_prods
    from ingreso_mercaderia_detalle d
   where d.id_ingreso = p_id_ingreso
     and d.id_tenant = v_tenant;

  perform interno.fn_bloquear_costos_y_productos(v_tenant, v_all_prods);

  for v_detalle in
    select id_detalle, id_producto, cantidad, talle
      from ingreso_mercaderia_detalle
     where id_ingreso = p_id_ingreso and id_tenant = v_tenant
  loop
    for v_i in 1 .. v_detalle.cantidad loop
      v_qr := encode(gen_random_bytes(12), 'hex');

      insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
                                qr_code, estado_item, tipo_ingreso, talle)
      values (v_tenant, v_detalle.id_producto, p_id_ingreso, v_detalle.id_detalle,
              v_qr, 'disponible', v_tipo, v_detalle.talle)
      returning id_item into v_new_item;

      insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
                                  estado_desde, estado_hasta,
                                  referencia_tipo, referencia_id, id_usuario)
      values (v_tenant, v_new_item, 'alta',
              null, 'disponible',
              'ingreso', p_id_ingreso, v_actor);

      v_count := v_count + 1;
    end loop;
  end loop;

  if exists (
    select 1
      from ingreso_mercaderia_detalle d
      join producto p on p.id_producto = d.id_producto
     where d.id_ingreso = p_id_ingreso
       and d.id_tenant = v_tenant
       and p.activo = false
  ) then
    raise exception 'producto-dado-de-baja' using errcode = '22023';
  end if;

  perform fn_sellar_costo_ingreso(p_id_ingreso);

  if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    for v_prod in
      select id_producto,
             costo_unitario,
             costo_original_usd,
             cotizacion_aplicada,
             cotizacion_fecha_valor,
             case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
        from (
          select distinct on (d.id_producto)
                 d.id_producto,
                 c.costo_unitario,
                 c.costo_original_usd,
                 c.cotizacion_aplicada,
                 c.cotizacion_fecha_valor
            from ingreso_mercaderia_detalle d
            join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
           where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
           order by d.id_producto, d.id_detalle
        ) s
       order by s.id_producto
    loop
      if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
        perform sp_aplicar_ultimo_costo(
          v_prod.id_producto,
          v_prod.costo_unitario,
          v_prod.moneda,
          v_prod.costo_original_usd,
          v_prod.cotizacion_aplicada,
          v_prod.cotizacion_fecha_valor,
          'ingreso mercaderia',
          p_ip,
          v_tipo <> 'consignacion'
        );
      end if;
    end loop;
  end if;

  update ingreso_mercaderia
     set confirmado = true
   where id_ingreso = p_id_ingreso;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    for v_prod in
      select distinct on (d.id_producto)
             d.id_producto,
             c.costo_unitario
        from ingreso_mercaderia_detalle d
        join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
       where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
       order by d.id_producto, d.id_detalle
    loop
      if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
        perform fn_sellar_precio_inicial(v_prod.id_producto);
      end if;
    end loop;
  end if;

  perform interno.fn_cerrar_precios(
    v_tenant,
    v_all_prods,
    p_actualizar_precio,
    p_huella_precios,
    p_ip
  );

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'confirmar',
          jsonb_build_object('items_generados', v_count, 'tipo_ingreso', v_tipo),
          p_ip);

  return v_count;
end;
$$;

revoke all on function public.sp_confirmar_ingreso(uuid, inet, boolean, text) from public, anon;
grant execute on function public.sp_confirmar_ingreso(uuid, inet, boolean, text) to authenticated;

-- 7.4 sp_crear_ingreso_completo
drop function if exists public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer);

create or replace function public.sp_crear_ingreso_completo(
  p_id_proveedor           uuid default null,
  p_tipo_ingreso           tipo_ingreso default 'compra',
  p_numero_remito          text default null,
  p_agregar_a_ingreso      uuid default null,
  p_observaciones          text default null,
  p_moneda                 text default null,
  p_lineas                 jsonb default '[]'::jsonb,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_ip                     inet default null,
  p_condicion              text default null,
  p_plazo_dias             integer default null,
  p_actualizar_precio      boolean default false,
  p_huella_precios         text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant          uuid := auth_tenant_id();
  v_actor           uuid := auth.uid();
  v_id_proveedor    uuid := p_id_proveedor;
  v_tipo_ingreso    tipo_ingreso := coalesce(p_tipo_ingreso, 'compra');
  v_numero_remito   text := nullif(trim(p_numero_remito), '');
  v_numero_parte    smallint := 1;
  v_observaciones   text := nullif(trim(p_observaciones), '');
  v_origen_prov     uuid;
  v_origen          record;
  v_id_ingreso      uuid;
  v_items_generados integer;
  v_constraint      text;
  v_cta_cte_hab     boolean;
  v_condicion       text := 'contado';
  v_moneda          text := 'ARS';
  v_venc            date := null;
  v_hab             record;
  v_hab_cond        text;
  v_hab_plazo       integer;
  v_hab_moneda      text;
  v_zona            text;
  v_tiene_costo     boolean := false;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  if p_condicion is not null and p_condicion not in ('contado', 'cuenta_corriente') then
    raise exception 'condicion-pago-invalida' using errcode = '22023';
  end if;

  if p_condicion = 'contado' and p_plazo_dias is not null then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
    raise exception 'plazo-invalido' using errcode = '22023';
  end if;

  v_cta_cte_hab := fn_modulo_habilitado(v_tenant, 'cuenta_corriente');

  select exists (
    select 1
      from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) l
     where nullif(trim(l->>'costoUnitario'), '') is not null
  ) into v_tiene_costo;

  if p_agregar_a_ingreso is not null then
    select id_proveedor
      into v_origen_prov
      from ingreso_mercaderia
     where id_ingreso = p_agregar_a_ingreso
       and id_tenant = v_tenant;

    if not found then
      raise exception 'ingreso-not-found' using errcode = '42704';
    end if;

    if v_origen_prov is not null then
      perform interno.fn_bloquear_cuenta_proveedor(v_origen_prov);
    end if;

    select id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at,
           condicion_pago, moneda, fecha_vencimiento
      into v_origen
      from ingreso_mercaderia
     where id_ingreso = p_agregar_a_ingreso
       and id_tenant = v_tenant
       for update;

    if not found then
      raise exception 'ingreso-not-found' using errcode = '42704';
    end if;

    if not v_origen.confirmado then
      raise exception 'ingreso-no-confirmado' using errcode = '22023';
    end if;

    if v_origen.cancelado_at is not null then
      raise exception 'ingreso-ya-cancelado' using errcode = '22023';
    end if;

    if v_origen.numero_remito is null or trim(v_origen.numero_remito) = '' then
      raise exception 'ingreso-sin-remito' using errcode = '22023';
    end if;

    if v_origen.tipo_ingreso = 'consignacion' and not (
      fn_modulo_habilitado(v_tenant, 'consignaciones') and
      fn_modulo_habilitado(v_tenant, 'rendiciones')
    ) then
      raise exception 'tipo-ingreso-invalido' using errcode = '42501';
    end if;

    if v_origen.tipo_ingreso = 'consignacion' and v_origen.id_proveedor is null then
      raise exception 'proveedor-requerido' using errcode = '22023';
    end if;

    v_id_proveedor  := v_origen.id_proveedor;
    v_tipo_ingreso  := v_origen.tipo_ingreso;
    v_numero_remito := v_origen.numero_remito;

    if not v_cta_cte_hab then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'module-disabled' using errcode = 'P0001';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    else
      v_condicion := v_origen.condicion_pago;
      v_venc      := v_origen.fecha_vencimiento;
      if v_origen.moneda is not null then
        if v_tiene_costo then
          if p_moneda is null then
            if v_origen.moneda <> 'ARS' then
              raise exception 'moneda-requerida' using errcode = '22023';
            end if;
          elsif p_moneda <> v_origen.moneda then
            raise exception 'moneda-ingreso-distinta' using errcode = '22023';
          end if;
        end if;
        v_moneda := v_origen.moneda;
      else
        v_moneda := coalesce(p_moneda, 'ARS');
      end if;
    end if;

    select coalesce(max(numero_parte), 0) + 1
      into v_numero_parte
      from ingreso_mercaderia
     where id_tenant = v_tenant
       and numero_remito = v_numero_remito
       and id_proveedor is not distinct from v_id_proveedor;
  else
    if v_tipo_ingreso = 'consignacion' and v_id_proveedor is null then
      raise exception 'proveedor-requerido' using errcode = '22023';
    end if;

    if v_id_proveedor is not null and not exists (
      select 1 from proveedor
       where id_proveedor = v_id_proveedor and id_tenant = v_tenant
    ) then
      raise exception 'proveedor-not-found' using errcode = '42704';
    end if;

    if v_id_proveedor is not null then
      perform interno.fn_bloquear_cuenta_proveedor(v_id_proveedor);
    end if;

    if v_numero_remito is not null and exists (
      select 1 from ingreso_mercaderia
       where id_tenant = v_tenant
         and numero_remito = v_numero_remito
         and id_proveedor is not distinct from v_id_proveedor
    ) then
      raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
    end if;

    if not v_cta_cte_hab then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'module-disabled' using errcode = 'P0001';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    elsif v_tipo_ingreso = 'consignacion' or v_id_proveedor is null then
      if p_condicion = 'cuenta_corriente' then
        raise exception 'condicion-pago-invalida' using errcode = '22023';
      end if;
      v_condicion := 'contado';
      v_venc      := null;
      v_moneda    := coalesce(p_moneda, 'ARS');
    else
      select condicion_pago, plazo_dias, moneda
        into v_hab
        from proveedor_condicion_pago
       where id_proveedor = v_id_proveedor
         and id_tenant = v_tenant;

      v_hab_cond   := coalesce(v_hab.condicion_pago, 'contado');
      v_hab_plazo  := v_hab.plazo_dias;
      v_hab_moneda := coalesce(v_hab.moneda, 'ARS');

      if p_condicion is not null then
        v_condicion := p_condicion;
        if v_condicion = 'cuenta_corriente' and p_plazo_dias is not null then
          select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
          v_venc := (now() at time zone v_zona)::date + p_plazo_dias;
        else
          v_venc := null;
        end if;
      else
        if p_plazo_dias is not null then
          raise exception 'plazo-invalido' using errcode = '22023';
        end if;
        v_condicion := v_hab_cond;
        if v_condicion = 'cuenta_corriente' and v_hab_plazo is not null then
          select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
          v_venc := (now() at time zone v_zona)::date + v_hab_plazo;
        else
          v_venc := null;
        end if;
      end if;

      if p_moneda is not null then
        v_moneda := p_moneda;
      else
        if v_hab_moneda <> 'ARS' and v_tiene_costo then
          raise exception 'moneda-requerida' using errcode = '22023';
        end if;
        v_moneda := v_hab_moneda;
      end if;
    end if;
  end if;

  begin
    insert into ingreso_mercaderia(
      id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
      observaciones, id_usuario_alta, condicion_pago, moneda, fecha_vencimiento
    )
    values (
      v_tenant, v_id_proveedor, v_tipo_ingreso, v_numero_remito, v_numero_parte,
      v_observaciones, v_actor, v_condicion, v_moneda, v_venc
    )
    returning id_ingreso into v_id_ingreso;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'ingreso_mercaderia_remito_uniq' then
        if p_agregar_a_ingreso is not null then
          raise exception 'parte-remito-conflicto' using errcode = '23505';
        else
          raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
        end if;
      end if;
      raise;
  end;

  perform sp_importar_remito(
    v_id_ingreso,
    v_moneda,
    coalesce(p_lineas, '[]'::jsonb),
    p_ip,
    p_cotizacion_aplicada,
    p_cotizacion_fecha_valor
  );

  v_items_generados := sp_confirmar_ingreso(
    v_id_ingreso,
    p_ip,
    p_actualizar_precio,
    p_huella_precios
  );

  return jsonb_build_object(
    'id_ingreso', v_id_ingreso,
    'items_generados', v_items_generados
  );
end;
$$;

revoke all on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer, boolean, text) from public, anon;
grant execute on function public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer, boolean, text) to authenticated;

-- 7.5 sp_completar_costo_ingreso
drop function if exists public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date);

create or replace function public.sp_completar_costo_ingreso(
  p_id_ingreso             uuid,
  p_lineas                 jsonb,
  p_ip                     inet default null,
  p_moneda                 text default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_actualizar_precio      boolean default false,
  p_huella_precios         text default null
) returns integer
language plpgsql
security invoker
set search_path = public, interno, extensions, pg_temp
as $$
declare
  v_tenant                   uuid := auth_tenant_id();
  v_actor                    uuid := auth.uid();
  v_id_prov                  uuid;
  v_confirmado               boolean;
  v_tipo                     tipo_ingreso;
  v_moneda_ing               text;
  v_linea                    jsonb;
  v_id_detalle               uuid;
  v_costo                    numeric;
  v_costo_usd                numeric;
  v_det                      record;
  v_items_actualizados       integer := 0;
  v_total_items_actualizados integer := 0;
  v_prod                     record;
  v_prod_ids                 uuid[];
begin
  if not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
    raise exception 'moneda-invalida' using errcode = '22023';
  end if;

  select id_proveedor
    into v_id_prov
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant;

  if not found then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_id_prov is not null then
    perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
  end if;

  select confirmado, tipo_ingreso, moneda
    into v_confirmado, v_tipo, v_moneda_ing
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;

  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if not v_confirmado then
    raise exception 'ingreso-no-confirmado' using errcode = '22023';
  end if;

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    return 0;
  end if;

  if v_moneda_ing = 'USD' then
    if p_moneda is not null and p_moneda <> 'USD' then
      raise exception 'moneda-ingreso-distinta' using errcode = '22023';
    end if;
    if p_moneda is null and exists (
      select 1
        from jsonb_array_elements(p_lineas) l
       where nullif(trim(coalesce(l->>'costo_original_usd', l->>'costoOriginalUsd')), '') is null
    ) then
      raise exception 'moneda-ingreso-distinta' using errcode = '22023';
    end if;
    if p_cotizacion_aplicada is null or p_cotizacion_aplicada = 'NaN'::numeric or p_cotizacion_aplicada <= 0 then
      raise exception 'sin-cotizacion-dolar' using errcode = '22023';
    end if;
  elsif p_moneda = 'USD' then
    raise exception 'moneda-ingreso-distinta' using errcode = '22023';
  end if;

  for v_linea in select * from jsonb_array_elements(p_lineas)
  loop
    v_id_detalle := coalesce(v_linea->>'id_detalle', v_linea->>'idDetalle')::uuid;

    if v_id_detalle is null then
      continue;
    end if;

    select id_detalle, id_producto
      into v_det
      from ingreso_mercaderia_detalle
     where id_detalle = v_id_detalle
       and id_ingreso = p_id_ingreso
       and id_tenant = v_tenant;

    if v_det.id_detalle is null then
      raise exception 'detalle-not-found: %', v_id_detalle using errcode = '42704';
    end if;

    if not exists (
      select 1 from ingreso_detalle_costo where id_detalle = v_det.id_detalle
    ) then
      if v_moneda_ing = 'USD' then
        v_costo_usd := coalesce(
          nullif(trim(v_linea->>'costo_original_usd'), ''),
          nullif(trim(v_linea->>'costoOriginalUsd'), '')
        )::numeric;

        if v_costo_usd is null then
          if p_moneda = 'USD' then
            v_costo_usd := coalesce(
              nullif(trim(v_linea->>'costo_unitario'), ''),
              nullif(trim(v_linea->>'costoUnitario'), '')
            )::numeric;
          else
            raise exception 'moneda-ingreso-distinta' using errcode = '22023';
          end if;
        end if;

        if v_costo_usd is null or v_costo_usd = 'NaN'::numeric or v_costo_usd <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        v_costo := round(v_costo_usd * p_cotizacion_aplicada, 2);
        if v_costo is null or v_costo <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        insert into ingreso_detalle_costo(
          id_detalle, id_tenant, costo_unitario,
          costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
        )
        values (
          v_det.id_detalle, v_tenant, v_costo,
          round(v_costo_usd, 2), p_cotizacion_aplicada, p_cotizacion_fecha_valor
        );
      else
        v_costo := coalesce(v_linea->>'costo_unitario', v_linea->>'costoUnitario')::numeric;

        if v_costo is null or v_costo = 'NaN'::numeric or v_costo <= 0 then
          raise exception 'costo-invalido' using errcode = '22023';
        end if;

        insert into ingreso_detalle_costo(id_detalle, id_tenant, costo_unitario)
        values (v_det.id_detalle, v_tenant, v_costo);
      end if;

      with upserted as (
        insert into item_costo(id_item, id_tenant, costo_ingreso)
        select ip.id_item, v_tenant, v_costo
          from item_producto ip
         where ip.id_ingreso_detalle = v_det.id_detalle
           and ip.id_tenant = v_tenant
           and ip.estado_item <> 'vendido'
        on conflict (id_item) do update
          set costo_ingreso = excluded.costo_ingreso,
              updated_at = now()
        returning id_item
      )
      select count(*) into v_items_actualizados from upserted;

      v_total_items_actualizados := v_total_items_actualizados + v_items_actualizados;
    end if;
  end loop;

  if exists (
    select 1
      from ingreso_mercaderia_detalle d
      left join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
     where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
     group by d.id_producto
    having count(distinct c.costo_unitario) > 1
        or (bool_or(c.costo_unitario is null) and bool_or(c.costo_unitario is not null))
  ) then
    raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct d.id_producto order by d.id_producto), '{}'::uuid[])
    into v_prod_ids
    from ingreso_mercaderia_detalle d
   where d.id_ingreso = p_id_ingreso
     and d.id_tenant = v_tenant
     and d.id_detalle in (
       select coalesce(l->>'id_detalle', l->>'idDetalle')::uuid
         from jsonb_array_elements(p_lineas) l
     );

  perform interno.fn_bloquear_costos_y_productos(v_tenant, v_prod_ids);

  for v_prod in
    select id_producto,
           costo_unitario,
           costo_original_usd,
           cotizacion_aplicada,
           cotizacion_fecha_valor,
           case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
      from (
        select distinct on (d.id_producto)
               d.id_producto,
               c.costo_unitario,
               c.costo_original_usd,
               c.cotizacion_aplicada,
               c.cotizacion_fecha_valor
          from ingreso_mercaderia_detalle d
          join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
         where d.id_ingreso = p_id_ingreso
           and d.id_tenant = v_tenant
           and d.id_detalle in (
             select coalesce(l->>'id_detalle', l->>'idDetalle')::uuid
               from jsonb_array_elements(p_lineas) l
           )
         order by d.id_producto, d.id_detalle
      ) s
     order by s.id_producto
  loop
    if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
      perform sp_aplicar_ultimo_costo(
        v_prod.id_producto,
        v_prod.costo_unitario,
        v_prod.moneda,
        v_prod.costo_original_usd,
        v_prod.cotizacion_aplicada,
        v_prod.cotizacion_fecha_valor,
        'completar costo ingreso',
        p_ip,
        v_tipo <> 'consignacion'
      );
    end if;
  end loop;

  perform fn_sellar_cargo_ingreso(p_id_ingreso);

  perform interno.fn_cerrar_precios(
    v_tenant,
    v_prod_ids,
    p_actualizar_precio,
    p_huella_precios,
    p_ip
  );

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'completar_costo',
          jsonb_build_object('items_actualizados', v_total_items_actualizados,
                             'lineas_enviadas', jsonb_array_length(p_lineas)),
          p_ip);

  return v_total_items_actualizados;
end;
$$;

revoke all on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date, boolean, text) from public, anon;
grant execute on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date, boolean, text) to authenticated;

-- 7.6 sp_set_producto_activo
drop function if exists public.sp_set_producto_activo(uuid, boolean, text, integer, inet);

create or replace function public.sp_set_producto_activo(
  p_id_producto        uuid,
  p_activo             boolean,
  p_motivo_stock       text default null,
  p_unidades_esperadas integer default null,
  p_ip                 inet default null,
  p_actualizar_precio  boolean default false,
  p_huella_precios     text default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant          uuid := auth_tenant_id();
  v_actor           uuid := auth.uid();
  v_activo_actual   boolean;
  v_items_disp      uuid[];
  v_id_item         uuid;
  v_cant_disp       integer := 0;
  v_tiene_compr     boolean := false;
  v_costo           record;
  v_cotizacion      jsonb;
  v_valor_cotiz     numeric;
  v_fecha_valor     date;
  v_desactualizada  boolean;
  v_costo_revaluado boolean := false;
begin
  if not (select auth_tiene_permiso('inventario', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_activo = false then
    select array_agg(ip.id_item order by ip.id_item)
      into v_items_disp
      from (
        select id_item
          from item_producto
         where id_tenant = v_tenant
           and id_producto = p_id_producto
           and estado_item = 'disponible'
         order by id_item
         for update
      ) ip;

    select activo
      into v_activo_actual
      from producto
     where id_producto = p_id_producto
       and id_tenant = v_tenant
     for update;

    if v_activo_actual is null then
      raise exception 'producto-not-found' using errcode = '42704';
    end if;

    if v_activo_actual = false then
      return jsonb_build_object(
        'activo', false,
        'unidades_dadas_de_baja', 0,
        'costo_revaluado', false
      );
    end if;

    select count(*)
      into v_cant_disp
      from item_producto
     where id_tenant = v_tenant
       and id_producto = p_id_producto
       and estado_item = 'disponible';

    select (
      exists (
        select 1
          from item_producto ip
         where ip.id_tenant = v_tenant
           and ip.id_producto = p_id_producto
           and ip.estado_item in ('reservado', 'en_revendedora', 'devuelto_cliente')
      )
      or exists (
        select 1
          from detalle_reserva dr
          join item_producto ip on ip.id_item = dr.id_item
         where ip.id_tenant = v_tenant
           and ip.id_producto = p_id_producto
           and dr.estado = 'activa'
      )
      or exists (
        select 1
          from consignacion_detalle cd
          join item_producto ip on ip.id_item = cd.id_item
         where ip.id_tenant = v_tenant
           and ip.id_producto = p_id_producto
           and cd.estado = 'pendiente'
      )
      or exists (
        select 1
          from consignacion_revendedora_detalle crd
          join item_producto ip on ip.id_item = crd.id_item
         where ip.id_tenant = v_tenant
           and ip.id_producto = p_id_producto
           and crd.estado_detalle in ('pendiente', 'en_poder')
      )
    ) into v_tiene_compr;

    if v_tiene_compr then
      raise exception 'producto-con-unidades-comprometidas' using errcode = '22023';
    end if;

    if v_cant_disp > 500 then
      raise exception 'baja-excede-maximo' using errcode = '22023';
    end if;

    if (v_cant_disp > 0 and p_unidades_esperadas is distinct from v_cant_disp)
       or (v_cant_disp = 0 and p_unidades_esperadas is not null and p_unidades_esperadas <> 0)
    then
      raise exception 'stock-cambio' using errcode = '22023';
    end if;

    if v_cant_disp > 0 and (p_motivo_stock is null or p_motivo_stock not in ('perdida', 'error_carga')) then
      raise exception 'motivo-baja-invalido' using errcode = '22023';
    end if;

    update producto
       set activo = false
     where id_producto = p_id_producto
       and id_tenant = v_tenant;

    if v_cant_disp > 0 and v_items_disp is not null then
      foreach v_id_item in array v_items_disp loop
        perform interno.fn_transicion_item_producto_nucleo(
          v_tenant,
          v_actor,
          v_id_item,
          'baja'::estado_item,
          'baja',
          p_id_producto,
          'producto',
          p_ip
        );
      end loop;

      update item_producto
         set motivo_baja = p_motivo_stock
       where id_tenant = v_tenant
         and id_item = any(v_items_disp);
    end if;

    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (
      v_tenant,
      v_actor,
      'producto',
      p_id_producto::text,
      'baja',
      case
        when v_cant_disp > 0 then jsonb_build_object('motivo_stock', p_motivo_stock, 'unidades', v_cant_disp)
        else jsonb_build_object('unidades', 0)
      end,
      p_ip
    );

    return jsonb_build_object(
      'activo', false,
      'unidades_dadas_de_baja', v_cant_disp,
      'costo_revaluado', false
    );
  else
    select activo
      into v_activo_actual
      from producto
     where id_producto = p_id_producto
       and id_tenant = v_tenant
     for update;

    if v_activo_actual is null then
      raise exception 'producto-not-found' using errcode = '42704';
    end if;

    if v_activo_actual = true then
      return jsonb_build_object(
        'activo', true,
        'unidades_dadas_de_baja', 0,
        'costo_revaluado', false
      );
    end if;

    update producto
       set activo = true
     where id_producto = p_id_producto
       and id_tenant = v_tenant;

    if (select auth_tiene_permiso('precios', 'editar_cotizacion'))
       and (select auth_tiene_permiso('inventario', 'ver_costos'))
    then
      select costo, moneda, costo_original_usd, cotizacion_aplicada
        into v_costo
        from costo_producto
       where id_tenant = v_tenant
         and id_producto = p_id_producto
         and vigente_hasta is null;

      if v_costo.moneda = 'USD' and v_costo.costo_original_usd is not null then
        v_cotizacion := sp_get_cotizacion_vigente();
        v_valor_cotiz := nullif(v_cotizacion->>'valor', '')::numeric;
        v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
        v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);

        if v_valor_cotiz is not null
           and v_valor_cotiz > 0
           and v_fecha_valor is not null
           and not v_desactualizada
           and v_costo.cotizacion_aplicada is distinct from v_valor_cotiz
        then
          perform sp_aplicar_ultimo_costo(
            p_id_producto,
            round(v_costo.costo_original_usd * v_valor_cotiz, 2),
            'USD',
            v_costo.costo_original_usd,
            v_valor_cotiz,
            v_fecha_valor,
            'reactivacion',
            p_ip,
            true
          );
          v_costo_revaluado := true;
        end if;
      end if;
    end if;

    if v_costo_revaluado then
      perform interno.fn_cerrar_precios(
        v_tenant,
        array[p_id_producto],
        p_actualizar_precio,
        p_huella_precios,
        p_ip
      );
    else
      perform interno.fn_refrescar_marca_precio(v_tenant, array[p_id_producto]);
    end if;

    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (
      v_tenant,
      v_actor,
      'producto',
      p_id_producto::text,
      'reactivar',
      jsonb_build_object('costo_revaluado', v_costo_revaluado),
      p_ip
    );

    return jsonb_build_object(
      'activo', true,
      'unidades_dadas_de_baja', 0,
      'costo_revaluado', v_costo_revaluado
    );
  end if;
end;
$$;

revoke all on function public.sp_set_producto_activo(uuid, boolean, text, integer, inet, boolean, text) from public, anon;
grant execute on function public.sp_set_producto_activo(uuid, boolean, text, integer, inet, boolean, text) to authenticated;

-- DOWN:
-- drop function if exists public.rf_previsualizar_precios(uuid[], numeric[], boolean, uuid, timestamptz, uuid, numeric[], numeric, boolean);
-- drop function if exists interno.fn_cerrar_precios(uuid, uuid[], boolean, text, inet);
-- drop function if exists interno.fn_aplicar_precios(uuid, uuid[], inet, text);
-- drop function if exists interno.fn_huella_precios(uuid[], numeric[], numeric[]);
-- drop function if exists interno.fn_bloquear_costos_y_productos(uuid, uuid[]);
-- drop function if exists interno.fn_precios_proyectados(uuid, uuid[], uuid, numeric[], boolean, uuid, timestamptz);
-- drop function if exists public.resolver_regla_margen(uuid, uuid, boolean, uuid, timestamptz);
-- drop function if exists public.sp_set_costo_producto(uuid, numeric, text, text, inet, numeric, numeric, date, boolean, text);
-- drop function if exists public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet, boolean, text);
-- drop function if exists public.sp_confirmar_ingreso(uuid, inet, boolean, text);
-- drop function if exists public.sp_crear_ingreso_completo(uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer, boolean, text);
-- drop function if exists public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date, boolean, text);
-- drop function if exists public.sp_set_producto_activo(uuid, boolean, text, integer, inet, boolean, text);
--
-- create or replace function resolver_regla_margen(
--   p_id_producto   uuid,
--   p_excluir_regla uuid default null
-- ) returns regla_precio
-- language sql
-- stable
-- security invoker
-- set search_path = public, pg_temp
-- as $$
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
--      and (p_excluir_regla is null or r.id_regla <> p_excluir_regla)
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
-- revoke all on function resolver_regla_margen(uuid, uuid) from public, anon;
-- grant execute on function resolver_regla_margen(uuid, uuid) to authenticated;
--
-- create or replace function interno.fn_precios_proyectados(
--   p_tenant        uuid,
--   p_ids           uuid[],
--   p_excluir_regla uuid default null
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
--     select distinct u.id from unnest(p_ids) as u(id)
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
--       when r.id_regla is null then null::numeric
--       else fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor)
--     end as proyectado,
--     case
--       when not v_puede_comparar then 'sin-permiso'
--       when cp.costo is null then 'sin-costo'
--       when r.id_regla is null then 'sin-regla'
--       else 'calculado'
--     end as estado
--   from ids
--   join producto p on p.id_producto = ids.id and p.id_tenant = p_tenant
--   left join costo_producto cp on v_ver_costos and cp.id_producto = p.id_producto and cp.id_tenant = p_tenant and cp.vigente_hasta is null
--   left join lateral resolver_regla_margen(p.id_producto, p_excluir_regla) r on v_ver_margenes;
-- end;
-- $$;
-- revoke all on function interno.fn_precios_proyectados(uuid, uuid[], uuid) from public, anon;
-- grant execute on function interno.fn_precios_proyectados(uuid, uuid[], uuid) to authenticated;
--
-- create or replace function interno.fn_aplicar_precios(
--   p_tenant uuid,
--   p_ids    uuid[],
--   p_ip     inet default null
-- ) returns table (id_producto uuid, precio numeric)
-- language plpgsql
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_actor uuid := auth.uid();
--   v_ids   uuid[];
-- begin
--   if not ((select auth_tiene_permiso('precios', 'editar')) and (select auth_tiene_permiso('inventario', 'ver_costos')) and (select auth_tiene_permiso('precios', 'ver_margenes'))) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if p_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[]) into v_ids from unnest(coalesce(p_ids, '{}'::uuid[])) as u(id);
--   if coalesce(array_length(v_ids, 1), 0) = 0 then return; end if;
--   perform 1 from costo_producto cp where cp.id_tenant = p_tenant and cp.id_producto = any(v_ids) and cp.vigente_hasta is null order by cp.id_producto asc for update;
--   perform 1 from producto p where p.id_tenant = p_tenant and p.id_producto = any(v_ids) order by p.id_producto asc for update;
--   return query
--   with proj as (
--     select fp.id_producto, fp.costo_vigente, fp.id_regla_margen_resuelta, fp.regla_tipo_valor, fp.regla_valor, fp.proyectado, fp.estado, p.precio_venta as precio_anterior,
--       case when fp.estado in ('sin-costo', 'sin-regla') then p.precio_venta else fp.proyectado end as nuevo_precio,
--       case when fp.estado = 'sin-costo' then p.id_regla_margen_aplicada when fp.estado = 'sin-regla' then null::uuid else fp.id_regla_margen_resuelta end as nueva_regla,
--       case when fp.estado = 'sin-costo' then p.precio_venta_desactualizado else false end as nueva_marca
--     from interno.fn_precios_proyectados(p_tenant, v_ids) fp
--     join producto p on p.id_producto = fp.id_producto and p.id_tenant = p_tenant
--   ),
--   upd as (
--     update producto p set precio_venta = proj.nuevo_precio, id_regla_margen_aplicada = proj.nueva_regla, precio_venta_resuelto_at = now(), precio_venta_desactualizado = proj.nueva_marca
--     from proj where p.id_producto = proj.id_producto and p.id_tenant = p_tenant
--     and (p.precio_venta is distinct from proj.nuevo_precio or p.id_regla_margen_aplicada is distinct from proj.nueva_regla or p.precio_venta_desactualizado is distinct from proj.nueva_marca)
--     returning p.id_producto, proj.precio_anterior, proj.nuevo_precio, proj.costo_vigente, proj.nueva_regla, proj.regla_tipo_valor, proj.regla_valor, proj.estado
--   ),
--   aud as (
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     select p_tenant, v_actor, 'producto', upd.id_producto::text, 'recalcular_precio',
--       jsonb_build_object('precio_anterior', upd.precio_anterior, 'precio_nuevo', upd.nuevo_precio, 'costo', upd.costo_vigente, 'id_regla_margen', upd.nueva_regla, 'tipo_valor', upd.regla_tipo_valor, 'valor', upd.regla_valor), p_ip
--     from upd where upd.estado <> 'sin-costo'
--   )
--   select proj.id_producto, proj.nuevo_precio as precio from proj order by proj.id_producto asc;
-- end;
-- $$;
-- revoke all on function interno.fn_aplicar_precios(uuid, uuid[], inet) from public, anon;
-- grant execute on function interno.fn_aplicar_precios(uuid, uuid[], inet) to authenticated;
--
-- create or replace function fn_sellar_precio_inicial(p_id_producto uuid) returns void
-- language plpgsql security definer set search_path = public, extensions, pg_temp as $$
-- declare v_tenant uuid := auth_tenant_id(); v_actor uuid := auth.uid(); v_precio_actual numeric; v_costo numeric; v_regla regla_precio; v_precio_nuevo numeric;
-- begin
--   if not ((select auth_tiene_permiso('inventario', 'cargar_costos')) or ((select auth_tiene_permiso('precios', 'editar_cotizacion')) and (select auth_tiene_permiso('inventario', 'ver_costos')))) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then raise exception 'no-tenant' using errcode = '42501'; end if;
--   if auth_revendedora_id() is not null then raise exception 'no-permission' using errcode = '42501'; end if;
--   select precio_venta into v_precio_actual from producto where id_producto = p_id_producto and id_tenant = v_tenant for update;
--   if not found or v_precio_actual is not null then return; end if;
--   if exists (select 1 from ingreso_mercaderia_detalle d join ingreso_mercaderia im on im.id_ingreso = d.id_ingreso where d.id_tenant = v_tenant and d.id_producto = p_id_producto and im.id_tenant = v_tenant and im.confirmado = false) then return; end if;
--   select costo into v_costo from costo_producto where id_tenant = v_tenant and id_producto = p_id_producto and vigente_hasta is null limit 1;
--   if v_costo is null or v_costo <= 0 then return; end if;
--   select * into v_regla from resolver_regla_margen(p_id_producto);
--   if v_regla.id_regla is null then return; end if;
--   v_precio_nuevo := fn_calcular_precio_con_margen(v_costo, v_regla.tipo_valor, v_regla.valor);
--   update producto set precio_venta = v_precio_nuevo, id_regla_margen_aplicada = v_regla.id_regla, precio_venta_resuelto_at = now(), precio_venta_desactualizado = false where id_producto = p_id_producto and id_tenant = v_tenant and precio_venta is null;
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip) values (v_tenant, v_actor, 'producto', p_id_producto::text, 'sellar_precio_inicial', jsonb_build_object('precio_anterior', null, 'precio_nuevo', v_precio_nuevo, 'costo', v_costo, 'id_regla_margen', v_regla.id_regla, 'tipo_valor', v_regla.tipo_valor, 'valor', v_regla.valor), null);
-- end;
-- $$;
--
-- create or replace function sp_set_costo_producto(p_id_producto uuid, p_costo numeric, p_moneda text default 'ARS', p_motivo text default null, p_ip inet default null, p_costo_original_usd numeric default null, p_cotizacion_aplicada numeric default null, p_cotizacion_fecha_valor date default null) returns uuid
-- language plpgsql security invoker set search_path = public, pg_temp as $$
-- declare v_tenant uuid := auth_tenant_id();
-- begin
--   if not (select auth_tiene_permiso('inventario', 'crear')) then raise exception 'no-permission' using errcode = '42501'; end if;
--   if v_tenant is null then raise exception 'no-tenant' using errcode = '42501'; end if;
--   return sp_aplicar_ultimo_costo(p_id_producto, p_costo, p_moneda, p_costo_original_usd, p_cotizacion_aplicada, p_cotizacion_fecha_valor, p_motivo, p_ip, true);
-- end;
-- $$;
-- grant execute on function sp_set_costo_producto(uuid, numeric, text, text, inet, numeric, numeric, date) to authenticated;

-- create or replace function public.sp_crear_ingreso_completo(
--   p_id_proveedor           uuid default null,
--   p_tipo_ingreso           tipo_ingreso default 'compra',
--   p_numero_remito          text default null,
--   p_agregar_a_ingreso      uuid default null,
--   p_observaciones          text default null,
--   p_moneda                 text default null,
--   p_lineas                 jsonb default '[]'::jsonb,
--   p_cotizacion_aplicada    numeric default null,
--   p_cotizacion_fecha_valor date default null,
--   p_ip                     inet default null,
--   p_condicion              text default null,
--   p_plazo_dias             integer default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant          uuid := auth_tenant_id();
--   v_actor           uuid := auth.uid();
--   v_id_proveedor    uuid := p_id_proveedor;
--   v_tipo_ingreso    tipo_ingreso := coalesce(p_tipo_ingreso, 'compra');
--   v_numero_remito   text := nullif(trim(p_numero_remito), '');
--   v_numero_parte    smallint := 1;
--   v_observaciones   text := nullif(trim(p_observaciones), '');
--   v_origen_prov     uuid;
--   v_origen          record;
--   v_id_ingreso      uuid;
--   v_items_generados integer;
--   v_constraint      text;
--   v_cta_cte_hab     boolean;
--   v_condicion       text := 'contado';
--   v_moneda          text := 'ARS';
--   v_venc            date := null;
--   v_hab             record;
--   v_hab_cond        text;
--   v_hab_plazo       integer;
--   v_hab_moneda      text;
--   v_zona            text;
--   v_tiene_costo     boolean := false;
-- begin
--   if not (select auth_tiene_permiso('inventario', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
-- 
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
-- 
--   if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
--     raise exception 'moneda-invalida' using errcode = '22023';
--   end if;
-- 
--   if p_condicion is not null and p_condicion not in ('contado', 'cuenta_corriente') then
--     raise exception 'condicion-pago-invalida' using errcode = '22023';
--   end if;
-- 
--   if p_condicion = 'contado' and p_plazo_dias is not null then
--     raise exception 'plazo-invalido' using errcode = '22023';
--   end if;
-- 
--   if p_plazo_dias is not null and (p_plazo_dias < 1 or p_plazo_dias > 365) then
--     raise exception 'plazo-invalido' using errcode = '22023';
--   end if;
-- 
--   v_cta_cte_hab := fn_modulo_habilitado(v_tenant, 'cuenta_corriente');
-- 
--   select exists (
--     select 1
--       from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) l
--      where nullif(trim(l->>'costoUnitario'), '') is not null
--   ) into v_tiene_costo;
-- 
--   if p_agregar_a_ingreso is not null then
--     -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
--     select id_proveedor
--       into v_origen_prov
--       from ingreso_mercaderia
--      where id_ingreso = p_agregar_a_ingreso
--        and id_tenant = v_tenant;
-- 
--     if not found then
--       raise exception 'ingreso-not-found' using errcode = '42704';
--     end if;
-- 
--     if v_origen_prov is not null then
--       perform interno.fn_bloquear_cuenta_proveedor(v_origen_prov);
--     end if;
-- 
--     select id_proveedor, tipo_ingreso, numero_remito, confirmado, cancelado_at,
--            condicion_pago, moneda, fecha_vencimiento
--       into v_origen
--       from ingreso_mercaderia
--      where id_ingreso = p_agregar_a_ingreso
--        and id_tenant = v_tenant
--        for update;
-- 
--     if not found then
--       raise exception 'ingreso-not-found' using errcode = '42704';
--     end if;
-- 
--     if not v_origen.confirmado then
--       raise exception 'ingreso-no-confirmado' using errcode = '22023';
--     end if;
-- 
--     if v_origen.cancelado_at is not null then
--       raise exception 'ingreso-ya-cancelado' using errcode = '22023';
--     end if;
-- 
--     if v_origen.numero_remito is null or trim(v_origen.numero_remito) = '' then
--       raise exception 'ingreso-sin-remito' using errcode = '22023';
--     end if;
-- 
--     if v_origen.tipo_ingreso = 'consignacion' and not (
--       fn_modulo_habilitado(v_tenant, 'consignaciones') and
--       fn_modulo_habilitado(v_tenant, 'rendiciones')
--     ) then
--       raise exception 'tipo-ingreso-invalido' using errcode = '42501';
--     end if;
-- 
--     -- Puede haber consignaciones viejas sin proveedor: no se les suman partes.
--     if v_origen.tipo_ingreso = 'consignacion' and v_origen.id_proveedor is null then
--       raise exception 'proveedor-requerido' using errcode = '22023';
--     end if;
-- 
--     -- Proveedor, tipo y remito salen del ingreso de origen, nunca del input.
--     v_id_proveedor  := v_origen.id_proveedor;
--     v_tipo_ingreso  := v_origen.tipo_ingreso;
--     v_numero_remito := v_origen.numero_remito;
-- 
--     if not v_cta_cte_hab then
--       if p_condicion = 'cuenta_corriente' then
--         raise exception 'module-disabled' using errcode = 'P0001';
--       end if;
--       v_condicion := 'contado';
--       v_venc      := null;
--       v_moneda    := coalesce(p_moneda, 'ARS');
--     else
--       v_condicion := v_origen.condicion_pago;
--       v_venc      := v_origen.fecha_vencimiento;
--       if v_origen.moneda is not null then
--         if v_tiene_costo then
--           if p_moneda is null then
--             if v_origen.moneda <> 'ARS' then
--               raise exception 'moneda-requerida' using errcode = '22023';
--             end if;
--           elsif p_moneda <> v_origen.moneda then
--             raise exception 'moneda-ingreso-distinta' using errcode = '22023';
--           end if;
--         end if;
--         v_moneda := v_origen.moneda;
--       else
--         v_moneda := coalesce(p_moneda, 'ARS');
--       end if;
--     end if;
-- 
--     -- Calculada DESPUÉS del lock sobre el origen e incluyendo cancelados
--     -- porque ingreso_mercaderia_remito_uniq también los incluye.
--     select coalesce(max(numero_parte), 0) + 1
--       into v_numero_parte
--       from ingreso_mercaderia
--      where id_tenant = v_tenant
--        and numero_remito = v_numero_remito
--        and id_proveedor is not distinct from v_id_proveedor;
--   else
--     if v_tipo_ingreso = 'consignacion' and v_id_proveedor is null then
--       raise exception 'proveedor-requerido' using errcode = '22023';
--     end if;
-- 
--     if v_id_proveedor is not null and not exists (
--       select 1 from proveedor
--        where id_proveedor = v_id_proveedor and id_tenant = v_tenant
--     ) then
--       raise exception 'proveedor-not-found' using errcode = '42704';
--     end if;
-- 
--     if v_id_proveedor is not null then
--       perform interno.fn_bloquear_cuenta_proveedor(v_id_proveedor);
--     end if;
-- 
--     if v_numero_remito is not null and exists (
--       select 1 from ingreso_mercaderia
--        where id_tenant = v_tenant
--          and numero_remito = v_numero_remito
--          and id_proveedor is not distinct from v_id_proveedor
--     ) then
--       raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
--     end if;
-- 
--     if not v_cta_cte_hab then
--       if p_condicion = 'cuenta_corriente' then
--         raise exception 'module-disabled' using errcode = 'P0001';
--       end if;
--       v_condicion := 'contado';
--       v_venc      := null;
--       v_moneda    := coalesce(p_moneda, 'ARS');
--     elsif v_tipo_ingreso = 'consignacion' or v_id_proveedor is null then
--       if p_condicion = 'cuenta_corriente' then
--         raise exception 'condicion-pago-invalida' using errcode = '22023';
--       end if;
--       v_condicion := 'contado';
--       v_venc      := null;
--       v_moneda    := coalesce(p_moneda, 'ARS');
--     else
--       select condicion_pago, plazo_dias, moneda
--         into v_hab
--         from proveedor_condicion_pago
--        where id_proveedor = v_id_proveedor
--          and id_tenant = v_tenant;
-- 
--       v_hab_cond   := coalesce(v_hab.condicion_pago, 'contado');
--       v_hab_plazo  := v_hab.plazo_dias;
--       v_hab_moneda := coalesce(v_hab.moneda, 'ARS');
-- 
--       if p_condicion is not null then
--         v_condicion := p_condicion;
--         if v_condicion = 'cuenta_corriente' and p_plazo_dias is not null then
--           select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
--           v_venc := (now() at time zone v_zona)::date + p_plazo_dias;
--         else
--           v_venc := null;
--         end if;
--       else
--         if p_plazo_dias is not null then
--           raise exception 'plazo-invalido' using errcode = '22023';
--         end if;
--         v_condicion := v_hab_cond;
--         if v_condicion = 'cuenta_corriente' and v_hab_plazo is not null then
--           select zona_horaria into v_zona from tenant where id_tenant = v_tenant;
--           v_venc := (now() at time zone v_zona)::date + v_hab_plazo;
--         else
--           v_venc := null;
--         end if;
--       end if;
-- 
--       if p_moneda is not null then
--         v_moneda := p_moneda;
--       else
--         if v_hab_moneda <> 'ARS' and v_tiene_costo then
--           raise exception 'moneda-requerida' using errcode = '22023';
--         end if;
--         v_moneda := v_hab_moneda;
--       end if;
--     end if;
--   end if;
-- 
--   begin
--     insert into ingreso_mercaderia(
--       id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
--       observaciones, id_usuario_alta, condicion_pago, moneda, fecha_vencimiento
--     )
--     values (
--       v_tenant, v_id_proveedor, v_tipo_ingreso, v_numero_remito, v_numero_parte,
--       v_observaciones, v_actor, v_condicion, v_moneda, v_venc
--     )
--     returning id_ingreso into v_id_ingreso;
--   exception
--     when unique_violation then
--       get stacked diagnostics v_constraint = constraint_name;
--       if v_constraint = 'ingreso_mercaderia_remito_uniq' then
--         if p_agregar_a_ingreso is not null then
--           raise exception 'parte-remito-conflicto' using errcode = '23505';
--         else
--           raise exception 'remito-duplicado: %', v_numero_remito using errcode = '23505';
--         end if;
--       end if;
--       raise;
--   end;
-- 
--   perform sp_importar_remito(
--     v_id_ingreso,
--     v_moneda,
--     coalesce(p_lineas, '[]'::jsonb),
--     p_ip,
--     p_cotizacion_aplicada,
--     p_cotizacion_fecha_valor
--   );
-- 
--   v_items_generados := sp_confirmar_ingreso(v_id_ingreso, p_ip);
-- 
--   return jsonb_build_object(
--     'id_ingreso', v_id_ingreso,
--     'items_generados', v_items_generados
--   );
-- end;
-- $$;
-- 
-- revoke all on function public.sp_crear_ingreso_completo(
--   uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer
-- ) from public, anon;
-- grant execute on function public.sp_crear_ingreso_completo(
--   uuid, tipo_ingreso, text, uuid, text, text, jsonb, numeric, date, inet, text, integer
-- ) to authenticated;
-- 

-- create or replace function sp_confirmar_ingreso(
--   p_id_ingreso uuid,
--   p_ip         inet default null
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant     uuid := auth_tenant_id();
--   v_actor      uuid := auth.uid();
--   v_id_prov    uuid;
--   v_confirmado boolean;
--   v_tipo       tipo_ingreso;
--   v_count      integer := 0;
--   v_detalle    record;
--   v_i          integer;
--   v_qr         text;
--   v_new_item   uuid;
--   v_prod       record;
-- begin
--   if not (select auth_tiene_permiso('inventario', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
-- 
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
-- 
--   -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
--   select id_proveedor
--     into v_id_prov
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
-- 
--   if not found then
--     raise exception 'ingreso-not-found' using errcode = '42704';
--   end if;
-- 
--   if v_id_prov is not null then
--     perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
--   end if;
-- 
--   select confirmado, tipo_ingreso into v_confirmado, v_tipo
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--    for update;
-- 
--   if v_confirmado is null then
--     raise exception 'ingreso-not-found' using errcode = '42704';
--   end if;
-- 
--   if v_confirmado then
--     return 0;  -- idempotente
--   end if;
-- 
--   for v_detalle in
--     select id_detalle, id_producto, cantidad, talle
--       from ingreso_mercaderia_detalle
--      where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--   loop
--     for v_i in 1 .. v_detalle.cantidad loop
--       v_qr := encode(gen_random_bytes(12), 'hex');
-- 
--       insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
--                                 qr_code, estado_item, tipo_ingreso, talle)
--       values (v_tenant, v_detalle.id_producto, p_id_ingreso, v_detalle.id_detalle,
--               v_qr, 'disponible', v_tipo, v_detalle.talle)
--       returning id_item into v_new_item;
-- 
--       insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
--                                   estado_desde, estado_hasta,
--                                   referencia_tipo, referencia_id, id_usuario)
--       values (v_tenant, v_new_item, 'alta',
--               null, 'disponible',
--               'ingreso', p_id_ingreso, v_actor);
-- 
--       v_count := v_count + 1;
--     end loop;
--   end loop;
-- 
--   -- REQ-PBAJA-08: después de insertar las unidades, en sentencia aparte
--   if exists (
--     select 1
--       from ingreso_mercaderia_detalle d
--       join producto p on p.id_producto = d.id_producto
--      where d.id_ingreso = p_id_ingreso
--        and d.id_tenant = v_tenant
--        and p.activo = false
--   ) then
--     raise exception 'producto-dado-de-baja' using errcode = '22023';
--   end if;
-- 
--   perform fn_sellar_costo_ingreso(p_id_ingreso);
-- 
--   if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--     for v_prod in
--       select id_producto,
--              costo_unitario,
--              costo_original_usd,
--              cotizacion_aplicada,
--              cotizacion_fecha_valor,
--              case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
--         from (
--           select distinct on (d.id_producto)
--                  d.id_producto,
--                  c.costo_unitario,
--                  c.costo_original_usd,
--                  c.cotizacion_aplicada,
--                  c.cotizacion_fecha_valor
--             from ingreso_mercaderia_detalle d
--             join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--            where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--            order by d.id_producto, d.id_detalle
--         ) s
--     loop
--       if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--         perform sp_aplicar_ultimo_costo(
--           v_prod.id_producto,
--           v_prod.costo_unitario,
--           v_prod.moneda,
--           v_prod.costo_original_usd,
--           v_prod.cotizacion_aplicada,
--           v_prod.cotizacion_fecha_valor,
--           'ingreso mercaderia',
--           p_ip,
--           v_tipo <> 'consignacion'
--         );
--       end if;
--     end loop;
--   end if;
-- 
--   update ingreso_mercaderia
--      set confirmado = true
--    where id_ingreso = p_id_ingreso;
-- 
--   perform fn_sellar_cargo_ingreso(p_id_ingreso);
-- 
--   if (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--     for v_prod in
--       select distinct on (d.id_producto)
--              d.id_producto,
--              c.costo_unitario
--         from ingreso_mercaderia_detalle d
--         join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--        where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--        order by d.id_producto, d.id_detalle
--     loop
--       if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--         perform fn_sellar_precio_inicial(v_prod.id_producto);
--       end if;
--     end loop;
--   end if;
-- 
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'confirmar',
--           jsonb_build_object('items_generados', v_count, 'tipo_ingreso', v_tipo),
--           p_ip);
-- 
--   return v_count;
-- end;
-- $$;
-- 
-- -- =====================================================================
-- -- 5. sp_completar_costo_ingreso
-- revoke all on function public.sp_confirmar_ingreso(uuid, inet) from public, anon;
-- grant execute on function public.sp_confirmar_ingreso(uuid, inet) to authenticated;

-- create or replace function sp_completar_costo_ingreso(
--   p_id_ingreso             uuid,
--   p_lineas                 jsonb,
--   p_ip                     inet default null,
--   p_moneda                 text default null,
--   p_cotizacion_aplicada    numeric default null,
--   p_cotizacion_fecha_valor date default null
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant                   uuid := auth_tenant_id();
--   v_actor                    uuid := auth.uid();
--   v_id_prov                  uuid;
--   v_confirmado               boolean;
--   v_tipo                     tipo_ingreso;
--   v_moneda_ing               text;
--   v_linea                    jsonb;
--   v_id_detalle               uuid;
--   v_costo                    numeric;
--   v_costo_usd                numeric;
--   v_det                      record;
--   v_items_actualizados       integer := 0;
--   v_total_items_actualizados integer := 0;
--   v_prod                     record;
-- begin
--   if not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
-- 
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
-- 
--   if p_moneda is not null and p_moneda not in ('ARS', 'USD') then
--     raise exception 'moneda-invalida' using errcode = '22023';
--   end if;
-- 
--   -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
--   select id_proveedor
--     into v_id_prov
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant;
-- 
--   if not found then
--     raise exception 'ingreso-not-found' using errcode = '42704';
--   end if;
-- 
--   if v_id_prov is not null then
--     perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
--   end if;
-- 
--   select confirmado, tipo_ingreso, moneda
--     into v_confirmado, v_tipo, v_moneda_ing
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso and id_tenant = v_tenant
--    for update;
-- 
--   if v_confirmado is null then
--     raise exception 'ingreso-not-found' using errcode = '42704';
--   end if;
-- 
--   if not v_confirmado then
--     raise exception 'ingreso-no-confirmado' using errcode = '22023';
--   end if;
-- 
--   if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
--     return 0;
--   end if;
-- 
--   -- Validar coherencia de moneda con el ingreso (REQ-CCP-06)
--   if v_moneda_ing = 'USD' then
--     if p_moneda is not null and p_moneda <> 'USD' then
--       raise exception 'moneda-ingreso-distinta' using errcode = '22023';
--     end if;
--     if p_moneda is null and exists (
--       select 1
--         from jsonb_array_elements(p_lineas) l
--        where nullif(trim(coalesce(l->>'costo_original_usd', l->>'costoOriginalUsd')), '') is null
--     ) then
--       raise exception 'moneda-ingreso-distinta' using errcode = '22023';
--     end if;
--     if p_cotizacion_aplicada is null or p_cotizacion_aplicada = 'NaN'::numeric or p_cotizacion_aplicada <= 0 then
--       raise exception 'sin-cotizacion-dolar' using errcode = '22023';
--     end if;
--   elsif p_moneda = 'USD' then
--     raise exception 'moneda-ingreso-distinta' using errcode = '22023';
--   end if;
-- 
--   -- Iterar y completar cada línea indicada
--   for v_linea in select * from jsonb_array_elements(p_lineas)
--   loop
--     v_id_detalle := coalesce(v_linea->>'id_detalle', v_linea->>'idDetalle')::uuid;
-- 
--     if v_id_detalle is null then
--       continue;
--     end if;
-- 
--     select id_detalle, id_producto
--       into v_det
--       from ingreso_mercaderia_detalle
--      where id_detalle = v_id_detalle
--        and id_ingreso = p_id_ingreso
--        and id_tenant = v_tenant;
-- 
--     if v_det.id_detalle is null then
--       raise exception 'detalle-not-found: %', v_id_detalle using errcode = '42704';
--     end if;
-- 
--     -- Solo completa líneas con costo pendiente (sin fila en ingreso_detalle_costo)
--     if not exists (
--       select 1 from ingreso_detalle_costo where id_detalle = v_det.id_detalle
--     ) then
--       if v_moneda_ing = 'USD' then
--         v_costo_usd := coalesce(
--           nullif(trim(v_linea->>'costo_original_usd'), ''),
--           nullif(trim(v_linea->>'costoOriginalUsd'), '')
--         )::numeric;
-- 
--         if v_costo_usd is null then
--           if p_moneda = 'USD' then
--             v_costo_usd := coalesce(
--               nullif(trim(v_linea->>'costo_unitario'), ''),
--               nullif(trim(v_linea->>'costoUnitario'), '')
--             )::numeric;
--           else
--             raise exception 'moneda-ingreso-distinta' using errcode = '22023';
--           end if;
--         end if;
-- 
--         if v_costo_usd is null or v_costo_usd = 'NaN'::numeric or v_costo_usd <= 0 then
--           raise exception 'costo-invalido' using errcode = '22023';
--         end if;
-- 
--         v_costo := round(v_costo_usd * p_cotizacion_aplicada, 2);
--         if v_costo is null or v_costo <= 0 then
--           raise exception 'costo-invalido' using errcode = '22023';
--         end if;
-- 
--         insert into ingreso_detalle_costo(
--           id_detalle, id_tenant, costo_unitario,
--           costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
--         )
--         values (
--           v_det.id_detalle, v_tenant, v_costo,
--           round(v_costo_usd, 2), p_cotizacion_aplicada, p_cotizacion_fecha_valor
--         );
--       else
--         v_costo := coalesce(v_linea->>'costo_unitario', v_linea->>'costoUnitario')::numeric;
-- 
--         if v_costo is null or v_costo = 'NaN'::numeric or v_costo <= 0 then
--           raise exception 'costo-invalido' using errcode = '22023';
--         end if;
-- 
--         insert into ingreso_detalle_costo(id_detalle, id_tenant, costo_unitario)
--         values (v_det.id_detalle, v_tenant, v_costo);
--       end if;
-- 
--       with upserted as (
--         insert into item_costo(id_item, id_tenant, costo_ingreso)
--         select ip.id_item, v_tenant, v_costo
--           from item_producto ip
--          where ip.id_ingreso_detalle = v_det.id_detalle
--            and ip.id_tenant = v_tenant
--            and ip.estado_item <> 'vendido'
--         on conflict (id_item) do update
--           set costo_ingreso = excluded.costo_ingreso,
--               updated_at = now()
--         returning id_item
--       )
--       select count(*) into v_items_actualizados from upserted;
-- 
--       v_total_items_actualizados := v_total_items_actualizados + v_items_actualizados;
--     end if;
--   end loop;
-- 
--   -- Validar que no queden costos distintos o inconsistentes para un mismo producto
--   if exists (
--     select 1
--       from ingreso_mercaderia_detalle d
--       left join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--      where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--      group by d.id_producto
--     having count(distinct c.costo_unitario) > 1
--         or (bool_or(c.costo_unitario is null) and bool_or(c.costo_unitario is not null))
--   ) then
--     raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
--   end if;
-- 
--   -- Llamar a sp_aplicar_ultimo_costo una vez por producto de las líneas completadas
--   for v_prod in
--     select id_producto,
--            costo_unitario,
--            costo_original_usd,
--            cotizacion_aplicada,
--            cotizacion_fecha_valor,
--            case when costo_original_usd is not null or cotizacion_aplicada is not null then 'USD' else 'ARS' end as moneda
--       from (
--         select distinct on (d.id_producto)
--                d.id_producto,
--                c.costo_unitario,
--                c.costo_original_usd,
--                c.cotizacion_aplicada,
--                c.cotizacion_fecha_valor
--           from ingreso_mercaderia_detalle d
--           join ingreso_detalle_costo c on c.id_detalle = d.id_detalle
--          where d.id_ingreso = p_id_ingreso
--            and d.id_tenant = v_tenant
--            and d.id_detalle in (
--              select coalesce(l->>'id_detalle', l->>'idDetalle')::uuid
--                from jsonb_array_elements(p_lineas) l
--            )
--          order by d.id_producto, d.id_detalle
--       ) s
--   loop
--     if v_prod.costo_unitario is not null and v_prod.costo_unitario > 0 then
--       perform sp_aplicar_ultimo_costo(
--         v_prod.id_producto,
--         v_prod.costo_unitario,
--         v_prod.moneda,
--         v_prod.costo_original_usd,
--         v_prod.cotizacion_aplicada,
--         v_prod.cotizacion_fecha_valor,
--         'completar costo ingreso',
--         p_ip,
--         v_tipo <> 'consignacion'
--       );
--     end if;
--   end loop;
-- 
--   perform fn_sellar_cargo_ingreso(p_id_ingreso);
-- 
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'completar_costo',
--           jsonb_build_object('items_actualizados', v_total_items_actualizados,
--                              'lineas_enviadas', jsonb_array_length(p_lineas)),
--           p_ip);
-- 
--   return v_total_items_actualizados;
-- end;
-- $$;
-- 
-- revoke all on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date) from public, anon;
-- grant execute on function public.sp_completar_costo_ingreso(uuid, jsonb, inet, text, numeric, date) to authenticated;

-- create or replace function sp_corregir_costo_ingreso_producto(
--   p_id_ingreso  uuid,
--   p_id_producto uuid,
--   p_costo       numeric,
--   p_motivo      text default null,
--   p_ip          inet default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant                     uuid := auth_tenant_id();
--   v_actor                      uuid := auth.uid();
--   v_id_prov                    uuid;
--   v_motivo                     text;
--   v_ing                        record;
--   v_linea                      record;
--   v_ult                        record;
--   v_moneda_ref                 text;
--   v_cotiz_ref                  numeric(14, 4);
--   v_fecha_val_ref              date;
--   v_tiene_ref                  boolean := false;
--   v_moneda                     text;
--   v_cotizacion                 numeric(14, 4);
--   v_costo_anterior_ars         numeric(14, 2);
--   v_costo_nuevo_ars            numeric(14, 2);
--   v_costo_anterior_usd         numeric(14, 2);
--   v_costo_nuevo_usd            numeric(14, 2);
--   v_id_correccion              uuid;
--   v_lineas_total               integer := 0;
--   v_lineas_corregidas          integer := 0;
--   v_es_mas_reciente            boolean := false;
--   v_unidades_actualizadas      integer := 0;
--   v_unidades_vendidas          integer := 0;
--   v_costo_producto_actualizado boolean := false;
--   v_motivo_producto            text;
--   v_cp                         record;
--   v_prod_cotizacion            numeric(14, 4);
--   v_prod_fecha_valor           date;
--   v_prod_costo_ars             numeric(14, 2);
--   v_id_costo_despues           uuid;
-- begin
--   -- Gate: crear AND cargar_costos AND ver_costos (DR-CORR-05; revendedoras reciben false)
--   if not (
--     (select auth_tiene_permiso('inventario', 'crear'))
--     and (select auth_tiene_permiso('inventario', 'cargar_costos'))
--     and (select auth_tiene_permiso('inventario', 'ver_costos'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
-- 
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
-- 
--   if p_costo is null or p_costo = 'NaN'::numeric or p_costo <= 0 then
--     raise exception 'costo-invalido' using errcode = '22023';
--   end if;
-- 
--   v_motivo := nullif(btrim(p_motivo), '');
--   if v_motivo is not null and char_length(v_motivo) > 200 then
--     raise exception 'motivo-invalido' using errcode = '22023';
--   end if;
-- 
--   -- DR-CCP-18: leer id_proveedor sin bloquear -> candado proveedor -> for update
--   select id_proveedor
--     into v_id_prov
--     from ingreso_mercaderia
--    where id_ingreso = p_id_ingreso
--      and id_tenant = v_tenant;
-- 
--   if not found then
--     raise exception 'ingreso-detalle-not-found' using errcode = '42704';
--   end if;
-- 
--   if v_id_prov is not null then
--     perform interno.fn_bloquear_cuenta_proveedor(v_id_prov);
--   end if;
-- 
--   -- Lock sobre la cabecera del ingreso para serializar correcciones concurrentes (REQ-CORR-02 N7)
--   select im.id_ingreso, im.confirmado, im.tipo_ingreso, im.fecha, im.created_at
--     into v_ing
--     from ingreso_mercaderia im
--    where im.id_ingreso = p_id_ingreso
--      and im.id_tenant = v_tenant
--      for update;
-- 
--   if v_ing.id_ingreso is null then
--     raise exception 'ingreso-detalle-not-found' using errcode = '42704';
--   end if;
-- 
--   if not exists (
--     select 1
--       from ingreso_mercaderia_detalle d
--      where d.id_ingreso = p_id_ingreso
--        and d.id_producto = p_id_producto
--        and d.id_tenant = v_tenant
--   ) then
--     raise exception 'ingreso-detalle-not-found' using errcode = '42704';
--   end if;
-- 
--   if not coalesce(v_ing.confirmado, false) then
--     raise exception 'ingreso-no-confirmado' using errcode = '22023';
--   end if;
-- 
--   -- 1. Validar que todas las líneas del producto tengan costo cargado y misma moneda/cotización
--   for v_linea in
--     select d.id_detalle,
--            idc.id_detalle as id_detalle_costo,
--            idc.costo_unitario,
--            idc.costo_original_usd,
--            idc.cotizacion_aplicada,
--            idc.cotizacion_fecha_valor
--       from ingreso_mercaderia_detalle d
--       left join ingreso_detalle_costo idc
--         on idc.id_detalle = d.id_detalle
--        and idc.id_tenant = v_tenant
--      where d.id_ingreso = p_id_ingreso
--        and d.id_producto = p_id_producto
--        and d.id_tenant = v_tenant
--      order by d.id_detalle
--   loop
--     v_lineas_total := v_lineas_total + 1;
-- 
--     if v_linea.id_detalle_costo is null then
--       raise exception 'costo-pendiente' using errcode = '22023';
--     end if;
-- 
--     if v_linea.costo_original_usd is not null and v_linea.cotizacion_aplicada is not null then
--       v_moneda := 'USD';
--       v_cotizacion := v_linea.cotizacion_aplicada;
--     else
--       v_moneda := 'ARS';
--       v_cotizacion := null;
--     end if;
-- 
--     if not v_tiene_ref then
--       v_moneda_ref := v_moneda;
--       v_cotiz_ref := v_cotizacion;
--       v_fecha_val_ref := v_linea.cotizacion_fecha_valor;
--       v_tiene_ref := true;
--     else
--       if v_moneda <> v_moneda_ref or v_cotizacion is distinct from v_cotiz_ref then
--         raise exception 'costos-distintos-mismo-producto' using errcode = '22023';
--       end if;
--     end if;
--   end loop;
-- 
--   -- 2. Calcular montos nuevos en la moneda original de las líneas (REQ-CORR-07)
--   if v_moneda_ref = 'USD' then
--     v_costo_nuevo_usd := round(p_costo, 2);
--     if v_costo_nuevo_usd <= 0 then
--       raise exception 'costo-invalido' using errcode = '22023';
--     end if;
--     v_costo_nuevo_ars := round(v_costo_nuevo_usd * v_cotiz_ref, 2);
--     if v_costo_nuevo_ars <= 0 then
--       raise exception 'costo-invalido' using errcode = '22023';
--     end if;
--   else
--     v_costo_nuevo_usd := null;
--     v_costo_nuevo_ars := round(p_costo, 2);
--     if v_costo_nuevo_ars <= 0 then
--       raise exception 'costo-invalido' using errcode = '22023';
--     end if;
--   end if;
-- 
--   -- 3. Registrar corrección por cada línea que cambia
--   for v_linea in
--     select d.id_detalle,
--            idc.costo_unitario,
--            idc.costo_original_usd,
--            idc.cotizacion_aplicada
--       from ingreso_mercaderia_detalle d
--       join ingreso_detalle_costo idc
--         on idc.id_detalle = d.id_detalle
--        and idc.id_tenant = v_tenant
--      where d.id_ingreso = p_id_ingreso
--        and d.id_producto = p_id_producto
--        and d.id_tenant = v_tenant
--      order by d.id_detalle
--   loop
--     select moneda, costo_nuevo, costo_nuevo_usd
--       into v_ult
--       from ingreso_detalle_costo_correccion
--      where id_detalle = v_linea.id_detalle
--        and id_tenant = v_tenant
--      order by created_at desc, id_correccion desc
--      limit 1;
-- 
--     if v_moneda_ref = 'USD' then
--       v_costo_anterior_usd := coalesce(v_ult.costo_nuevo_usd, v_linea.costo_original_usd);
--       v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
--       if v_costo_nuevo_usd = v_costo_anterior_usd then
--         continue;
--       end if;
--     else
--       v_costo_anterior_usd := null;
--       v_costo_anterior_ars := coalesce(v_ult.costo_nuevo, v_linea.costo_unitario);
--       if v_costo_nuevo_ars = v_costo_anterior_ars then
--         continue;
--       end if;
--     end if;
-- 
--     insert into ingreso_detalle_costo_correccion (
--       id_tenant, id_detalle, moneda,
--       costo_anterior, costo_nuevo,
--       costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada,
--       motivo, id_usuario, created_at
--     )
--     values (
--       v_tenant, v_linea.id_detalle, v_moneda_ref,
--       v_costo_anterior_ars, v_costo_nuevo_ars,
--       v_costo_anterior_usd, v_costo_nuevo_usd, v_cotiz_ref,
--       v_motivo, v_actor, clock_timestamp()
--     )
--     returning id_correccion into v_id_correccion;
-- 
--     v_lineas_corregidas := v_lineas_corregidas + 1;
-- 
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (
--       v_tenant, v_actor, 'ingreso_detalle_costo_correccion', v_id_correccion::text, 'crear',
--       jsonb_build_object(
--         'id_detalle', v_linea.id_detalle,
--         'id_ingreso', p_id_ingreso,
--         'id_producto', p_id_producto,
--         'moneda', v_moneda_ref,
--         'costo_anterior', v_costo_anterior_ars,
--         'costo_nuevo', v_costo_nuevo_ars,
--         'costo_anterior_usd', v_costo_anterior_usd,
--         'costo_nuevo_usd', v_costo_nuevo_usd,
--         'cotizacion_aplicada', v_cotiz_ref,
--         'motivo', v_motivo
--       ),
--       p_ip
--     );
--   end loop;
-- 
--   if v_lineas_corregidas = 0 then
--     raise exception 'costo-sin-cambios' using errcode = '22023';
--   end if;
-- 
--   -- 4. Contar unidades vendidas de este producto en este ingreso
--   select count(*)::integer
--     into v_unidades_vendidas
--     from item_producto ip
--    where ip.id_tenant = v_tenant
--      and ip.id_ingreso = p_id_ingreso
--      and ip.id_producto = p_id_producto
--      and ip.estado_item = 'vendido';
-- 
--   -- 5. Consignación: actualiza siempre las unidades sin vender de ESTE ingreso (DR-CORR-01/04)
--   if v_ing.tipo_ingreso = 'consignacion' then
--     with upserted as (
--       insert into item_costo(id_item, id_tenant, costo_ingreso)
--       select ip.id_item, v_tenant, v_costo_nuevo_ars
--         from item_producto ip
--        where ip.id_tenant = v_tenant
--          and ip.id_ingreso = p_id_ingreso
--          and ip.id_producto = p_id_producto
--          and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
--       on conflict (id_item) do update
--         set costo_ingreso = excluded.costo_ingreso,
--             updated_at = now()
--       returning id_item
--     )
--     select count(*)::integer into v_unidades_actualizadas from upserted;
--   end if;
-- 
--   -- 6. ¿Es el ingreso confirmado con costo más reciente del producto? (DR-CORR-01, REQ-CORR-03)
--   select not exists (
--     select 1
--       from ingreso_mercaderia_detalle d2
--       join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso
--       join ingreso_detalle_costo idc2 on idc2.id_detalle = d2.id_detalle
--      where d2.id_tenant = v_tenant
--        and d2.id_producto = p_id_producto
--        and im2.id_ingreso <> p_id_ingreso
--        and im2.confirmado = true
--        and (
--          im2.fecha > v_ing.fecha
--          or (im2.fecha = v_ing.fecha and im2.created_at > v_ing.created_at)
--          or (im2.fecha = v_ing.fecha and im2.created_at = v_ing.created_at and im2.id_ingreso > v_ing.id_ingreso)
--        )
--   ) into v_es_mas_reciente;
-- 
--   if v_es_mas_reciente then
--     select id_costo, moneda, cotizacion_aplicada, cotizacion_fecha_valor
--       into v_cp
--       from costo_producto
--      where id_tenant = v_tenant
--        and id_producto = p_id_producto
--        and vigente_hasta is null;
-- 
--     if v_moneda_ref = 'USD' then
--       -- DR-CORR-07: costo_producto conserva su cotización vigente (si ya fue revaluado); si no, usa la del ingreso
--       if v_cp.id_costo is not null and v_cp.moneda = 'USD' and v_cp.cotizacion_aplicada is not null then
--         v_prod_cotizacion := v_cp.cotizacion_aplicada;
--         v_prod_fecha_valor := v_cp.cotizacion_fecha_valor;
--       else
--         v_prod_cotizacion := v_cotiz_ref;
--         v_prod_fecha_valor := v_fecha_val_ref;
--       end if;
--       v_prod_costo_ars := round(v_costo_nuevo_usd * v_prod_cotizacion, 2);
--     else
--       v_prod_cotizacion := null;
--       v_prod_fecha_valor := null;
--       v_prod_costo_ars := v_costo_nuevo_ars;
--     end if;
-- 
--     v_motivo_producto := case
--       when v_motivo is not null then 'corrección ingreso: ' || v_motivo
--       else 'corrección ingreso'
--     end;
-- 
--     v_id_costo_despues := sp_aplicar_ultimo_costo(
--       p_id_producto,
--       v_prod_costo_ars,
--       v_moneda_ref,
--       v_costo_nuevo_usd,
--       v_prod_cotizacion,
--       v_prod_fecha_valor,
--       v_motivo_producto,
--       p_ip,
--       v_ing.tipo_ingreso <> 'consignacion'
--     );
-- 
--     v_costo_producto_actualizado := (v_id_costo_despues is not null and v_id_costo_despues is distinct from v_cp.id_costo);
-- 
--     if v_ing.tipo_ingreso <> 'consignacion' then
--       select count(*)::integer
--         into v_unidades_actualizadas
--         from item_producto ip
--        where ip.id_tenant = v_tenant
--          and ip.id_producto = p_id_producto
--          and ip.tipo_ingreso = 'compra'
--          and ip.estado_item in ('disponible', 'reservado', 'en_revendedora');
--     end if;
--   end if;
-- 
--   perform fn_sellar_cargo_ingreso(p_id_ingreso);
-- 
--   return jsonb_build_object(
--     'lineas_corregidas', v_lineas_corregidas,
--     'unidades_actualizadas', v_unidades_actualizadas,
--     'unidades_vendidas', v_unidades_vendidas,
--     'costo_producto_actualizado', v_costo_producto_actualizado
--   );
-- end;
-- $$;
-- revoke all on function public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet) from public, anon;
-- grant execute on function public.sp_corregir_costo_ingreso_producto(uuid, uuid, numeric, text, inet) to authenticated;

-- create or replace function sp_set_producto_activo(
--   p_id_producto        uuid,
--   p_activo             boolean,
--   p_motivo_stock       text default null,
--   p_unidades_esperadas integer default null,
--   p_ip                 inet default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_tenant          uuid := auth_tenant_id();
--   v_actor           uuid := auth.uid();
--   v_activo_actual   boolean;
--   v_items_disp      uuid[];
--   v_id_item         uuid;
--   v_cant_disp       integer := 0;
--   v_tiene_compr     boolean := false;
--   v_costo           record;
--   v_cotizacion      jsonb;
--   v_valor_cotiz     numeric;
--   v_fecha_valor     date;
--   v_desactualizada  boolean;
--   v_costo_revaluado boolean := false;
-- begin
--   if not (select auth_tiene_permiso('inventario', 'editar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
-- 
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
-- 
--   if p_activo = false then
--     -- DR-PBAJA-09: primero las unidades disponibles en orden de id_item, después el producto
--     select array_agg(ip.id_item order by ip.id_item)
--       into v_items_disp
--       from (
--         select id_item
--           from item_producto
--          where id_tenant = v_tenant
--            and id_producto = p_id_producto
--            and estado_item = 'disponible'
--          order by id_item
--          for update
--       ) ip;
-- 
--     select activo
--       into v_activo_actual
--       from producto
--      where id_producto = p_id_producto
--        and id_tenant = v_tenant
--      for update;
-- 
--     if v_activo_actual is null then
--       raise exception 'producto-not-found' using errcode = '42704';
--     end if;
-- 
--     if v_activo_actual = false then
--       return jsonb_build_object(
--         'activo', false,
--         'unidades_dadas_de_baja', 0,
--         'costo_revaluado', false
--       );
--     end if;
-- 
--     -- Sentencias nuevas: re-contar disponibles y buscar comprometidas
--     select count(*)
--       into v_cant_disp
--       from item_producto
--      where id_tenant = v_tenant
--        and id_producto = p_id_producto
--        and estado_item = 'disponible';
-- 
--     select (
--       exists (
--         select 1
--           from item_producto ip
--          where ip.id_tenant = v_tenant
--            and ip.id_producto = p_id_producto
--            and ip.estado_item in ('reservado', 'en_revendedora', 'devuelto_cliente')
--       )
--       or exists (
--         select 1
--           from detalle_reserva dr
--           join item_producto ip on ip.id_item = dr.id_item
--          where ip.id_tenant = v_tenant
--            and ip.id_producto = p_id_producto
--            and dr.estado = 'activa'
--       )
--       or exists (
--         select 1
--           from consignacion_detalle cd
--           join item_producto ip on ip.id_item = cd.id_item
--          where ip.id_tenant = v_tenant
--            and ip.id_producto = p_id_producto
--            and cd.estado = 'pendiente'
--       )
--       or exists (
--         select 1
--           from consignacion_revendedora_detalle crd
--           join item_producto ip on ip.id_item = crd.id_item
--          where ip.id_tenant = v_tenant
--            and ip.id_producto = p_id_producto
--            and crd.estado_detalle in ('pendiente', 'en_poder')
--       )
--     ) into v_tiene_compr;
-- 
--     if v_tiene_compr then
--       raise exception 'producto-con-unidades-comprometidas' using errcode = '22023';
--     end if;
-- 
--     if v_cant_disp > 500 then
--       raise exception 'baja-excede-maximo' using errcode = '22023';
--     end if;
-- 
--     if (v_cant_disp > 0 and p_unidades_esperadas is distinct from v_cant_disp)
--        or (v_cant_disp = 0 and p_unidades_esperadas is not null and p_unidades_esperadas <> 0)
--     then
--       raise exception 'stock-cambio' using errcode = '22023';
--     end if;
-- 
--     if v_cant_disp > 0 and (p_motivo_stock is null or p_motivo_stock not in ('perdida', 'error_carga')) then
--       raise exception 'motivo-baja-invalido' using errcode = '22023';
--     end if;
-- 
--     update producto
--        set activo = false
--      where id_producto = p_id_producto
--        and id_tenant = v_tenant;
-- 
--     if v_cant_disp > 0 and v_items_disp is not null then
--       foreach v_id_item in array v_items_disp loop
--         perform interno.fn_transicion_item_producto_nucleo(
--           v_tenant,
--           v_actor,
--           v_id_item,
--           'baja'::estado_item,
--           'baja',
--           p_id_producto,
--           'producto',
--           p_ip
--         );
--       end loop;
-- 
--       update item_producto
--          set motivo_baja = p_motivo_stock
--        where id_tenant = v_tenant
--          and id_item = any(v_items_disp);
--     end if;
-- 
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (
--       v_tenant,
--       v_actor,
--       'producto',
--       p_id_producto::text,
--       'baja',
--       case
--         when v_cant_disp > 0 then jsonb_build_object('motivo_stock', p_motivo_stock, 'unidades', v_cant_disp)
--         else jsonb_build_object('unidades', 0)
--       end,
--       p_ip
--     );
-- 
--     return jsonb_build_object(
--       'activo', false,
--       'unidades_dadas_de_baja', v_cant_disp,
--       'costo_revaluado', false
--     );
--   else
--     -- Reactivación
--     select activo
--       into v_activo_actual
--       from producto
--      where id_producto = p_id_producto
--        and id_tenant = v_tenant
--      for update;
-- 
--     if v_activo_actual is null then
--       raise exception 'producto-not-found' using errcode = '42704';
--     end if;
-- 
--     if v_activo_actual = true then
--       return jsonb_build_object(
--         'activo', true,
--         'unidades_dadas_de_baja', 0,
--         'costo_revaluado', false
--       );
--     end if;
-- 
--     update producto
--        set activo = true
--      where id_producto = p_id_producto
--        and id_tenant = v_tenant;
-- 
--     if (select auth_tiene_permiso('precios', 'editar_cotizacion'))
--        and (select auth_tiene_permiso('inventario', 'ver_costos'))
--     then
--       select costo, moneda, costo_original_usd, cotizacion_aplicada
--         into v_costo
--         from costo_producto
--        where id_tenant = v_tenant
--          and id_producto = p_id_producto
--          and vigente_hasta is null;
-- 
--       if v_costo.moneda = 'USD' and v_costo.costo_original_usd is not null then
--         v_cotizacion := sp_get_cotizacion_vigente();
--         v_valor_cotiz := nullif(v_cotizacion->>'valor', '')::numeric;
--         v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
--         v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);
-- 
--         if v_valor_cotiz is not null
--            and v_valor_cotiz > 0
--            and v_fecha_valor is not null
--            and not v_desactualizada
--            and v_costo.cotizacion_aplicada is distinct from v_valor_cotiz
--         then
--           perform sp_aplicar_ultimo_costo(
--             p_id_producto,
--             round(v_costo.costo_original_usd * v_valor_cotiz, 2),
--             'USD',
--             v_costo.costo_original_usd,
--             v_valor_cotiz,
--             v_fecha_valor,
--             'reactivacion',
--             p_ip,
--             true
--           );
--           v_costo_revaluado := true;
--         end if;
--       end if;
--     end if;
-- 
--     perform interno.fn_refrescar_marca_precio(v_tenant, array[p_id_producto]);
-- 
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (
--       v_tenant,
--       v_actor,
--       'producto',
--       p_id_producto::text,
--       'reactivar',
--       jsonb_build_object('costo_revaluado', v_costo_revaluado),
--       p_ip
--     );
-- 
--     return jsonb_build_object(
--       'activo', true,
--       'unidades_dadas_de_baja', 0,
--       'costo_revaluado', v_costo_revaluado
--     );
--   end if;
-- end;
-- $$;
-- 
-- revoke all on function sp_set_producto_activo(uuid, boolean, text, integer, inet) from public, anon;
-- grant execute on function sp_set_producto_activo(uuid, boolean, text, integer, inet) to authenticated;
