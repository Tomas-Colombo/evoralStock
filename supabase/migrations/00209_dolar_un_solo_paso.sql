-- Slice 5 (REQ-PRE-05): dólar en un solo paso.
-- Agrega interno.fn_costos_usd_a_revaluar, rf_previsualizar_revaluacion_usd y
-- actualiza sp_revaluar_costos_usd_vigentes y sp_set_producto_activo.

-- =====================================================================
-- 1. interno.fn_costos_usd_a_revaluar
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
   and p.activo = true
   and (p_id_producto is null or cp.id_producto = p_id_producto)
 order by cp.id_producto asc;
$$;

revoke all on function interno.fn_costos_usd_a_revaluar(uuid, numeric, uuid) from public, anon;
grant execute on function interno.fn_costos_usd_a_revaluar(uuid, numeric, uuid) to authenticated;

-- =====================================================================
-- 2. rf_previsualizar_revaluacion_usd
-- =====================================================================

create or replace function public.rf_previsualizar_revaluacion_usd()
returns table (
  costos_cambian   integer,
  precios_suben    integer,
  precios_bajan    integer,
  con_precio_fijo  integer,
  sin_regla        integer,
  debajo_del_costo integer,
  omitidos         integer,
  cotizacion       numeric,
  huella           text
)
language plpgsql
stable
security invoker
set search_path = public, interno, pg_temp
as $$
declare
  v_tenant         uuid := auth_tenant_id();
  v_cotiz          jsonb;
  v_valor          numeric;
  v_fecha_valor    date;
  v_desactualizada boolean;
  v_omitidos       integer := 0;
  v_ids_cambian    uuid[];
  v_costos_nuevos  numeric[];
  v_tiene_precios  boolean := (
    (select auth_tiene_permiso('precios', 'editar'))
    and (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'))
  );
  v_costos_cambian integer := 0;
  v_suben          integer := null;
  v_bajan          integer := null;
  v_precio_fijo    integer := null;
  v_sin_regla      integer := null;
  v_debajo         integer := null;
  v_huella         text := null;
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

  v_cotiz := sp_get_cotizacion_vigente();
  v_valor := nullif(v_cotiz->>'valor', '')::numeric;
  v_fecha_valor := nullif(v_cotiz->>'fecha_valor', '')::date;
  v_desactualizada := coalesce((v_cotiz->>'desactualizada')::boolean, true);

  if v_valor is null or v_valor <= 0 or v_fecha_valor is null then
    raise exception 'sin-cotizacion-dolar' using errcode = '22023';
  end if;

  if v_desactualizada then
    raise exception 'cotizacion-desactualizada' using errcode = '22023';
  end if;

  select count(*)::integer
    into v_omitidos
    from costo_producto cp
    join producto p on p.id_producto = cp.id_producto
   where cp.id_tenant = v_tenant
     and cp.vigente_hasta is null
     and cp.moneda = 'USD'
     and cp.costo_original_usd is null
     and p.activo = true;

  select
    coalesce(array_agg(r.id_producto order by r.id_producto), '{}'::uuid[]),
    coalesce(array_agg(r.costo_nuevo order by r.id_producto), '{}'::numeric[])
    into v_ids_cambian, v_costos_nuevos
    from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) r
   where r.cambia = true;

  v_costos_cambian := coalesce(array_length(v_ids_cambian, 1), 0);

  if v_tiene_precios then
    if v_costos_cambian = 0 then
      v_suben := 0;
      v_bajan := 0;
      v_precio_fijo := 0;
      v_sin_regla := 0;
      v_debajo := 0;
      v_huella := interno.fn_huella_precios(null, null, null);
    else
      with calc as (
        select
          fp.id_producto,
          p.precio_venta as precio_anterior,
          fp.costo_vigente as costo_nuevo,
          fp.regla_tipo_valor,
          fp.proyectado,
          fp.estado,
          case
            when fp.estado = 'calculado' then fp.proyectado
            else null::numeric
          end as precio_nuevo,
          case
            when fp.estado = 'calculado' then fp.proyectado
            else p.precio_venta
          end as precio_resultante
        from interno.fn_precios_proyectados(
          v_tenant,
          v_ids_cambian,
          null,
          v_costos_nuevos
        ) fp
        join producto p
          on p.id_producto = fp.id_producto
         and p.id_tenant = v_tenant
      )
      select
        count(*) filter (
          where calc.estado = 'calculado'
            and calc.precio_anterior is not null
            and round(calc.proyectado, 2) > round(calc.precio_anterior, 2)
        )::integer,
        count(*) filter (
          where calc.estado = 'calculado'
            and calc.precio_anterior is not null
            and round(calc.proyectado, 2) < round(calc.precio_anterior, 2)
        )::integer,
        count(*) filter (
          where calc.estado = 'calculado'
            and calc.regla_tipo_valor = 'precio_fijo'
        )::integer,
        count(*) filter (where calc.estado = 'sin-regla')::integer,
        count(*) filter (
          where calc.precio_resultante is not null
            and calc.precio_resultante < calc.costo_nuevo
        )::integer,
        interno.fn_huella_precios(
          coalesce(array_agg(calc.id_producto order by calc.id_producto), '{}'::uuid[]),
          coalesce(array_agg(calc.precio_anterior order by calc.id_producto), '{}'::numeric[]),
          coalesce(array_agg(calc.precio_nuevo order by calc.id_producto), '{}'::numeric[])
        )
        into v_suben, v_bajan, v_precio_fijo, v_sin_regla, v_debajo, v_huella
        from calc;
    end if;
  end if;

  return query select
    v_costos_cambian,
    v_suben,
    v_bajan,
    v_precio_fijo,
    v_sin_regla,
    v_debajo,
    v_omitidos,
    v_valor,
    v_huella;
end;
$$;

revoke all on function public.rf_previsualizar_revaluacion_usd() from public, anon;
grant execute on function public.rf_previsualizar_revaluacion_usd() to authenticated;

-- =====================================================================
-- 3. sp_revaluar_costos_usd_vigentes
-- =====================================================================

drop function if exists public.sp_revaluar_costos_usd_vigentes(inet);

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
declare
  v_tenant                uuid := auth_tenant_id();
  v_cotizacion            jsonb;
  v_valor                 numeric;
  v_fecha_valor           date;
  v_desactualizada        boolean;
  v_revaluados            integer := 0;
  v_omitidos_sin_original integer := 0;
  v_sin_cambios           integer := 0;
  v_ids_cambiados         uuid[];
  r                       record;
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

  select
    coalesce(array_agg(u.id_producto order by u.id_producto) filter (where u.cambia), '{}'::uuid[]),
    coalesce(count(*) filter (where not u.cambia), 0)::integer
    into v_ids_cambiados, v_sin_cambios
    from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u;

  perform interno.fn_bloquear_costos_y_productos(v_tenant, v_ids_cambiados);

  for r in
    select u.id_producto, u.costo_original_usd, u.costo_nuevo
      from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor) u
     where u.cambia = true
     order by u.id_producto asc
  loop
    perform sp_aplicar_ultimo_costo(
      r.id_producto,
      r.costo_nuevo,
      'USD',
      r.costo_original_usd,
      v_valor,
      v_fecha_valor,
      'revaluacion masiva usd',
      p_ip,
      true
    );
    v_revaluados := v_revaluados + 1;
  end loop;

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

revoke all on function public.sp_revaluar_costos_usd_vigentes(inet, boolean, text, numeric) from public, anon;
grant execute on function public.sp_revaluar_costos_usd_vigentes(inet, boolean, text, numeric) to authenticated;

-- =====================================================================
-- 4. sp_set_producto_activo consume interno.fn_costos_usd_a_revaluar
-- =====================================================================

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
  v_cotizacion      jsonb;
  v_valor_cotiz     numeric;
  v_fecha_valor     date;
  v_desactualizada  boolean;
  v_reval           record;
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
      v_cotizacion := sp_get_cotizacion_vigente();
      v_valor_cotiz := nullif(v_cotizacion->>'valor', '')::numeric;
      v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
      v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);

      if v_valor_cotiz is not null
         and v_valor_cotiz > 0
         and v_fecha_valor is not null
         and not v_desactualizada
      then
        select *
          into v_reval
          from interno.fn_costos_usd_a_revaluar(v_tenant, v_valor_cotiz, p_id_producto)
         where cambia = true
         limit 1;

        if found then
          perform sp_aplicar_ultimo_costo(
            p_id_producto,
            v_reval.costo_nuevo,
            'USD',
            v_reval.costo_original_usd,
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

-- DOWN:
-- create or replace function public.sp_set_producto_activo(
--   p_id_producto        uuid,
--   p_activo             boolean,
--   p_motivo_stock       text default null,
--   p_unidades_esperadas integer default null,
--   p_ip                 inet default null,
--   p_actualizar_precio  boolean default false,
--   p_huella_precios     text default null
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
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   if p_activo = false then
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
--     select activo into v_activo_actual from producto where id_producto = p_id_producto and id_tenant = v_tenant for update;
--     if v_activo_actual is null then raise exception 'producto-not-found' using errcode = '42704'; end if;
--     if v_activo_actual = false then
--       return jsonb_build_object('activo', false, 'unidades_dadas_de_baja', 0, 'costo_revaluado', false);
--     end if;
--     select count(*) into v_cant_disp from item_producto where id_tenant = v_tenant and id_producto = p_id_producto and estado_item = 'disponible';
--     select (
--       exists (select 1 from item_producto ip where ip.id_tenant = v_tenant and ip.id_producto = p_id_producto and ip.estado_item in ('reservado', 'en_revendedora', 'devuelto_cliente'))
--       or exists (select 1 from detalle_reserva dr join item_producto ip on ip.id_item = dr.id_item where ip.id_tenant = v_tenant and ip.id_producto = p_id_producto and dr.estado = 'activa')
--       or exists (select 1 from consignacion_detalle cd join item_producto ip on ip.id_item = cd.id_item where ip.id_tenant = v_tenant and ip.id_producto = p_id_producto and cd.estado = 'pendiente')
--       or exists (select 1 from consignacion_revendedora_detalle crd join item_producto ip on ip.id_item = crd.id_item where ip.id_tenant = v_tenant and ip.id_producto = p_id_producto and crd.estado_detalle in ('pendiente', 'en_poder'))
--     ) into v_tiene_compr;
--     if v_tiene_compr then raise exception 'producto-con-unidades-comprometidas' using errcode = '22023'; end if;
--     if v_cant_disp > 500 then raise exception 'baja-excede-maximo' using errcode = '22023'; end if;
--     if (v_cant_disp > 0 and p_unidades_esperadas is distinct from v_cant_disp)
--        or (v_cant_disp = 0 and p_unidades_esperadas is not null and p_unidades_esperadas <> 0) then
--       raise exception 'stock-cambio' using errcode = '22023';
--     end if;
--     if v_cant_disp > 0 and (p_motivo_stock is null or p_motivo_stock not in ('perdida', 'error_carga')) then
--       raise exception 'motivo-baja-invalido' using errcode = '22023';
--     end if;
--     update producto set activo = false where id_producto = p_id_producto and id_tenant = v_tenant;
--     if v_cant_disp > 0 and v_items_disp is not null then
--       foreach v_id_item in array v_items_disp loop
--         perform interno.fn_transicion_item_producto_nucleo(v_tenant, v_actor, v_id_item, 'baja'::estado_item, 'baja', p_id_producto, 'producto', p_ip);
--       end loop;
--       update item_producto set motivo_baja = p_motivo_stock where id_tenant = v_tenant and id_item = any(v_items_disp);
--     end if;
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (v_tenant, v_actor, 'producto', p_id_producto::text, 'baja', case when v_cant_disp > 0 then jsonb_build_object('motivo_stock', p_motivo_stock, 'unidades', v_cant_disp) else jsonb_build_object('unidades', 0) end, p_ip);
--     return jsonb_build_object('activo', false, 'unidades_dadas_de_baja', v_cant_disp, 'costo_revaluado', false);
--   else
--     select activo into v_activo_actual from producto where id_producto = p_id_producto and id_tenant = v_tenant for update;
--     if v_activo_actual is null then raise exception 'producto-not-found' using errcode = '42704'; end if;
--     if v_activo_actual = true then
--       return jsonb_build_object('activo', true, 'unidades_dadas_de_baja', 0, 'costo_revaluado', false);
--     end if;
--     update producto set activo = true where id_producto = p_id_producto and id_tenant = v_tenant;
--     if (select auth_tiene_permiso('precios', 'editar_cotizacion')) and (select auth_tiene_permiso('inventario', 'ver_costos')) then
--       select costo, moneda, costo_original_usd, cotizacion_aplicada into v_costo from costo_producto where id_tenant = v_tenant and id_producto = p_id_producto and vigente_hasta is null;
--       if v_costo.moneda = 'USD' and v_costo.costo_original_usd is not null then
--         v_cotizacion := sp_get_cotizacion_vigente();
--         v_valor_cotiz := nullif(v_cotizacion->>'valor', '')::numeric;
--         v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
--         v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);
--         if v_valor_cotiz is not null and v_valor_cotiz > 0 and v_fecha_valor is not null and not v_desactualizada and v_costo.cotizacion_aplicada is distinct from v_valor_cotiz then
--           perform sp_aplicar_ultimo_costo(p_id_producto, round(v_costo.costo_original_usd * v_valor_cotiz, 2), 'USD', v_costo.costo_original_usd, v_valor_cotiz, v_fecha_valor, 'reactivacion', p_ip, true);
--           v_costo_revaluado := true;
--         end if;
--       end if;
--     end if;
--     if v_costo_revaluado then
--       perform interno.fn_cerrar_precios(v_tenant, array[p_id_producto], p_actualizar_precio, p_huella_precios, p_ip);
--     else
--       perform interno.fn_refrescar_marca_precio(v_tenant, array[p_id_producto]);
--     end if;
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (v_tenant, v_actor, 'producto', p_id_producto::text, 'reactivar', jsonb_build_object('costo_revaluado', v_costo_revaluado), p_ip);
--     return jsonb_build_object('activo', true, 'unidades_dadas_de_baja', 0, 'costo_revaluado', v_costo_revaluado);
--   end if;
-- end;
-- $$;
--
-- drop function if exists public.rf_previsualizar_revaluacion_usd();
-- drop function if exists public.sp_revaluar_costos_usd_vigentes(inet, boolean, text, numeric);
-- drop function if exists interno.fn_costos_usd_a_revaluar(uuid, numeric, uuid);
--
-- create or replace function sp_revaluar_costos_usd_vigentes(
--   p_ip inet default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_tenant                 uuid := auth_tenant_id();
--   v_actor                  uuid := auth.uid();
--   v_cotizacion             jsonb;
--   v_valor                  numeric;
--   v_fecha_valor            date;
--   v_desactualizada         boolean;
--   v_revaluados             integer := 0;
--   v_omitidos_sin_original  integer := 0;
--   v_sin_cambios            integer := 0;
--   r                        record;
--   v_costo_nuevo            numeric;
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'editar_cotizacion'))
--     and (select auth_tiene_permiso('inventario', 'ver_costos'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   v_cotizacion := sp_get_cotizacion_vigente();
--   v_valor := nullif(v_cotizacion->>'valor', '')::numeric;
--   v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
--   v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);
--   if v_valor is null or v_valor <= 0 or v_fecha_valor is null then
--     raise exception 'sin-cotizacion-dolar' using errcode = '22023';
--   end if;
--   if v_desactualizada then
--     raise exception 'cotizacion-desactualizada' using errcode = '22023';
--   end if;
--   select count(*)
--     into v_omitidos_sin_original
--     from costo_producto cp
--     join producto p on p.id_producto = cp.id_producto
--    where cp.id_tenant = v_tenant
--      and cp.vigente_hasta is null
--      and cp.moneda = 'USD'
--      and cp.costo_original_usd is null
--      and p.activo = true;
--   for r in
--     select cp.id_costo, cp.id_producto, cp.costo, cp.costo_original_usd, cp.cotizacion_aplicada
--       from costo_producto cp
--       join producto p on p.id_producto = cp.id_producto
--      where cp.id_tenant = v_tenant
--        and cp.vigente_hasta is null
--        and cp.moneda = 'USD'
--        and cp.costo_original_usd is not null
--        and p.activo = true
--      for update of cp
--   loop
--     if r.cotizacion_aplicada is not distinct from v_valor then
--       v_sin_cambios := v_sin_cambios + 1;
--       continue;
--     end if;
--     v_costo_nuevo := round(r.costo_original_usd * v_valor, 2);
--     perform sp_aplicar_ultimo_costo(
--       r.id_producto, v_costo_nuevo, 'USD', r.costo_original_usd, v_valor, v_fecha_valor, 'revaluacion masiva usd', p_ip, true
--     );
--     v_revaluados := v_revaluados + 1;
--   end loop;
--   return jsonb_build_object('revaluados', v_revaluados, 'omitidos_sin_original', v_omitidos_sin_original, 'sin_cambios', v_sin_cambios);
-- end;
-- $$;
-- revoke all on function sp_revaluar_costos_usd_vigentes(inet) from public, anon;
-- grant execute on function sp_revaluar_costos_usd_vigentes(inet) to authenticated;
