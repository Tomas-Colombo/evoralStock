-- 00183_devoluciones_y_anulaciones.sql
-- Slice 1 (devoluciones-y-anulaciones):
--   REQ-DEV-01: fn_anular_venta_nucleo libera solo líneas vivas (sin devolución ni cambio previos).
--   REQ-DEV-02: sp_registrar_devolucion_cliente repone a 'disponible' por defecto (opcional 'devuelto_cliente').
--   REQ-DEV-03: sp_registrar_cambio acepta p_estado_original ('disponible' por defecto, o 'devuelto_cliente' en local).
--   REQ-DEV-04: núcleo interno INVOKER para devolver prenda a revendedora y reabrir consignación cerrada.

-- 1. Núcleo interno INVOKER para devolver ítem a revendedora y reabrir consignación si estaba cerrada
create or replace function interno.fn_devolver_item_consignacion_nucleo(
  p_tenant   uuid,
  p_actor    uuid,
  p_id_item  uuid,
  p_id_venta uuid,
  p_ip       inet default null
) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id_consignacion uuid;
  v_estado_consig   estado_consignacion_revendedora;
  v_updated_id      uuid;
begin
  update consignacion_revendedora_detalle
     set estado_detalle = 'en_poder'
   where id_item = p_id_item
     and estado_detalle = 'vendido'
     and id_tenant = p_tenant
  returning id_consignacion_revendedora into v_id_consignacion;

  if v_id_consignacion is null then
    raise exception 'consignacion-not-found' using errcode = '42704';
  end if;

  select estado
    into v_estado_consig
    from consignacion_revendedora
   where id_consignacion_revendedora = v_id_consignacion
     and id_tenant = p_tenant
   for update;

  if v_estado_consig is null then
    raise exception 'consignacion-not-found' using errcode = '42704';
  end if;

  if v_estado_consig = 'cerrada' then
    update consignacion_revendedora
       set estado = 'abierta',
           fecha_cierre = null
     where id_consignacion_revendedora = v_id_consignacion
       and id_tenant = p_tenant
    returning id_consignacion_revendedora into v_updated_id;

    if v_updated_id is null then
      raise exception 'consignacion-not-found' using errcode = '42704';
    end if;

    insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
    values (
      p_tenant, p_actor, 'consignacion_revendedora', v_id_consignacion::text, 'reabrir',
      jsonb_build_object('id_venta', p_id_venta, 'id_item', p_id_item),
      p_ip
    );

    return 1;
  end if;

  return 0;
end;
$$;

revoke all on function interno.fn_devolver_item_consignacion_nucleo(uuid, uuid, uuid, uuid, inet) from public, anon;
grant execute on function interno.fn_devolver_item_consignacion_nucleo(uuid, uuid, uuid, uuid, inet) to authenticated;

-- 2. Núcleo de anulación de venta: solo líneas vivas, filtro por p_tenant, reapertura de consignación
create or replace function interno.fn_anular_venta_nucleo(
  p_tenant   uuid,
  p_actor    uuid,
  p_id_venta uuid,
  p_motivo   text default null,
  p_ip       inet default null
) returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_estado                    estado_venta;
  v_canal                     canal_venta;
  v_rendida                   boolean;
  v_liquidada                 boolean;
  v_anuladas                  integer := 0;
  v_consignaciones_reabiertas integer := 0;
  r_det                       record;
  r_pago                      record;
  v_total_reintegrado         numeric(14,2) := 0;
  v_reintegro_pago            numeric(14,2);
  v_restante                  numeric(14,2);
  v_tiene_incobrables         boolean;
begin
  select estado_venta, canal into v_estado, v_canal from venta
    where id_venta = p_id_venta and id_tenant = p_tenant for update;

  if v_estado is null then
    raise exception 'venta-not-found' using errcode = '42704';
  end if;

  if v_estado = 'anulada' then
    return jsonb_build_object('total_reintegrado', 0, 'consignaciones_reabiertas', 0); -- idempotente
  end if;

  select exists(
    select 1 from cuota_financiada
     where id_venta = p_id_venta and id_tenant = p_tenant and estado = 'incobrable'
  ) into v_tiene_incobrables;

  if v_tiene_incobrables then
    raise exception 'venta-con-incobrables' using errcode = '22023';
  end if;

  select exists(
    select 1 from detalle_venta
     where id_venta = p_id_venta and id_tenant = p_tenant and id_rendicion is not null
  ) into v_rendida;

  if v_rendida then
    raise exception 'venta-ya-rendida' using errcode = '22023';
  end if;

  select exists(
    select 1 from detalle_venta
     where id_venta = p_id_venta and id_tenant = p_tenant and id_liquidacion is not null
  ) into v_liquidada;

  if v_liquidada then
    raise exception 'venta-liquidada' using errcode = '22023';
  end if;

  -- Comprobar líneas vivas DESPUÉS del lock de la venta, filtrando por p_tenant (portal entra como DEFINER).
  for r_det in
    select dv.id_item, ip.estado_item
      from detalle_venta dv
      join item_producto ip on ip.id_item = dv.id_item and ip.id_tenant = p_tenant
     where dv.id_venta = p_id_venta
       and dv.id_tenant = p_tenant
       and not exists (
         select 1 from devolucion_venta dev
          where dev.id_detalle_venta = dv.id_detalle_venta
            and dev.id_tenant = p_tenant
       )
       and not exists (
         select 1 from cambio_venta cv
          where cv.id_detalle_original = dv.id_detalle_venta
            and cv.id_tenant = p_tenant
       )
     for update of ip
  loop
    if r_det.estado_item = 'vendido' then
      if v_canal = 'revendedora' then
        perform interno.fn_transicion_item_producto_nucleo(
          p_tenant, p_actor, r_det.id_item, 'en_revendedora', 'ajuste', p_id_venta, 'anulacion_venta', p_ip
        );
        v_consignaciones_reabiertas := v_consignaciones_reabiertas
          + interno.fn_devolver_item_consignacion_nucleo(
              p_tenant, p_actor, r_det.id_item, p_id_venta, p_ip
            );
      else
        perform interno.fn_transicion_item_producto_nucleo(
          p_tenant, p_actor, r_det.id_item, 'disponible', 'ajuste', p_id_venta, 'anulacion_venta', p_ip
        );
      end if;
    end if;
  end loop;

  with anuladas as (
    update cuota_financiada
       set estado = 'anulada'
     where id_venta = p_id_venta
       and id_tenant = p_tenant
       and estado in ('pendiente', 'parcial')
    returning 1
  )
  select count(*) into v_anuladas from anuladas;

  v_restante := greatest(0::numeric,
    (select coalesce(sum(monto), 0) from pago_venta where id_venta = p_id_venta and id_tenant = p_tenant and medio <> 'cuenta_revendedora')
    - (select coalesce(sum(monto), 0) from reintegro_cliente where id_venta = p_id_venta and id_tenant = p_tenant)
  );

  for r_pago in
    select id_pago_venta, id_cuenta_destino, medio, monto
      from pago_venta
     where id_venta = p_id_venta
       and id_tenant = p_tenant
       and medio <> 'cuenta_revendedora'
     order by created_at, id_pago_venta
  loop
    v_reintegro_pago := least(v_restante, r_pago.monto - coalesce((
      select sum(monto) from reintegro_cliente
       where id_pago_venta = r_pago.id_pago_venta
         and id_tenant = p_tenant
    ), 0));

    if v_reintegro_pago > 0 then
      insert into reintegro_cliente (
        id_tenant, id_venta, id_pago_venta, id_cuenta_destino,
        medio, monto, origen, motivo, id_usuario
      ) values (
        p_tenant, p_id_venta, r_pago.id_pago_venta, r_pago.id_cuenta_destino,
        r_pago.medio, v_reintegro_pago, 'anulacion', p_motivo, p_actor
      );
      v_total_reintegrado := v_total_reintegrado + v_reintegro_pago;
      v_restante := v_restante - v_reintegro_pago;
    end if;
  end loop;

  update venta
     set estado_venta     = 'anulada',
         fecha_anulacion  = now(),
         motivo_anulacion = p_motivo
   where id_venta = p_id_venta
     and id_tenant = p_tenant;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (p_tenant, p_actor, 'venta', p_id_venta::text, 'anular',
          jsonb_build_object(
            'motivo', p_motivo,
            'cuotas_anuladas', v_anuladas,
            'total_reintegrado', v_total_reintegrado,
            'consignaciones_reabiertas', v_consignaciones_reabiertas
          ),
          p_ip);

  return jsonb_build_object(
    'total_reintegrado', v_total_reintegrado,
    'consignaciones_reabiertas', v_consignaciones_reabiertas
  );
end;
$$;

-- 3. sp_registrar_devolucion_cliente: p_estado_destino al final (default 'disponible'), drop firma vieja
drop function if exists sp_registrar_devolucion_cliente(uuid, text, uuid, medio_pago, inet);

create or replace function sp_registrar_devolucion_cliente(
  p_id_detalle_venta    uuid,
  p_motivo              text default null,
  p_id_cuenta_reintegro uuid default null,
  p_medio_reintegro     medio_pago default null,
  p_ip                  inet default null,
  p_estado_destino      estado_item default 'disponible'
) returns jsonb language plpgsql as $$
declare
  v_tenant            uuid := auth_tenant_id();
  v_actor             uuid := auth.uid();
  v_id_item           uuid;
  v_id_venta          uuid;
  v_id_devolucion     uuid;
  v_canal             canal_venta;
  v_estado_item       estado_item;
  v_estado_venta      estado_venta;
  v_total_venta       numeric(14,2);
  v_precio_venta      numeric(14,2);
  v_sum_pagos         numeric(14,2);
  v_sum_dev_previas   numeric(14,2);
  v_sum_reint_previos numeric(14,2);
  v_reintegro         numeric(14,2) := 0;
  v_cuotas_abiertas   boolean;
  v_ya_devuelta       boolean;
  v_ya_rendida        boolean;
  v_id_liquidacion    uuid;
begin
  if not (select auth_tiene_permiso('ventas', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_estado_destino is null or p_estado_destino not in ('disponible', 'devuelto_cliente') then
    raise exception 'invalid-transition' using errcode = '22023';
  end if;

  -- Lock del item_producto y lectura de detalle_venta
  select dv.id_item, ip.estado_item, dv.id_venta, dv.precio_venta,
         dv.id_rendicion is not null, dv.id_liquidacion
    into v_id_item, v_estado_item, v_id_venta, v_precio_venta,
         v_ya_rendida, v_id_liquidacion
    from detalle_venta dv
    join item_producto ip on ip.id_item = dv.id_item
   where dv.id_detalle_venta = p_id_detalle_venta
     and dv.id_tenant = v_tenant
   for update of ip;

  if v_id_item is null then
    raise exception 'detalle-venta-not-found' using errcode = '42704';
  end if;

  if v_id_liquidacion is not null then
    raise exception 'venta-liquidada' using errcode = '22023';
  end if;

  if exists (
    select 1 from cambio_venta
    where id_detalle_original = p_id_detalle_venta
      and id_tenant = v_tenant
  ) then
    raise exception 'detalle-ya-cambiado' using errcode = '22023';
  end if;

  -- Comprobar devolución previa ANTES que el estado del ítem (REQ-DEV-02 N2)
  select exists(
    select 1 from devolucion_venta
     where id_detalle_venta = p_id_detalle_venta
       and id_tenant = v_tenant
  ) into v_ya_devuelta;

  if v_ya_devuelta then
    raise exception 'detalle-ya-devuelto' using errcode = '22023';
  end if;

  if v_estado_item <> 'vendido' then
    raise exception 'item-no-esta-vendido: estado=%', v_estado_item using errcode = '22023';
  end if;

  if v_ya_rendida then
    raise exception 'detalle-ya-rendido' using errcode = '22023';
  end if;

  select estado_venta, total, canal into v_estado_venta, v_total_venta, v_canal
    from venta
   where id_venta = v_id_venta for update;

  if v_canal = 'revendedora' then
    raise exception 'devolucion-venta-revendedora' using errcode = '22023';
  end if;

  if v_estado_venta = 'anulada' then
    raise exception 'venta-anulada' using errcode = '22023';
  end if;

  select exists(
    select 1 from cuota_financiada
     where id_venta = v_id_venta and estado in ('pendiente', 'parcial')
  ) into v_cuotas_abiertas;

  if v_cuotas_abiertas then
    raise exception 'devolucion-venta-con-cuotas-abiertas' using errcode = '22023';
  end if;

  -- Calcular reintegro (excluye pagos cuenta_revendedora)
  select coalesce(sum(monto), 0) into v_sum_pagos
    from pago_venta
   where id_venta = v_id_venta
     and medio <> 'cuenta_revendedora';

  select coalesce(sum(dv.precio_venta), 0) into v_sum_dev_previas
    from devolucion_venta dev
    join detalle_venta dv on dv.id_detalle_venta = dev.id_detalle_venta
   where dev.id_venta = v_id_venta;

  select coalesce(sum(monto), 0) into v_sum_reint_previos
    from reintegro_cliente
   where id_venta = v_id_venta;

  v_reintegro := greatest(0::numeric, v_sum_pagos - (v_total_venta - v_sum_dev_previas - v_precio_venta) - v_sum_reint_previos);

  if v_reintegro > 0 and (p_id_cuenta_reintegro is null or p_medio_reintegro is null) then
    raise exception 'reintegro-requiere-cuenta-y-medio' using errcode = '22023';
  end if;

  -- Insertar devolucion_venta
  insert into devolucion_venta (
    id_tenant, id_venta, id_detalle_venta, id_item,
    monto, motivo, id_usuario
  ) values (
    v_tenant, v_id_venta, p_id_detalle_venta, v_id_item,
    v_precio_venta, p_motivo, v_actor
  ) returning id_devolucion into v_id_devolucion;

  -- Sellador DEFINER: copia costo_snapshot de detalle_venta_costo a devolucion_venta_costo
  perform fn_sellar_costo_devolucion(v_id_devolucion);

  -- Insertar reintegro_cliente si corresponde
  if v_reintegro > 0 then
    insert into reintegro_cliente (
      id_tenant, id_venta, id_devolucion, id_cuenta_destino,
      medio, monto, origen, motivo, id_usuario
    ) values (
      v_tenant, v_id_venta, v_id_devolucion, p_id_cuenta_reintegro,
      p_medio_reintegro, v_reintegro, 'devolucion', p_motivo, v_actor
    );
  end if;

  -- Transicionar item
  perform sp_transicion_item_producto(
    v_id_item, p_estado_destino, 'ajuste',
    p_id_detalle_venta, 'devolucion_cliente', p_ip
  );

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'detalle_venta', p_id_detalle_venta::text, 'devolucion_cliente',
          jsonb_build_object('motivo', p_motivo, 'reintegro', v_reintegro, 'estado_destino', p_estado_destino), p_ip);

  return jsonb_build_object('reintegro', v_reintegro, 'estado_item', p_estado_destino);
end;
$$;

grant execute on function sp_registrar_devolucion_cliente(uuid, text, uuid, medio_pago, inet, estado_item) to authenticated;

-- 4. sp_registrar_cambio: p_estado_original al final (default 'disponible'), reapertura de consignación, drop firma vieja
drop function if exists sp_registrar_cambio(uuid, uuid, text, medio_pago, uuid, inet);

create or replace function sp_registrar_cambio(
  p_id_detalle_original   uuid,
  p_id_item_entregado     uuid,
  p_motivo                text default null,
  p_medio_cobro           medio_pago default null,
  p_id_cuenta_destino     uuid default null,
  p_ip                    inet default null,
  p_estado_original       estado_item default 'disponible'
) returns jsonb
language plpgsql
security invoker
as $$
declare
  v_tenant                    uuid := auth_tenant_id();
  v_actor                     uuid := auth.uid();
  v_id_venta                  uuid;
  v_id_item_original          uuid;
  v_id_prod_original          uuid;
  v_precio_original           numeric(14,2);
  v_porcentaje_preview_orig   numeric(5,2);
  v_id_rendicion              uuid;
  v_id_liquidacion            uuid;
  v_canal                     canal_venta;
  v_id_revendedora            uuid;
  v_estado_venta              estado_venta;
  v_estado_item_orig          estado_item;
  v_estado_item_nuevo         estado_item;
  v_id_prod_nuevo             uuid;
  v_tipo_ingreso_nuevo        tipo_ingreso;
  v_precio_nuevo              numeric(14,2);
  v_diferencia                numeric(14,2);
  v_id_det_nuevo              uuid;
  v_id_cambio                 uuid;
  v_consignaciones_reabiertas integer := 0;
begin
  if not (select auth_tiene_permiso('ventas', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_estado_original is null or p_estado_original not in ('disponible', 'devuelto_cliente') then
    raise exception 'invalid-transition' using errcode = '22023';
  end if;

  -- 1. Leer y bloquear detalle_venta y venta originales
  select
    dv.id_venta,
    dv.id_item,
    dv.id_producto,
    dv.precio_venta,
    dv.porcentaje_comision_preview,
    dv.id_rendicion,
    dv.id_liquidacion,
    v.canal,
    v.id_revendedora,
    v.estado_venta
  into
    v_id_venta,
    v_id_item_original,
    v_id_prod_original,
    v_precio_original,
    v_porcentaje_preview_orig,
    v_id_rendicion,
    v_id_liquidacion,
    v_canal,
    v_id_revendedora,
    v_estado_venta
  from detalle_venta dv
  join venta v on v.id_venta = dv.id_venta
  where dv.id_detalle_venta = p_id_detalle_original
    and dv.id_tenant = v_tenant
    and v.id_tenant = v_tenant
  for update of dv, v;

  if v_id_venta is null then
    raise exception 'detalle-venta-not-found' using errcode = '42704';
  end if;

  if v_canal = 'revendedora' and p_estado_original = 'devuelto_cliente' then
    raise exception 'invalid-transition' using errcode = '22023';
  end if;

  -- 2. Guardas de estado de venta y liquidación
  if v_estado_venta = 'anulada' then
    raise exception 'venta-anulada' using errcode = '22023';
  end if;

  if v_id_liquidacion is not null then
    raise exception 'venta-liquidada' using errcode = '22023';
  end if;

  if v_id_rendicion is not null then
    raise exception 'detalle-ya-rendido' using errcode = '22023';
  end if;

  if exists (select 1 from devolucion_venta where id_detalle_venta = p_id_detalle_original) then
    raise exception 'detalle-ya-devuelto' using errcode = '22023';
  end if;

  if exists (select 1 from cambio_venta where id_detalle_original = p_id_detalle_original) then
    raise exception 'detalle-ya-cambiado' using errcode = '22023';
  end if;

  if exists (
    select 1 from cuota_financiada
     where id_venta = v_id_venta and estado in ('pendiente', 'parcial')
  ) then
    raise exception 'cambio-venta-con-cuotas-abiertas' using errcode = '22023';
  end if;

  -- 3. Guardas de módulo si canal revendedora
  if v_canal = 'revendedora' then
    if not exists (
      select 1 from tenant_modulo tm
      join modulo m on m.id_modulo = tm.id_modulo
      where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
    ) then
      raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
    end if;
  end if;

  -- 4. Bloquear y verificar estado del ítem original
  select estado_item into v_estado_item_orig
  from item_producto
  where id_item = v_id_item_original and id_tenant = v_tenant
  for update;

  if v_estado_item_orig <> 'vendido' then
    raise exception 'item-no-esta-vendido: estado=%', v_estado_item_orig using errcode = '22023';
  end if;

  -- 5. Bloquear y verificar ítem entregado
  select
    ip.estado_item,
    ip.id_producto,
    ip.tipo_ingreso,
    p.precio_venta
  into
    v_estado_item_nuevo,
    v_id_prod_nuevo,
    v_tipo_ingreso_nuevo,
    v_precio_nuevo
  from item_producto ip
  join producto p on p.id_producto = ip.id_producto
  where ip.id_item = p_id_item_entregado
    and ip.id_tenant = v_tenant
    and p.id_tenant = v_tenant
  for update of ip;

  if v_estado_item_nuevo is null then
    raise exception 'item-not-found' using errcode = '42704';
  end if;

  if v_canal = 'local' then
    if v_estado_item_nuevo <> 'disponible' then
      raise exception 'item-no-disponible: estado=%', v_estado_item_nuevo using errcode = '22023';
    end if;
  elsif v_canal = 'revendedora' then
    if v_estado_item_nuevo <> 'en_revendedora' then
      raise exception 'item-no-disponible: estado=%', v_estado_item_nuevo using errcode = '22023';
    end if;

    if not exists (
      select 1
      from consignacion_revendedora_detalle crd
      join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
      where cr.id_tenant = v_tenant
        and cr.id_revendedora = v_id_revendedora
        and cr.confirmada = true
        and cr.estado = 'abierta'
        and crd.id_item = p_id_item_entregado
        and crd.estado_detalle = 'en_poder'
    ) then
      raise exception 'item-no-en-poder-revendedora' using errcode = '22023';
    end if;
  end if;

  -- 6. Calcular diferencia
  v_diferencia := v_precio_nuevo - v_precio_original;

  if v_diferencia < 0 then
    raise exception 'diferencia-negativa-no-permitida' using errcode = '22023';
  end if;

  -- 7. Registrar cobro de diferencia si corresponde
  if v_diferencia > 0 then
    if v_canal = 'local' then
      if p_medio_cobro is null or p_id_cuenta_destino is null then
        raise exception 'diferencia-requiere-medio-y-cuenta' using errcode = '22023';
      end if;

      if not exists (
        select 1 from cuenta_destino
        where id_tenant = v_tenant and id_cuenta_destino = p_id_cuenta_destino
      ) then
        raise exception 'cuenta-destino-invalida' using errcode = '22023';
      end if;

      insert into pago_venta (
        id_tenant, id_venta, id_cuenta_destino, medio, monto, created_at
      ) values (
        v_tenant, v_id_venta, p_id_cuenta_destino, p_medio_cobro, v_diferencia, now()
      );
    elsif v_canal = 'revendedora' then
      insert into pago_venta (
        id_tenant, id_venta, id_cuenta_destino, medio, monto, created_at
      ) values (
        v_tenant, v_id_venta, null, 'cuenta_revendedora', v_diferencia, now()
      );
    end if;
  end if;

  -- 8. Transicionar ítems usando is_transicion_item_valida
  if v_canal = 'revendedora' then
    if not is_transicion_item_valida('vendido', 'en_revendedora') then
      raise exception 'invalid-transition' using errcode = '22023';
    end if;
    perform sp_transicion_item_producto(
      v_id_item_original, 'en_revendedora', 'ajuste', v_id_venta, 'cambio_producto', p_ip
    );
    v_consignaciones_reabiertas := interno.fn_devolver_item_consignacion_nucleo(
      v_tenant, v_actor, v_id_item_original, v_id_venta, p_ip
    );

    if not is_transicion_item_valida('en_revendedora', 'vendido') then
      raise exception 'invalid-transition' using errcode = '22023';
    end if;
    perform sp_transicion_item_producto(
      p_id_item_entregado, 'vendido', 'venta', v_id_venta, 'cambio_producto', p_ip
    );
    update consignacion_revendedora_detalle
       set estado_detalle = 'vendido'
     where id_item = p_id_item_entregado
       and estado_detalle = 'en_poder'
       and id_tenant = v_tenant;
  else
    if not is_transicion_item_valida('vendido', p_estado_original) then
      raise exception 'invalid-transition' using errcode = '22023';
    end if;
    perform sp_transicion_item_producto(
      v_id_item_original, p_estado_original, 'ajuste', v_id_venta, 'cambio_producto', p_ip
    );

    if not is_transicion_item_valida('disponible', 'vendido') then
      raise exception 'invalid-transition' using errcode = '22023';
    end if;
    perform sp_transicion_item_producto(
      p_id_item_entregado, 'vendido', 'venta', v_id_venta, 'cambio_producto', p_ip
    );
  end if;

  -- 9. Marcar línea original excluida de liquidación
  update detalle_venta
     set excluida_liquidacion = true
   where id_detalle_venta = p_id_detalle_original;

  -- 10. Crear nueva línea en detalle_venta para el ítem entregado
  -- precio_venta se congela en v_precio_original (base de liquidación original, DR-5)
  insert into detalle_venta (
    id_tenant, id_venta, id_item, id_producto,
    precio_venta, monto_gasto,
    tipo_ingreso_snapshot, desglose_reglas,
    id_rendicion, excluida_rendicion, porcentaje_comision_preview,
    monto_comision, id_liquidacion, excluida_liquidacion
  ) values (
    v_tenant, v_id_venta, p_id_item_entregado, v_id_prod_nuevo,
    v_precio_original, 0,
    v_tipo_ingreso_nuevo, '{}'::jsonb,
    null, false, v_porcentaje_preview_orig,
    0, null, false
  ) returning id_detalle_venta into v_id_det_nuevo;

  -- Sellador DEFINER: lee item_costo (guarda item-costo-pendiente) y sella satélites
  perform fn_sellar_costo_cambio(v_id_det_nuevo);

  -- 11. Registrar en cambio_venta
  insert into cambio_venta (
    id_tenant, id_venta_original, id_detalle_original, id_item_entregado,
    diferencia, motivo, origen, id_usuario_alta
  ) values (
    v_tenant, v_id_venta, p_id_detalle_original, p_id_item_entregado,
    v_diferencia, p_motivo, v_canal, v_actor
  ) returning id_cambio into v_id_cambio;

  -- 12. Auditoría
  insert into auditoria (
    id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip
  ) values (
    v_tenant, v_actor, 'cambio_venta', v_id_cambio::text, 'registrar_cambio',
    jsonb_build_object(
      'id_venta', v_id_venta,
      'id_detalle_original', p_id_detalle_original,
      'id_item_entregado', p_id_item_entregado,
      'id_detalle_nuevo', v_id_det_nuevo,
      'diferencia', v_diferencia,
      'motivo', p_motivo,
      'estado_original', p_estado_original,
      'consignaciones_reabiertas', v_consignaciones_reabiertas
    ),
    p_ip
  );

  return jsonb_build_object(
    'id_cambio', v_id_cambio,
    'id_detalle_nuevo', v_id_det_nuevo,
    'diferencia', v_diferencia,
    'consignaciones_reabiertas', v_consignaciones_reabiertas
  );
end;
$$;

grant execute on function sp_registrar_cambio(uuid, uuid, text, medio_pago, uuid, inet, estado_item) to authenticated;

-- DOWN:
-- drop function if exists sp_registrar_cambio(uuid, uuid, text, medio_pago, uuid, inet, estado_item);
-- drop function if exists sp_registrar_devolucion_cliente(uuid, text, uuid, medio_pago, inet, estado_item);
-- drop function if exists interno.fn_devolver_item_consignacion_nucleo(uuid, uuid, uuid, uuid, inet);
--
-- create or replace function interno.fn_anular_venta_nucleo(
--   p_tenant   uuid,
--   p_actor    uuid,
--   p_id_venta uuid,
--   p_motivo   text default null,
--   p_ip       inet default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- set search_path = public, pg_temp
-- as $$
-- declare
--   v_estado            estado_venta;
--   v_canal             canal_venta;
--   v_rendida           boolean;
--   v_liquidada         boolean;
--   v_anuladas          integer := 0;
--   r_det               record;
--   r_pago              record;
--   v_total_reintegrado numeric(14,2) := 0;
--   v_reintegro_pago    numeric(14,2);
--   v_restante          numeric(14,2);
--   v_tiene_incobrables boolean;
-- begin
--   select estado_venta, canal into v_estado, v_canal from venta
--     where id_venta = p_id_venta and id_tenant = p_tenant for update;
--
--   if v_estado is null then
--     raise exception 'venta-not-found' using errcode = '42704';
--   end if;
--
--   if v_estado = 'anulada' then
--     return jsonb_build_object('total_reintegrado', 0); -- idempotente
--   end if;
--
--   select exists(
--     select 1 from cuota_financiada
--      where id_venta = p_id_venta and estado = 'incobrable'
--   ) into v_tiene_incobrables;
--
--   if v_tiene_incobrables then
--     raise exception 'venta-con-incobrables' using errcode = '22023';
--   end if;
--
--   select exists(
--     select 1 from detalle_venta
--      where id_venta = p_id_venta and id_rendicion is not null
--   ) into v_rendida;
--
--   if v_rendida then
--     raise exception 'venta-ya-rendida' using errcode = '22023';
--   end if;
--
--   select exists(
--     select 1 from detalle_venta
--      where id_venta = p_id_venta and id_liquidacion is not null
--   ) into v_liquidada;
--
--   if v_liquidada then
--     raise exception 'venta-liquidada' using errcode = '22023';
--   end if;
--
--   for r_det in
--     select dv.id_item, ip.estado_item
--       from detalle_venta dv
--       join item_producto ip on ip.id_item = dv.id_item
--      where dv.id_venta = p_id_venta
--      for update of ip
--   loop
--     if r_det.estado_item = 'vendido' then
--       if v_canal = 'revendedora' then
--         perform interno.fn_transicion_item_producto_nucleo(
--           p_tenant, p_actor, r_det.id_item, 'en_revendedora', 'ajuste', p_id_venta, 'anulacion_venta', p_ip
--         );
--         update consignacion_revendedora_detalle
--            set estado_detalle = 'en_poder'
--          where id_item = r_det.id_item
--            and estado_detalle = 'vendido'
--            and id_tenant = p_tenant;
--       else
--         perform interno.fn_transicion_item_producto_nucleo(
--           p_tenant, p_actor, r_det.id_item, 'disponible', 'ajuste', p_id_venta, 'anulacion_venta', p_ip
--         );
--       end if;
--     end if;
--   end loop;
--
--   with anuladas as (
--     update cuota_financiada
--        set estado = 'anulada'
--      where id_venta = p_id_venta
--        and estado in ('pendiente', 'parcial')
--     returning 1
--   )
--   select count(*) into v_anuladas from anuladas;
--
--   v_restante := greatest(0::numeric,
--     (select coalesce(sum(monto), 0) from pago_venta where id_venta = p_id_venta and medio <> 'cuenta_revendedora')
--     - (select coalesce(sum(monto), 0) from reintegro_cliente where id_venta = p_id_venta)
--   );
--
--   for r_pago in
--     select id_pago_venta, id_cuenta_destino, medio, monto
--       from pago_venta
--      where id_venta = p_id_venta
--        and medio <> 'cuenta_revendedora'
--      order by created_at, id_pago_venta
--   loop
--     v_reintegro_pago := least(v_restante, r_pago.monto - coalesce((
--       select sum(monto) from reintegro_cliente
--        where id_pago_venta = r_pago.id_pago_venta
--     ), 0));
--
--     if v_reintegro_pago > 0 then
--       insert into reintegro_cliente (
--         id_tenant, id_venta, id_pago_venta, id_cuenta_destino,
--         medio, monto, origen, motivo, id_usuario
--       ) values (
--         p_tenant, p_id_venta, r_pago.id_pago_venta, r_pago.id_cuenta_destino,
--         r_pago.medio, v_reintegro_pago, 'anulacion', p_motivo, p_actor
--       );
--       v_total_reintegrado := v_total_reintegrado + v_reintegro_pago;
--       v_restante := v_restante - v_reintegro_pago;
--     end if;
--   end loop;
--
--   update venta
--      set estado_venta     = 'anulada',
--          fecha_anulacion  = now(),
--          motivo_anulacion = p_motivo
--    where id_venta = p_id_venta;
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (p_tenant, p_actor, 'venta', p_id_venta::text, 'anular',
--           jsonb_build_object('motivo', p_motivo, 'cuotas_anuladas', v_anuladas, 'total_reintegrado', v_total_reintegrado),
--           p_ip);
--
--   return jsonb_build_object('total_reintegrado', v_total_reintegrado);
-- end;
-- $$;
--
-- create or replace function sp_registrar_devolucion_cliente(
--   p_id_detalle_venta    uuid,
--   p_motivo              text default null,
--   p_id_cuenta_reintegro uuid default null,
--   p_medio_reintegro     medio_pago default null,
--   p_ip                  inet default null
-- ) returns jsonb language plpgsql as $$
-- declare
--   v_tenant            uuid := auth_tenant_id();
--   v_actor             uuid := auth.uid();
--   v_id_item           uuid;
--   v_id_venta          uuid;
--   v_id_devolucion     uuid;
--   v_canal             canal_venta;
--   v_estado_item       estado_item;
--   v_estado_venta      estado_venta;
--   v_total_venta       numeric(14,2);
--   v_precio_venta      numeric(14,2);
--   v_sum_pagos         numeric(14,2);
--   v_sum_dev_previas   numeric(14,2);
--   v_sum_reint_previos numeric(14,2);
--   v_reintegro         numeric(14,2) := 0;
--   v_cuotas_abiertas   boolean;
--   v_ya_devuelta       boolean;
--   v_ya_rendida        boolean;
--   v_id_liquidacion    uuid;
-- begin
--   if not (select auth_tiene_permiso('ventas', 'editar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   select dv.id_item, ip.estado_item, dv.id_venta, dv.precio_venta,
--          dv.id_rendicion is not null, dv.id_liquidacion
--     into v_id_item, v_estado_item, v_id_venta, v_precio_venta,
--          v_ya_rendida, v_id_liquidacion
--     from detalle_venta dv
--     join item_producto ip on ip.id_item = dv.id_item
--    where dv.id_detalle_venta = p_id_detalle_venta
--      and dv.id_tenant = v_tenant
--    for update of ip;
--
--   if v_id_item is null then
--     raise exception 'detalle-venta-not-found' using errcode = '42704';
--   end if;
--
--   if v_id_liquidacion is not null then
--     raise exception 'venta-liquidada' using errcode = '22023';
--   end if;
--
--   if exists (
--     select 1 from cambio_venta
--     where id_detalle_original = p_id_detalle_venta
--       and id_tenant = v_tenant
--   ) then
--     raise exception 'detalle-ya-cambiado' using errcode = '22023';
--   end if;
--
--   if v_estado_item <> 'vendido' then
--     raise exception 'item-no-esta-vendido: estado=%', v_estado_item using errcode = '22023';
--   end if;
--
--   if v_ya_rendida then
--     raise exception 'detalle-ya-rendido' using errcode = '22023';
--   end if;
--
--   select exists(
--     select 1 from devolucion_venta
--      where id_detalle_venta = p_id_detalle_venta
--   ) into v_ya_devuelta;
--
--   if v_ya_devuelta then
--     raise exception 'detalle-ya-devuelto' using errcode = '22023';
--   end if;
--
--   select estado_venta, total, canal into v_estado_venta, v_total_venta, v_canal
--     from venta
--    where id_venta = v_id_venta for update;
--
--   if v_canal = 'revendedora' then
--     raise exception 'devolucion-venta-revendedora' using errcode = '22023';
--   end if;
--
--   if v_estado_venta = 'anulada' then
--     raise exception 'venta-anulada' using errcode = '22023';
--   end if;
--
--   select exists(
--     select 1 from cuota_financiada
--      where id_venta = v_id_venta and estado in ('pendiente', 'parcial')
--   ) into v_cuotas_abiertas;
--
--   if v_cuotas_abiertas then
--     raise exception 'devolucion-venta-con-cuotas-abiertas' using errcode = '22023';
--   end if;
--
--   select coalesce(sum(monto), 0) into v_sum_pagos
--     from pago_venta
--    where id_venta = v_id_venta
--      and medio <> 'cuenta_revendedora';
--
--   select coalesce(sum(dv.precio_venta), 0) into v_sum_dev_previas
--     from devolucion_venta dev
--     join detalle_venta dv on dv.id_detalle_venta = dev.id_detalle_venta
--    where dev.id_venta = v_id_venta;
--
--   select coalesce(sum(monto), 0) into v_sum_reint_previos
--     from reintegro_cliente
--    where id_venta = v_id_venta;
--
--   v_reintegro := greatest(0::numeric, v_sum_pagos - (v_total_venta - v_sum_dev_previas - v_precio_venta) - v_sum_reint_previos);
--
--   if v_reintegro > 0 and (p_id_cuenta_reintegro is null or p_medio_reintegro is null) then
--     raise exception 'reintegro-requiere-cuenta-y-medio' using errcode = '22023';
--   end if;
--
--   insert into devolucion_venta (
--     id_tenant, id_venta, id_detalle_venta, id_item,
--     monto, motivo, id_usuario
--   ) values (
--     v_tenant, v_id_venta, p_id_detalle_venta, v_id_item,
--     v_precio_venta, p_motivo, v_actor
--   ) returning id_devolucion into v_id_devolucion;
--
--   perform fn_sellar_costo_devolucion(v_id_devolucion);
--
--   if v_reintegro > 0 then
--     insert into reintegro_cliente (
--       id_tenant, id_venta, id_devolucion, id_cuenta_destino,
--       medio, monto, origen, motivo, id_usuario
--     ) values (
--       v_tenant, v_id_venta, v_id_devolucion, p_id_cuenta_reintegro,
--       p_medio_reintegro, v_reintegro, 'devolucion', p_motivo, v_actor
--     );
--   end if;
--
--   perform sp_transicion_item_producto(
--     v_id_item, 'devuelto_cliente', 'ajuste',
--     p_id_detalle_venta, 'devolucion_cliente', p_ip
--   );
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'detalle_venta', p_id_detalle_venta::text, 'devolucion_cliente',
--           jsonb_build_object('motivo', p_motivo, 'reintegro', v_reintegro), p_ip);
--
--   return jsonb_build_object('reintegro', v_reintegro);
-- end;
-- $$;
--
-- grant execute on function sp_registrar_devolucion_cliente(uuid, text, uuid, medio_pago, inet) to authenticated;
--
-- create or replace function sp_registrar_cambio(
--   p_id_detalle_original   uuid,
--   p_id_item_entregado     uuid,
--   p_motivo                text default null,
--   p_medio_cobro           medio_pago default null,
--   p_id_cuenta_destino     uuid default null,
--   p_ip                    inet default null
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant                  uuid := auth_tenant_id();
--   v_actor                   uuid := auth.uid();
--   v_id_venta                uuid;
--   v_id_item_original        uuid;
--   v_id_prod_original        uuid;
--   v_precio_original         numeric(14,2);
--   v_porcentaje_preview_orig numeric(5,2);
--   v_id_rendicion            uuid;
--   v_id_liquidacion          uuid;
--   v_canal                   canal_venta;
--   v_id_revendedora          uuid;
--   v_estado_venta            estado_venta;
--   v_estado_item_orig        estado_item;
--   v_estado_item_nuevo       estado_item;
--   v_id_prod_nuevo           uuid;
--   v_tipo_ingreso_nuevo      tipo_ingreso;
--   v_precio_nuevo            numeric(14,2);
--   v_diferencia              numeric(14,2);
--   v_id_det_nuevo            uuid;
--   v_id_cambio               uuid;
-- begin
--   if not (select auth_tiene_permiso('ventas', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   select
--     dv.id_venta,
--     dv.id_item,
--     dv.id_producto,
--     dv.precio_venta,
--     dv.porcentaje_comision_preview,
--     dv.id_rendicion,
--     dv.id_liquidacion,
--     v.canal,
--     v.id_revendedora,
--     v.estado_venta
--   into
--     v_id_venta,
--     v_id_item_original,
--     v_id_prod_original,
--     v_precio_original,
--     v_porcentaje_preview_orig,
--     v_id_rendicion,
--     v_id_liquidacion,
--     v_canal,
--     v_id_revendedora,
--     v_estado_venta
--   from detalle_venta dv
--   join venta v on v.id_venta = dv.id_venta
--   where dv.id_detalle_venta = p_id_detalle_original
--     and dv.id_tenant = v_tenant
--     and v.id_tenant = v_tenant
--   for update of dv, v;
--
--   if v_id_venta is null then
--     raise exception 'detalle-venta-not-found' using errcode = '42704';
--   end if;
--
--   if v_estado_venta = 'anulada' then
--     raise exception 'venta-anulada' using errcode = '22023';
--   end if;
--
--   if v_id_liquidacion is not null then
--     raise exception 'venta-liquidada' using errcode = '22023';
--   end if;
--
--   if v_id_rendicion is not null then
--     raise exception 'detalle-ya-rendido' using errcode = '22023';
--   end if;
--
--   if exists (select 1 from devolucion_venta where id_detalle_venta = p_id_detalle_original) then
--     raise exception 'detalle-ya-devuelto' using errcode = '22023';
--   end if;
--
--   if exists (select 1 from cambio_venta where id_detalle_original = p_id_detalle_original) then
--     raise exception 'detalle-ya-cambiado' using errcode = '22023';
--   end if;
--
--   if exists (
--     select 1 from cuota_financiada
--      where id_venta = v_id_venta and estado in ('pendiente', 'parcial')
--   ) then
--     raise exception 'cambio-venta-con-cuotas-abiertas' using errcode = '22023';
--   end if;
--
--   if v_canal = 'revendedora' then
--     if not exists (
--       select 1 from tenant_modulo tm
--       join modulo m on m.id_modulo = tm.id_modulo
--       where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--     ) then
--       raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--     end if;
--   end if;
--
--   select estado_item into v_estado_item_orig
--   from item_producto
--   where id_item = v_id_item_original and id_tenant = v_tenant
--   for update;
--
--   if v_estado_item_orig <> 'vendido' then
--     raise exception 'item-no-esta-vendido: estado=%', v_estado_item_orig using errcode = '22023';
--   end if;
--
--   select
--     ip.estado_item,
--     ip.id_producto,
--     ip.tipo_ingreso,
--     p.precio_venta
--   into
--     v_estado_item_nuevo,
--     v_id_prod_nuevo,
--     v_tipo_ingreso_nuevo,
--     v_precio_nuevo
--   from item_producto ip
--   join producto p on p.id_producto = ip.id_producto
--   where ip.id_item = p_id_item_entregado
--     and ip.id_tenant = v_tenant
--     and p.id_tenant = v_tenant
--   for update of ip;
--
--   if v_estado_item_nuevo is null then
--     raise exception 'item-not-found' using errcode = '42704';
--   end if;
--
--   if v_canal = 'local' then
--     if v_estado_item_nuevo <> 'disponible' then
--       raise exception 'item-no-disponible: estado=%', v_estado_item_nuevo using errcode = '22023';
--     end if;
--   elsif v_canal = 'revendedora' then
--     if v_estado_item_nuevo <> 'en_revendedora' then
--       raise exception 'item-no-disponible: estado=%', v_estado_item_nuevo using errcode = '22023';
--     end if;
--
--     if not exists (
--       select 1
--       from consignacion_revendedora_detalle crd
--       join consignacion_revendedora cr on cr.id_consignacion_revendedora = crd.id_consignacion_revendedora
--       where cr.id_tenant = v_tenant
--         and cr.id_revendedora = v_id_revendedora
--         and cr.confirmada = true
--         and cr.estado = 'abierta'
--         and crd.id_item = p_id_item_entregado
--         and crd.estado_detalle = 'en_poder'
--     ) then
--       raise exception 'item-no-en-poder-revendedora' using errcode = '22023';
--     end if;
--   end if;
--
--   v_diferencia := v_precio_nuevo - v_precio_original;
--
--   if v_diferencia < 0 then
--     raise exception 'diferencia-negativa-no-permitida' using errcode = '22023';
--   end if;
--
--   if v_diferencia > 0 then
--     if v_canal = 'local' then
--       if p_medio_cobro is null or p_id_cuenta_destino is null then
--         raise exception 'diferencia-requiere-medio-y-cuenta' using errcode = '22023';
--       end if;
--
--       if not exists (
--         select 1 from cuenta_destino
--         where id_tenant = v_tenant and id_cuenta_destino = p_id_cuenta_destino
--       ) then
--         raise exception 'cuenta-destino-invalida' using errcode = '22023';
--       end if;
--
--       insert into pago_venta (
--         id_tenant, id_venta, id_cuenta_destino, medio, monto, created_at
--       ) values (
--         v_tenant, v_id_venta, p_id_cuenta_destino, p_medio_cobro, v_diferencia, now()
--       );
--     elsif v_canal = 'revendedora' then
--       insert into pago_venta (
--         id_tenant, id_venta, id_cuenta_destino, medio, monto, created_at
--       ) values (
--         v_tenant, v_id_venta, null, 'cuenta_revendedora', v_diferencia, now()
--       );
--     end if;
--   end if;
--
--   if v_canal = 'revendedora' then
--     if not is_transicion_item_valida('vendido', 'en_revendedora') then
--       raise exception 'invalid-transition' using errcode = '22023';
--     end if;
--     perform sp_transicion_item_producto(
--       v_id_item_original, 'en_revendedora', 'ajuste', v_id_venta, 'cambio_producto', p_ip
--     );
--     update consignacion_revendedora_detalle
--        set estado_detalle = 'en_poder'
--      where id_item = v_id_item_original and estado_detalle = 'vendido';
--
--     if not is_transicion_item_valida('en_revendedora', 'vendido') then
--       raise exception 'invalid-transition' using errcode = '22023';
--     end if;
--     perform sp_transicion_item_producto(
--       p_id_item_entregado, 'vendido', 'venta', v_id_venta, 'cambio_producto', p_ip
--     );
--     update consignacion_revendedora_detalle
--        set estado_detalle = 'vendido'
--      where id_item = p_id_item_entregado and estado_detalle = 'en_poder';
--   else
--     if not is_transicion_item_valida('vendido', 'disponible') then
--       raise exception 'invalid-transition' using errcode = '22023';
--     end if;
--     perform sp_transicion_item_producto(
--       v_id_item_original, 'disponible', 'ajuste', v_id_venta, 'cambio_producto', p_ip
--     );
--
--     if not is_transicion_item_valida('disponible', 'vendido') then
--       raise exception 'invalid-transition' using errcode = '22023';
--     end if;
--     perform sp_transicion_item_producto(
--       p_id_item_entregado, 'vendido', 'venta', v_id_venta, 'cambio_producto', p_ip
--     );
--   end if;
--
--   update detalle_venta
--      set excluida_liquidacion = true
--    where id_detalle_venta = p_id_detalle_original;
--
--   insert into detalle_venta (
--     id_tenant, id_venta, id_item, id_producto,
--     precio_venta, monto_gasto,
--     tipo_ingreso_snapshot, desglose_reglas,
--     id_rendicion, excluida_rendicion, porcentaje_comision_preview,
--     monto_comision, id_liquidacion, excluida_liquidacion
--   ) values (
--     v_tenant, v_id_venta, p_id_item_entregado, v_id_prod_nuevo,
--     v_precio_original, 0,
--     v_tipo_ingreso_nuevo, '{}'::jsonb,
--     null, false, v_porcentaje_preview_orig,
--     0, null, false
--   ) returning id_detalle_venta into v_id_det_nuevo;
--
--   perform fn_sellar_costo_cambio(v_id_det_nuevo);
--
--   insert into cambio_venta (
--     id_tenant, id_venta_original, id_detalle_original, id_item_entregado,
--     diferencia, motivo, origen, id_usuario_alta
--   ) values (
--     v_tenant, v_id_venta, p_id_detalle_original, p_id_item_entregado,
--     v_diferencia, p_motivo, v_canal, v_actor
--   ) returning id_cambio into v_id_cambio;
--
--   insert into auditoria (
--     id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip
--   ) values (
--     v_tenant, v_actor, 'cambio_venta', v_id_cambio::text, 'registrar_cambio',
--     jsonb_build_object(
--       'id_venta', v_id_venta,
--       'id_detalle_original', p_id_detalle_original,
--       'id_item_entregado', p_id_item_entregado,
--       'id_detalle_nuevo', v_id_det_nuevo,
--       'diferencia', v_diferencia,
--       'motivo', p_motivo
--     ),
--     p_ip
--   );
--
--   return jsonb_build_object(
--     'id_cambio', v_id_cambio,
--     'id_detalle_nuevo', v_id_det_nuevo,
--     'diferencia', v_diferencia
--   );
-- end;
-- $$;
--
-- grant execute on function sp_registrar_cambio(uuid, uuid, text, medio_pago, uuid, inet) to authenticated;
