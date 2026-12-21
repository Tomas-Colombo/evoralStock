-- 00187_cierre_automatico_consignacion_revendedora.sql
-- UP: una consignación de revendedora se cierra sola cuando no le queda ninguna
--     prenda por entregar ni en poder de la revendedora, sea porque se vendió,
--     se devolvió o se dio de baja. Antes había que tocar "Cerrar lote" a mano
--     y quedaban abiertas y vacías.
--     Va en un trigger del detalle, y no en cada sp_*, para que valga igual en
--     la venta del local, la del portal, el cambio y la devolución. La
--     reapertura al anular o cambiar ya existe (00183).
--     También cierra las que hoy están abiertas y vacías.
-- DOWN:
-- NOTE: no reabre las consignaciones que se cerraron solas: están vacías.
-- drop trigger if exists consignacion_revendedora_detalle_cierre on consignacion_revendedora_detalle;
-- drop function if exists interno.tg_cerrar_consignacion_revendedora_vacia();

create or replace function interno.tg_cerrar_consignacion_revendedora_vacia()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_estado estado_consignacion_revendedora;
begin
  -- El lock va antes de contar: dos ventas simultáneas de las dos últimas
  -- prendas verían cada una la prenda de la otra y ninguna cerraría.
  select estado into v_estado
    from consignacion_revendedora
   where id_consignacion_revendedora = new.id_consignacion_revendedora
     and id_tenant = new.id_tenant
     for update;

  if v_estado is distinct from 'abierta' then
    return null;
  end if;

  if exists (
    select 1
      from consignacion_revendedora_detalle
     where id_consignacion_revendedora = new.id_consignacion_revendedora
       and id_tenant = new.id_tenant
       and estado_detalle in ('pendiente', 'en_poder')
  ) then
    return null;
  end if;

  update consignacion_revendedora
     set estado = 'cerrada',
         fecha_cierre = now()
   where id_consignacion_revendedora = new.id_consignacion_revendedora
     and id_tenant = new.id_tenant;

  -- auditoria.id_usuario es obligatorio: sin sesión (service_role) no hay a
  -- quién atribuirlo.
  if auth.uid() is not null then
    insert into auditoria (id_tenant, id_usuario, entidad, entidad_id, accion, cambios)
    values (
      new.id_tenant, auth.uid(), 'consignacion_revendedora',
      new.id_consignacion_revendedora::text, 'cerrar',
      jsonb_build_object('automatico', true)
    );
  end if;

  return null;
end;
$$;

revoke all on function interno.tg_cerrar_consignacion_revendedora_vacia() from public, anon;

drop trigger if exists consignacion_revendedora_detalle_cierre on consignacion_revendedora_detalle;
create trigger consignacion_revendedora_detalle_cierre
  after update of estado_detalle on consignacion_revendedora_detalle
  for each row
  when (
    old.estado_detalle in ('pendiente', 'en_poder')
    and new.estado_detalle not in ('pendiente', 'en_poder')
  )
  execute function interno.tg_cerrar_consignacion_revendedora_vacia();

update consignacion_revendedora c
   set estado = 'cerrada',
       fecha_cierre = now()
 where c.estado = 'abierta'
   and c.confirmada
   and exists (
     select 1 from consignacion_revendedora_detalle d
      where d.id_consignacion_revendedora = c.id_consignacion_revendedora
   )
   and not exists (
     select 1 from consignacion_revendedora_detalle d
      where d.id_consignacion_revendedora = c.id_consignacion_revendedora
        and d.estado_detalle in ('pendiente', 'en_poder')
   );
