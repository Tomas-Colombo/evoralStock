-- ═════════════════════════════════════════════════════════════════════════════
-- 00192: producto-baja-no-vendible (REQ-PBAJA-01..05, 07 y 08; DR-PBAJA-01..09)
-- ═════════════════════════════════════════════════════════════════════════════

-- 1. Columna item_producto.motivo_baja
alter table item_producto
  add column motivo_baja text null;

alter table item_producto
  add constraint item_producto_motivo_baja_ck
  check (motivo_baja is null or (motivo_baja in ('perdida', 'error_carga') and estado_item = 'baja'));

-- 2. interno.fn_transicion_item_producto_nucleo (REQ-PBAJA-01, DR-PBAJA-02)
create or replace function interno.fn_transicion_item_producto_nucleo(
  p_tenant          uuid,
  p_actor           uuid,
  p_id_item         uuid,
  p_estado_hasta    estado_item,
  p_tipo_movimiento text,
  p_referencia_id   uuid default null,
  p_referencia_tipo text default null,
  p_ip              inet default null
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_desde       estado_item;
  v_id_producto uuid;
  v_activo      boolean;
begin
  select estado_item, id_producto
    into v_desde, v_id_producto
    from item_producto
   where id_item = p_id_item and id_tenant = p_tenant
   for update;

  if v_desde is null then
    raise exception 'item-not-found' using errcode = '42704';
  end if;

  if not is_transicion_item_valida(v_desde, p_estado_hasta) then
    raise exception 'invalid-transition: % -> %', v_desde, p_estado_hasta
      using errcode = '22023';
  end if;

  if p_estado_hasta = 'vendido'
     or (v_desde = 'disponible' and p_estado_hasta = 'en_revendedora')
  then
    select activo
      into v_activo
      from producto
     where id_producto = v_id_producto
       and id_tenant = p_tenant;

    if v_activo = false then
      raise exception 'producto-dado-de-baja' using errcode = '22023';
    end if;
  end if;

  update item_producto
     set estado_item = p_estado_hasta,
         fecha_venta = case when p_estado_hasta = 'vendido' then now() else fecha_venta end,
         fecha_devolucion = case when p_estado_hasta in ('devuelto', 'devuelto_cliente')
                                 then now() else fecha_devolucion end
   where id_item = p_id_item;

  insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
                              estado_desde, estado_hasta,
                              referencia_tipo, referencia_id, id_usuario)
  values (p_tenant, p_id_item, p_tipo_movimiento,
          v_desde, p_estado_hasta,
          p_referencia_tipo, p_referencia_id, p_actor);

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (p_tenant, p_actor, 'item_producto', p_id_item::text, p_tipo_movimiento,
          jsonb_build_object('desde', v_desde, 'hasta', p_estado_hasta,
                             'referencia', jsonb_build_object('tipo', p_referencia_tipo,
                                                              'id', p_referencia_id)),
          p_ip);
end;
$$;

-- 3. sp_crear_reserva (REQ-PBAJA-02, DR-PBAJA-09)
create or replace function sp_crear_reserva(
  p_id_cliente        uuid,
  p_items             uuid[],
  p_fecha_vencimiento timestamptz,
  p_observaciones     text default null,
  p_ip                inet default null
) returns uuid language plpgsql as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_actor    uuid := auth.uid();
  v_id       uuid;
  v_item_id  uuid;
  v_estado   estado_item;
  v_producto uuid;
  v_precio   numeric;
  v_activo   boolean;
  v_ya_reservado boolean;
begin
  if not (select auth_tiene_permiso('ventas', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;
  if p_items is null or array_length(p_items, 1) is null then
    raise exception 'items-vacios' using errcode = '22023';
  end if;
  if p_fecha_vencimiento <= now() then
    raise exception 'vencimiento-invalido' using errcode = '22023';
  end if;

  insert into reserva(id_tenant, id_cliente, id_usuario_alta,
                      fecha_vencimiento, observaciones)
  values (v_tenant, p_id_cliente, v_actor, p_fecha_vencimiento, p_observaciones)
  returning id_reserva into v_id;

  foreach v_item_id in array p_items loop
    select ip.estado_item, ip.id_producto, pr.precio_venta
      into v_estado, v_producto, v_precio
      from item_producto ip
      left join producto pr on pr.id_producto = ip.id_producto
     where ip.id_item = v_item_id and ip.id_tenant = v_tenant
     for update of ip;

    if v_estado is null then
      raise exception 'item-not-found: %', v_item_id using errcode = '42704';
    end if;
    if v_estado not in ('disponible') then
      raise exception 'item-no-disponible-para-reserva: % (estado=%)',
        v_item_id, v_estado using errcode = '22023';
    end if;

    -- Chequeo de producto dado de baja en sentencia aparte, después de bloquear el ítem
    select activo
      into v_activo
      from producto
     where id_producto = v_producto
       and id_tenant = v_tenant;

    if v_activo = false then
      raise exception 'producto-dado-de-baja' using errcode = '22023';
    end if;

    select exists (
      select 1 from detalle_reserva dr
       where dr.id_item = v_item_id and dr.estado = 'activa'
    ) into v_ya_reservado;
    if v_ya_reservado then
      raise exception 'item-ya-reservado: %', v_item_id using errcode = '23505';
    end if;

    insert into detalle_reserva(id_tenant, id_reserva, id_item, id_producto,
                                precio_snapshot, estado)
    values (v_tenant, v_id, v_item_id, v_producto,
            coalesce(v_precio, 0), 'activa');
  end loop;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'reserva', v_id::text, 'crear',
          jsonb_build_object('id_cliente', p_id_cliente,
                             'items', to_jsonb(p_items),
                             'fecha_vencimiento', p_fecha_vencimiento),
          p_ip);
  return v_id;
end $$;

-- 4. interno.fn_refrescar_marca_precio (REQ-PBAJA-05, DR-PBAJA-05)
create or replace function interno.fn_refrescar_marca_precio(
  p_tenant uuid,
  p_ids    uuid[]
) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_puede_comparar boolean;
  v_marcados       integer := 0;
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  v_puede_comparar :=
    (select auth_tiene_permiso('inventario', 'ver_costos'))
    and (select auth_tiene_permiso('precios', 'ver_margenes'));

  if not v_puede_comparar then
    update producto p
       set precio_venta_desactualizado = true
     where p.id_tenant = p_tenant
       and p.id_producto = any(p_ids)
       and p.activo = true;
    get diagnostics v_marcados = row_count;
    return v_marcados;
  end if;

  with calc as (
    select p.id_producto,
           (p.precio_venta is distinct from (
             case
               when r.id_regla is null then round(cp.costo, 2)
               else round(fn_calcular_precio_con_margen(cp.costo, r.tipo_valor, r.valor), 2)
             end
           )) as nueva_marca
      from producto p
      join costo_producto cp
        on cp.id_producto = p.id_producto
       and cp.id_tenant = p_tenant
       and cp.vigente_hasta is null
      left join lateral resolver_regla_margen(p.id_producto) r on true
     where p.id_tenant = p_tenant
       and p.id_producto = any(p_ids)
       and p.activo = true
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

revoke all on function interno.fn_refrescar_marca_precio(uuid, uuid[]) from public, anon;
grant execute on function interno.fn_refrescar_marca_precio(uuid, uuid[]) to authenticated;

-- 5. sp_marcar_precio_desactualizado_by_regla (REQ-PBAJA-05)
create or replace function sp_marcar_precio_desactualizado_by_regla(
  p_id_regla uuid
) returns integer language plpgsql as $$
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
    -- Alta: solo productos activos cuya regla resuelta es la nueva
    select array_agg(p.id_producto)
      into v_ids
      from producto p
     where p.id_tenant = v_tenant
       and p.activo = true
       and (select r.id_regla from resolver_regla_margen(p.id_producto) r) = v_regla.id_regla;
  else
    -- Baja: los que tenían esta regla aplicada + los que ya estaban marcados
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

-- 6. sp_set_producto_activo (REQ-PBAJA-03, DR-PBAJA-09)
create or replace function sp_set_producto_activo(
  p_id_producto        uuid,
  p_activo             boolean,
  p_motivo_stock       text default null,
  p_unidades_esperadas integer default null,
  p_ip                 inet default null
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
    -- DR-PBAJA-09: primero las unidades disponibles en orden de id_item, después el producto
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

    -- Sentencias nuevas: re-contar disponibles y buscar comprometidas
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
    -- Reactivación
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

    perform interno.fn_refrescar_marca_precio(v_tenant, array[p_id_producto]);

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

revoke all on function sp_set_producto_activo(uuid, boolean, text, integer, inet) from public, anon;
grant execute on function sp_set_producto_activo(uuid, boolean, text, integer, inet) to authenticated;

-- 7. sp_revaluar_costos_usd_vigentes (REQ-PBAJA-04)
create or replace function sp_revaluar_costos_usd_vigentes(
  p_ip inet default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tenant                 uuid := auth_tenant_id();
  v_actor                  uuid := auth.uid();
  v_cotizacion             jsonb;
  v_valor                  numeric;
  v_fecha_valor            date;
  v_desactualizada         boolean;
  v_revaluados             integer := 0;
  v_omitidos_sin_original  integer := 0;
  v_sin_cambios            integer := 0;
  r                        record;
  v_costo_nuevo            numeric;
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

  -- 1. Contar filas vigentes activas con moneda='USD' pero costo_original_usd nulo (se omiten)
  select count(*)
    into v_omitidos_sin_original
    from costo_producto cp
    join producto p on p.id_producto = cp.id_producto
   where cp.id_tenant = v_tenant
     and cp.vigente_hasta is null
     and cp.moneda = 'USD'
     and cp.costo_original_usd is null
     and p.activo = true;

  -- 2. Procesar las filas vigentes activas con moneda='USD' y costo_original_usd no nulo
  for r in
    select cp.id_costo, cp.id_producto, cp.costo, cp.costo_original_usd, cp.cotizacion_aplicada
      from costo_producto cp
      join producto p on p.id_producto = cp.id_producto
     where cp.id_tenant = v_tenant
       and cp.vigente_hasta is null
       and cp.moneda = 'USD'
       and cp.costo_original_usd is not null
       and p.activo = true
     for update of cp
  loop
    if r.cotizacion_aplicada is not distinct from v_valor then
      v_sin_cambios := v_sin_cambios + 1;
      continue;
    end if;

    v_costo_nuevo := round(r.costo_original_usd * v_valor, 2);

    perform sp_aplicar_ultimo_costo(
      r.id_producto,
      v_costo_nuevo,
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

  return jsonb_build_object(
    'revaluados', v_revaluados,
    'omitidos_sin_original', v_omitidos_sin_original,
    'sin_cambios', v_sin_cambios
  );
end;
$$;

-- 8. rf_finanzas_resultados (REQ-PBAJA-07)
create or replace function rf_finanzas_resultados(p_desde date, p_hasta date)
returns table (
  ventas_brutas numeric,
  anulaciones numeric,
  devoluciones numeric,
  ventas_netas numeric,
  costo_mercaderia numeric,
  ganancia_sobre_ventas numeric,
  costo_cobro numeric,
  incobrables numeric,
  bajas_inventario numeric,
  ganancia_despues_de_costos numeric,
  gastos numeric,
  comision_liquidada numeric,
  comision_pendiente_estimada numeric,
  ganancia_final numeric,
  cantidad_ventas bigint,
  ticket_promedio numeric
)
language plpgsql
security invoker
as $$
declare
  v_tenant_id uuid;
  v_ver_costos boolean;
  v_ventas_brutas numeric := 0;
  v_anulaciones numeric := 0;
  v_devoluciones numeric := 0;
  v_costo_mercaderia numeric := 0;
  v_costo_cobro numeric := 0;
  v_incobrables numeric := 0;
  v_bajas_inventario numeric := 0;
  v_gastos numeric := 0;
  v_comision_liquidada numeric := 0;
  v_comision_pendiente_estimada numeric := 0;
  v_cantidad_ventas bigint := 0;
  v_zona text;
  v_diferencias_cambio numeric := 0;
begin
  if not (select auth_tiene_permiso('reportes', 'ver')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
  v_tenant_id := auth_tenant_id();
  select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;

  select
    coalesce(sum(v.total), 0) into v_ventas_brutas
  from venta v
  where v.id_tenant = v_tenant_id
    and (v.fecha at time zone v_zona)::date >= p_desde
    and (v.fecha at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(cv.diferencia), 0) into v_diferencias_cambio
  from cambio_venta cv
  where cv.id_tenant = v_tenant_id
    and (cv.created_at at time zone v_zona)::date >= p_desde
    and (cv.created_at at time zone v_zona)::date <= p_hasta;

  v_ventas_brutas := v_ventas_brutas + v_diferencias_cambio;

  select
    coalesce(sum(v.total), 0)
    + coalesce((
      select sum(cv.diferencia)
      from cambio_venta cv
      join venta va on va.id_venta = cv.id_venta_original
      where va.id_tenant = v_tenant_id
        and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
    ), 0)
    - coalesce((
      select sum(dev.monto)
      from devolucion_venta dev
      join venta va on va.id_venta = dev.id_venta
      where dev.id_tenant = v_tenant_id
        and va.id_tenant = v_tenant_id
        and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
    ), 0) into v_anulaciones
  from venta v
  where v.id_tenant = v_tenant_id
    and (v.fecha_anulacion at time zone v_zona)::date >= p_desde
    and (v.fecha_anulacion at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(dv.monto), 0) into v_devoluciones
  from devolucion_venta dv
  where dv.id_tenant = v_tenant_id
    and (dv.fecha at time zone v_zona)::date >= p_desde
    and (dv.fecha at time zone v_zona)::date <= p_hasta;

  if v_ver_costos then
    select
      coalesce(sum(vl.costo), 0) into v_costo_mercaderia
    from v_linea_venta vl
    where vl.id_tenant = v_tenant_id
      and (vl.fecha_venta at time zone v_zona)::date >= p_desde
      and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;

    declare
      v_costo_anuladas numeric := 0;
      v_costo_devueltas numeric := 0;
    begin
      select coalesce(sum(vl.costo), 0) into v_costo_anuladas
      from v_linea_venta vl
      where vl.id_tenant = v_tenant_id
        and vl.devuelta = false
        and (vl.fecha_anulacion at time zone v_zona)::date >= p_desde
        and (vl.fecha_anulacion at time zone v_zona)::date <= p_hasta;

      select coalesce(sum(vl.costo_recuperado), 0) into v_costo_devueltas
      from v_linea_venta vl
      where vl.id_tenant = v_tenant_id
        and (vl.fecha_devolucion at time zone v_zona)::date >= p_desde
        and (vl.fecha_devolucion at time zone v_zona)::date <= p_hasta;

      v_costo_mercaderia := v_costo_mercaderia - v_costo_anuladas - v_costo_devueltas;
    end;
  end if;

  select
    coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
  from pago_venta pv
  where pv.id_tenant = v_tenant_id 
    and pv.medio <> 'cuenta_revendedora'
    and (pv.created_at at time zone v_zona)::date >= p_desde
    and (pv.created_at at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(cf.monto - cf.monto_pagado), 0) into v_incobrables
  from cuota_financiada cf
  where cf.id_tenant = v_tenant_id
    and cf.estado = 'incobrable'
    and (cf.fecha_incobrable at time zone v_zona)::date >= p_desde
    and (cf.fecha_incobrable at time zone v_zona)::date <= p_hasta;

  if v_ver_costos then
    select
      coalesce(sum(ic.costo_ingreso), 0) into v_bajas_inventario
    from item_producto ip
    join item_costo ic on ic.id_item = ip.id_item
    where ip.id_tenant = v_tenant_id
      and ip.estado_item = 'baja'
      and ip.motivo_baja is distinct from 'error_carga'
      and (ip.updated_at at time zone v_zona)::date >= p_desde
      and (ip.updated_at at time zone v_zona)::date <= p_hasta;
  end if;

  select
    coalesce(sum(gn.monto), 0) into v_gastos
  from gasto_negocio gn
  where gn.id_tenant = v_tenant_id
    and (gn.fecha at time zone v_zona)::date >= p_desde
    and (gn.fecha at time zone v_zona)::date <= p_hasta;

  select
    coalesce(sum(vl.comision), 0) into v_comision_liquidada
  from v_linea_venta vl
  where vl.id_tenant = v_tenant_id
    and vl.comision > 0
    and vl.fecha_liquidacion is not null
    and vl.fecha_liquidacion >= p_desde
    and vl.fecha_liquidacion <= p_hasta;

  select
    coalesce(sum(vl.comision_estimada), 0) into v_comision_pendiente_estimada
  from v_linea_venta vl
  where vl.id_tenant = v_tenant_id
    and (vl.fecha_venta at time zone v_zona)::date >= p_desde
    and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    v_comision_liquidada := 0;
    v_comision_pendiente_estimada := 0;
  end if;

  select count(*) into v_cantidad_ventas
  from venta v
  where v.id_tenant = v_tenant_id
    and v.estado_venta = 'registrada'
    and (v.fecha at time zone v_zona)::date >= p_desde
    and (v.fecha at time zone v_zona)::date <= p_hasta;

  return query select
    v_ventas_brutas,
    v_anulaciones,
    v_devoluciones,
    v_ventas_brutas - v_anulaciones - v_devoluciones as ventas_netas,
    case when v_ver_costos then v_costo_mercaderia else null::numeric end as costo_mercaderia,
    case when v_ver_costos then (v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia else null::numeric end as ganancia_sobre_ventas,
    v_costo_cobro,
    v_incobrables,
    case when v_ver_costos then v_bajas_inventario else null::numeric end as bajas_inventario,
    case when v_ver_costos then ((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario else null::numeric end as ganancia_despues_de_costos,
    v_gastos,
    v_comision_liquidada,
    v_comision_pendiente_estimada,
    case when v_ver_costos then (((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario) - v_gastos - v_comision_liquidada else null::numeric end as ganancia_final,
    v_cantidad_ventas,
    case when v_cantidad_ventas > 0 then (v_ventas_brutas - v_anulaciones - v_devoluciones) / v_cantidad_ventas else null::numeric end as ticket_promedio;
end;
$$;

-- 9. sp_confirmar_ingreso (REQ-PBAJA-08)
create or replace function sp_confirmar_ingreso(
  p_id_ingreso uuid,
  p_ip         inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_actor      uuid := auth.uid();
  v_confirmado boolean;
  v_tipo       tipo_ingreso;
  v_count      integer := 0;
  v_detalle    record;
  v_i          integer;
  v_qr         text;
  v_new_item   uuid;
  v_prod       record;
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  select confirmado, tipo_ingreso into v_confirmado, v_tipo
    from ingreso_mercaderia
   where id_ingreso = p_id_ingreso and id_tenant = v_tenant
   for update;

  if v_confirmado is null then
    raise exception 'ingreso-not-found' using errcode = '42704';
  end if;

  if v_confirmado then
    return 0;  -- idempotente
  end if;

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

  -- REQ-PBAJA-08: después de insertar las unidades, en sentencia aparte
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

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'ingreso_mercaderia', p_id_ingreso::text, 'confirmar',
          jsonb_build_object('items_generados', v_count, 'tipo_ingreso', v_tipo),
          p_ip);

  return v_count;
end;
$$;

-- 10. sp_crear_stock_directo (REQ-PBAJA-08)
create or replace function sp_crear_stock_directo(
  p_id_producto  uuid,
  p_costo        numeric default null,
  p_tipo_ingreso tipo_ingreso default 'compra',
  p_items        jsonb default '[]',
  p_ip           inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant   uuid := auth_tenant_id();
  v_actor    uuid := auth.uid();
  v_count    integer := 0;
  v_item     jsonb;
  v_talle    text;
  v_cant     integer;
  v_i        integer;
  v_qr       text;
  v_new_item uuid;
  v_ids_her  uuid[] := array[]::uuid[];
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_costo is not null and not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if not exists (
    select 1 from producto where id_producto = p_id_producto and id_tenant = v_tenant
  ) then
    raise exception 'producto-not-found' using errcode = '42704';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_talle := nullif(trim(v_item->>'talle'), '');
    v_cant := coalesce((v_item->>'cantidad')::integer, 0);
    if v_cant <= 0 then
      continue;
    end if;

    for v_i in 1 .. v_cant loop
      v_qr := encode(gen_random_bytes(12), 'hex');

      insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
                                qr_code, estado_item, tipo_ingreso, talle)
      values (v_tenant, p_id_producto, null, null,
              v_qr, 'disponible',
              coalesce(p_tipo_ingreso, 'compra'), v_talle)
      returning id_item into v_new_item;

      if p_costo is not null then
        insert into item_costo(id_item, id_tenant, costo_ingreso)
        values (v_new_item, v_tenant, p_costo);
      else
        v_ids_her := array_append(v_ids_her, v_new_item);
      end if;

      insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
                                  estado_desde, estado_hasta,
                                  referencia_tipo, referencia_id, id_usuario)
      values (v_tenant, v_new_item, 'alta', null, 'disponible',
              'alta-directa', p_id_producto, v_actor);

      v_count := v_count + 1;
    end loop;
  end loop;

  -- REQ-PBAJA-08: después de insertar las unidades, en sentencia aparte
  if exists (
    select 1
      from producto
     where id_producto = p_id_producto
       and id_tenant = v_tenant
       and activo = false
  ) then
    raise exception 'producto-dado-de-baja' using errcode = '22023';
  end if;

  if p_costo is null and coalesce(array_length(v_ids_her, 1), 0) > 0 then
    perform fn_sellar_costo_herencia_items(p_id_producto, v_ids_her);
  end if;

  if p_costo is not null and p_costo > 0 then
    perform sp_aplicar_ultimo_costo(
      p_id_producto,
      p_costo,
      'ARS',
      null,
      null,
      null,
      'alta directa stock',
      p_ip,
      coalesce(p_tipo_ingreso, 'compra') <> 'consignacion'
    );
  end if;

  if v_count > 0 then
    insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (v_tenant, v_actor, 'item_producto', p_id_producto::text, 'alta-directa',
            jsonb_build_object('items_generados', v_count, 'costo', p_costo), p_ip);
  end if;

  return v_count;
end;
$$;

-- DOWN:
-- drop function if exists sp_set_producto_activo(uuid, boolean, text, integer, inet);
-- drop function if exists interno.fn_refrescar_marca_precio(uuid, uuid[]);
-- alter table item_producto drop constraint if exists item_producto_motivo_baja_ck;
-- alter table item_producto drop column if exists motivo_baja;
--
-- create or replace function interno.fn_transicion_item_producto_nucleo(
--   p_tenant          uuid,
--   p_actor           uuid,
--   p_id_item         uuid,
--   p_estado_hasta    estado_item,
--   p_tipo_movimiento text,
--   p_referencia_id   uuid default null,
--   p_referencia_tipo text default null,
--   p_ip              inet default null
-- ) returns void
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_desde estado_item;
-- begin
--   select estado_item into v_desde
--     from item_producto
--    where id_item = p_id_item and id_tenant = p_tenant
--    for update;
--
--   if v_desde is null then
--     raise exception 'item-not-found' using errcode = '42704';
--   end if;
--
--   if not is_transicion_item_valida(v_desde, p_estado_hasta) then
--     raise exception 'invalid-transition: % -> %', v_desde, p_estado_hasta
--       using errcode = '22023';
--   end if;
--
--   update item_producto
--      set estado_item = p_estado_hasta,
--          fecha_venta = case when p_estado_hasta = 'vendido' then now() else fecha_venta end,
--          fecha_devolucion = case when p_estado_hasta in ('devuelto', 'devuelto_cliente')
--                                  then now() else fecha_devolucion end
--    where id_item = p_id_item;
--
--   insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
--                               estado_desde, estado_hasta,
--                               referencia_tipo, referencia_id, id_usuario)
--   values (p_tenant, p_id_item, p_tipo_movimiento,
--           v_desde, p_estado_hasta,
--           p_referencia_tipo, p_referencia_id, p_actor);
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (p_tenant, p_actor, 'item_producto', p_id_item::text, p_tipo_movimiento,
--           jsonb_build_object('desde', v_desde, 'hasta', p_estado_hasta,
--                              'referencia', jsonb_build_object('tipo', p_referencia_tipo,
--                                                               'id', p_referencia_id)),
--           p_ip);
-- end;
-- $$;
--
-- create or replace function sp_crear_reserva(
--   p_id_cliente        uuid,
--   p_items             uuid[],
--   p_fecha_vencimiento timestamptz,
--   p_observaciones     text default null,
--   p_ip                inet default null
-- ) returns uuid language plpgsql as $$
-- declare
--   v_tenant   uuid := auth_tenant_id();
--   v_actor    uuid := auth.uid();
--   v_id       uuid;
--   v_item_id  uuid;
--   v_estado   estado_item;
--   v_producto uuid;
--   v_precio   numeric;
--   v_ya_reservado boolean;
-- begin
--   if not (select auth_tiene_permiso('ventas', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   if p_items is null or array_length(p_items, 1) is null then
--     raise exception 'items-vacios' using errcode = '22023';
--   end if;
--   if p_fecha_vencimiento <= now() then
--     raise exception 'vencimiento-invalido' using errcode = '22023';
--   end if;
--
--   insert into reserva(id_tenant, id_cliente, id_usuario_alta,
--                       fecha_vencimiento, observaciones)
--   values (v_tenant, p_id_cliente, v_actor, p_fecha_vencimiento, p_observaciones)
--   returning id_reserva into v_id;
--
--   foreach v_item_id in array p_items loop
--     select ip.estado_item, ip.id_producto, pr.precio_venta
--       into v_estado, v_producto, v_precio
--       from item_producto ip
--       left join producto pr on pr.id_producto = ip.id_producto
--      where ip.id_item = v_item_id and ip.id_tenant = v_tenant
--      for update of ip;
--
--     if v_estado is null then
--       raise exception 'item-not-found: %', v_item_id using errcode = '42704';
--     end if;
--     if v_estado not in ('disponible') then
--       raise exception 'item-no-disponible-para-reserva: % (estado=%)',
--         v_item_id, v_estado using errcode = '22023';
--     end if;
--
--     select exists (
--       select 1 from detalle_reserva dr
--        where dr.id_item = v_item_id and dr.estado = 'activa'
--     ) into v_ya_reservado;
--     if v_ya_reservado then
--       raise exception 'item-ya-reservado: %', v_item_id using errcode = '23505';
--     end if;
--
--     insert into detalle_reserva(id_tenant, id_reserva, id_item, id_producto,
--                                 precio_snapshot, estado)
--     values (v_tenant, v_id, v_item_id, v_producto,
--             coalesce(v_precio, 0), 'activa');
--   end loop;
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'reserva', v_id::text, 'crear',
--           jsonb_build_object('id_cliente', p_id_cliente,
--                              'items', to_jsonb(p_items),
--                              'fecha_vencimiento', p_fecha_vencimiento),
--           p_ip);
--   return v_id;
-- end $$;
--
-- create or replace function sp_marcar_precio_desactualizado_by_regla(
--   p_id_regla uuid
-- ) returns integer language plpgsql as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_regla  regla_precio;
--   v_count  integer := 0;
-- begin
--   if not (
--     (select auth_tiene_permiso('precios', 'crear'))
--     or (select auth_tiene_permiso('precios', 'eliminar'))
--   ) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   select * into v_regla from regla_precio
--     where id_regla = p_id_regla and id_tenant = v_tenant;
--   if v_regla.id_regla is null then return 0; end if;
--
--   if v_regla.tipo_regla <> 'margen' then return 0; end if;
--
--   if v_regla.alcance = 'producto' then
--     update producto set precio_venta_desactualizado = true
--      where id_producto = v_regla.id_producto and id_tenant = v_tenant;
--     get diagnostics v_count = row_count;
--   elsif v_regla.alcance = 'categoria' then
--     update producto set precio_venta_desactualizado = true
--      where id_categoria = v_regla.id_categoria and id_tenant = v_tenant;
--     get diagnostics v_count = row_count;
--   else
--     update producto set precio_venta_desactualizado = true
--      where id_tenant = v_tenant;
--     get diagnostics v_count = row_count;
--   end if;
--
--   return v_count;
-- end $$;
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
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   v_cotizacion := sp_get_cotizacion_vigente();
--   v_valor := nullif(v_cotizacion->>'valor', '')::numeric;
--   v_fecha_valor := nullif(v_cotizacion->>'fecha_valor', '')::date;
--   v_desactualizada := coalesce((v_cotizacion->>'desactualizada')::boolean, true);
--
--   if v_valor is null or v_valor <= 0 or v_fecha_valor is null then
--     raise exception 'sin-cotizacion-dolar' using errcode = '22023';
--   end if;
--
--   if v_desactualizada then
--     raise exception 'cotizacion-desactualizada' using errcode = '22023';
--   end if;
--
--   select count(*)
--     into v_omitidos_sin_original
--     from costo_producto
--    where id_tenant = v_tenant
--      and vigente_hasta is null
--      and moneda = 'USD'
--      and costo_original_usd is null;
--
--   for r in
--     select id_costo, id_producto, costo, costo_original_usd, cotizacion_aplicada
--       from costo_producto
--      where id_tenant = v_tenant
--        and vigente_hasta is null
--        and moneda = 'USD'
--        and costo_original_usd is not null
--      for update
--   loop
--     if r.cotizacion_aplicada is not distinct from v_valor then
--       v_sin_cambios := v_sin_cambios + 1;
--       continue;
--     end if;
--
--     v_costo_nuevo := round(r.costo_original_usd * v_valor, 2);
--
--     perform sp_aplicar_ultimo_costo(
--       r.id_producto,
--       v_costo_nuevo,
--       'USD',
--       r.costo_original_usd,
--       v_valor,
--       v_fecha_valor,
--       'revaluacion masiva usd',
--       p_ip,
--       true
--     );
--
--     v_revaluados := v_revaluados + 1;
--   end loop;
--
--   return jsonb_build_object(
--     'revaluados', v_revaluados,
--     'omitidos_sin_original', v_omitidos_sin_original,
--     'sin_cambios', v_sin_cambios
--   );
-- end;
-- $$;
--
-- create or replace function rf_finanzas_resultados(p_desde date, p_hasta date)
-- returns table (
--   ventas_brutas numeric,
--   anulaciones numeric,
--   devoluciones numeric,
--   ventas_netas numeric,
--   costo_mercaderia numeric,
--   ganancia_sobre_ventas numeric,
--   costo_cobro numeric,
--   incobrables numeric,
--   bajas_inventario numeric,
--   ganancia_despues_de_costos numeric,
--   gastos numeric,
--   comision_liquidada numeric,
--   comision_pendiente_estimada numeric,
--   ganancia_final numeric,
--   cantidad_ventas bigint,
--   ticket_promedio numeric
-- )
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant_id uuid;
--   v_ver_costos boolean;
--   v_ventas_brutas numeric := 0;
--   v_anulaciones numeric := 0;
--   v_devoluciones numeric := 0;
--   v_costo_mercaderia numeric := 0;
--   v_costo_cobro numeric := 0;
--   v_incobrables numeric := 0;
--   v_bajas_inventario numeric := 0;
--   v_gastos numeric := 0;
--   v_comision_liquidada numeric := 0;
--   v_comision_pendiente_estimada numeric := 0;
--   v_cantidad_ventas bigint := 0;
--   v_zona text;
--   v_diferencias_cambio numeric := 0;
-- begin
--   if not (select auth_tiene_permiso('reportes', 'ver')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   v_ver_costos := (select auth_tiene_permiso('inventario', 'ver_costos'));
--   v_tenant_id := auth_tenant_id();
--   select zona_horaria into v_zona from tenant where id_tenant = v_tenant_id;
--
--   select
--     coalesce(sum(v.total), 0) into v_ventas_brutas
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and (v.fecha at time zone v_zona)::date >= p_desde
--     and (v.fecha at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(cv.diferencia), 0) into v_diferencias_cambio
--   from cambio_venta cv
--   where cv.id_tenant = v_tenant_id
--     and (cv.created_at at time zone v_zona)::date >= p_desde
--     and (cv.created_at at time zone v_zona)::date <= p_hasta;
--
--   v_ventas_brutas := v_ventas_brutas + v_diferencias_cambio;
--
--   select
--     coalesce(sum(v.total), 0)
--     + coalesce((
--       select sum(cv.diferencia)
--       from cambio_venta cv
--       join venta va on va.id_venta = cv.id_venta_original
--       where va.id_tenant = v_tenant_id
--         and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
--         and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
--     ), 0)
--     - coalesce((
--       select sum(dev.monto)
--       from devolucion_venta dev
--       join venta va on va.id_venta = dev.id_venta
--       where dev.id_tenant = v_tenant_id
--         and va.id_tenant = v_tenant_id
--         and (va.fecha_anulacion at time zone v_zona)::date >= p_desde
--         and (va.fecha_anulacion at time zone v_zona)::date <= p_hasta
--     ), 0) into v_anulaciones
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and (v.fecha_anulacion at time zone v_zona)::date >= p_desde
--     and (v.fecha_anulacion at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(dv.monto), 0) into v_devoluciones
--   from devolucion_venta dv
--   where dv.id_tenant = v_tenant_id
--     and (dv.fecha at time zone v_zona)::date >= p_desde
--     and (dv.fecha at time zone v_zona)::date <= p_hasta;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(vl.costo), 0) into v_costo_mercaderia
--     from v_linea_venta vl
--     where vl.id_tenant = v_tenant_id
--       and (vl.fecha_venta at time zone v_zona)::date >= p_desde
--       and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;
--
--     declare
--       v_costo_anuladas numeric := 0;
--       v_costo_devueltas numeric := 0;
--     begin
--       select coalesce(sum(vl.costo), 0) into v_costo_anuladas
--       from v_linea_venta vl
--       where vl.id_tenant = v_tenant_id
--         and vl.devuelta = false
--         and (vl.fecha_anulacion at time zone v_zona)::date >= p_desde
--         and (vl.fecha_anulacion at time zone v_zona)::date <= p_hasta;
--
--       select coalesce(sum(vl.costo_recuperado), 0) into v_costo_devueltas
--       from v_linea_venta vl
--       where vl.id_tenant = v_tenant_id
--         and (vl.fecha_devolucion at time zone v_zona)::date >= p_desde
--         and (vl.fecha_devolucion at time zone v_zona)::date <= p_hasta;
--
--       v_costo_mercaderia := v_costo_mercaderia - v_costo_anuladas - v_costo_devueltas;
--     end;
--   end if;
--
--   select
--     coalesce(sum(pv.costo_cobro), 0) into v_costo_cobro
--   from pago_venta pv
--   where pv.id_tenant = v_tenant_id 
--     and pv.medio <> 'cuenta_revendedora'
--     and (pv.created_at at time zone v_zona)::date >= p_desde
--     and (pv.created_at at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(cf.monto - cf.monto_pagado), 0) into v_incobrables
--   from cuota_financiada cf
--   where cf.id_tenant = v_tenant_id
--     and cf.estado = 'incobrable'
--     and (cf.fecha_incobrable at time zone v_zona)::date >= p_desde
--     and (cf.fecha_incobrable at time zone v_zona)::date <= p_hasta;
--
--   if v_ver_costos then
--     select
--       coalesce(sum(ic.costo_ingreso), 0) into v_bajas_inventario
--     from item_producto ip
--     join item_costo ic on ic.id_item = ip.id_item
--     where ip.id_tenant = v_tenant_id
--       and ip.estado_item = 'baja'
--       and (ip.updated_at at time zone v_zona)::date >= p_desde
--       and (ip.updated_at at time zone v_zona)::date <= p_hasta;
--   end if;
--
--   select
--     coalesce(sum(gn.monto), 0) into v_gastos
--   from gasto_negocio gn
--   where gn.id_tenant = v_tenant_id
--     and (gn.fecha at time zone v_zona)::date >= p_desde
--     and (gn.fecha at time zone v_zona)::date <= p_hasta;
--
--   select
--     coalesce(sum(vl.comision), 0) into v_comision_liquidada
--   from v_linea_venta vl
--   where vl.id_tenant = v_tenant_id
--     and vl.comision > 0
--     and vl.fecha_liquidacion is not null
--     and vl.fecha_liquidacion >= p_desde
--     and vl.fecha_liquidacion <= p_hasta;
--
--   select
--     coalesce(sum(vl.comision_estimada), 0) into v_comision_pendiente_estimada
--   from v_linea_venta vl
--   where vl.id_tenant = v_tenant_id
--     and (vl.fecha_venta at time zone v_zona)::date >= p_desde
--     and (vl.fecha_venta at time zone v_zona)::date <= p_hasta;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant_id and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     v_comision_liquidada := 0;
--     v_comision_pendiente_estimada := 0;
--   end if;
--
--   select count(*) into v_cantidad_ventas
--   from venta v
--   where v.id_tenant = v_tenant_id
--     and v.estado_venta = 'registrada'
--     and (v.fecha at time zone v_zona)::date >= p_desde
--     and (v.fecha at time zone v_zona)::date <= p_hasta;
--
--   return query select
--     v_ventas_brutas,
--     v_anulaciones,
--     v_devoluciones,
--     v_ventas_brutas - v_anulaciones - v_devoluciones as ventas_netas,
--     case when v_ver_costos then v_costo_mercaderia else null::numeric end as costo_mercaderia,
--     case when v_ver_costos then (v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia else null::numeric end as ganancia_sobre_ventas,
--     v_costo_cobro,
--     v_incobrables,
--     case when v_ver_costos then v_bajas_inventario else null::numeric end as bajas_inventario,
--     case when v_ver_costos then ((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario else null::numeric end as ganancia_despues_de_costos,
--     v_gastos,
--     v_comision_liquidada,
--     v_comision_pendiente_estimada,
--     case when v_ver_costos then (((v_ventas_brutas - v_anulaciones - v_devoluciones) - v_costo_mercaderia) - v_costo_cobro - v_incobrables - v_bajas_inventario) - v_gastos - v_comision_liquidada else null::numeric end as ganancia_final,
--     v_cantidad_ventas,
--     case when v_cantidad_ventas > 0 then (v_ventas_brutas - v_anulaciones - v_devoluciones) / v_cantidad_ventas else null::numeric end as ticket_promedio;
-- end;
-- $$;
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
--     return 0;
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
-- create or replace function sp_crear_stock_directo(
--   p_id_producto  uuid,
--   p_costo        numeric default null,
--   p_tipo_ingreso tipo_ingreso default 'compra',
--   p_items        jsonb default '[]',
--   p_ip           inet default null
-- ) returns integer
-- language plpgsql
-- security invoker
-- set search_path = public, extensions, pg_temp
-- as $$
-- declare
--   v_tenant   uuid := auth_tenant_id();
--   v_actor    uuid := auth.uid();
--   v_count    integer := 0;
--   v_item     jsonb;
--   v_talle    text;
--   v_cant     integer;
--   v_i        integer;
--   v_qr       text;
--   v_new_item uuid;
--   v_ids_her  uuid[] := array[]::uuid[];
-- begin
--   if not (select auth_tiene_permiso('inventario', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if p_costo is not null and not (select auth_tiene_permiso('inventario', 'cargar_costos')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from producto where id_producto = p_id_producto and id_tenant = v_tenant
--   ) then
--     raise exception 'producto-not-found' using errcode = '42704';
--   end if;
--
--   for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
--   loop
--     v_talle := nullif(trim(v_item->>'talle'), '');
--     v_cant := coalesce((v_item->>'cantidad')::integer, 0);
--     if v_cant <= 0 then
--       continue;
--     end if;
--
--     for v_i in 1 .. v_cant loop
--       v_qr := encode(gen_random_bytes(12), 'hex');
--
--       insert into item_producto(id_tenant, id_producto, id_ingreso, id_ingreso_detalle,
--                                 qr_code, estado_item, tipo_ingreso, talle)
--       values (v_tenant, p_id_producto, null, null,
--               v_qr, 'disponible',
--               coalesce(p_tipo_ingreso, 'compra'), v_talle)
--       returning id_item into v_new_item;
--
--       if p_costo is not null then
--         insert into item_costo(id_item, id_tenant, costo_ingreso)
--         values (v_new_item, v_tenant, p_costo);
--       else
--         v_ids_her := array_append(v_ids_her, v_new_item);
--       end if;
--
--       insert into movimiento_item(id_tenant, id_item, tipo_movimiento,
--                                   estado_desde, estado_hasta,
--                                   referencia_tipo, referencia_id, id_usuario)
--       values (v_tenant, v_new_item, 'alta', null, 'disponible',
--               'alta-directa', p_id_producto, v_actor);
--
--       v_count := v_count + 1;
--     end loop;
--   end loop;
--
--   if p_costo is null and coalesce(array_length(v_ids_her, 1), 0) > 0 then
--     perform fn_sellar_costo_herencia_items(p_id_producto, v_ids_her);
--   end if;
--
--   if p_costo is not null and p_costo > 0 then
--     perform sp_aplicar_ultimo_costo(
--       p_id_producto,
--       p_costo,
--       'ARS',
--       null,
--       null,
--       null,
--       'alta directa stock',
--       p_ip,
--       coalesce(p_tipo_ingreso, 'compra') <> 'consignacion'
--     );
--   end if;
--
--   if v_count > 0 then
--     insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--     values (v_tenant, v_actor, 'item_producto', p_id_producto::text, 'alta-directa',
--             jsonb_build_object('items_generados', v_count, 'costo', p_costo), p_ip);
--   end if;
--
--   return v_count;
-- end;
-- $$;
