# Sincronización independiente de entregas
El Worker `thenabijo-ciru-sync` consulta cada minuto. De forma predeterminada solo concilia pedidos existentes: no registra pagos, no crea pedidos en proveedores, no vuelve a enviar recargas y no modifica saldos manualmente.
- El workflow **Activar temporizador CiruStore** utiliza los secretos de despliegue existentes de Cloudflare y genera, si falta, un secreto independiente aleatorio sin mostrarlo. Primero valida el despliegue de la revisión actual y no sobrescribe otros secretos.
- El token de despliegue necesita Pages Write y Workers Scripts Write en la cuenta. Si carece de permiso, el workflow se detiene y el panel conserva la indicación real de estado.
- Puede ejecutarse manualmente desde Actions. Si `CIRU_SYNC_SECRET` no está guardado también en GitHub Actions, cada ejecución de activación genera una nueva credencial para Pages y el Worker; ninguna se publica.
- El cron puede demorar hasta 15 minutos en propagarse. Comprueba **Sincronizador 24/7** y **Sincronización de respaldo** en el Centro de operaciones.
- MacroDroid sigue conciliando pedidos y, cuando el cron no presenta una ejecución reciente, comprueba alertas y push con una frecuencia limitada.
- La recuperación de envíos por el cron es optativa únicamente con `CIRU_CRON_RECOVERY=true`; una referencia incierta nunca se vuelve a enviar.
- Los pedidos con prueba incompleta permanecen en revisión. Los costos desconocidos no se estiman ni cuentan en el margen documentado.
