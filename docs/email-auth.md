# Acceso con correo y contraseña

El acceso de Google conserva su comportamiento y los IDs originales de clientes. El acceso nuevo permite registrar por correo verificado y entrar con correo o alias y contraseña. Las cuentas administrativas siguen entrando solo por Google. El registro y recuperación con celular se mantienen pendientes hasta seleccionar un proveedor de códigos de celular.

## Configuración en Cloudflare Pages
- Usar una clave de Resend limitada a **Sending access** y al dominio verificado **thenabijostore.com**.
- Guardarla únicamente como secreto `RESEND_API_KEY` de la aplicación de Pages; nunca incluirla en repositorio o JS público.
- Remitente: `TheNabijoStore <seguridad@thenabijostore.com>`.
- Las tablas D1 se crean en forma aditiva, sin reemplazar perfiles, compras o billeteras.
- Límite de 80 correos de autenticación al día, 5 por dirección por hora, 60 s entre reenvíos y 5 intentos por código. Los códigos vencen después de 5 minutos.
- La recuperación cambia la versión de contraseña e invalida las sesiones iniciadas con la contraseña anterior.
- Google conserva el ID de clientes existentes. Una cuenta recién creada por correo puede vincularse mediante el mismo correo verificado por Google; ante identidades ambiguas, no se fusionan cuentas.
- Si la clave no está configurada, Google sigue funcionando y los envíos de correo devuelven un aviso de servicio no disponible.

## Pruebas
```sh
node --experimental-default-type=module --test scripts/test-email-auth.mjs
```
Se usa SQLite en memoria y un proveedor simulado: no envía mensajes ni toca saldos reales. Tras publicar, comprobar con una cuenta de prueba el envío, el código, el inicio de sesión y la recuperación; no introducir una contraseña de prueba en el repositorio.

## Seguridad y avisos transaccionales
- Cambio de contraseña autenticado: solicita la contraseña actual, rota la versión de credenciales y conserva la cuenta. Las sesiones de contraseña anteriores dejan de ser válidas.
- Verificación opcional en dos pasos para clientes con contraseña configurada: TOTP RFC 6238, 30 segundos, una clave única cifrada con AES-GCM (clave derivada del secreto de sesión), protección de repetición y límite de intentos. Funciona al ingresar por contraseña y por Google; la activación invalida sesiones anteriores. Se configura manualmente en una aplicación autenticadora, no utiliza SMS ni correo. Ocho códigos de recuperación de un solo uso se muestran una vez y se guardan como HMAC. No se puede desactivar por un simple restablecimiento de contraseña. La desactivación requiere contraseña y código, y rota la versión de sesión. El administrador mantiene su acceso Google.
- Avisos de compra (pago confirmado, no promesa de entrega) y recarga de billetera/abonos administrativos: se consultan registros nuevos y confirmados del historial común, sin tocar pagos, saldos ni estados. La cola se ejecuta después del manejo de las solicitudes relevantes y también cuando el monitor existente consulta el estado de sesión. No se envían mensajes masivos de pedidos anteriores a la activación, ni pedidos pendientes. Se utiliza una clave idempotente por transacción y una reserva transaccional en D1; las respuestas ambiguas se reintentan dentro de 23 horas con la misma clave. Las transacciones nuevas se consideran hasta 7 días.
- Presupuesto diario conjunto de 95 solicitudes de correo; avisos de transacciones solamente mientras el total diario sea inferior a 65 (se reservan 30 para verificación/recuperación). Las notificaciones pueden retrasarse por límites del proveedor o fallos de envío. No se cambia el plan de Resend ni se habilita el envío comercial. No se cobra al cliente por el correo.
- Pruebas aisladas: `node --test scripts/test-email-auth.mjs scripts/test-transactional-mail.mjs` (en Node 22 añadir `--experimental-default-type=module`). No se utilizan proveedores, claves ni datos reales.

## Primera contraseña obligatoria después de Google
- La devolución de OAuth verifica el correo y conserva el identificador de cliente. Si el cliente no tiene contraseña para ese correo, NO se emite la sesión normal: únicamente se emite una prueba firmada de configuración, HttpOnly, de 15 minutos, con identidad anidada que no es una sesión de compra. Si ya tenía 2 pasos, debe completarlos primero.
- La pantalla de configuración pide contraseña y confirmación. No envía otro código de correo porque Google verificó esa identidad. Solo la prueba restringida puede crear la primera contraseña sin código, y solo para su propio correo verificado. No sobrescribe una contraseña ya configurada.
- Una vez guardada, se emite la sesión normal. Si falta el alias, se dirige al perfil; si existe, se vuelve al inicio. Las cuentas administrativas mantienen ingreso por Google y el acceso completo de clientes que ya tienen contraseña no cambia.
- Se retira la opción "Ahora no". Las sesiones de Google anteriores al despliegue se detectan en inicio/perfil y completan el flujo de correo existente; el próximo inicio de sesión usa la configuración obligatoria nueva.
