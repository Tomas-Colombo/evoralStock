-- supabase/seeds/seed_cuenta_corriente.sql
--
-- Datos de prueba de CUENTA CORRIENTE CON PROVEEDORES para el tenant local
-- 'utopia-local' (EvoralStock).
--
-- SOLO LOCAL. Lo corre `pnpm db:seed:local` (y `pnpm db:reset:local`) después
-- de seed_dev.sql y seed_datos_prueba.sql. Nunca corre en producción.
--
-- Idempotente: marcador = ingreso con numero_remito 'SEED-CC-0001' en
-- utopia-local. Todo corre en una sola transacción, con sesión `authenticated`
-- y claims del Administrador. Al final verifica rf_cta_cte_proveedores() contra
-- las cifras esperadas y falla con raise exception si algo difiere.

begin;

do $$
declare
  v_tenant     uuid;
  v_admin      uuid;
  v_claims     text;
  v_hoy        date;
  v_cat        uuid;
  v_cta_banco  uuid;

  v_p_imp      uuid;
  v_p_tex      uuid;
  v_p_lan      uuid;
  v_p_riv      uuid;
  v_p_tal      uuid;
  v_p_mer      uuid;
  v_p_ave      uuid;

  v_ing        uuid;
  v_cargo_p2   uuid;
  v_pago_anul  uuid;
  v_prod_ave   uuid;
  v_lineas     jsonb;
  i            int;
begin
  select id_tenant into v_tenant from tenant where subdominio = 'utopia-local';
  if v_tenant is null then
    raise exception 'seed_cuenta_corriente: falta el tenant utopia-local (correr seed_dev.sql antes)';
  end if;

  if exists (
    select 1 from ingreso_mercaderia
     where id_tenant = v_tenant and numero_remito = 'SEED-CC-0001'
  ) then
    raise notice 'seed_cuenta_corriente: ya cargado (marcador SEED-CC-0001), se saltea';
    return;
  end if;

  select u.id_usuario into v_admin
    from usuario u
    join rol ro on ro.id_rol = u.id_rol
   where u.id_tenant = v_tenant and ro.nombre = 'Administrador'
   order by u.created_at
   limit 1;
  if v_admin is null then
    raise exception 'seed_cuenta_corriente: utopia-local no tiene usuario Administrador';
  end if;

  select id_categoria into v_cat
    from categoria
   where id_tenant = v_tenant and activa
   order by nombre
   limit 1;
  if v_cat is null then
    raise exception 'seed_cuenta_corriente: falta al menos una categoría activa';
  end if;

  select id_cuenta_destino into v_cta_banco
    from cuenta_destino
   where id_tenant = v_tenant and activo and tipo in ('banco', 'billetera_virtual')
   order by nombre
   limit 1;
  if v_cta_banco is null then
    select id_cuenta_destino into v_cta_banco
      from cuenta_destino
     where id_tenant = v_tenant and activo
     order by nombre
     limit 1;
  end if;

  v_claims := json_build_object(
    'sub', v_admin, 'tenant_id', v_tenant, 'role', 'authenticated'
  )::text;
  perform set_config('request.jwt.claims', v_claims, true);
  set local role authenticated;
  v_hoy := fn_hoy_tenant();

  -- ── Proveedores ─────────────────────────────────────────────────────
  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Importadora del Plata', 'mayorista', '11-5555-0301', 'ventas@importadoradelplata.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_imp;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Textil San Martín', 'mayorista', '11-5555-0302', 'ventas@textilsanmartin.example.com', 60, 'Seed cuenta corriente')
  returning id_proveedor into v_p_tex;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Confecciones Lanús', 'mayorista', '11-5555-0303', 'ventas@confeccioneslanus.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_lan;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Calzados Rivera', 'mayorista', '11-5555-0304', 'ventas@calzadosrivera.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_riv;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Taller Viejo', 'mayorista', '11-5555-0305', 'contacto@tallerviejo.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_tal;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Mercería Once', 'mayorista', '11-5555-0306', 'ventas@merceriaonce.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_mer;

  insert into proveedor (id_tenant, nombre, tipo, telefono, email, dias_rotacion, notas)
  values (v_tenant, 'Distribuidora Avellaneda', 'mayorista', '11-5555-0307', 'ventas@distribuidoraavellaneda.example.com', 30, 'Seed cuenta corriente')
  returning id_proveedor into v_p_ave;

  -- ── Condiciones habituales ──────────────────────────────────────────
  perform sp_set_condicion_proveedor(v_p_imp, 'cuenta_corriente', 30, 'USD', null);
  perform sp_set_condicion_proveedor(v_p_tex, 'cuenta_corriente', 60, 'ARS', null);
  perform sp_set_condicion_proveedor(v_p_lan, 'cuenta_corriente', null, 'ARS', null);
  perform sp_set_condicion_proveedor(v_p_riv, 'cuenta_corriente', null, 'ARS', null);

  -- ── a) Importadora del Plata ────────────────────────────────────────
  -- CC-0001, -45: 10 u a US$ 20, cotización 1500, vence -15
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_imp, 'compra', 'SEED-CC-0001', 1,
    (((v_hoy - 45)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'USD', v_hoy - 15, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Camisa Lino Importada',
    'costoUnitario', 30000, 'costoOriginalUsd', 20,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'M', 'cantidad', 10))
  ));
  perform sp_importar_remito(v_ing, 'USD', v_lineas, null, 1500, v_hoy - 45);
  perform sp_confirmar_ingreso(v_ing, null);

  -- Pago -20: entrega $ 150.000, deuda USD, cotización 1500, a cuenta
  perform sp_registrar_pago_proveedor(
    v_p_imp, v_hoy - 20, 'USD', 'ARS', 150000, 1500,
    'transferencia', v_cta_banco, 'TRF-CC-001', null, gen_random_uuid(), null
  );

  -- CC-0002, -10: 4 u a US$ 50, vence +20
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_imp, 'compra', 'CC-0002', 1,
    (((v_hoy - 10)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'USD', v_hoy + 20, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Tapado Paño Importado',
    'costoUnitario', 75000, 'costoOriginalUsd', 50,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'L', 'cantidad', 4))
  ));
  perform sp_importar_remito(v_ing, 'USD', v_lineas, null, 1500, v_hoy - 10);
  perform sp_confirmar_ingreso(v_ing, null);

  -- CC-0003, -8: 2 u a $ 15.000, ARS, vence +22
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_imp, 'compra', 'CC-0003', 1,
    (((v_hoy - 8)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', v_hoy + 22, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Sweater Merino Importado',
    'costoUnitario', 15000,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'S', 'cantidad', 2))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  -- CC-0004, -2: USD, 3 u SIN costo, vence +28
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_imp, 'compra', 'CC-0004', 1,
    (((v_hoy - 2)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'USD', v_hoy + 28, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Blazer Sastrero Importado',
    'partes', jsonb_build_array(jsonb_build_object('talle', 'M', 'cantidad', 3))
  ));
  perform sp_importar_remito(v_ing, 'USD', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  -- ── b) Textil San Martín ────────────────────────────────────────────
  -- CC-0005, -70, dos partes con el mismo remito: parte 1 (10 u x $ 12.000), vence -10
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_tex, 'compra', 'CC-0005', 1,
    (((v_hoy - 70)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', v_hoy - 10, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Pantalón Gabardina San Martín',
    'costoUnitario', 12000,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'M', 'cantidad', 10))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  -- parte 2 (5 u x $ 8.000), vence -10
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_tex, 'compra', 'CC-0005', 2,
    (((v_hoy - 70)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', v_hoy - 10, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Remera Algodón San Martín',
    'costoUnitario', 8000,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'L', 'cantidad', 5))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  select id_cargo into v_cargo_p2
    from cargo_proveedor
   where id_tenant = v_tenant and id_ingreso = v_ing;

  -- Pago -30 de $ 40.000 dirigido al cargo de la parte 2
  perform sp_registrar_pago_proveedor(
    v_p_tex, v_hoy - 30, 'ARS', 'ARS', 40000, null,
    'efectivo', null, 'REC-CC-002', v_cargo_p2, gen_random_uuid(), null
  );

  -- CC-0006, -5: 6 u a $ 15.000, vence +55
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_tex, 'compra', 'CC-0006', 1,
    (((v_hoy - 5)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', v_hoy + 55, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Buzo Frisa San Martín',
    'costoUnitario', 15000,
    'partes', jsonb_build_array(jsonb_build_object('talle', 'L', 'cantidad', 6))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  -- Pago -4 de $ 5.000, anulado con motivo "Cargado por error"
  v_pago_anul := sp_registrar_pago_proveedor(
    v_p_tex, v_hoy - 4, 'ARS', 'ARS', 5000, null,
    'tarjeta_debito', null, 'DEB-CC-003', null, gen_random_uuid(), null
  );
  perform sp_anular_pago_proveedor(v_pago_anul, 'Cargado por error', null);

  -- ── c) Confecciones Lanús ───────────────────────────────────────────
  perform sp_registrar_saldo_inicial_proveedor(
    v_p_lan, 'ARS', 80000, v_hoy - 60, null, null
  );

  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_lan, 'compra', 'CC-0007', 1,
    (((v_hoy - 3)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', null, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Pollera Plisada Lanús',
    'partes', jsonb_build_array(jsonb_build_object('talle', 'S', 'cantidad', 4))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  -- ── d) Calzados Rivera ──────────────────────────────────────────────
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_riv, 'compra', 'CC-0008', 1,
    (((v_hoy - 30)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', null, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Bota Cuero Rivera',
    'costoUnitario', 10000,
    'partes', jsonb_build_array(jsonb_build_object('talle', '38', 'cantidad', 5))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  perform sp_registrar_pago_proveedor(
    v_p_riv, v_hoy - 10, 'ARS', 'ARS', 60000, null,
    'transferencia', v_cta_banco, 'TRF-CC-004', null, gen_random_uuid(), null
  );

  -- ── e) Taller Viejo ─────────────────────────────────────────────────
  perform sp_registrar_saldo_inicial_proveedor(
    v_p_tal, 'ARS', 25000, v_hoy - 40, v_hoy - 5, null
  );
  update proveedor
     set activo = false
   where id_tenant = v_tenant and id_proveedor = v_p_tal;

  -- ── f) Mercería Once ────────────────────────────────────────────────
  insert into ingreso_mercaderia (
    id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
    fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
  ) values (
    v_tenant, v_p_mer, 'compra', 'CC-0009', 1,
    (((v_hoy - 25)::text || ' 12:00:00-03:00')::timestamptz),
    'cuenta_corriente', 'ARS', null, 'Seed CC', v_admin
  ) returning id_ingreso into v_ing;

  v_lineas := jsonb_build_array(jsonb_build_object(
    'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Set Botones y Cierres Once',
    'costoUnitario', 10000,
    'partes', jsonb_build_array(jsonb_build_object('talle', null, 'cantidad', 3))
  ));
  perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
  perform sp_confirmar_ingreso(v_ing, null);

  perform sp_registrar_pago_proveedor(
    v_p_mer, v_hoy - 12, 'ARS', 'ARS', 30000, null,
    'tarjeta_debito', null, 'DEB-CC-005', null, gen_random_uuid(), null
  );

  -- ── g) Distribuidora Avellaneda (30 facturas CC-0101..CC-0130) ───────
  for i in 1..30 loop
    insert into ingreso_mercaderia (
      id_tenant, id_proveedor, tipo_ingreso, numero_remito, numero_parte,
      fecha, condicion_pago, moneda, fecha_vencimiento, observaciones, id_usuario_alta
    ) values (
      v_tenant, v_p_ave, 'compra', 'CC-' || lpad((100 + i)::text, 4, '0'), 1,
      (((v_hoy - (91 - i))::text || ' 12:00:00-03:00')::timestamptz),
      'cuenta_corriente', 'ARS', null, 'Seed CC paginación', v_admin
    ) returning id_ingreso into v_ing;

    if i = 1 then
      v_lineas := jsonb_build_array(jsonb_build_object(
        'esNuevo', true, 'idCategoria', v_cat, 'nombre', 'Medias Pack Avellaneda',
        'costoUnitario', 10000,
        'partes', jsonb_build_array(jsonb_build_object('talle', null, 'cantidad', 1))
      ));
    else
      v_lineas := jsonb_build_array(jsonb_build_object(
        'esNuevo', false, 'idProducto', v_prod_ave, 'nombre', 'Medias Pack Avellaneda',
        'costoUnitario', 10000,
        'partes', jsonb_build_array(jsonb_build_object('talle', null, 'cantidad', 1))
      ));
    end if;

    perform sp_importar_remito(v_ing, 'ARS', v_lineas, null, null, null);
    perform sp_confirmar_ingreso(v_ing, null);

    if i = 1 then
      select d.id_producto into v_prod_ave
        from ingreso_mercaderia_detalle d
       where d.id_tenant = v_tenant and d.id_ingreso = v_ing
       limit 1;
    end if;
  end loop;

  perform sp_registrar_pago_proveedor(
    v_p_ave, v_hoy - 15, 'ARS', 'ARS', 100000, null,
    'efectivo', null, 'EFE-CC-006', null, gen_random_uuid(), null
  );

  -- Recalcular precio de venta para los productos con costo cargados en este seed
  perform sp_recalcular_precio_venta(d.id_producto, null)
     from (
       select distinct dt.id_producto
         from ingreso_mercaderia_detalle dt
         join ingreso_mercaderia im on im.id_ingreso = dt.id_ingreso
         join costo_producto cp on cp.id_producto = dt.id_producto and cp.id_tenant = v_tenant
        where im.id_tenant = v_tenant
          and (im.numero_remito = 'SEED-CC-0001' or im.numero_remito like 'CC-%')
     ) d;

  reset role;
  raise notice 'seed_cuenta_corriente: carga completa OK';
end $$;

-- ── Verificación contra la tabla esperada ─────────────────────────────
do $$
declare
  v_tenant  uuid;
  v_admin   uuid;
  v_claims  text;
  v_esp     record;
  v_real    record;
  v_tot_ars numeric := 0;
  v_ven_ars numeric := 0;
  v_sv_ars  bigint := 0;
  v_tot_usd numeric := 0;
  v_ven_usd numeric := 0;
  v_sv_usd  bigint := 0;
begin
  select id_tenant into v_tenant from tenant where subdominio = 'utopia-local';
  select u.id_usuario into v_admin
    from usuario u
    join rol ro on ro.id_rol = u.id_rol
   where u.id_tenant = v_tenant and ro.nombre = 'Administrador'
   order by u.created_at
   limit 1;

  v_claims := json_build_object(
    'sub', v_admin, 'tenant_id', v_tenant, 'role', 'authenticated'
  )::text;
  perform set_config('request.jwt.claims', v_claims, true);
  set local role authenticated;

  for v_esp in
    select * from (values
      ('Importadora del Plata',    'USD',    300::numeric,    100::numeric, 1::bigint),
      ('Importadora del Plata',    'ARS',  30000::numeric,      0::numeric, 0::bigint),
      ('Textil San Martín',        'ARS', 210000::numeric, 120000::numeric, 0::bigint),
      ('Confecciones Lanús',       'ARS',  80000::numeric,      0::numeric, 1::bigint),
      ('Calzados Rivera',          'ARS', -10000::numeric,      0::numeric, 0::bigint),
      ('Taller Viejo',             'ARS',  25000::numeric,  25000::numeric, 0::bigint),
      ('Mercería Once',            'ARS',      0::numeric,      0::numeric, 0::bigint),
      ('Distribuidora Avellaneda', 'ARS', 200000::numeric,      0::numeric, 0::bigint)
    ) as t(nombre, moneda, saldo, vencido, sin_valorizar)
  loop
    select r.saldo, r.vencido, r.sin_valorizar
      into v_real
      from rf_cta_cte_proveedores() r
     where r.nombre = v_esp.nombre and r.moneda = v_esp.moneda;

    if not found then
      raise exception 'seed_cuenta_corriente verificación: falta fila para % (%)', v_esp.nombre, v_esp.moneda;
    end if;

    if v_real.saldo <> v_esp.saldo
       or v_real.vencido <> v_esp.vencido
       or v_real.sin_valorizar <> v_esp.sin_valorizar then
      raise exception 'seed_cuenta_corriente verificación: % (%) esperado (%/ % / %) distinto de real (% / % / %)',
        v_esp.nombre, v_esp.moneda,
        v_esp.saldo, v_esp.vencido, v_esp.sin_valorizar,
        v_real.saldo, v_real.vencido, v_real.sin_valorizar;
    end if;
  end loop;

  select coalesce(sum(saldo) filter (where moneda = 'ARS'), 0),
         coalesce(sum(vencido) filter (where moneda = 'ARS'), 0),
         coalesce(sum(sin_valorizar) filter (where moneda = 'ARS'), 0),
         coalesce(sum(saldo) filter (where moneda = 'USD'), 0),
         coalesce(sum(vencido) filter (where moneda = 'USD'), 0),
         coalesce(sum(sin_valorizar) filter (where moneda = 'USD'), 0)
    into v_tot_ars, v_ven_ars, v_sv_ars, v_tot_usd, v_ven_usd, v_sv_usd
    from rf_cta_cte_proveedores();

  if v_tot_ars <> 535000 or v_ven_ars <> 145000 or v_sv_ars <> 1
     or v_tot_usd <> 300 or v_ven_usd <> 100 or v_sv_usd <> 1 then
    raise exception 'seed_cuenta_corriente verificación TOTALES: ARS (% / % / %) USD (% / % / %)',
      v_tot_ars, v_ven_ars, v_sv_ars, v_tot_usd, v_ven_usd, v_sv_usd;
  end if;

  reset role;
  raise notice 'seed_cuenta_corriente: verificación OK (ARS 535000/145000/1, USD 300/100/1)';
end $$;

commit;
