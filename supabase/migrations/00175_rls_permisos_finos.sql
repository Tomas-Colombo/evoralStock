-- 00175_rls_permisos_finos.sql
-- Policies RESTRICTIVE de SELECT por permiso para tablas de configuración,
-- proveedores, cuentas y precios.
-- ingreso_mercaderia e ingreso_mercaderia_detalle quedan fuera de esta RLS
-- (su lectura es necesaria en el núcleo de venta y SPs; el costo vive en
-- ingreso_detalle_costo con su propia policy).
--
-- OR final por tabla y caminos que justifican cada término:
--
-- 1) proveedor:
--    - inventario.ver_proveedores: /proveedores y selectores en inventario/ingresos/productos/reglas
--    - consignaciones.ver: /consignaciones y /consignaciones/nueva (listProveedoresActivos)
--    - consignaciones.crear: sp_crear_consignacion_con_items, sp_agregar_item_consignacion
--    - consignaciones.editar: sp_editar_consignacion
--    - rendiciones.ver: /rendiciones/nueva (listProveedoresActivos)
--
-- 2) cuenta_destino:
--    - precios.ver: /precios/cuentas (listCuentasDestinoPaginado)
--    - ventas.ver: /ventas/[id], /clientes/[id] (listCuentasDestino), sp_cobrar_cuota
--    - ventas.crear: /ventas/nueva, sp_registrar_venta, sp_registrar_cambio, sp_calcular_costo_cobro
--    - revendedoras.ver: /revendedoras/[id]/liquidaciones/[idLiquidacion] (listCuentasDestino)
--    - revendedoras.liquidar: sp_marcar_liquidacion_pagada
--    - reportes.ver: rf_finanzas_flujo
--
-- 3) plan_cuotas, recargo_cuotas, arancel_cobro:
--    - precios.ver: /precios/cuentas, /precios/reglas
--    - precios.crear: app/(app)/precios/actions.ts (listPlanesCuotas tras alta)
--    - precios.editar: app/(app)/precios/actions.ts (listPlanesCuotas tras edición)
--    - ventas.ver: lectura operativa en contexto de ventas/cuotas
--    - ventas.crear: /ventas/nueva y sp_calcular_costo_cobro
--
-- 4) regla_precio (además de rlsp_regla_precio_select para tipo_regla = 'margen'):
--    - precios.ver: /precios, /precios/reglas, /precios/control
--    - precios.crear: sp_create_regla_precio
--    - precios.editar: sp_extender_vigencia_regla, sp_marcar_precio_desactualizado_by_regla, sp_recalcular_precio_venta
--    - precios.eliminar: sp_baja_regla_precio
--    - ventas.crear: resolución de descuentos en sp_registrar_venta
--
-- 5) cotizacion_config:
--    - precios.ver: /precios/cotizacion (sp_get_cotizacion_vigente)
--    - precios.editar_cotizacion: sp_set_cotizacion_manual, sp_set_modo_cotizacion, sp_revaluar_costos_usd_vigentes
--    - inventario.crear: conversión USD en /inventario/ingresos/nuevo y acciones de alta/ingreso
--    - inventario.cargar_costos: conversión USD al completar costos de ingreso
--    - inventario.ver_ingresos: lectura de cotización en /inventario/ingresos/[id]
--
-- DOWN:
-- drop policy if exists rlsp_cotizacion_config_select on cotizacion_config;
-- drop policy if exists rlsp_regla_precio_acceso_select on regla_precio;
-- drop policy if exists rlsp_arancel_cobro_select on arancel_cobro;
-- drop policy if exists rlsp_recargo_cuotas_select on recargo_cuotas;
-- drop policy if exists rlsp_plan_cuotas_select on plan_cuotas;
-- drop policy if exists rlsp_cuenta_destino_select on cuenta_destino;
-- drop policy if exists rlsp_proveedor_select on proveedor;

drop policy if exists rlsp_proveedor_select on proveedor;
create policy rlsp_proveedor_select on proveedor as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('inventario', 'ver_proveedores'))
    or (select auth_tiene_permiso('consignaciones', 'ver'))
    or (select auth_tiene_permiso('consignaciones', 'crear'))
    or (select auth_tiene_permiso('consignaciones', 'editar'))
    or (select auth_tiene_permiso('rendiciones', 'ver'))
  );

drop policy if exists rlsp_cuenta_destino_select on cuenta_destino;
create policy rlsp_cuenta_destino_select on cuenta_destino as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('ventas', 'ver'))
    or (select auth_tiene_permiso('ventas', 'crear'))
    or (select auth_tiene_permiso('revendedoras', 'ver'))
    or (select auth_tiene_permiso('revendedoras', 'liquidar'))
    or (select auth_tiene_permiso('reportes', 'ver'))
  );

drop policy if exists rlsp_plan_cuotas_select on plan_cuotas;
create policy rlsp_plan_cuotas_select on plan_cuotas as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('precios', 'crear'))
    or (select auth_tiene_permiso('precios', 'editar'))
    or (select auth_tiene_permiso('ventas', 'ver'))
    or (select auth_tiene_permiso('ventas', 'crear'))
  );

drop policy if exists rlsp_recargo_cuotas_select on recargo_cuotas;
create policy rlsp_recargo_cuotas_select on recargo_cuotas as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('precios', 'crear'))
    or (select auth_tiene_permiso('precios', 'editar'))
    or (select auth_tiene_permiso('ventas', 'ver'))
    or (select auth_tiene_permiso('ventas', 'crear'))
  );

drop policy if exists rlsp_arancel_cobro_select on arancel_cobro;
create policy rlsp_arancel_cobro_select on arancel_cobro as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('precios', 'crear'))
    or (select auth_tiene_permiso('precios', 'editar'))
    or (select auth_tiene_permiso('ventas', 'ver'))
    or (select auth_tiene_permiso('ventas', 'crear'))
  );

drop policy if exists rlsp_regla_precio_acceso_select on regla_precio;
create policy rlsp_regla_precio_acceso_select on regla_precio as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('precios', 'crear'))
    or (select auth_tiene_permiso('precios', 'editar'))
    or (select auth_tiene_permiso('precios', 'eliminar'))
    or (select auth_tiene_permiso('ventas', 'crear'))
  );

drop policy if exists rlsp_cotizacion_config_select on cotizacion_config;
create policy rlsp_cotizacion_config_select on cotizacion_config as restrictive for select to authenticated
  using (
    (select auth_tiene_permiso('precios', 'ver'))
    or (select auth_tiene_permiso('precios', 'editar_cotizacion'))
    or (select auth_tiene_permiso('inventario', 'crear'))
    or (select auth_tiene_permiso('inventario', 'cargar_costos'))
    or (select auth_tiene_permiso('inventario', 'ver_ingresos'))
  );
