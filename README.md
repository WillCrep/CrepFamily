# CrepFamily

Base de una API compartida para varias aplicaciones, con una interfaz web estática mínima.

## Estructura y Azure Static Web Apps

- **App location:** `web`
- **API location:** `api`
- **Output location:** vacío (la web no requiere compilación)

La API usa Azure Functions v4 con Node.js 22. El runtime se fija en `web/staticwebapp.config.json`. Las rutas compartidas y versionadas se publican bajo `/api/v1`; por ejemplo `POST /api/v1/auth/login`. Se conservan alias `/api/bnk/auth/*` para compatibilidad con el cliente Flutter actual.

## Integración con la base BNK existente

Las tablas `BnkUsers`, `BnkHouseholds`, `BnkHouseholdMembers` y `BnkUserTokens` son la fuente de verdad; no se crean duplicados. `BnkUserTokens.Token` guarda los hashes SHA-256 de los nuevos refresh tokens y `TokenFamilyId` permite detectar reutilización. Las invitaciones usan `BnkHouseholdInvitations`; `BnkHouseholds.InviteCode` deja de almacenar códigos.

Se reutilizan las tablas existentes, el login verifica el formato legado PBKDF2-SHA256 (100.000 iteraciones) y luego migra ese hash a scrypt. Los scripts de autenticación se ejecutaron en este orden: `001-create-bnk-household-invitations.sql`, `002-add-bnk-token-family.sql`, `003-retire-bnk-legacy-invite-codes.sql`. El segundo revocó las sesiones previas; el tercero invalidó los códigos antiguos en texto plano.

## Funcionalidad inicial

- Registro e inicio de sesión compartidos y versionados, compatibles con el contrato móvil existente (`accessToken`, `refreshToken` y el encabezado `x-access-token`).
- Tokens de acceso JWT HS256 de 15 minutos y refresh tokens aleatorios de 30 días, rotados al renovar y revocados al cerrar sesión.
- Contraseñas derivadas con `scrypt`; los refresh tokens se guardan solo como hashes.
- Creación de hogares durante el registro y gestión de invitaciones mediante `POST /api/v1/households/{householdId}/invitations` y `DELETE /api/v1/households/{householdId}/invitations/{invitationId}`. Solo administradores/propietarios pueden emitirlas o revocarlas.
- Consulta de hogares del usuario con `GET /api/v1/households`.
- La web mantiene el token de acceso solo en memoria; el refresh token se transporta en una cookie `HttpOnly`, `Secure` y `SameSite`.
- `GET /api/health` no consulta SQL, para que las comprobaciones de disponibilidad no consuman recursos de la base de datos.

La API financiera añade cuentas y transacciones en `CF_FinanceAccounts` y `CF_FinanceTransactions`; se reutilizan `BnkCategories` y, en la fase de presupuestos, `BnkBudgets`. Hay lecturas paginadas, upserts identificados por UUID de cliente, control de concurrencia mediante `rowversion`, lecturas incrementales con `afterVersion` y borrado lógico. Los activos y sus tablas relacionadas se describen en las migraciones `005` y `008`.

- `GET` / `POST /api/v1/finance/accounts`
- `DELETE /api/v1/finance/accounts/{clientId}` con JSON `{"version":"<rowversion base64>"}`
- `GET` / `POST /api/v1/finance/transactions`
- `DELETE /api/v1/finance/transactions/{clientId}` con el mismo formato de versión

Los `POST` reciben el modelo local y requieren `clientId` UUID estable; en actualizaciones también requieren `version`. Las lecturas aceptan `page`, `pageSize` (máximo 100) y, para sincronizar, `afterVersion`; cuando se envía un cursor, incluyen tombstones por defecto y devuelven `nextVersion`. Un conflicto de versión responde HTTP 409, sin sobrescribir silenciosamente el cambio de otro dispositivo.

La migración `005-create-cf-finance-supporting.sql` crea las tablas de bienes, suscripciones, metas de ahorro, deudas personales, repartos y liquidaciones del hogar, cronogramas de pago de tarjetas y métodos de transacción. La migración `006-create-cf-finance-account-types.sql` agrega tipos de cuenta personalizados por usuario; los cinco tipos predeterminados permanecen como catálogo local. La migración `007-create-cf-finance-household-profiles.sql` agrega perfiles compartidos de miembros locales, vinculados de forma segura al usuario BNK autenticado cuando corresponda. Sus rutas son `GET`/`POST /api/v1/finance/households/{householdId}/members` y borrado lógico `DELETE /api/v1/finance/households/{householdId}/members/{clientId}`. La migración `008-sync-asset-locations-and-history.sql` agrega los campos de ubicación y compra de bienes, además de ubicaciones, ambientes e historial de movimientos sincronizables. Los catálogos se comparten dentro del hogar y el historial sigue el alcance del bien. Las rutas autenticadas `GET`/`POST` y borrado lógico `DELETE /{clientId}` cubren los recursos financieros de `005`, `006` y `008`. Las entidades usan `clientId` UUID, `version` para concurrencia, paginación limitada y tombstones en lecturas incrementales.

## Requisito offline de la app financiera

La app Flutter existente usa SQLite en el dispositivo y debe seguir funcionando sin conexión. SQLite sigue siendo el almacenamiento de trabajo; la API es opcional y no se consulta al abrir la app. En Configuración, la persona vincula explícitamente el hogar local con uno cloud y después inicia cada sincronización manualmente. El adaptador conserva los datos locales, asigna UUID estables, lleva versiones/cursor incrementales y encola borrados; los fallos y conflictos permanecen visibles como sincronización pendiente, sin reemplazar registros locales.

Para finanzas se reutilizan exclusivamente las tablas BNK ya identificadas (`BnkUsers`, `BnkUserTokens`, `BnkHouseholds`, `BnkHouseholdMembers`, `BnkCategories` y `BnkBudgets`). Las tablas de otros sistemas dentro de la misma base no forman parte de esta app y no se modificarán ni inspeccionarán; las entidades financieras restantes se crean con prefijo `CF_Finance` a partir del esquema SQLite de la app.

## Control de consumo de Azure SQL

- El pool se crea al primer acceso, reutiliza conexiones en invocaciones calientes, mantiene `min: 0` y limita cada instancia a dos conexiones.
- Salud y archivos estáticos no abren conexiones SQL; tokens inválidos se rechazan antes de consultar la base. El login sí consulta el usuario incluso si las credenciales fallan; no hay tareas periódicas ni sondeos.
- Las consultas usan parámetros y aprovechan los índices actuales de email, token y hogar/miembro, además de índices acotados para cuentas y transacciones.
- Login y lectura de hogares son consultas puntuales. Registro/rotación usan transacciones cortas; la contraseña se deriva fuera de la transacción para no retener locks.
- Los listados financieros están paginados, limitan cada página a 100 registros y filtran por usuario/hogar; el historial usa filtros de tipo, cuenta, categoría y búsqueda. La sincronización Flutter es manual, usa cursores incrementales y procesa escrituras en serie para evitar picos de concurrencia; solo envía registros nuevos o modificados. Solo se añadirán índices después de observar consultas y planes reales.
- Los límites gratuitos no garantizan servicio ilimitado o siempre activo: se deben vigilar métricas de vCore y cuotas en Azure; Functions puede tener arranques en frío.

## Configuración local

1. Instala Node.js 22 y Azure Functions Core Tools v4.
2. Desde `api`, ejecuta `npm install`.
3. Configura en `api/local.settings.json` los valores locales equivalentes a:

   - `SQL_CONNECTION_STRING`: cadena de conexión de Azure SQL.
   - `JWT_ACCESS_SECRET`: secreto aleatorio de al menos 32 bytes.
   - `WEB_ORIGINS`: orígenes web adicionales permitidos separados por comas; el mismo origen no requiere esta lista.
   - `AUTH_DIAGNOSTICS`: usa `true` temporalmente para incluir la causa técnica de errores de token en la respuesta; desactívalo después del diagnóstico.

4. Si la base ya tiene aplicadas las migraciones `001`–`007`, ejecuta `008-sync-asset-locations-and-history.sql` antes de desplegar la API y usar la sincronización de patrimonio. En una base nueva, ejecuta `001`–`008` en orden.
5. Ejecuta `npm test` desde `api`. La conexión real a SQL y el despliegue deben verificarse después de configurar las variables de entorno.

No guardes cadenas de conexión ni secretos en el repositorio. En Azure, configura las mismas variables como **Application settings** de la Static Web App.

## Despliegue en Azure

El workflow `.github/workflows/azure-static-web-apps-gentle-cliff-0b5f08a0f.yml` despliega el sitio y las Azure Functions cuando se publica un cambio en `main`.

Para habilitarlo:

1. Crea una **Azure Static Web App** y configura allí `SQL_CONNECTION_STRING`, `JWT_ACCESS_SECRET` y, si corresponde, `WEB_ORIGINS` como variables de aplicación. Para diagnóstico temporal de autenticación, agrega `AUTH_DIAGNOSTICS=true`; vuelve a `false` o elimina la variable al terminar.
2. El workflow usa el secreto `AZURE_STATIC_WEB_APPS_API_TOKEN_GENTLE_CLIFF_0B5F08A0F` (**Settings → Secrets and variables → Actions**). Debe contener el token de esa misma Static Web App.
3. Publica cambios en `main`; GitHub ejecutará el despliegue automáticamente.

## Autenticación

Los clientes móviles pueden continuar enviando `x-access-token`; si también llega `Authorization` de un proxy, el API prioriza `x-access-token`. Cuando no llega ese encabezado, acepta `Authorization: Bearer`. El API conserva el contrato de par JSON para clientes sin origen web. Los clientes web reciben el refresh token en cookie y solo el access token en el cuerpo; no se debe persistir el access token en `localStorage`. Las rutas de renovación y cierre de sesión aceptan cookie o `refreshToken` JSON. En móvil, guarda tokens en el almacenamiento seguro del sistema operativo, no en preferencias de texto plano.

La contraseña debe tener entre 12 y 128 caracteres, con un máximo de 128 bytes UTF-8. El cliente siempre debe tratar los errores HTTP como fallos; el API no incluye secretos ni detalles SQL en las respuestas.
