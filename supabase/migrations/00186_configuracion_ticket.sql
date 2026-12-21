-- 00186_configuracion_ticket.sql
-- UP: `sp_set_ticket_ancho_mm` guarda por tenant el ancho del rollo en el que se
--     imprime el ticket de venta (58 u 80 mm) en `configuracion`
--     (`ventas`/`ticket_ancho_mm`). Sin fila, la app usa 80.
-- DOWN:
-- drop function if exists sp_set_ticket_ancho_mm(integer, inet);
-- delete from configuracion where seccion = 'ventas' and clave = 'ticket_ancho_mm';

create or replace function sp_set_ticket_ancho_mm(
  p_ancho_mm integer,
  p_ip       inet default null
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
begin
  if not (select auth_tiene_permiso('administracion', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if p_ancho_mm is null or p_ancho_mm not in (58, 80) then
    raise exception 'ticket-ancho-invalido' using errcode = '22023';
  end if;

  insert into configuracion (id_tenant, seccion, clave, valor, tipo)
  values (v_tenant, 'ventas', 'ticket_ancho_mm', to_jsonb(p_ancho_mm), 'number')
  on conflict (id_tenant, seccion, clave)
  do update set valor = excluded.valor, tipo = excluded.tipo;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'configuracion', 'ventas:ticket_ancho_mm', 'actualizar',
          jsonb_build_object('ticket_ancho_mm', p_ancho_mm), p_ip);
end;
$$;

revoke all on function sp_set_ticket_ancho_mm(integer, inet) from public, anon;
grant execute on function sp_set_ticket_ancho_mm(integer, inet) to authenticated;
