-- REQ-PRE-03 (Slice 3b): Soporte de 'precio_fijo' en fn_calcular_precio_con_margen,
-- checks en regla_precio y recargo_cuotas, y validación temprana en sp_create_regla_precio.

-- DOWN:
-- alter table recargo_cuotas drop constraint if exists recargo_cuotas_sin_precio_fijo_ck;
-- alter table regla_precio drop constraint if exists regla_precio_precio_fijo_ck;
-- create or replace function fn_calcular_precio_con_margen(
--   p_costo      numeric,
--   p_tipo_valor tipo_valor_regla,
--   p_valor      numeric
-- ) returns numeric
-- language sql
-- immutable
-- set search_path = public, pg_temp
-- as $$
--   select case
--     when p_costo is null then null
--     when p_tipo_valor = 'porcentaje' then round(p_costo * (1 + p_valor), 2)
--     else round(p_costo + p_valor, 2)
--   end;
-- $$;
-- create or replace function sp_create_regla_precio(
--   p_nombre       text,
--   p_tipo_regla   tipo_regla,
--   p_tipo_valor   tipo_valor_regla,
--   p_valor        numeric,
--   p_alcance      alcance_regla,
--   p_id_producto  uuid default null,
--   p_id_categoria uuid default null,
--   p_id_proveedor uuid default null,
--   p_forma_pago   forma_pago default null,
--   p_prioridad    integer default 0,
--   p_fecha_inicio timestamptz default null,
--   p_fecha_hasta  timestamptz default null,
--   p_acumulable   boolean default false,
--   p_ip           inet default null
-- ) returns uuid language plpgsql as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_actor  uuid := auth.uid();
--   v_id     uuid;
-- begin
--   if not (select auth_tiene_permiso('precios', 'crear')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if p_tipo_regla = 'margen' and not (select auth_tiene_permiso('precios', 'ver_margenes')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--   if v_tenant is null then
--     raise exception 'no-tenant' using errcode = '42501';
--   end if;
--   insert into regla_precio(
--     id_tenant, nombre, tipo_regla, tipo_valor, valor, alcance,
--     id_producto, id_categoria, id_proveedor, forma_pago,
--     prioridad, fecha_inicio, fecha_hasta, acumulable
--   ) values (
--     v_tenant, p_nombre, p_tipo_regla, p_tipo_valor, p_valor, p_alcance,
--     p_id_producto, p_id_categoria, p_id_proveedor, p_forma_pago,
--     coalesce(p_prioridad, 0), p_fecha_inicio, p_fecha_hasta,
--     case when p_tipo_regla = 'descuento' then coalesce(p_acumulable, false) else false end
--   ) returning id_regla into v_id;
--   if p_tipo_regla = 'margen' then
--     perform sp_marcar_precio_desactualizado_by_regla(v_id);
--   end if;
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'regla_precio', v_id::text, 'crear',
--           jsonb_build_object('nombre', p_nombre, 'tipo_regla', p_tipo_regla,
--                              'tipo_valor', p_tipo_valor, 'valor', p_valor,
--                              'alcance', p_alcance, 'forma_pago', p_forma_pago,
--                              'prioridad', p_prioridad, 'acumulable', p_acumulable),
--           p_ip);
--   return v_id;
-- end $$;

create or replace function fn_calcular_precio_con_margen(
  p_costo      numeric,
  p_tipo_valor tipo_valor_regla,
  p_valor      numeric
) returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_costo is null then null
    when p_tipo_valor = 'porcentaje' then round(p_costo * (1 + p_valor), 2)
    when p_tipo_valor = 'precio_fijo' then round(p_valor, 2)
    else round(p_costo + p_valor, 2)
  end;
$$;

alter table regla_precio
  add constraint regla_precio_precio_fijo_ck
  check (
    tipo_valor <> 'precio_fijo'
    or (tipo_regla = 'margen' and alcance = 'producto' and valor > 0)
  );

alter table recargo_cuotas
  add constraint recargo_cuotas_sin_precio_fijo_ck
  check (tipo_valor <> 'precio_fijo');

create or replace function sp_create_regla_precio(
  p_nombre       text,
  p_tipo_regla   tipo_regla,
  p_tipo_valor   tipo_valor_regla,
  p_valor        numeric,
  p_alcance      alcance_regla,
  p_id_producto  uuid default null,
  p_id_categoria uuid default null,
  p_id_proveedor uuid default null,
  p_forma_pago   forma_pago default null,
  p_prioridad    integer default 0,
  p_fecha_inicio timestamptz default null,
  p_fecha_hasta  timestamptz default null,
  p_acumulable   boolean default false,
  p_ip           inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
  v_id     uuid;
begin
  if not (select auth_tiene_permiso('precios', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if p_tipo_regla = 'margen' and not (select auth_tiene_permiso('precios', 'ver_margenes')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_tipo_valor = 'precio_fijo' and (
    p_tipo_regla <> 'margen'
    or p_alcance <> 'producto'
    or p_valor is null
    or p_valor <= 0
  ) then
    raise exception 'regla-precio-fijo-invalida' using errcode = '22023';
  end if;

  insert into regla_precio(
    id_tenant, nombre, tipo_regla, tipo_valor, valor, alcance,
    id_producto, id_categoria, id_proveedor, forma_pago,
    prioridad, fecha_inicio, fecha_hasta, acumulable
  ) values (
    v_tenant, p_nombre, p_tipo_regla, p_tipo_valor, p_valor, p_alcance,
    p_id_producto, p_id_categoria, p_id_proveedor, p_forma_pago,
    coalesce(p_prioridad, 0), p_fecha_inicio, p_fecha_hasta,
    case when p_tipo_regla = 'descuento' then coalesce(p_acumulable, false) else false end
  ) returning id_regla into v_id;

  if p_tipo_regla = 'margen' then
    perform sp_marcar_precio_desactualizado_by_regla(v_id);
  end if;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'regla_precio', v_id::text, 'crear',
          jsonb_build_object('nombre', p_nombre, 'tipo_regla', p_tipo_regla,
                             'tipo_valor', p_tipo_valor, 'valor', p_valor,
                             'alcance', p_alcance, 'forma_pago', p_forma_pago,
                             'prioridad', p_prioridad, 'acumulable', p_acumulable),
          p_ip);
  return v_id;
end;
$$;
