-- 00201_alta_proveedor_con_condicion.sql
-- Alta de proveedor con su condición habitual en una sola transacción. En dos
-- llamadas, si fallaba la segunda quedaba el proveedor creado sin su condición y
-- reintentar lo duplicaba.
--
-- DOWN:
-- drop function if exists sp_crear_proveedor(text, tipo_proveedor, text, text, text, integer, text, text, integer, text, inet);

-- `p_condicion` null = sin condición habitual (los ingresos proponen contado en pesos).
create or replace function sp_crear_proveedor(
  p_nombre        text,
  p_tipo          tipo_proveedor,
  p_telefono      text default null,
  p_email         text default null,
  p_cuit          text default null,
  p_dias_rotacion integer default null,
  p_notas         text default null,
  p_condicion     text default null,
  p_plazo_dias    integer default null,
  p_moneda        text default 'ARS',
  p_ip            inet default null
) returns uuid
language plpgsql
security invoker
set search_path = public, extensions, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_id     uuid := gen_random_uuid();
begin
  if not (select auth_tiene_permiso('inventario', 'crear')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  insert into proveedor (
    id_proveedor, id_tenant, nombre, tipo, telefono, email, cuit, dias_rotacion, notas
  ) values (
    v_id, v_tenant, p_nombre, p_tipo, p_telefono, p_email, p_cuit, p_dias_rotacion, p_notas
  );

  -- Valida permiso `cuenta_corriente.editar`, módulo, plazo y moneda.
  if p_condicion is not null then
    perform sp_set_condicion_proveedor(v_id, p_condicion, p_plazo_dias, p_moneda, p_ip);
  end if;

  return v_id;
end;
$$;

revoke all on function sp_crear_proveedor(text, tipo_proveedor, text, text, text, integer, text, text, integer, text, inet) from public, anon;
grant execute on function sp_crear_proveedor(text, tipo_proveedor, text, text, text, integer, text, text, integer, text, inet) to authenticated;
