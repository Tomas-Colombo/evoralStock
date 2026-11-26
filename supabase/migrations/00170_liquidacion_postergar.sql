-- 00170_liquidacion_postergar.sql
-- Postergar líneas de una liquidación: quedan afuera de ESTE cierre y vuelven
-- a aparecer en el próximo. A diferencia de descartar (excluida_liquidacion),
-- no se persiste nada: la lista viaja en cada llamada, así no queda una marca
-- colgada que alguien tenga que limpiar después.
--
-- La comisión se resuelve sobre el total SIN las postergadas, por eso el
-- filtro vive acá y no en la pantalla: con escalas, sacar una línea puede
-- bajar el tramo.
--
-- Cambia la firma de las dos funciones: se borra la vieja para no dejar un
-- overload que PostgREST no sabría elegir.

-- ─── 1. preview_liquidacion (INVOKER) ────────────────────────────────

drop function if exists preview_liquidacion(uuid, date, date);

create or replace function preview_liquidacion(
  p_id_revendedora uuid,
  p_desde          date,
  p_hasta          date,
  p_postergados    uuid[] default '{}'
) returns jsonb
language plpgsql
security invoker
as $$
declare
  v_tenant            uuid := auth_tenant_id();
  v_rango             tstzrange;
  v_postergados       uuid[] := coalesce(p_postergados, '{}');
  v_total_vendido     numeric := 0;
  v_cant              integer := 0;
  v_porcentaje        numeric := 0;
  v_monto_comision    numeric := 0;
  v_monto_a_cobrar    numeric := 0;
  v_lineas            jsonb := '[]'::jsonb;
begin
  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  if not exists (
    select 1 from revendedora
    where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
  ) then
    raise exception 'revendedora-not-found' using errcode = '42704';
  end if;

  v_rango := fn_rango_tenant(p_desde, p_hasta);

  -- Las postergadas se devuelven igual (marcadas) para que la pantalla las
  -- liste y se puedan volver a incluir; los totales las dejan afuera.
  with pendientes as (
    select
      dv.id_detalle_venta,
      v.id_venta,
      v.fecha,
      dv.id_item,
      dv.precio_venta,
      dv.porcentaje_comision_preview,
      dv.created_at,
      dv.id_detalle_venta = any(v_postergados) as postergada
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
    where dv.id_tenant = v_tenant
      and v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.id_revendedora = p_id_revendedora
      and v.estado_venta = 'registrada'
      and dev.id_devolucion is null
      and dv.id_liquidacion is null
      and dv.excluida_liquidacion = false
      and v.fecha <@ v_rango
  )
  select
    coalesce(sum(precio_venta) filter (where not postergada), 0),
    count(*) filter (where not postergada),
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id_detalle_venta', id_detalle_venta,
        'id_venta', id_venta,
        'fecha_venta', fecha,
        'id_item', id_item,
        'precio_venta', precio_venta,
        'porcentaje_preview', porcentaje_comision_preview,
        'postergada', postergada
      ) order by fecha asc, created_at asc
    ), '[]'::jsonb)
  into v_total_vendido, v_cant, v_lineas
  from pendientes;

  if v_cant > 0 and v_total_vendido > 0 then
    select coalesce(porcentaje, 0) into v_porcentaje
      from fn_resolver_comision(p_id_revendedora, p_hasta, v_total_vendido, 'revendedora')
     limit 1;
    v_porcentaje := coalesce(v_porcentaje, 0);

    v_monto_comision := round(v_total_vendido * (v_porcentaje / 100.0), 2);
    v_monto_a_cobrar := v_total_vendido - v_monto_comision;
  end if;

  return jsonb_build_object(
    'id_revendedora', p_id_revendedora,
    'periodo_desde', p_desde,
    'periodo_hasta', p_hasta,
    'cantidad_lineas', v_cant,
    'monto_vendido', v_total_vendido,
    'porcentaje_resuelto', v_porcentaje,
    'monto_comision', v_monto_comision,
    'monto_a_cobrar', v_monto_a_cobrar,
    'lineas', v_lineas
  );
end;
$$;

grant execute on function preview_liquidacion(uuid, date, date, uuid[]) to authenticated;

-- ─── 2. sp_generar_liquidacion (INVOKER) ─────────────────────────────

drop function if exists sp_generar_liquidacion(uuid, date, date, text, inet);

create or replace function sp_generar_liquidacion(
  p_id_revendedora uuid,
  p_desde          date,
  p_hasta          date,
  p_observaciones  text default null,
  p_ip             inet default null,
  p_postergados    uuid[] default '{}'
) returns uuid
language plpgsql
security invoker
as $$
declare
  v_tenant            uuid := auth_tenant_id();
  v_actor             uuid := auth.uid();
  v_id_liq            uuid;
  v_rango             tstzrange;
  v_postergados       uuid[] := coalesce(p_postergados, '{}');
  v_total_candidato   numeric := 0;
  v_count_candidato   integer := 0;
  v_porcentaje        numeric := 0;
  v_vendido_real      numeric := 0;
  v_comision_real     numeric := 0;
  v_cobrar_real       numeric := 0;
  v_count_real        integer := 0;
begin
  if not (select auth_tiene_permiso('revendedoras', 'liquidar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if not exists (
    select 1 from tenant_modulo tm
    join modulo m on m.id_modulo = tm.id_modulo
    where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
  ) then
    raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
  end if;

  if not exists (
    select 1 from revendedora
    where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
    for update
  ) then
    raise exception 'revendedora-not-found' using errcode = '42704';
  end if;

  v_rango := fn_rango_tenant(p_desde, p_hasta);

  -- Sumar total del período sobre líneas candidatas bloqueándolas con FOR UPDATE
  with lineas_candidatas as (
    select dv.id_detalle_venta, dv.precio_venta
    from detalle_venta dv
    join venta v on v.id_venta = dv.id_venta
    left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
    where dv.id_tenant = v_tenant
      and v.id_tenant = v_tenant
      and v.canal = 'revendedora'
      and v.id_revendedora = p_id_revendedora
      and v.estado_venta = 'registrada'
      and dev.id_devolucion is null
      and dv.id_liquidacion is null
      and dv.excluida_liquidacion = false
      and v.fecha <@ v_rango
      and not (dv.id_detalle_venta = any(v_postergados))
    for update of dv
  )
  select
    coalesce(sum(precio_venta), 0),
    count(*)
  into v_total_candidato, v_count_candidato
  from lineas_candidatas;

  if v_count_candidato = 0 then
    raise exception 'liquidacion-vacia' using errcode = '22023';
  end if;

  -- Resolver comisión UNA SOLA VEZ con el total acumulado del período
  select coalesce(porcentaje, 0) into v_porcentaje
    from fn_resolver_comision(p_id_revendedora, p_hasta, v_total_candidato, 'revendedora')
   limit 1;
  v_porcentaje := coalesce(v_porcentaje, 0);

  -- Insertar cabecera inicial
  insert into liquidacion_revendedora (
    id_tenant, id_revendedora, periodo_desde, periodo_hasta,
    monto_vendido, monto_comision, monto_a_cobrar,
    cantidad_lineas, porcentaje_aplicado, estado,
    fecha_liquidacion, observaciones, id_usuario_alta
  ) values (
    v_tenant, p_id_revendedora, p_desde, p_hasta,
    v_total_candidato, round(v_total_candidato * (v_porcentaje / 100.0), 2),
    v_total_candidato - round(v_total_candidato * (v_porcentaje / 100.0), 2),
    v_count_candidato, v_porcentaje, 'pendiente',
    (now() at time zone 'UTC')::date, p_observaciones, v_actor
  ) returning id_liquidacion into v_id_liq;

  -- Sellar id_liquidacion y escribir monto_comision por línea
  update detalle_venta dv
     set id_liquidacion = v_id_liq,
         monto_comision = round(dv.precio_venta * (v_porcentaje / 100.0), 2)
    from venta v
   where v.id_venta = dv.id_venta
     and dv.id_tenant = v_tenant
     and v.id_tenant = v_tenant
     and v.canal = 'revendedora'
     and v.id_revendedora = p_id_revendedora
     and v.estado_venta = 'registrada'
     and dv.id_liquidacion is null
     and dv.excluida_liquidacion = false
     and v.fecha <@ v_rango
     and not (dv.id_detalle_venta = any(v_postergados))
     and not exists (
       select 1 from devolucion_venta dev
        where dev.id_detalle_venta = dv.id_detalle_venta
     );

  -- Recalcular cabecera desde las filas realmente selladas (guarda de concurrencia)
  select
    coalesce(sum(precio_venta), 0),
    coalesce(sum(monto_comision), 0),
    count(*)
  into v_vendido_real, v_comision_real, v_count_real
  from detalle_venta
  where id_liquidacion = v_id_liq
    and id_tenant = v_tenant;

  v_cobrar_real := v_vendido_real - v_comision_real;

  update liquidacion_revendedora
     set monto_vendido = v_vendido_real,
         monto_comision = v_comision_real,
         monto_a_cobrar = v_cobrar_real,
         cantidad_lineas = v_count_real
   where id_liquidacion = v_id_liq;

  insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (
    v_tenant, v_actor, 'liquidacion_revendedora', v_id_liq::text, 'generar_liquidacion',
    jsonb_build_object(
      'id_revendedora', p_id_revendedora,
      'periodo_desde', p_desde,
      'periodo_hasta', p_hasta,
      'monto_vendido', v_vendido_real,
      'monto_comision', v_comision_real,
      'monto_a_cobrar', v_cobrar_real,
      'porcentaje_aplicado', v_porcentaje,
      'cantidad_lineas', v_count_real,
      'postergados', to_jsonb(v_postergados)
    ),
    p_ip
  );

  return v_id_liq;
end;
$$;

grant execute on function sp_generar_liquidacion(uuid, date, date, text, inet, uuid[]) to authenticated;

-- DOWN:
-- drop function if exists sp_generar_liquidacion(uuid, date, date, text, inet, uuid[]);
-- drop function if exists preview_liquidacion(uuid, date, date, uuid[]);
--
-- create or replace function preview_liquidacion(
--   p_id_revendedora uuid,
--   p_desde          date,
--   p_hasta          date
-- ) returns jsonb
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant            uuid := auth_tenant_id();
--   v_rango             tstzrange;
--   v_total_vendido     numeric := 0;
--   v_cant              integer := 0;
--   v_porcentaje        numeric := 0;
--   v_monto_comision    numeric := 0;
--   v_monto_a_cobrar    numeric := 0;
--   v_lineas            jsonb := '[]'::jsonb;
-- begin
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from revendedora
--     where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
--   ) then
--     raise exception 'revendedora-not-found' using errcode = '42704';
--   end if;
--
--   v_rango := fn_rango_tenant(p_desde, p_hasta);
--
--   select
--     coalesce(sum(dv.precio_venta), 0),
--     count(dv.id_detalle_venta),
--     coalesce(jsonb_agg(
--       jsonb_build_object(
--         'id_detalle_venta', dv.id_detalle_venta,
--         'id_venta', v.id_venta,
--         'fecha_venta', v.fecha,
--         'id_item', dv.id_item,
--         'precio_venta', dv.precio_venta,
--         'porcentaje_preview', dv.porcentaje_comision_preview
--       ) order by v.fecha asc, dv.created_at asc
--     ), '[]'::jsonb)
--   into v_total_vendido, v_cant, v_lineas
--   from detalle_venta dv
--   join venta v on v.id_venta = dv.id_venta
--   left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
--   where dv.id_tenant = v_tenant
--     and v.id_tenant = v_tenant
--     and v.canal = 'revendedora'
--     and v.id_revendedora = p_id_revendedora
--     and v.estado_venta = 'registrada'
--     and dev.id_devolucion is null
--     and dv.id_liquidacion is null
--     and dv.excluida_liquidacion = false
--     and v.fecha <@ v_rango;
--
--   if v_cant > 0 and v_total_vendido > 0 then
--     select coalesce(porcentaje, 0) into v_porcentaje
--       from fn_resolver_comision(p_id_revendedora, p_hasta, v_total_vendido, 'revendedora')
--      limit 1;
--     v_porcentaje := coalesce(v_porcentaje, 0);
--
--     v_monto_comision := round(v_total_vendido * (v_porcentaje / 100.0), 2);
--     v_monto_a_cobrar := v_total_vendido - v_monto_comision;
--   end if;
--
--   return jsonb_build_object(
--     'id_revendedora', p_id_revendedora,
--     'periodo_desde', p_desde,
--     'periodo_hasta', p_hasta,
--     'cantidad_lineas', v_cant,
--     'monto_vendido', v_total_vendido,
--     'porcentaje_resuelto', v_porcentaje,
--     'monto_comision', v_monto_comision,
--     'monto_a_cobrar', v_monto_a_cobrar,
--     'lineas', v_lineas
--   );
-- end;
-- $$;
--
-- grant execute on function preview_liquidacion(uuid, date, date) to authenticated;
--
-- create or replace function sp_generar_liquidacion(
--   p_id_revendedora uuid,
--   p_desde          date,
--   p_hasta          date,
--   p_observaciones  text default null,
--   p_ip             inet default null
-- ) returns uuid
-- language plpgsql
-- security invoker
-- as $$
-- declare
--   v_tenant            uuid := auth_tenant_id();
--   v_actor             uuid := auth.uid();
--   v_id_liq            uuid;
--   v_rango             tstzrange;
--   v_total_candidato   numeric := 0;
--   v_count_candidato   integer := 0;
--   v_porcentaje        numeric := 0;
--   v_vendido_real      numeric := 0;
--   v_comision_real     numeric := 0;
--   v_cobrar_real       numeric := 0;
--   v_count_real        integer := 0;
-- begin
--   if not (select auth_tiene_permiso('revendedoras', 'liquidar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--
--   if auth_revendedora_id() is not null then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from tenant_modulo tm
--     join modulo m on m.id_modulo = tm.id_modulo
--     where tm.id_tenant = v_tenant and m.codigo = 'revendedoras' and tm.habilitado = true
--   ) then
--     raise exception 'modulo-revendedoras-deshabilitado' using errcode = '42501';
--   end if;
--
--   if not exists (
--     select 1 from revendedora
--     where id_tenant = v_tenant and id_revendedora = p_id_revendedora and activo = true
--     for update
--   ) then
--     raise exception 'revendedora-not-found' using errcode = '42704';
--   end if;
--
--   v_rango := fn_rango_tenant(p_desde, p_hasta);
--
--   -- Sumar total del período sobre líneas candidatas bloqueándolas con FOR UPDATE
--   with lineas_candidatas as (
--     select dv.id_detalle_venta, dv.precio_venta
--     from detalle_venta dv
--     join venta v on v.id_venta = dv.id_venta
--     left join devolucion_venta dev on dev.id_detalle_venta = dv.id_detalle_venta
--     where dv.id_tenant = v_tenant
--       and v.id_tenant = v_tenant
--       and v.canal = 'revendedora'
--       and v.id_revendedora = p_id_revendedora
--       and v.estado_venta = 'registrada'
--       and dev.id_devolucion is null
--       and dv.id_liquidacion is null
--       and dv.excluida_liquidacion = false
--       and v.fecha <@ v_rango
--     for update of dv
--   )
--   select
--     coalesce(sum(precio_venta), 0),
--     count(*)
--   into v_total_candidato, v_count_candidato
--   from lineas_candidatas;
--
--   if v_count_candidato = 0 then
--     raise exception 'liquidacion-vacia' using errcode = '22023';
--   end if;
--
--   -- Resolver comisión UNA SOLA VEZ con el total acumulado del período
--   select coalesce(porcentaje, 0) into v_porcentaje
--     from fn_resolver_comision(p_id_revendedora, p_hasta, v_total_candidato, 'revendedora')
--    limit 1;
--   v_porcentaje := coalesce(v_porcentaje, 0);
--
--   -- Insertar cabecera inicial
--   insert into liquidacion_revendedora (
--     id_tenant, id_revendedora, periodo_desde, periodo_hasta,
--     monto_vendido, monto_comision, monto_a_cobrar,
--     cantidad_lineas, porcentaje_aplicado, estado,
--     fecha_liquidacion, observaciones, id_usuario_alta
--   ) values (
--     v_tenant, p_id_revendedora, p_desde, p_hasta,
--     v_total_candidato, round(v_total_candidato * (v_porcentaje / 100.0), 2),
--     v_total_candidato - round(v_total_candidato * (v_porcentaje / 100.0), 2),
--     v_count_candidato, v_porcentaje, 'pendiente',
--     (now() at time zone 'UTC')::date, p_observaciones, v_actor
--   ) returning id_liquidacion into v_id_liq;
--
--   -- Sellar id_liquidacion y escribir monto_comision por línea
--   update detalle_venta dv
--      set id_liquidacion = v_id_liq,
--          monto_comision = round(dv.precio_venta * (v_porcentaje / 100.0), 2)
--     from venta v
--    where v.id_venta = dv.id_venta
--      and dv.id_tenant = v_tenant
--      and v.id_tenant = v_tenant
--      and v.canal = 'revendedora'
--      and v.id_revendedora = p_id_revendedora
--      and v.estado_venta = 'registrada'
--      and dv.id_liquidacion is null
--      and dv.excluida_liquidacion = false
--      and v.fecha <@ v_rango
--      and not exists (
--        select 1 from devolucion_venta dev
--         where dev.id_detalle_venta = dv.id_detalle_venta
--      );
--
--   -- Recalcular cabecera desde las filas realmente selladas (guarda de concurrencia)
--   select
--     coalesce(sum(precio_venta), 0),
--     coalesce(sum(monto_comision), 0),
--     count(*)
--   into v_vendido_real, v_comision_real, v_count_real
--   from detalle_venta
--   where id_liquidacion = v_id_liq
--     and id_tenant = v_tenant;
--
--   v_cobrar_real := v_vendido_real - v_comision_real;
--
--   update liquidacion_revendedora
--      set monto_vendido = v_vendido_real,
--          monto_comision = v_comision_real,
--          monto_a_cobrar = v_cobrar_real,
--          cantidad_lineas = v_count_real
--    where id_liquidacion = v_id_liq;
--
--   insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (
--     v_tenant, v_actor, 'liquidacion_revendedora', v_id_liq::text, 'generar_liquidacion',
--     jsonb_build_object(
--       'id_revendedora', p_id_revendedora,
--       'periodo_desde', p_desde,
--       'periodo_hasta', p_hasta,
--       'monto_vendido', v_vendido_real,
--       'monto_comision', v_comision_real,
--       'monto_a_cobrar', v_cobrar_real,
--       'porcentaje_aplicado', v_porcentaje,
--       'cantidad_lineas', v_count_real
--     ),
--     p_ip
--   );
--
--   return v_id_liq;
-- end;
-- $$;
--
-- grant execute on function sp_generar_liquidacion(uuid, date, date, text, inet) to authenticated;
