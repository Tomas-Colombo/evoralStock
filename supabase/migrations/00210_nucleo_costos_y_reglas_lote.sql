-- Optimización (DR-PRE-11): resolución de reglas y escritura de costos en conjunto.
-- Agrega interno.fn_resolver_reglas_margen e interno.fn_aplicar_ultimos_costos.
-- resolver_regla_margen, fn_precios_proyectados, sp_aplicar_ultimo_costo,
-- sp_revaluar_costos_usd_vigentes y rf_previsualizar_precios pasan a consumirlos.

-- =====================================================================
-- 1. interno.fn_resolver_reglas_margen (set-based para N productos)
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
    case r.alcance
      when 'producto' then 4
      when 'categoria' then 3
      when 'proveedor' then 2
      when 'global' then 1
    end desc,
    r.created_at desc,
    r.id_regla desc;
end;
$$;

revoke all on function interno.fn_resolver_reglas_margen(uuid, uuid[], uuid, boolean, uuid, timestamptz) from public, anon;
grant execute on function interno.fn_resolver_reglas_margen(uuid, uuid[], uuid, boolean, uuid, timestamptz) to authenticated;

-- =====================================================================
-- 2. resolver_regla_margen y fn_precios_proyectados usan la versión lote
-- =====================================================================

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
set search_path = public, interno, pg_temp
as $$
  select r.*
    from interno.fn_resolver_reglas_margen(
      auth_tenant_id(),
      array[p_id_producto],
      p_excluir_regla,
      p_simular_proveedor,
      p_id_proveedor,
      p_fecha_ingreso
    ) res
    join regla_precio r on r.id_regla = res.id_regla
   limit 1;
$$;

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
#variable_conflict use_column
declare
  v_ver_costos     boolean := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_ver_margenes   boolean := (select auth_tiene_permiso('precios', 'ver_margenes'));
  v_puede_comparar boolean := v_ver_costos and v_ver_margenes;
  v_ids_unicos     uuid[];
begin
  if p_tenant is null or p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;

  select coalesce(array_agg(distinct u.id), '{}'::uuid[])
    into v_ids_unicos
    from unnest(p_ids) as u(id)
   where u.id is not null;

  if coalesce(array_length(v_ids_unicos, 1), 0) = 0 then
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
     where u.id is not null
     order by u.id, u.idx
  ),
  reglas as (
    select rm.id_producto, rm.id_regla, rm.tipo_valor, rm.valor
      from interno.fn_resolver_reglas_margen(
        p_tenant,
        v_ids_unicos,
        p_excluir_regla,
        p_simular_proveedor,
        p_id_proveedor,
        p_fecha_ingreso
      ) rm
     where v_ver_margenes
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
  left join reglas r
    on r.id_producto = p.id_producto;
end;
$$;

-- =====================================================================
-- 3. Núcleo único de costos: interno.fn_aplicar_ultimos_costos
-- =====================================================================

create or replace function interno.fn_aplicar_ultimos_costos(
  p_tenant               uuid,
  p_ids                  uuid[],
  p_costos               numeric[],
  p_monedas              text[] default null,
  p_costos_usd           numeric[] default null,
  p_cotizaciones         numeric[] default null,
  p_fechas_valor         date[] default null,
  p_motivo               text default null,
  p_ip                   inet default null,
  p_sincronizar_unidades boolean default true
) returns table (
  id_producto uuid,
  id_costo    uuid,
  cambio      boolean
)
language plpgsql
security invoker
set search_path = public, interno, extensions, pg_temp
as $$
#variable_conflict use_column
declare
  v_actor              uuid := auth.uid();
  v_ids                uuid[];
  v_costos_nuevos      numeric[];
  v_monedas            text[];
  v_costos_usd         numeric[];
  v_cotizaciones       numeric[];
  v_fechas_valor       date[];
  v_ids_costo_ant      uuid[];
  v_costos_ant         numeric[];
  v_cambian            boolean[];
  v_ids_cambiados      uuid[] := '{}'::uuid[];
  v_ids_costo_a_cerrar uuid[] := '{}'::uuid[];
  v_ins_ids_prod       uuid[] := '{}'::uuid[];
  v_ins_ids_costo      uuid[] := '{}'::uuid[];
  v_id_sin_precio      uuid;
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

  if p_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select coalesce(array_agg(distinct u.id order by u.id), '{}'::uuid[])
    into v_ids
    from unnest(coalesce(p_ids, '{}'::uuid[])) with ordinality as u(id, idx)
   where u.id is not null
     and u.idx <= coalesce(array_length(p_costos, 1), 0)
     and p_costos[u.idx] is not null
     and p_costos[u.idx] > 0;

  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return;
  end if;

  perform interno.fn_bloquear_costos_y_productos(p_tenant, v_ids);

  with entradas as (
    select distinct on (u.id)
      u.id as id_producto,
      p_costos[u.idx] as costo_nuevo,
      case
        when p_monedas is not null and u.idx <= coalesce(array_length(p_monedas, 1), 0)
          then coalesce(p_monedas[u.idx], 'ARS')
        else 'ARS'
      end as moneda,
      case
        when p_costos_usd is not null and u.idx <= coalesce(array_length(p_costos_usd, 1), 0)
          then p_costos_usd[u.idx]
        else null::numeric
      end as costo_original_usd,
      case
        when p_cotizaciones is not null and u.idx <= coalesce(array_length(p_cotizaciones, 1), 0)
          then p_cotizaciones[u.idx]
        else null::numeric
      end as cotizacion_aplicada,
      case
        when p_fechas_valor is not null and u.idx <= coalesce(array_length(p_fechas_valor, 1), 0)
          then p_fechas_valor[u.idx]
        else null::date
      end as cotizacion_fecha_valor
    from unnest(p_ids) with ordinality as u(id, idx)
   where u.id is not null
     and u.idx <= coalesce(array_length(p_costos, 1), 0)
     and p_costos[u.idx] is not null
     and p_costos[u.idx] > 0
   order by u.id, u.idx
  ),
  estado as (
    select
      e.*,
      cp.id_costo as id_costo_ant,
      cp.costo as costo_ant,
      (cp.id_costo is not null and cp.costo = e.costo_nuevo) as es_igual
    from entradas e
    left join costo_producto cp
      on cp.id_tenant = p_tenant
     and cp.id_producto = e.id_producto
     and cp.vigente_hasta is null
  )
  select
    coalesce(array_agg(st.id_producto order by st.id_producto), '{}'::uuid[]),
    coalesce(array_agg(st.costo_nuevo order by st.id_producto), '{}'::numeric[]),
    coalesce(array_agg(st.moneda order by st.id_producto), '{}'::text[]),
    coalesce(array_agg(st.costo_original_usd order by st.id_producto), '{}'::numeric[]),
    coalesce(array_agg(st.cotizacion_aplicada order by st.id_producto), '{}'::numeric[]),
    coalesce(array_agg(st.cotizacion_fecha_valor order by st.id_producto), '{}'::date[]),
    coalesce(array_agg(st.id_costo_ant order by st.id_producto), '{}'::uuid[]),
    coalesce(array_agg(st.costo_ant order by st.id_producto), '{}'::numeric[]),
    coalesce(array_agg(not st.es_igual order by st.id_producto), '{}'::boolean[]),
    coalesce(array_agg(st.id_producto order by st.id_producto) filter (where not st.es_igual), '{}'::uuid[]),
    coalesce(array_agg(st.id_costo_ant order by st.id_producto) filter (where not st.es_igual and st.id_costo_ant is not null), '{}'::uuid[])
    into
      v_ids, v_costos_nuevos, v_monedas, v_costos_usd, v_cotizaciones,
      v_fechas_valor, v_ids_costo_ant, v_costos_ant, v_cambian,
      v_ids_cambiados, v_ids_costo_a_cerrar
    from estado st;

  if coalesce(array_length(v_ids_cambiados, 1), 0) > 0 then
    if not (
      (select auth_tiene_permiso('inventario', 'crear'))
      or (select auth_tiene_permiso('precios', 'editar_cotizacion'))
    ) then
      raise exception 'no-permission' using errcode = '42501';
    end if;

    if coalesce(array_length(v_ids_costo_a_cerrar, 1), 0) > 0 then
      update costo_producto cp
         set vigente_hasta = now()
       where cp.id_costo = any(v_ids_costo_a_cerrar)
         and cp.id_tenant = p_tenant
         and cp.vigente_hasta is null;
    end if;

    with cambios as (
      select
        v_ids[i] as id_producto,
        v_costos_nuevos[i] as costo_nuevo,
        v_monedas[i] as moneda,
        v_costos_usd[i] as costo_original_usd,
        v_cotizaciones[i] as cotizacion_aplicada,
        v_fechas_valor[i] as cotizacion_fecha_valor
      from generate_subscripts(v_ids, 1) as i
      where v_cambian[i]
    ),
    ins as (
      insert into costo_producto(
        id_tenant, id_producto, costo, moneda,
        id_usuario_alta, motivo,
        costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor
      )
      select
        p_tenant,
        c.id_producto,
        c.costo_nuevo,
        c.moneda,
        v_actor,
        p_motivo,
        case when c.moneda = 'USD' then c.costo_original_usd else null end,
        case when c.moneda = 'USD' then c.cotizacion_aplicada else null end,
        case when c.moneda = 'USD' then c.cotizacion_fecha_valor else null end
      from cambios c
      returning costo_producto.id_producto, costo_producto.id_costo
    )
    select
      coalesce(array_agg(ins.id_producto order by ins.id_producto), '{}'::uuid[]),
      coalesce(array_agg(ins.id_costo order by ins.id_producto), '{}'::uuid[])
      into v_ins_ids_prod, v_ins_ids_costo
      from ins;

    if coalesce(p_sincronizar_unidades, true) then
      insert into item_costo(id_item, id_tenant, costo_ingreso)
      select ip.id_item, p_tenant, v_costos_nuevos[i]
        from generate_subscripts(v_ids, 1) as i
        join item_producto ip
          on ip.id_tenant = p_tenant
         and ip.id_producto = v_ids[i]
         and ip.tipo_ingreso = 'compra'
         and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
       where v_cambian[i]
      on conflict (id_item) do update
        set costo_ingreso = excluded.costo_ingreso,
            updated_at = now();
    end if;

    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    select
      p_tenant,
      v_actor,
      'costo_producto',
      ins.id_costo::text,
      'crear',
      jsonb_build_object(
        'id_producto', v_ids[i],
        'costo_anterior', v_costos_ant[i],
        'costo_nuevo', v_costos_nuevos[i],
        'moneda', v_monedas[i],
        'motivo', p_motivo,
        'costo_original_usd', v_costos_usd[i],
        'cotizacion_aplicada', v_cotizaciones[i],
        'cotizacion_fecha_valor', v_fechas_valor[i]
      ),
      p_ip
    from unnest(v_ins_ids_prod, v_ins_ids_costo) as ins(id_producto, id_costo)
    join generate_subscripts(v_ids, 1) as i
      on v_ids[i] = ins.id_producto;

    perform interno.fn_refrescar_marca_precio(p_tenant, v_ids_cambiados);
  end if;

  for v_id_sin_precio in
    select p.id_producto
      from producto p
     where p.id_tenant = p_tenant
       and p.id_producto = any(v_ids)
       and p.precio_venta is null
     order by p.id_producto asc
  loop
    perform fn_sellar_precio_inicial(v_id_sin_precio);
  end loop;

  return query
  select
    v_ids[i] as id_producto,
    coalesce(ins.id_costo, v_ids_costo_ant[i]) as id_costo,
    v_cambian[i] as cambio
  from generate_subscripts(v_ids, 1) as i
  left join unnest(v_ins_ids_prod, v_ins_ids_costo) as ins(id_producto, id_costo)
    on ins.id_producto = v_ids[i]
  order by v_ids[i] asc;
end;
$$;

revoke all on function interno.fn_aplicar_ultimos_costos(uuid, uuid[], numeric[], text[], numeric[], numeric[], date[], text, inet, boolean) from public, anon;
grant execute on function interno.fn_aplicar_ultimos_costos(uuid, uuid[], numeric[], text[], numeric[], numeric[], date[], text, inet, boolean) to authenticated;

-- =====================================================================
-- 4. sp_aplicar_ultimo_costo y sp_revaluar_costos_usd_vigentes
-- =====================================================================

create or replace function public.sp_aplicar_ultimo_costo(
  p_id_producto            uuid,
  p_costo                  numeric,
  p_moneda                 text default 'ARS',
  p_costo_original_usd     numeric default null,
  p_cotizacion_aplicada    numeric default null,
  p_cotizacion_fecha_valor date default null,
  p_motivo                 text default null,
  p_ip                     inet default null,
  p_sincronizar_unidades   boolean default true
) returns uuid
language plpgsql
security invoker
set search_path = public, interno, extensions, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant uuid := auth_tenant_id();
  v_id     uuid;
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

  if p_costo is null or p_costo <= 0 then
    return null;
  end if;

  select res.id_costo
    into v_id
    from interno.fn_aplicar_ultimos_costos(
      v_tenant,
      array[p_id_producto],
      array[p_costo],
      array[coalesce(p_moneda, 'ARS')],
      array[p_costo_original_usd],
      array[p_cotizacion_aplicada],
      array[p_cotizacion_fecha_valor],
      p_motivo,
      p_ip,
      p_sincronizar_unidades
    ) res
   limit 1;

  return v_id;
end;
$$;

create or replace function public.sp_revaluar_costos_usd_vigentes(
  p_ip                  inet default null,
  p_actualizar_precio   boolean default false,
  p_huella_precios      text default null,
  p_cotizacion_esperada numeric default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, interno, pg_temp
as $$
#variable_conflict use_column
declare
  v_tenant                uuid := auth_tenant_id();
  v_cotizacion            jsonb;
  v_valor                 numeric;
  v_fecha_valor           date;
  v_desactualizada        boolean;
  v_revaluados            integer := 0;
  v_omitidos_sin_original integer := 0;
  v_sin_cambios           integer := 0;
  v_ids_bloqueo           uuid[];
  v_ids_cambiados         uuid[];
  v_costos_nuevos         numeric[];
  v_monedas               text[];
  v_costos_usd            numeric[];
  v_cotizaciones          numeric[];
  v_fechas_valor          date[];
begin
  if not (
    (select auth_tiene_permiso('precios', 'editar_cotizacion'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
  ) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  v_cotizacion := sp_get_cotizacion_vigente();
  v_valor := nullif(v_cotizacion->>'valor', '')::numeric;
  v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
  v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);

  if v_valor is null or v_valor <= 0 or v_fecha_valor is null then
    raise exception 'sin-cotizacion-dolar' using errcode = '22023';
  end if;

  if v_desactualizada then
    raise exception 'cotizacion-desactualizada' using errcode = '22023';
  end if;

  if p_cotizacion_esperada is not null and p_cotizacion_esperada is distinct from v_valor then
    raise exception 'precios-cambiaron' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_omitidos_sin_original
    from costo_producto cp
    join producto p on p.id_producto = cp.id_producto
   where cp.id_tenant = v_tenant
     and cp.vigente_hasta is null
     and cp.moneda = 'USD'
     and cp.costo_original_usd is null
     and p.activo = true;

  select coalesce(array_agg(u.id_producto order by u.id_producto) filter (where u.cambia), '{}'::uuid[])
    into v_ids_bloqueo
    from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u;

  perform interno.fn_bloquear_costos_y_productos(v_tenant, v_ids_bloqueo);

  select
    coalesce(array_agg(u.id_producto order by u.id_producto) filter (where u.cambia), '{}'::uuid[]),
    coalesce(array_agg(u.costo_nuevo order by u.id_producto) filter (where u.cambia), '{}'::numeric[]),
    coalesce(array_agg('USD'::text order by u.id_producto) filter (where u.cambia), '{}'::text[]),
    coalesce(array_agg(u.costo_original_usd order by u.id_producto) filter (where u.cambia), '{}'::numeric[]),
    coalesce(array_agg(v_valor order by u.id_producto) filter (where u.cambia), '{}'::numeric[]),
    coalesce(array_agg(v_fecha_valor order by u.id_producto) filter (where u.cambia), '{}'::date[]),
    coalesce(count(*) filter (where not u.cambia), 0)::integer
    into v_ids_cambiados, v_costos_nuevos, v_monedas, v_costos_usd, v_cotizaciones, v_fechas_valor, v_sin_cambios
    from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u;

  v_revaluados := coalesce(array_length(v_ids_cambiados, 1), 0);

  if v_revaluados > 0 then
    perform interno.fn_aplicar_ultimos_costos(
      v_tenant,
      v_ids_cambiados,
      v_costos_nuevos,
      v_monedas,
      v_costos_usd,
      v_cotizaciones,
      v_fechas_valor,
      'revaluacion masiva usd',
      p_ip,
      true
    );
  end if;

  perform interno.fn_cerrar_precios(
    v_tenant,
    v_ids_cambiados,
    p_actualizar_precio,
    p_huella_precios,
    p_ip
  );

  return jsonb_build_object(
    'revaluados', v_revaluados,
    'omitidos_sin_original', v_omitidos_sin_original,
    'sin_cambios', v_sin_cambios
  );
end;
$$;

-- =====================================================================
-- 5. interno.fn_costos_usd_a_revaluar (incluye inactivos con p_id_producto)
-- =====================================================================

create or replace function interno.fn_costos_usd_a_revaluar(
  p_tenant           uuid,
  p_valor_cotizacion numeric,
  p_id_producto      uuid default null
) returns table (
  id_producto        uuid,
  id_costo           uuid,
  costo_actual       numeric,
  costo_original_usd numeric,
  cotizacion_actual  numeric,
  costo_nuevo        numeric,
  cambia             boolean
)
language sql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
  select
    cp.id_producto,
    cp.id_costo,
    cp.costo as costo_actual,
    cp.costo_original_usd,
    cp.cotizacion_aplicada as cotizacion_actual,
    round(cp.costo_original_usd * p_valor_cotizacion, 2) as costo_nuevo,
    (cp.cotizacion_aplicada is distinct from p_valor_cotizacion) as cambia
  from costo_producto cp
  join producto p on p.id_producto = cp.id_producto
 where cp.id_tenant = p_tenant
   and cp.vigente_hasta is null
   and cp.moneda = 'USD'
   and cp.costo_original_usd is not null
   and (
     (p_id_producto is null and p.activo = true)
     or (p_id_producto is not null and cp.id_producto = p_id_producto)
   )
 order by cp.id_producto asc;
$$;

revoke all on function interno.fn_costos_usd_a_revaluar(uuid, numeric, uuid) from public, anon;
grant execute on function interno.fn_costos_usd_a_revaluar(uuid, numeric, uuid) to authenticated;

-- =====================================================================
-- 6. rf_previsualizar_precios con p_revaluar_usd usa fn_costos_usd_a_revaluar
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
#variable_conflict use_column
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
  v_reval           record;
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
    v_cotiz := sp_get_cotizacion_vigente();
    v_valor_cotiz := nullif(v_cotiz->>'valor', '')::numeric;
    v_fecha_valor := nullif(v_cotiz->>'fecha_valor', '')::date;
    v_desact := coalesce((v_cotiz->>'desactualizada')::boolean, true);

    if v_valor_cotiz is null or v_valor_cotiz <= 0 or v_fecha_valor is null or v_desact then
      return;
    end if;

    select *
      into v_reval
      from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor_cotiz, v_ids[1])
     where cambia = true
     limit 1;

    if not found then
      return;
    end if;

    v_costos := array[v_reval.costo_nuevo];
  elsif p_costos_usd is not null and p_cotizacion is not null and p_cotizacion > 0 then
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

-- DOWN:
-- create or replace function interno.fn_costos_usd_a_revaluar(
--   p_tenant           uuid,
--   p_valor_cotizacion numeric,
--   p_id_producto      uuid default null
-- ) returns table (
--   id_producto        uuid,
--   id_costo           uuid,
--   costo_actual       numeric,
--   costo_original_usd numeric,
--   cotizacion_actual  numeric,
--   costo_nuevo        numeric,
--   cambia             boolean
-- )
-- language sql
-- stable
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
--   select
--     cp.id_producto,
--     cp.id_costo,
--     cp.costo as costo_actual,
--     cp.costo_original_usd,
--     cp.cotizacion_aplicada as cotizacion_actual,
--     round(cp.costo_original_usd * p_valor_cotizacion, 2) as costo_nuevo,
--     (cp.cotizacion_aplicada is distinct from p_valor_cotizacion) as cambia
--   from costo_producto cp
--   join producto p on p.id_producto = cp.id_producto
--  where cp.id_tenant = p_tenant
--    and cp.vigente_hasta is null
--    and cp.moneda = 'USD'
--    and cp.costo_original_usd is not null
--    and p.activo = true
--    and (p_id_producto is null or cp.id_producto = p_id_producto)
--  order by cp.id_producto asc;
-- $$;
--
-- create or replace function public.rf_previsualizar_precios(
--   p_ids               uuid[] default null,
--   p_costos            numeric[] default null,
--   p_simular_proveedor boolean default false,
--   p_id_proveedor      uuid default null,
--   p_fecha_ingreso     timestamptz default null,
--   p_id_ingreso        uuid default null,
--   p_costos_usd        numeric[] default null,
--   p_cotizacion        numeric default null,
--   p_revaluar_usd      boolean default false
-- ) returns table (
--   id_producto              uuid,
--   nombre                   text,
--   precio_anterior          numeric,
--   precio_nuevo             numeric,
--   costo_nuevo              numeric,
--   id_regla_margen_resuelta uuid,
--   estado                   text,
--   es_primer_precio         boolean,
--   cambia                   boolean,
--   huella                   text
-- )
-- language plpgsql
-- stable
-- security invoker
-- set search_path = public, interno, pg_temp
-- as $$
-- declare
--   v_tenant          uuid := auth_tenant_id();
--   v_ids             uuid[] := p_ids;
--   v_costos          numeric[] := p_costos;
--   v_simular_prov    boolean := coalesce(p_simular_proveedor, false);
--   v_id_prov         uuid := p_id_proveedor;
--   v_fecha           timestamptz := p_fecha_ingreso;
--   v_ing             record;
--   v_es_mas_reciente boolean := false;
--   v_linea           record;
--   v_cp              record;
--   v_prod_cotiz      numeric;
--   v_costo_ars       numeric;
--   v_cotiz           jsonb;
--   v_valor_cotiz     numeric;
--   v_fecha_valor     date;
--   v_desact          boolean;
--   v_cargar_costos   boolean := (select auth_tiene_permiso('inventario', 'cargar_costos'));
-- begin
--   if v_tenant is null or auth_revendedora_id() is not null then return; end if;
--   if p_id_ingreso is not null and coalesce(array_length(v_ids, 1), 0) = 0 then
--     select im.id_proveedor, im.fecha into v_ing from ingreso_mercaderia im where im.id_ingreso = p_id_ingreso and im.id_tenant = v_tenant;
--     if not found then return; end if;
--     v_simular_prov := true; v_id_prov := v_ing.id_proveedor; v_fecha := v_ing.fecha;
--     select coalesce(array_agg(s.id_producto order by s.id_producto), '{}'::uuid[]),
--       case when v_cargar_costos then coalesce(array_agg(s.costo_unitario order by s.id_producto), '{}'::numeric[]) else null::numeric[] end
--       into v_ids, v_costos
--       from (
--         select distinct on (d.id_producto) d.id_producto, c.costo_unitario
--           from ingreso_mercaderia_detalle d
--           left join ingreso_detalle_costo c on c.id_detalle = d.id_detalle and c.id_tenant = v_tenant
--          where d.id_ingreso = p_id_ingreso and d.id_tenant = v_tenant
--          order by d.id_producto, d.id_detalle
--       ) s;
--   elsif p_id_ingreso is not null and v_simular_prov and v_id_prov is null then
--     select im.id_proveedor into v_ing from ingreso_mercaderia im where im.id_ingreso = p_id_ingreso and im.id_tenant = v_tenant;
--     if not found then return; end if;
--     v_id_prov := v_ing.id_proveedor;
--   elsif p_id_ingreso is not null and not v_simular_prov and coalesce(array_length(v_ids, 1), 0) = 1
--         and coalesce(array_length(v_costos, 1), 0) = 1 and v_costos[1] is not null then
--     select im.id_ingreso, im.confirmado, im.fecha, im.created_at into v_ing from ingreso_mercaderia im where im.id_ingreso = p_id_ingreso and im.id_tenant = v_tenant;
--     if not found or not coalesce(v_ing.confirmado, false) then return; end if;
--     select not exists (
--       select 1 from ingreso_mercaderia_detalle d2 join ingreso_mercaderia im2 on im2.id_ingreso = d2.id_ingreso join ingreso_detalle_costo idc2 on idc2.id_detalle = d2.id_detalle
--        where d2.id_tenant = v_tenant and d2.id_producto = v_ids[1] and im2.id_ingreso <> p_id_ingreso and im2.confirmado = true
--          and (im2.fecha > v_ing.fecha or (im2.fecha = v_ing.fecha and im2.created_at > v_ing.created_at) or (im2.fecha = v_ing.fecha and im2.created_at = v_ing.created_at and im2.id_ingreso > v_ing.id_ingreso))
--     ) into v_es_mas_reciente;
--     if not v_es_mas_reciente then return; end if;
--     select idc.costo_original_usd, idc.cotizacion_aplicada into v_linea
--       from ingreso_mercaderia_detalle d join ingreso_detalle_costo idc on idc.id_detalle = d.id_detalle and idc.id_tenant = v_tenant
--      where d.id_ingreso = p_id_ingreso and d.id_producto = v_ids[1] and d.id_tenant = v_tenant order by d.id_detalle limit 1;
--     if v_linea.costo_original_usd is not null and v_linea.cotizacion_aplicada is not null then
--       select cp.moneda, cp.cotizacion_aplicada into v_cp from costo_producto cp where cp.id_tenant = v_tenant and cp.id_producto = v_ids[1] and cp.vigente_hasta is null;
--       if v_cp.moneda = 'USD' and v_cp.cotizacion_aplicada is not null then v_prod_cotiz := v_cp.cotizacion_aplicada; else v_prod_cotiz := v_linea.cotizacion_aplicada; end if;
--       v_costo_ars := round(round(v_costos[1], 2) * v_prod_cotiz, 2);
--     else
--       v_costo_ars := round(v_costos[1], 2);
--     end if;
--     v_costos := array[v_costo_ars];
--   elsif coalesce(p_revaluar_usd, false) and coalesce(array_length(v_ids, 1), 0) = 1 then
--     select cp.moneda, cp.costo_original_usd, cp.cotizacion_aplicada into v_cp from costo_producto cp where cp.id_tenant = v_tenant and cp.id_producto = v_ids[1] and cp.vigente_hasta is null;
--     if not found or v_cp.moneda <> 'USD' or v_cp.costo_original_usd is null then return; end if;
--     v_cotiz := sp_get_cotizacion_vigente();
--     v_valor_cotiz := nullif(v_cotiz->>'valor', '')::numeric; v_fecha_valor := nullif(v_cotiz->>'fecha_valor', '')::date; v_desact := coalesce((v_cotiz->>'desactualizada')::boolean, true);
--     if v_valor_cotiz is null or v_valor_cotiz <= 0 or v_fecha_valor is null or v_desact or v_cp.cotizacion_aplicada is not distinct from v_valor_cotiz then return; end if;
--     v_costos := array[round(v_cp.costo_original_usd * v_valor_cotiz, 2)];
--   elsif p_costos_usd is not null and p_cotizacion is not null and p_cotizacion > 0 then
--     select coalesce(array_agg(case when u.idx <= coalesce(array_length(p_costos_usd, 1), 0) and p_costos_usd[u.idx] is not null then round(round(p_costos_usd[u.idx], 2) * p_cotizacion, 2) else null::numeric end order by u.idx), '{}'::numeric[])
--       into v_costos from unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality as u(id, idx);
--   end if;
--   if v_ids is null or coalesce(array_length(v_ids, 1), 0) = 0 then return; end if;
--   return query
--   with filas as (
--     select fp.id_producto, p.nombre, p.precio_venta as precio_anterior,
--       case when fp.estado = 'calculado' then fp.proyectado else null::numeric end as precio_nuevo,
--       fp.costo_vigente as costo_nuevo, fp.id_regla_margen_resuelta, fp.estado,
--       (fp.estado = 'calculado' and p.precio_venta is null) as es_primer_precio,
--       case when fp.estado <> 'calculado' then false when p.precio_venta is null then true else round(p.precio_venta, 2) is distinct from round(fp.proyectado, 2) end as cambia
--     from interno.fn_precios_proyectados(v_tenant, v_ids, null, v_costos, v_simular_prov, v_id_prov, v_fecha) fp
--     join producto p on p.id_producto = fp.id_producto and p.id_tenant = v_tenant
--   ),
--   h as (select interno.fn_huella_precios(coalesce(array_agg(f.id_producto order by f.id_producto), '{}'::uuid[]), coalesce(array_agg(f.precio_anterior order by f.id_producto), '{}'::numeric[]), coalesce(array_agg(f.precio_nuevo order by f.id_producto), '{}'::numeric[])) as val from filas f)
--   select f.id_producto, f.nombre, f.precio_anterior, f.precio_nuevo, f.costo_nuevo, f.id_regla_margen_resuelta, f.estado, f.es_primer_precio, f.cambia, h.val as huella from filas f, h order by f.nombre asc, f.id_producto asc;
-- end;
-- $$;
--
-- create or replace function public.resolver_regla_margen(
--   p_id_producto       uuid,
--   p_excluir_regla     uuid default null,
--   p_simular_proveedor boolean default false,
--   p_id_proveedor      uuid default null,
--   p_fecha_ingreso     timestamptz default null
-- ) returns regla_precio
-- language sql stable security invoker set search_path = public, pg_temp as $$
--   with p as (
--     select pr.id_producto, pr.id_categoria, pr.id_tenant,
--            (select cand.id_proveedor from (
--              select im.id_proveedor, im.fecha, 0 as prioridad_sim from ingreso_mercaderia im join item_producto ip on ip.id_ingreso = im.id_ingreso where ip.id_producto = pr.id_producto
--              union all
--              select p_id_proveedor, coalesce(p_fecha_ingreso, now()), 1 as prioridad_sim where p_simular_proveedor
--            ) cand order by cand.fecha desc, cand.prioridad_sim desc limit 1) as id_proveedor
--       from producto pr where pr.id_producto = p_id_producto
--   )
--   select r.* from regla_precio r, p
--    where r.id_tenant = auth_tenant_id() and r.tipo_regla = 'margen' and r.fecha_baja is null
--      and (p_excluir_regla is null or r.id_regla <> p_excluir_regla)
--      and (r.fecha_inicio is null or r.fecha_inicio <= now()) and (r.fecha_hasta is null or r.fecha_hasta >= now())
--      and ((r.alcance = 'producto' and r.id_producto = p.id_producto) or (r.alcance = 'categoria' and r.id_categoria = p.id_categoria) or (r.alcance = 'proveedor' and r.id_proveedor = p.id_proveedor) or (r.alcance = 'global'))
--    order by case r.alcance when 'producto' then 4 when 'categoria' then 3 when 'proveedor' then 2 when 'global' then 1 end desc, r.created_at desc, r.id_regla desc
--    limit 1;
-- $$;
--
-- create or replace function interno.fn_precios_proyectados(
--   p_tenant uuid, p_ids uuid[], p_excluir_regla uuid default null, p_costos numeric[] default null,
--   p_simular_proveedor boolean default false, p_id_proveedor uuid default null, p_fecha_ingreso timestamptz default null
-- ) returns table (id_producto uuid, costo_vigente numeric, id_regla_margen_resuelta uuid, regla_tipo_valor tipo_valor_regla, regla_valor numeric, proyectado numeric, estado text)
-- language plpgsql stable security invoker set search_path = public, interno, pg_temp as $$
-- declare v_ver_costos boolean := (select auth_tiene_permiso('inventario', 'ver_costos')); v_ver_margenes boolean := (select auth_tiene_permiso('precios', 'ver_margenes')); v_puede_comparar boolean := v_ver_costos and v_ver_margenes;
-- begin
--   if p_tenant is null or p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then return; end if;
--   return query
--   with ids as (select distinct on (u.id) u.id, case when p_costos is not null and u.idx <= coalesce(array_length(p_costos, 1), 0) then p_costos[u.idx] else null::numeric end as costo_simulado from unnest(p_ids) with ordinality as u(id, idx) order by u.id, u.idx)
--   select p.id_producto, case when v_ver_costos then coalesce(ids.costo_simulado, cp.costo) else null::numeric end, case when v_ver_margenes then r.id_regla else null::uuid end, case when v_ver_margenes then r.tipo_valor else null::tipo_valor_regla end, case when v_ver_margenes then r.valor else null::numeric end,
--     case when not v_puede_comparar then null::numeric when coalesce(ids.costo_simulado, cp.costo) is null then null::numeric when r.id_regla is null then null::numeric else fn_calcular_precio_con_margen(coalesce(ids.costo_simulado, cp.costo), r.tipo_valor, r.valor) end,
--     case when not v_puede_comparar then 'sin-permiso' when coalesce(ids.costo_simulado, cp.costo) is null then 'sin-costo' when r.id_regla is null then 'sin-regla' else 'calculado' end
--   from ids join producto p on p.id_producto = ids.id and p.id_tenant = p_tenant
--   left join costo_producto cp on v_ver_costos and cp.id_producto = p.id_producto and cp.id_tenant = p_tenant and cp.vigente_hasta is null
--   left join lateral resolver_regla_margen(p.id_producto, p_excluir_regla, p_simular_proveedor, p_id_proveedor, p_fecha_ingreso) r on v_ver_margenes;
-- end;
-- $$;
--
-- create or replace function sp_aplicar_ultimo_costo(p_id_producto uuid, p_costo numeric, p_moneda text default 'ARS', p_costo_original_usd numeric default null, p_cotizacion_aplicada numeric default null, p_cotizacion_fecha_valor date default null, p_motivo text default null, p_ip inet default null, p_sincronizar_unidades boolean default true) returns uuid
-- language plpgsql security invoker set search_path = public, extensions, pg_temp as $$
-- declare v_tenant uuid := auth_tenant_id(); v_actor uuid := auth.uid(); v_vigente record; v_id uuid; v_es_igual boolean := false;
-- begin
--   if not ((select auth_tiene_permiso('inventario', 'cargar_costos')) or ((select auth_tiene_permiso('precios', 'editar_cotizacion')) and (select auth_tiene_permiso('inventario', 'ver_costos')))) then raise exception 'no-permission' using errcode = '42501'; end if;
--   if v_tenant is null then raise exception 'no-tenant' using errcode = '42501'; end if;
--   if p_costo is null or p_costo <= 0 then return null; end if;
--   select id_costo, costo into v_vigente from costo_producto where id_tenant = v_tenant and id_producto = p_id_producto and vigente_hasta is null for update;
--   if v_vigente.id_costo is not null and v_vigente.costo = p_costo then v_es_igual := true; end if;
--   if v_es_igual then perform fn_sellar_precio_inicial(p_id_producto); return v_vigente.id_costo; end if;
--   if v_vigente.id_costo is not null then update costo_producto set vigente_hasta = now() where id_costo = v_vigente.id_costo; end if;
--   insert into costo_producto(id_tenant, id_producto, costo, moneda, id_usuario_alta, motivo, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor)
--   values (v_tenant, p_id_producto, p_costo, coalesce(p_moneda, 'ARS'), v_actor, p_motivo, case when p_moneda = 'USD' then p_costo_original_usd else null end, case when p_moneda = 'USD' then p_cotizacion_aplicada else null end, case when p_moneda = 'USD' then p_cotizacion_fecha_valor else null end)
--   returning id_costo into v_id;
--   if coalesce(p_sincronizar_unidades, true) then
--     insert into item_costo(id_item, id_tenant, costo_ingreso)
--     select ip.id_item, v_tenant, p_costo from item_producto ip where ip.id_tenant = v_tenant and ip.id_producto = p_id_producto and ip.tipo_ingreso = 'compra' and ip.estado_item in ('disponible', 'reservado', 'en_revendedora')
--     on conflict (id_item) do update set costo_ingreso = excluded.costo_ingreso, updated_at = now();
--   end if;
--   perform sp_marcar_precio_desactualizado_by_producto(p_id_producto);
--   perform fn_sellar_precio_inicial(p_id_producto);
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'costo_producto', v_id::text, 'crear', jsonb_build_object('id_producto', p_id_producto, 'costo_anterior', v_vigente.costo, 'costo_nuevo', p_costo, 'moneda', coalesce(p_moneda, 'ARS'), 'motivo', p_motivo, 'costo_original_usd', p_costo_original_usd, 'cotizacion_aplicada', p_cotizacion_aplicada, 'cotizacion_fecha_valor', p_cotizacion_fecha_valor), p_ip);
--   return v_id;
-- end;
-- $$;
--
-- create or replace function public.sp_revaluar_costos_usd_vigentes(p_ip inet default null, p_actualizar_precio boolean default false, p_huella_precios text default null, p_cotizacion_esperada numeric default null) returns jsonb
-- language plpgsql security invoker set search_path = public, interno, pg_temp as $$
-- declare v_tenant uuid := auth_tenant_id(); v_cotizacion jsonb; v_valor numeric; v_fecha_valor date; v_desactualizada boolean; v_revaluados integer := 0; v_omitidos_sin_original integer := 0; v_sin_cambios integer := 0; v_ids_cambiados uuid[]; r record;
-- begin
--   if not ((select auth_tiene_permiso('precios', 'editar_cotizacion')) and (select auth_tiene_permiso('inventario', 'ver_costos'))) then raise exception 'no-permission' using errcode = '42501'; end if;
--   if v_tenant is null then raise exception 'no-tenant' using errcode = '42501'; end if;
--   v_cotizacion := sp_get_cotizacion_vigente();
--   v_valor := nullif(v_cotizacion->>'valor', '')::numeric; v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date; v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);
--   if v_valor is null or v_valor <= 0 or v_fecha_valor is null then raise exception 'sin-cotizacion-dolar' using errcode = '22023'; end if;
--   if v_desactualizada then raise exception 'cotizacion-desactualizada' using errcode = '22023'; end if;
--   if p_cotizacion_esperada is not null and p_cotizacion_esperada is distinct from v_valor then raise exception 'precios-cambiaron' using errcode = '22023'; end if;
--   select count(*)::integer into v_omitidos_sin_original from costo_producto cp join producto p on p.id_producto = cp.id_producto where cp.id_tenant = v_tenant and cp.vigente_hasta is null and cp.moneda = 'USD' and cp.costo_original_usd is null and p.activo = true;
--   select coalesce(array_agg(u.id_producto order by u.id_producto) filter (where u.cambia), '{}'::uuid[]), coalesce(count(*) filter (where not u.cambia), 0)::integer into v_ids_cambiados, v_sin_cambios from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u;
--   perform interno.fn_bloquear_costos_y_productos(v_tenant, v_ids_cambiados);
--   for r in select u.id_producto, u.costo_original_usd, u.costo_nuevo from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u where u.cambia = true order by u.id_producto asc loop
--     perform sp_aplicar_ultimo_costo(r.id_producto, r.costo_nuevo, 'USD', r.costo_original_usd, v_valor, v_fecha_valor, 'revaluacion masiva usd', p_ip, true);
--     v_revaluados := v_revaluados + 1;
--   end loop;
--   perform interno.fn_cerrar_precios(v_tenant, v_ids_cambiados, p_actualizar_precio, p_huella_precios, p_ip);
--   return jsonb_build_object('revaluados', v_revaluados, 'omitidos_sin_original', v_omitidos_sin_original, 'sin_cambios', v_sin_cambios);
-- end;
-- $$;
--
-- drop function if exists interno.fn_aplicar_ultimos_costos(uuid, uuid[], numeric[], text[], numeric[], numeric[], date[], text, inet, boolean);
-- drop function if exists interno.fn_resolver_reglas_margen(uuid, uuid[], uuid, boolean, uuid, timestamptz);
