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
