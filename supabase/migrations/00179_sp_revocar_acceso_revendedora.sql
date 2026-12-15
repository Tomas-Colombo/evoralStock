-- DOWN: drop function if exists public.sp_revocar_acceso_revendedora(uuid);

-- Revoca de forma atómica el acceso de una revendedora: desvincula
-- `revendedora.id_usuario` y pasa `usuario.estado_usuario` a `'inactivo'` en
-- la misma transacción.
--
-- Es SECURITY DEFINER porque `rlsp_usuario_update` exige `administracion.editar`
-- mientras que esta operación requiere `revendedoras.editar` (espejo de
-- `sp_enlazar_revendedora_usuario`). Valida permiso y filtra ambas escrituras
-- por `auth_tenant_id()`.
create or replace function public.sp_revocar_acceso_revendedora(
  p_id_revendedora uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant     uuid := auth_tenant_id();
  v_id_usuario uuid;
begin
  if not (select auth_tiene_permiso('revendedoras', 'editar')) then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  if v_tenant is null then
    raise exception 'no-tenant' using errcode = '42501';
  end if;

  if auth_revendedora_id() is not null then
    raise exception 'no-permission' using errcode = '42501';
  end if;

  select id_usuario into v_id_usuario
    from revendedora
   where id_revendedora = p_id_revendedora
     and id_tenant = v_tenant
   for update;

  if not found then
    raise exception 'revendedora-not-found' using errcode = 'P0002';
  end if;

  if v_id_usuario is null then
    raise exception 'sin-acceso' using errcode = '22023';
  end if;

  update revendedora
     set id_usuario = null
   where id_revendedora = p_id_revendedora
     and id_tenant = v_tenant;

  if not found then
    raise exception 'revendedora-not-found' using errcode = 'P0002';
  end if;

  update usuario
     set estado_usuario = 'inactivo'
   where id_usuario = v_id_usuario
     and id_tenant = v_tenant;

  if not found then
    raise exception 'usuario-not-found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.sp_revocar_acceso_revendedora(uuid) from public, anon;
grant execute on function public.sp_revocar_acceso_revendedora(uuid) to authenticated;
