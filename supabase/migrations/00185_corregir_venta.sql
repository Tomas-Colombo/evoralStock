-- 00185_corregir_venta.sql
-- UP: Corregir el cliente y la nota de una venta sin anularla. Hasta ahora la
--     única salida ante un cliente olvidado era anular y rehacer, y eso dejaba
--     un reintegro de plata que nunca ocurrió y movimientos de stock de más.
--     1. tg_venta_inmutable: id_cliente sigue bloqueado para todo UPDATE directo;
--        solo pasa el de sp_corregir_venta, que se identifica con una variable
--        local a la transacción (PostgREST no expone set_config).
--     2. sp_corregir_venta: valida, mueve la deuda en cuotas al cliente nuevo y
--        audita el antes y el después.
-- DOWN:
-- drop function if exists sp_corregir_venta(uuid, uuid, text, inet);
-- create or replace function tg_venta_inmutable()
-- returns trigger language plpgsql as $$
-- begin
--   if tg_op = 'DELETE' then
--     if not exists (select 1 from tenant where id_tenant = old.id_tenant) then
--       return old;
--     end if;
--     raise exception 'venta-inmutable: Una venta no puede modificarse ni eliminarse directamente (intentando: %). Se debe anular mediante id_reserva_anulacion', tg_op using errcode = '22023';
--   end if;
--
--   if tg_op = 'UPDATE' then
--     if new.total <> old.total or
--        new.fecha <> old.fecha or
--        new.id_cliente is distinct from old.id_cliente or
--        new.forma_pago <> old.forma_pago or
--        new.financiacion is distinct from old.financiacion or
--        new.id_tenant <> old.id_tenant then
--       raise exception 'venta-inmutable: Una venta no puede modificarse ni eliminarse directamente (intentando: %). Se debe anular mediante id_reserva_anulacion', tg_op using errcode = '22023';
--     end if;
--     return new;
--   end if;
-- end $$;

-- 1. Inmutabilidad: mismo cuerpo que 00075, con la única excepción del cliente.
create or replace function tg_venta_inmutable()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from tenant where id_tenant = old.id_tenant) then
      return old;
    end if;
    raise exception 'venta-inmutable: Una venta no puede modificarse ni eliminarse directamente (intentando: %). Se debe anular mediante id_reserva_anulacion', tg_op using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    if new.total <> old.total or
       new.fecha <> old.fecha or
       (new.id_cliente is distinct from old.id_cliente
        and current_setting('utopia.corrige_venta', true) is distinct from old.id_venta::text) or
       new.forma_pago <> old.forma_pago or
       new.financiacion is distinct from old.financiacion or
       new.id_tenant <> old.id_tenant then
      raise exception 'venta-inmutable: Una venta no puede modificarse ni eliminarse directamente (intentando: %). Se debe anular mediante id_reserva_anulacion', tg_op using errcode = '22023';
    end if;
    return new;
  end if;
end $$;

-- 2. Corrección de cliente y nota.
create or replace function sp_corregir_venta(
  p_id_venta      uuid,
  p_id_cliente    uuid,
  p_observaciones text,
  p_ip            inet default null
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tenant  uuid := auth_tenant_id();
  v_actor   uuid := auth.uid();
  v_venta   venta;
  v_nota    text := nullif(btrim(p_observaciones), '');
  v_cambios jsonb := '{}'::jsonb;
  v_cuotas  integer := 0;
begin
  if not (select auth_tiene_permiso('ventas', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if char_length(v_nota) > 1000 then
    raise exception 'observaciones-largas' using errcode = '22023';
  end if;

  select * into v_venta from venta
   where id_venta = p_id_venta and id_tenant = v_tenant
     for update;

  if not found then
    raise exception 'venta-not-found' using errcode = '42704';
  end if;

  if v_venta.estado_venta = 'anulada' then
    raise exception 'venta-ya-anulada' using errcode = '22023';
  end if;

  if p_id_cliente is distinct from v_venta.id_cliente then
    -- El comprobante ya salió a nombre de alguien: cambiar la venta por debajo
    -- dejaría dos versiones de quién compró.
    if exists (
      select 1 from comprobante
       where id_venta = p_id_venta and id_tenant = v_tenant
    ) then
      raise exception 'venta-con-comprobante' using errcode = '22023';
    end if;

    if p_id_cliente is null then
      -- Una deuda sin cliente es una deuda perdida (00059).
      if exists (
        select 1 from cuota_financiada
         where id_venta = p_id_venta and id_tenant = v_tenant
      ) then
        raise exception 'financiacion-sin-cliente' using errcode = '22023';
      end if;
    elsif not exists (
      select 1 from cliente
       where id_cliente = p_id_cliente and id_tenant = v_tenant and activo
    ) then
      raise exception 'cliente-invalido' using errcode = '22023';
    end if;

    update cuota_financiada
       set id_cliente = p_id_cliente
     where id_venta = p_id_venta and id_tenant = v_tenant;
    get diagnostics v_cuotas = row_count;

    v_cambios := v_cambios || jsonb_build_object(
      'id_cliente', jsonb_build_object('antes', v_venta.id_cliente, 'despues', p_id_cliente),
      'cuotas_reasignadas', v_cuotas
    );
  end if;

  if v_nota is distinct from v_venta.observaciones then
    v_cambios := v_cambios || jsonb_build_object(
      'observaciones', jsonb_build_object('antes', v_venta.observaciones, 'despues', v_nota)
    );
  end if;

  -- Guardar sin haber cambiado nada no deja rastro en la auditoría.
  if v_cambios = '{}'::jsonb then
    return;
  end if;

  perform set_config('utopia.corrige_venta', p_id_venta::text, true);
  update venta
     set id_cliente    = p_id_cliente,
         observaciones = v_nota
   where id_venta = p_id_venta and id_tenant = v_tenant;
  perform set_config('utopia.corrige_venta', '', true);

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'venta', p_id_venta::text, 'corregir', v_cambios, p_ip);
end;
$$;

revoke all on function sp_corregir_venta(uuid, uuid, text, inet) from public, anon;
grant execute on function sp_corregir_venta(uuid, uuid, text, inet) to authenticated;
