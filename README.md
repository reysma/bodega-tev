# Bodega TEV

**Registro de carga recibida y despachada para una bodega que creció más rápido solo con una hoja de excel!!**
Una web pensada para el celular, con botones grandes, que guarda cada carga una sola vez: con sus fotos, decripción, su peso y su volumen, en una sola base de datos; usada por 2 operadores y administrador.

Proyecto para el hackathon de AWS de Código Facilito (Reto 5). Todo el código, los scripts de infraestructura y las pruebas están en este repositorio. Todos los datos de la demo son ficticios.

> **Web publicada:** https://bhr5f257wk.execute-api.us-east-2.amazonaws.com
> El acceso es solo por invitación: no hay registro abierto, las cuentas las crea el administrador. Las credenciales de prueba para el jurado no están en este repositorio.

<p>
  <img src="docs/01-login.png" alt="Pantalla de ingreso" width="190">
  <img src="docs/02-lista-cargas.png" alt="Lista de cargas recibidas" width="190">
  <img src="docs/04-detalle-carga.png" alt="Detalle de una carga con sus fotos" width="190">
  <img src="docs/03-formulario-timbre.png" alt="Formulario con los datos de un timbre SII" width="190">
</p>

*De izquierda a derecha: ingreso, lista de cargas, detalle con fotos y formulario con los datos leídos de un timbre SII. Capturas con datos inventados.*

---

## 1. El problema real

La bodega fue una extension nueva de una empresa familiar de transporte de maquinaria pesada para la minería en Chile. Abrió hace un año y medio y creció mucho: **pasó de unas 15 toneladas cada 15 días a unas 80 toneladas por semana**. La atienden 3 personas, todo se hace a mano, y llegan unos **25 proveedores al día**. Con todo tipo de cargas, grandes, pesadas, insumos y productos de consumo, todo se carga a una ciudad puntual, lo ultimo de Chile, otro gran problema es que mientras se recibe una carga, se está cargando otro camión e incluso a veces 2 al mismo tiempo, con una sola maquinaria, 2 operadores y un cargador.

Lo que pasa hoy en el día a día, por lo general una sola persona:

- **Recepción con Fotos, conteo, peso y volumen se anotan a mano** y se realiza una etiqueta en maquina tambien de forma manual, donde se transcribe solo 1 a la vez por cliente, y se imprime un 10% del Nro. bultos del pedido, y no queda grabada, se sobreescribe una y otra vez.
- **Las fotos viven en Google Fotos**: hay que bajarlas y volver a subirlas a un sistema que ellos usan para su facturación extramadamente lento, fotos grandes, y desordenadas o mezcladas, el sistema no deja ni duplicar una carga cuando esta se divide, entonces nuevamente hay que indagar las fotos donde quedaron y reeimprimir planillas.
- **Durante el despacho y consolidado de cargas de cada camión se pierden guias cuando llega al destino y hay reeimprimirlas, se cargan cosas que no debieron irse, otras que se cree que se cargaron y no fue asi..**
- **Los pallets que se desarman en cajas** obligan a rehacer las etiquetas, cambiar en el sistema facturcion y dejar observaciones.
- **Los operadores de despacho no registran nada**, porque no tienen una herramienta para hacerlo, asi que se delega muchas veces el cnteo auna sola persona.

Nadie está haciendo mal su trabajo: solo que  el volumen creció y las herramientas se quedaron en el PASADO!!!.

## 2. La solución

**Bodega TEV** hace que cada carga se registre **una sola vez**, en el momento  de forma instantanea y desde el celular, con sus fotos, su peso y su volumen, en **una sola base de datos**. Disminuyendo el error humano al transcribir. Bajarles el tamaño y peso para poder subirlas al sistema. Y el sistema debera estar dispuesto a despachar la carga dejando una foto nueva de ser necesario y fecha en que se fue; principalmete que  CUALQUIERA LO PUEDA HACER!!!!

Qué hace hoy:

- **Carga recibida y carga despachada**, con cliente, fecha, número de guía, orden de compra, proveedor, descripción, peso (kg) y volumen (m³).
- **Fotos desde el celular**: 1 foto de la guía y 1 o 2 de la carga. La app las comprime (~1600 px) antes de subirlas, así que no hay que bajarlas de Google Fotos ni volver a subirlas.
- **Número de guía sin teclear**: se puede escanear, sacar una "Foto del timbre", pegar el texto o usar un lector USB. Si la guía es un **CODIGO DE BARRA **, la app lee de guia o dato, fecha, RUT y razón social del receptor y propone llenar el formulario, este mismo codigo de ID se imprime y coloca en las etiquetas de cada carga.
- **Aviso de guía repetida**: si el número ya está registrado, la app avisa y ofrece copiar cliente y proveedor, en vez de crear un duplicado.
- **Dos roles**: los *administradores* lo ven y lo gestionan todo (incluido borrar y administrar clientes); los *operadores* crean, leen y editan cargas, pero no borran.
- **Interfaz en español, hecha para el celular**, con botones grandes y alto contraste.

Lo que todavía **no** resuelve (y viene en la sección 8): el despacho por camión con pallets desarmados, y la conexión con el sistema de facturación.

## 3. Cómo la construí

### Primero el estudio, después el código

Antes de escribir una línea hice un estudio previo y lo dejé en [`PLAN.md`](PLAN.md): qué servicios de AWS usar y por qué, las decisiones que no se cambian sin avisar, los permisos por rol, los riesgos y las fuentes oficiales. Algunas decisiones que salieron de ahí:

- **Sin Amplify.** Cada servicio se crea por separado, con scripts, para entender qué hace cada uno. (Además, una cuenta nueva no deja crear apps de Amplify.)
- **Región `us-east-2`**, que es la que AWS asigna a las cuentas nuevas de Chile.
- **Credenciales con `aws login`**, nunca claves de acceso guardadas.
- **Nunca activar las "características avanzadas" de AWS**, porque no se pueden deshacer.
- **Infraestructura como scripts de PowerShell**, uno por servicio, que se pueden correr de nuevo sin romper nada.

### Las etapas, con Claude Code

Trabajé con **Claude Code** a partir de un plan de 10 prompts, con reglas fijas en [`CLAUDE.md`](CLAUDE.md) (por ejemplo: *"antes de crear un recurso de AWS, explica en una línea qué crea y dónde verlo en la consola"*) y **cuatro subagentes** con roles distintos en [`.claude/agents/`](.claude/agents): un planificador, un constructor de backend, un constructor de frontend y un tester.

| Etapa | Qué se hizo |
|---|---|
| Plan | Estudio previo, decisiones y plan de tareas con criterios de aceptación (`PLAN.md`). |
| Datos y acceso | DynamoDB (cargas y clientes), S3 privado para fotos, Cognito con grupos `ADMINS` y `OPERADORES`. |
| API | Lambda `api` + API Gateway con autorizador JWT; permisos mínimos y pruebas por rol. |
| Web | React con login, lista, formulario con fotos, detalle y clientes. |
| Escaneo | Lectura del timbre electrónico SII (PDF417) y de códigos de barras comunes. |
| Publicación | Web servida por HTTPS desde un bucket privado (ver "CloudFront" en la sección 8). |
| Pruebas | Pruebas automáticas con Playwright y un script que prueba la API por rol. |
| Seguridad | Revisión de todo el proyecto: IAM, CORS, JWT, URLs firmadas, buckets, secretos e historial de git. |

### Las pruebas

- **Pruebas de la API** (`infra/probar-api.ps1`): 22 casos con un administrador y un operador temporales (sin token → 401; el operador no puede borrar ni crear clientes → 403; fotos con URL firmada; validaciones). Al terminar borra los usuarios y los datos de prueba.
- **Pruebas de la web** (Playwright, en `e2e/`): login de los dos roles con cambio de clave, validaciones del formulario, carga recibida con 2 fotos y despachada, timbre SII, escáner con cámara falsa, y que la **consola del navegador quede sin errores**. Se pueden correr contra `localhost` o contra la web publicada.
- **Pruebas del lector de timbres**: generan un PDF417 con datos inventados y comprueban que la web lo lee.

### La revisión de seguridad

Al final pedí una revisión de **todo** el proyecto, no solo de los últimos cambios: permisos IAM, CORS, el autorizador JWT, las URLs firmadas, que los buckets sigan privados, los roles y que no haya secretos en el repositorio ni en su historial. Salieron 12 hallazgos, ninguno crítico. Corregí los más importantes (cabeceras de seguridad, contraseña mínima de 12 y límite de peticiones) y dejé el resto anotado como pendiente en `PLAN.md`.

Un detalle que me gustó: al probar las cabeceras de seguridad en la web publicada, las pruebas automáticas descubrieron que el lector de códigos estaba bajando una pieza (`.wasm`) desde un CDN externo sin que yo lo supiera. Ahora sale del propio sitio, y una prueba falla si vuelve a pedirla afuera.

## 4. Arquitectura

```mermaid
flowchart LR
    U["Celular<br/>React + Vite"]

    subgraph WEB["Publicar la web"]
        AGW_W["API Gateway<br/>HTTP API de la web"] --> L_W["Lambda web<br/>cabeceras de seguridad"]
        L_W --> S3W[("S3 privado<br/>archivos de la web")]
    end

    COG["Cognito<br/>usuarios y grupos"]

    subgraph DATOS["API de datos"]
        AGW["API Gateway<br/>HTTP API + autorizador JWT"] --> L["Lambda api<br/>valida el rol"]
        L --> DDB[("DynamoDB<br/>cargas y clientes")]
        L -. "firma URLs" .-> S3F[("S3 privado<br/>fotos")]
    end

    U -->|"1. abre la web"| AGW_W
    U -->|"2. inicia sesión"| COG
    U -->|"3. pedidos con token"| AGW
    AGW -. "verifica el token" .-> COG
    U -->|"4. sube y ve fotos con URL firmada"| S3F

    L --> CW["CloudWatch Logs"]
    L_W --> CW

    CF["CloudFront<br/>pendiente"] -.-> S3W
    BR["Bedrock<br/>pendiente"] -.-> L
```

| Servicio de AWS | Para qué lo uso y por qué |
|---|---|
| **Cognito** | Login con correo y contraseña, y los grupos `ADMINS` y `OPERADORES`. Es lo que decide quién puede qué, sin guardar contraseñas yo mismo. |
| **API Gateway (HTTP API)** | La puerta de entrada. Dos APIs: una para los datos (con autorizador JWT de Cognito, así los pedidos sin token ni llegan a la Lambda) y otra que entrega la web por HTTPS. |
| **Lambda (Node.js 22)** | `api`: crea, lee y edita cargas y clientes, y entrega las URLs firmadas de las fotos. `web`: lee los archivos de la web desde S3 y agrega las cabeceras de seguridad. Sin servidores que mantener. |
| **DynamoDB** | Dos tablas (`cargas` y `clientes`) en modo bajo demanda, con un índice por número de guía para detectar guías repetidas. Se paga por uso y el volumen de una bodega es pequeño. |
| **S3** | Dos buckets **privados**: uno para las fotos y otro para los archivos de la web. Las fotos se suben y se ven con URLs firmadas de 5 minutos. |
| **IAM** | Un rol por Lambda con permisos mínimos: solo las 2 tablas y las rutas `guias/` y `carga/` de las fotos; la Lambda web solo puede leer su bucket. |
| **CloudWatch Logs** | Registros de las Lambdas, para depurar sin exponer detalles al usuario. |

## 5. Medidas de seguridad

- **Buckets siempre privados**: bloqueo de acceso público activado en los dos, con cifrado en reposo. Las fotos solo se ven con **URLs firmadas que caducan a los 5 minutos**, y la ruta se valida (solo `guias/` y `carga/`, sin `..`).
- **Autenticación en la puerta**: las 11 rutas de datos exigen un token JWT de Cognito verificado por el API Gateway. Sin token (o con uno falso) la respuesta es 401.
- **Roles aplicados en el servidor**, no en la pantalla: el operador recibe 403 al intentar borrar o administrar clientes, aunque llame a la API directamente.
- **Sin autorregistro**: solo el administrador crea usuarios. Contraseña mínima de **12 caracteres**, con mayúscula, minúscula, número y símbolo, y revocación de tokens activada.
- **Permisos IAM mínimos** y sin comodines: cada rol accede únicamente a lo que usa.
- **Cabeceras de seguridad en la web**: Content-Security-Policy (solo permite hablar con el propio sitio, la API, Cognito y el bucket de fotos), HSTS, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`.
- **Límite de peticiones** en las dos APIs, contra abusos y gasto inesperado.
- **CORS acotado** a los orígenes de la app.
- **Sin secretos en el repositorio**: sin `.env`, sin claves de acceso (se usa `aws login`), con `.gitignore` para claves, zips y fotos de guías reales; se revisó también el historial completo de git. Los scripts de infraestructura no guardan contraseñas en el repositorio: la clave temporal que crea `03-cognito.ps1` aparece solo en tu terminal, y las de los usuarios de las pruebas son aleatorias, no se muestran y se borran al terminar.
- **Dependencias sin vulnerabilidades conocidas** (`npm audit` en limpio) y **solo datos ficticios** en la demo.

Lo que quedó pendiente de la revisión está listado, de mayor a menor, en [`PLAN.md`](PLAN.md).

## 6. Cómo desplegarlo y probarlo

### Requisitos

Windows PowerShell 5.1, [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) 2.32 o superior, Node.js 22 o superior y una cuenta de AWS. Todo va en `us-east-2`.

```powershell
aws login                 # sin claves de acceso guardadas
npm install
```

Los scripts usan un perfil de AWS CLI y una región fijos: ajusta `$Perfil` al nombre de tu perfil en [`infra/_comun.ps1`](infra/_comun.ps1).

### Desplegar, en orden

Cada script crea un servicio, dice qué crea y dónde verlo en la consola, y se puede correr de nuevo sin romper nada. Los identificadores (no los secretos) quedan en `infra/salidas.json`.

| Paso | Script | Qué crea |
|---|---|---|
| 1 | `infra\01-dynamodb.ps1` | Tablas `cargas` y `clientes`. |
| 2 | `infra\02-s3-fotos.ps1` | Bucket privado de fotos (con cifrado y CORS). |
| 3 | `infra\03-cognito.ps1` | User pool, grupos, cliente de la app y 2 usuarios de prueba (sus claves temporales aparecen solo en tu terminal). |
| 4 | `infra\04-api.ps1` | Rol IAM, Lambda `api`, HTTP API con autorizador JWT y sus rutas. |
| — | *copiar a mano* | De `infra/salidas.json` a `src/config.ts`: `UserPoolId`, `ClientId` y `ApiUrl`. |
| 5 | `infra\05b-web-api.ps1` | Compila la web, la sube a un bucket privado y la publica por HTTPS con la Lambda `web`. Muestra la URL al final. |

> `infra\05-web.ps1` publica la web con CloudFront en lugar del paso 5. Hoy no se puede usar por la verificación de la cuenta (ver sección 8).

**Usuarios reales**: borra los usuarios de prueba y crea los tuyos con la consola de Cognito, o con la CLI (sin dejar claves en el historial de tu terminal ni en el repositorio):

```powershell
aws cognito-idp admin-create-user --user-pool-id <ID_DEL_POOL> --username <correo> `
  --user-attributes Name=email,Value=<correo> Name=email_verified,Value=true `
  --temporary-password '<clave temporal>' --message-action SUPPRESS
aws cognito-idp admin-add-user-to-group --user-pool-id <ID_DEL_POOL> --username <correo> --group-name OPERADORES
```

En el primer ingreso la app pide cambiar la clave temporal.

### Probar en tu computador

```powershell
npm run dev        # http://localhost:5173
npm run build      # compila y revisa los tipos
```

### Correr las pruebas

```powershell
npx playwright install chromium

# Sin login (lector de timbres SII y lector de códigos):
npx playwright test e2e/ted.spec.ts e2e/lector.spec.ts

# API por rol: crea y borra usuarios temporales solo (22 casos):
infra\probar-api.ps1

# Web por rol: usuarios temporales, claves en un archivo fuera del repositorio
infra\usuarios-web-temp.ps1 -ArchivoCredenciales "$env:TEMP\bodega-web-temp.json"
$env:BODEGA_CRED = "$env:TEMP\bodega-web-temp.json"
npx playwright test e2e/web.spec.ts                     # contra localhost
# $env:BASE_URL = "<URL de la web publicada>"           # opcional: contra la web publicada
infra\usuarios-web-temp.ps1 -ArchivoCredenciales "$env:TEMP\bodega-web-temp.json" -Borrar
```

## 7. La web publicada

**https://bhr5f257wk.execute-api.us-east-2.amazonaws.com**

Funciona en el computador y en el celular (la cámara necesita HTTPS, y la publicación lo tiene). Como el acceso es por invitación, para probarla hace falta una cuenta creada por el administrador.

## 8. Lo que viene

- **Módulo de despacho.** Hoy el despacho se registra como una carga más. Lo siguiente es un módulo pensado para quienes cargan los camiones: **elegir cargas ya ingresadas** y registrar el **camión o la plataforma**, la **fecha**, una **observación de pallets desarmados** con las **nuevas cantidades de pallets, bultos, tubos y cajas**, y una **foto de la entrega**. Así el consolidado de cada camión se arma con lo ya registrado, sin perder números de guía y sin rehacer etiquetas a ciegas.
- **CloudFront.** La publicación con CloudFront está lista (`infra\05-web.ps1`), pero está **pendiente de la verificación de la cuenta de AWS**. Mientras tanto, la web se sirve por el Plan B (API Gateway + Lambda desde un bucket privado), que cumple lo mismo para esta demo.
- **IA con Bedrock.** Leer la foto de una guía y prellenar el formulario con Claude Haiku 4.5 ó 5.5 quedó **pendiente porque la cuenta tiene cuota 0** para ese modelo. La app funciona completa sin ella.
- **Timbre SII (PDF417) con la cámara en vivo.** Hoy el timbre se puede leer con **"Foto del timbre"**, pegando su texto o con un lector USB, y la app extrae sus datos. Lo que **no se lee bien es el PDF417 con la cámara en vivo**: es un código muy denso. Está probado con códigos generados con datos inventados; falta afinarlo y probarlo con guías reales.
- **MFA.** Segundo factor de autenticación para los administradores. Falta agregar a la web la pantalla para inscribirlo y para el desafío de MFA; sin eso podría bloquear el ingreso.
- **El resto de la revisión de seguridad**, en `PLAN.md`: límite de tamaño de las fotos, protección contra borrado de las tablas, más validaciones en la API y otros ajustes menores.

---

## Estructura del repositorio

```text
src/          Web en React + TypeScript (pantallas, login, API, fotos, lector de códigos)
backend/api/  Lambda de datos (cargas, clientes y URLs firmadas)
backend/web/  Lambda que sirve la web desde S3 con cabeceras de seguridad
infra/        Scripts de PowerShell, uno por servicio de AWS, y scripts de prueba
e2e/          Pruebas con Playwright
docs/         Capturas de la app (datos ficticios)
.claude/      Subagentes de Claude Code
PLAN.md       Estudio previo, decisiones, tareas y pendientes
CLAUDE.md     Reglas del proyecto para Claude Code
```

Hecho con React, Vite, TypeScript y AWS, con la ayuda de Claude Code.
