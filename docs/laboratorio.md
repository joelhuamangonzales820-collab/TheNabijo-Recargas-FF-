# Laboratorio de pruebas — TheNabijo Store

## Disponible sin tocar producción
- El panel /laboratorio exige sesión del propietario. Su simulador es ilustrativo, sin llamadas de red (CSP connect-src 'none') ni operaciones financieras.
- Ejecutar manualmente el workflow "Validar tienda antes de publicar" en GitHub Actions. Comprueba sintaxis y regresiones SQL en SQLite en memoria.
- Las pruebas utilizan datos ficticios. Un resultado verde no certifica que Yape, MacroDroid o el proveedor hayan entregado un pedido real.

## Entorno integral antes de activar funciones financieras nuevas
Crear un proyecto de Cloudflare Pages distinto, restringido por Cloudflare Access, y una D1 nueva exclusivamente de pruebas. No reutilizar bindings, secretos, bucket de respaldos, cuentas de proveedor, webhook de MacroDroid ni bases de producción. No publicar un preview del repositorio conectado a la misma D1. Usar cuentas ficticias y proveedores simulados, sin claves de producción. Verificar la separación antes de habilitar cualquier ruta de prueba.

## Criterios de salida
1. Sesión de prueba separada, acceso administrativo restringido.
2. Pago simulado válido, duplicado, importe distinto, expiración y concurrencia.
3. Reintento seguro de entrega: no duplicar regalos.
4. Prueba de error D1/proveedor, recuperación y conciliación.
5. Para tarjetas regalo: emisión administrativa limitada, código aleatorio no recuperable, canje único mediante transacción atómica, concurrencia, caducidad, revocación previa al canje y auditoría. No aceptar códigos Yape como tarjetas.
6. Para membresías: precio, duración, beneficios, coste y consentimiento explícito; no renovar ni descontar saldo sin autorización.
7. Para atribución comercial: consentimiento cuando corresponda, no confundir visitas con compradores, limitar retención, evitar duplicar referidos.

No activar cobros nuevos ni transferir datos reales al laboratorio hasta completar estas verificaciones.
