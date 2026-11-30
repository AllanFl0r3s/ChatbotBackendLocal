# Compras ficticias de las cinco pulperías de S01

Preparado y probado localmente el 30/11/2026. No aplicado en Azure por el agente.

Ejecutar completo `database/academic/016_compras_demo_S01.sql` en la base **DW_ISTMA** académica. Requiere las migraciones 013 y 015. La carga registra la versión 16 dentro de una transacción con bloqueo y no vuelve a insertar ventas al repetirla.

La muestra añade diez registros de venta, dos por pulpería, fechados el 28 y 29 de noviembre de 2026. Usa productos activos del catálogo ficticio y el vendedor S01. Los precios y el impuesto fijo del 15% son exclusivamente ejemplos de demostración, sin validez comercial. No crea facturas, modifica stock, cartera, cobros ni cuentas.

| Código | Pulpería | Monto agregado | Cantidad agregada |
|---|---|---:|---:|
| CLI-001 | La Bendición | L 3,036.00 | 132 |
| CLI-002 | El Ahorro | L 3,841.00 | 224 |
| CLI-003 | Doña Rosa | L 6,049.00 | 44 |
| CLI-004 | El Buen Vecino | L 5,471.70 | 336 |
| CLI-005 | La Esperanza | L 1,690.50 | 78 |

Total agregado: **L 20,088.20**, **814 unidades registradas**, diez registros. Las cantidades no se convierten a cajas o litros. Si existían otras compras, el tablero las sumará también.

Después de la carga, entrar con una cuenta asignada a S01 y consultar **Métricas → noviembre de 2026**. Por monto, la muestra encabeza CLI-003; por cantidad, CLI-004. No requiere recompilar ni desplegar el código. El cambio también aparecerá en las consultas de ventas e historial que leen estas tablas.

Prueba: `node --test test/compras-demo-s01.integration.cjs`, con las variables CI_SQL_USER y CI_SQL_PASSWORD del fixture local. Se comprobó la marca de propiedad de DW_ISTMA_WEEK7_CI, la repetición sin duplicados y ambos rankings a través de MetricsService y SQL real.
