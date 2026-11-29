-- 00173_eliminar_usuario.sql
-- Eliminar un usuario desde Administración → Usuarios: baja lógica que lo saca
-- del listado (un mail mal escrito quedaba para siempre ensuciando la tabla).
-- La fila de usuario y todo lo que registró se conservan; solo queda
-- 'inactivo' (bloquea auth_tiene_permiso) y marcado con eliminado_at.
--
-- sp_toggle_usuario_activo deja de ver a los eliminados: si no, se podría
-- reactivar a alguien que ya no aparece en ninguna pantalla.
--
-- DOWN:
-- drop function if exists sp_eliminar_usuario(uuid, inet);
--
-- create or replace function sp_toggle_usuario_activo(
--   p_id_usuario uuid,
--   p_estado     usuario_estado,
--   p_ip         inet default null
-- ) returns void language plpgsql as $$
-- declare
--   v_tenant uuid := auth_tenant_id();
--   v_actor  uuid := auth.uid();
--   v_prev   usuario_estado;
-- begin
--   if not (select auth_tiene_permiso('administracion', 'editar')) then
--     raise exception 'no-permission' using errcode = '42501';
--   end if;
--
--   select estado_usuario into v_prev from usuario
--     where id_usuario = p_id_usuario and id_tenant = v_tenant for update;
--   if not found then
--     raise exception 'usuario-not-found' using errcode = '42704';
--   end if;
--
--   update usuario set estado_usuario = p_estado
--    where id_usuario = p_id_usuario;
--
--   insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
--   values (v_tenant, v_actor, 'usuario', p_id_usuario::text, 'cambiar_estado',
--           jsonb_build_object('estado_anterior', v_prev, 'estado_nuevo', p_estado), p_ip);
-- end $$;
--
-- alter table usuario drop column if exists eliminado_at;

alter table usuario add column eliminado_at timestamptz;

-- ─────────────────────────────────────────────────────────────────
-- sp_toggle_usuario_activo: un eliminado no existe para esta pantalla.
-- ─────────────────────────────────────────────────────────────────

create or replace function sp_toggle_usuario_activo(
  p_id_usuario uuid,
  p_estado     usuario_estado,
  p_ip         inet default null
) returns void language plpgsql as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
  v_prev   usuario_estado;
begin
  if not (select auth_tiene_permiso('administracion', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select estado_usuario into v_prev from usuario
    where id_usuario = p_id_usuario and id_tenant = v_tenant
      and eliminado_at is null
    for update;
  if not found then
    raise exception 'usuario-not-found' using errcode = '42704';
  end if;

  update usuario set estado_usuario = p_estado
   where id_usuario = p_id_usuario;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'usuario', p_id_usuario::text, 'cambiar_estado',
          jsonb_build_object('estado_anterior', v_prev, 'estado_nuevo', p_estado), p_ip);
end $$;

-- ─────────────────────────────────────────────────────────────────
-- sp_eliminar_usuario
-- ─────────────────────────────────────────────────────────────────

create or replace function sp_eliminar_usuario(
  p_id_usuario uuid,
  p_ip         inet default null
) returns void language plpgsql as $$
declare
  v_tenant uuid := auth_tenant_id();
  v_actor  uuid := auth.uid();
  v_prev   usuario_estado;
begin
  if not (select auth_tiene_permiso('administracion', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select estado_usuario into v_prev from usuario
    where id_usuario = p_id_usuario and id_tenant = v_tenant
      and eliminado_at is null
    for update;
  if not found then
    raise exception 'usuario-not-found' using errcode = '42704';
  end if;

  -- Sin esto, un admin podía dejar el tenant sin nadie que administre.
  if p_id_usuario = v_actor then
    raise exception 'no-podes-eliminarte' using errcode = 'P0001';
  end if;

  -- La revendedora sigue enlazada a este usuario; su acceso se quita desde
  -- Revendedoras, que es quien sabe desenlazarlo. Se mira el rol y no la
  -- tabla revendedora: su policy restrictiva por permiso le devuelve 0 filas
  -- a un rol con administracion.editar sin revendedoras.ver.
  if exists (
    select 1 from usuario u join rol r on r.id_rol = u.id_rol
     where u.id_usuario = p_id_usuario and r.nombre = 'Revendedora'
  ) then
    raise exception 'usuario-es-revendedora' using errcode = 'P0001';
  end if;

  update usuario
     set estado_usuario = 'inactivo',
         eliminado_at   = now()
   where id_usuario = p_id_usuario;

  insert into auditoria(id_tenant, id_usuario, entidad, entidad_id, accion, cambios, ip)
  values (v_tenant, v_actor, 'usuario', p_id_usuario::text, 'eliminar',
          jsonb_build_object('estado_anterior', v_prev), p_ip);
end $$;

grant execute on function sp_eliminar_usuario(uuid, inet) to authenticated;
