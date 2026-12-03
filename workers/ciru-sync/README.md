# Sincronización de entrega autónoma
El Worker thenabijo-ciru-sync ejecuta una consulta cada minuto. No registra pagos, no crea pedidos en CiruStore, no modifica saldos manualmente. Requiere el secreto independiente CIRU_SYNC_SECRET (mínimo 32 caracteres aleatorios).
1. En Cloudflare Pages > thenabijo > Settings > Variables and Secrets, guardar CIRU_SYNC_SECRET como Secret en producción y volver a desplegar Pages.
2. En GitHub > Settings > Secrets and variables > Actions, guardar el mismo valor en CIRU_SYNC_SECRET. No compartir el valor en chats ni guardarlo en el repositorio.
3. En Actions > Activar temporizador CiruStore > Run workflow. El token de Cloudflare debe tener permisos Workers Scripts Edit en la cuenta.
4. En el panel CiruStore, verificar la fecha de la última ejecución, las consultas y entregas. El cron puede tardar hasta 15 minutos en propagarse.
El botón manual sigue disponible para contingencias. El heartbeat existente de MacroDroid también procesa la cola, con la misma protección contra concurrencia. No hay reenvíos por parte del cron.
