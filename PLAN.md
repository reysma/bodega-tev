# PLAN.md: Bodega TEV sin Amplify (Hackathon AWS, Reto 5)

Versión 2, sábado 12 dic 2026. Reemplaza al plan anterior con Amplify.

## 1. Qué construimos

"Bodega TEV" es una app web para el celular que reemplaza el registro en AppSheet. Registra carga **recibida** y **despachada** con estos datos: cliente, fecha, número de guía, orden de compra, proveedor, descripción, peso (kg), volumen (m3), 1 foto de la guía y 1 a 2 fotos de la carga. El número de guía se llena escaneando el código de barras. Tiene 3 usuarios: 1 administrador y 2 operadores.

Fechas: **entrega del proyecto el 14 de diciembre** y ganadores el 17 ([Hackathon](https://codigofacilito.com/aws/hackathon)).

## 2. Decisiones (no cambiar sin avisar)

- **Sin Amplify.** Cada servicio se crea por separado, para aprenderlos. La cuenta nueva no deja crear apps de Amplify (error "maximum number of apps").
- **Región: `us-east-2` (Ohio).** AWS asigna esa región a los proyectos de cuentas nuevas de Chile y no se puede cambiar ([Regiones de proyectos](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.md)).
- **Cuenta:** plan gratuito con USD 100 en créditos. Todos los servicios de abajo están en el plan gratuito ([Servicios del plan nuevo](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.md)). **Nunca activar "características avanzadas"**: no se puede deshacer y quita el tope de gasto ([Activar características avanzadas](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.md)).
- **Credenciales:** `aws login` (AWS CLI 2.32.0 o superior), sin claves de acceso guardadas ([aws login](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.md)).
- **Infraestructura:** scripts de PowerShell con AWS CLI en `infra/`, uno por servicio (`01-dynamodb.ps1`, `02-s3.ps1`, ...). Cada script se puede correr de nuevo sin romper nada y guarda los IDs creados en `infra/salidas.json` (IDs, no secretos). Así el usuario ve cada servicio en la consola después de crearlo (propio, sin fuente).
- **Código:** repo GitHub `reysma/bodega-tev`. Se borra la plantilla de Amplify (`amplify/`, `amplify.yml`, dependencias `aws-amplify` y `@aws-amplify/*`).

## 3. Arquitectura

Celular → **CloudFront (HTTPS)** → web React guardada en **S3** → login con **Cognito** → **API Gateway (HTTP API)** con autorizador JWT de Cognito → **Lambda** (Node.js) → **DynamoDB** (datos) + **S3** (fotos) → Lambda `leerGuia` → **Bedrock** (Claude Haiku 4.5) → JSON que prellena el formulario.

| Servicio | Para qué |
|---|---|
| Cognito (user pool) | Login con email. Grupos `ADMINS` y `OPERADORES`. Autorregistro **desactivado**: el admin crea los 3 usuarios. |
| DynamoDB | Tabla `bodega-cargas` (clave `id`, índice por `numeroGuia` para el escaneo) y tabla `bodega-clientes` (clave `id`). Modo on-demand. |
| S3 | Bucket privado de fotos (rutas `guias/` y `carga/`, con CORS para el dominio de CloudFront y localhost). Bucket privado de la web. |
| Lambda | `api` (crear, leer y editar cargas y clientes, y entregar URLs firmadas para subir y ver fotos) y `leerGuia` (Bedrock). |
| API Gateway (HTTP API) | Rutas `/cargas`, `/clientes`, `/fotos/url-subida`, `/fotos/url-ver`, `/leer-guia`. Autorizador JWT de Cognito. |
| CloudFront | HTTPS para la web, que la cámara del celular necesita. Acceso al bucket con OAC. |
| Bedrock | Lee la foto de la guía y devuelve cliente, guía, OC, proveedor, peso, volumen y fecha. |
| CloudWatch | Logs de las Lambdas, para depurar. |

**Permisos (propio, sin fuente):**
- `ADMINS`: todo, incluido borrar y gestionar clientes.
- `OPERADORES`: crear, leer y editar cargas; leer clientes; subir y ver fotos; no borran.
- La Lambda lee el grupo desde el claim `cognito:groups` del token.

**Fotos:** el navegador comprime a unos 1600 px JPEG, pide una URL firmada a la API y sube directo a S3. Para mostrarlas, pide otra URL firmada de lectura (propio, sin fuente).

**Escaneo:** `BarcodeDetector` no funciona en Safari iOS ([caniuse](https://caniuse.com/mdn-api_barcodedetector)). Usar una librería basada en ZXing (`@zxing/browser` o `react-zxing`, [npm](https://www.npmjs.com/package/react-zxing)). Si la guía ya existe, ofrecer copiar cliente y proveedor. Plan B: un lector USB escribe en el campo como un teclado (sin fuente).

**Bedrock:** modelo `us.anthropic.claude-haiku-4-5-20251001-v1:0` con la API Converse. Antes de usarlo hay que habilitar el acceso al modelo en la consola de Bedrock ([Acceso a modelos](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)). En proyectos se pueden usar APIs de Bedrock que no crean recursos en otras regiones ([Regiones de proyectos](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.md)). **Por verificar:** que ese perfil de inferencia funcione desde us-east-2 con el plan gratuito.

**Login en la web (por confirmar con la doc):** cliente público de Cognito con `ALLOW_USER_PASSWORD_AUTH` y el SDK de AWS para JavaScript, como en el ejemplo React oficial de Cognito ([Ejemplo React de Cognito](https://docs.aws.amazon.com/cognito/latest/developerguide/getting-started-test-application-react.html)). El primer ingreso pide cambiar la contraseña temporal.

## 4. Orden de trabajo

Marca: **MV** = mínimo viable, **ST** = si sobra tiempo.

| Cuándo | Qué | Quién |
|---|---|---|
| Sáb 12:30–13:15 | AWS CLI + `aws login` (región us-east-2). Revisar `node -v` y `git --version`. Prompt 0. **MV** | Tú + Claude Code |
| Sáb 13:15–14:00 | Prompt 1: plan de tareas. **MV** | planificador (opus) |
| Sáb 14:00–15:30 | Prompt 2: DynamoDB, S3 de fotos y Cognito con grupos y 2 usuarios de prueba. Revisar cada uno en la consola. **MV** | constructor-backend |
| Sáb 16:00–17:30 | Prompt 3: Lambda `api` + API Gateway. Probar con un usuario de prueba. **MV** | constructor-backend |
| Sáb 17:30–19:30 | Prompt 4: web React con login, menú, formulario, fotos y lista, en `localhost:5173`. **MV** | constructor-frontend |
| Dom 13 mañana | Prompt 5: escaneo. Prompt 6: publicar en S3 + CloudFront y probar en el celular. **MV** | constructor-frontend / backend |
| Dom 13 tarde | Prompt 7: Bedrock **ST**. Prompts 8 y 9: pruebas y seguridad. Crear los 3 usuarios reales. **MV** | backend, tester |
| Dom 13 noche | Prompt 10: README, diagrama y video de 2 min. **MV** | Claude Code + tú |
| Lun 14 | Entregar. | Tú |

**Kiro:** el reto pide construir "con la ayuda de Kiro". Kiro aparece como servicio no disponible en la experiencia nueva de AWS ([Servicios del plan nuevo](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.md)). Por verificar si la app de Kiro funciona entrando con GitHub o Google, sin tu cuenta AWS.

## 5. Archivos de Claude Code (los aplica el Prompt 0)

Plantillas propias, sin fuente. El formato de agentes sigue la doc oficial ([Subagents](https://code.claude.com/docs/en/sub-agents)).

```markdown
<!-- CLAUDE.md (raíz del proyecto) -->
# Proyecto
App web "Bodega TEV": registro de carga recibida/despachada. React + Vite + TypeScript.
Backend sin Amplify: Cognito, API Gateway HTTP API, Lambda (Node.js), DynamoDB, S3, CloudFront, Bedrock.
Región SIEMPRE us-east-2. Credenciales con `aws login` (nunca claves de acceso).

# Comandos
- Dev: npm run dev
- Build: npm run build
- Infra: scripts PowerShell en infra/ (uno por servicio); IDs en infra/salidas.json

# Reglas
- Interfaz en español, mobile-first, botones grandes.
- Grupos Cognito: ADMINS (todo) y OPERADORES (crear/leer/editar cargas, leer clientes, fotos; no borran).
- S3 siempre privado; fotos con URLs firmadas. Comprimir fotos antes de subir.
- Autorregistro de Cognito desactivado.
- Solo datos ficticios. Nunca subir .env, claves ni contraseñas.
- Antes de crear un recurso AWS, explica en 1 línea qué crea y en qué servicio verlo en la consola.
- Nunca activar "características avanzadas" de AWS.
- Push a GitHub en tandas.

# Compact instructions
Conserva PLAN.md, infra/salidas.json, decisiones de arquitectura y errores pendientes.
```

```markdown
<!-- .claude/agents/constructor-backend.md -->
---
name: constructor-backend
description: Crea y ajusta la infraestructura AWS (scripts PowerShell + AWS CLI en infra/) y el código de las Lambdas en backend/. Usar para tareas de backend del PLAN.md.
tools: Read, Write, Edit, Glob, Grep, Bash
model: sonnet
---
Trabaja solo en infra/ y backend/. Región us-east-2. Un script por servicio, que se pueda
correr de nuevo sin duplicar recursos, y que guarde IDs en infra/salidas.json.
Permisos mínimos en IAM. Nunca escribas claves ni secretos. Antes de cada comando que crea
algo en AWS, di qué crea. Al terminar, devuelve 5 líneas: qué se creó y dónde verlo en la consola.
```

En `planificador.md` cambia "un recurso de amplify/" por "un script de infra/ o una Lambda". `constructor-frontend.md` y `tester.md` quedan igual.

## 6. Prompts listos para pegar

Plantillas propias, sin fuente. Haz `/clear` entre prompts.

```text
0) AJUSTE INICIAL
Lee PLAN.md (versión 2, sin Amplify). Haz esto y muéstrame un resumen de 5 líneas:
1. Reemplaza CLAUDE.md y .claude/agents/constructor-backend.md con las versiones de la sección 5 de PLAN.md,
   y en planificador.md cambia "un recurso de amplify/" por "un script de infra/ o una Lambda".
2. Conecta esta carpeta al repo https://github.com/reysma/bodega-tev (rama main) sin borrar PLAN.md, CLAUDE.md ni .claude/.
3. Quita la plantilla de Amplify (amplify/, amplify.yml, dependencias aws-amplify y @aws-amplify/*) y deja un proyecto React + Vite + TypeScript que compile con npm run build.
4. Comprueba la conexión a AWS con: aws sts get-caller-identity y aws configure get region (debe decir us-east-2).
No hagas push todavía.
```

```text
1) PLAN (antes: /model opusplan y Shift+Tab hasta "plan mode on")
Usa el subagente planificador. Con PLAN.md y las capturas de mi app actual en AppSheet
(Carga recibida, Carga despachada, Clientes), divide el trabajo en tareas pequeñas en el orden
de la sección 4, cada una con criterio de aceptación, subagente y marca MV o ST.
Agrega la lista al final de PLAN.md. Usa solo datos ficticios.
```

```text
2) DATOS, FOTOS Y LOGIN
Usa constructor-backend:
- infra/01-dynamodb.ps1: tablas bodega-cargas (id; índice numeroGuia) y bodega-clientes (id), on-demand.
  Campos de carga: tipo (RECIBIDA/DESPACHADA), clienteId, fecha, numeroGuia, ordenCompra, proveedor,
  descripcion, pesoKg, volumenM3, fotoGuia, fotosCarga (1-2), creadoPor, creadoEn.
- infra/02-s3-fotos.ps1: bucket privado de fotos con bloqueo de acceso público y CORS para localhost:5173.
- infra/03-cognito.ps1: user pool con login por email, autorregistro desactivado, grupos ADMINS y OPERADORES,
  cliente público con ALLOW_USER_PASSWORD_AUTH, y 2 usuarios de prueba (uno por grupo) con contraseña temporal
  que me muestras solo a mí en la terminal.
Después de cada script, dime en qué pantalla de la consola lo veo.
```

```text
3) API
Usa constructor-backend: Lambda "api" en backend/api (Node.js 22, SDK v3) con rutas
/cargas (GET, POST, PUT; DELETE solo ADMINS), /clientes (GET; POST/PUT/DELETE solo ADMINS),
/fotos/url-subida y /fotos/url-ver (URLs firmadas de S3, 5 minutos).
Rol IAM con permisos mínimos sobre las 2 tablas y el bucket de fotos.
infra/04-api.ps1: HTTP API de API Gateway con autorizador JWT de Cognito y CORS.
Prueba cada ruta con el usuario operador y el admin, y muéstrame el resultado en 5 líneas.
```

```text
4) WEB
Usa constructor-frontend con la skill frontend-design: login con Cognito (cambio de contraseña
temporal incluido), menú Recibida / Despachada / Clientes (Clientes solo para ADMINS), lista de cargas
y formulario con validación (cliente y foto de carga obligatorios), 2 fotos desde la cámara
(input capture="environment"), compresión a ~1600 px JPEG y subida con URL firmada.
Estilo industrial limpio, alto contraste, mobile-first. Configuración en src/config.ts desde infra/salidas.json.
Luego el subagente tester prueba login por rol y el formulario en localhost:5173.
```

```text
5) ESCANEO
Usa constructor-frontend: botón "Escanear" con @zxing/browser que llena numeroGuia; si la guía ya
existe, ofrece copiar cliente y proveedor. Si la cámara falla, el campo acepta un lector USB.
```

```text
6) PUBLICAR
Usa constructor-backend: infra/05-web.ps1 crea un bucket privado para la web y una distribución
CloudFront con OAC y HTTPS; sube el build (npm run build) y agrega el dominio de CloudFront al CORS
del bucket de fotos y de la API. Dame la URL para abrir en el celular.
```

```text
7) BEDROCK (si sobra tiempo)
Usa constructor-backend: Lambda "leerGuia" que lee la foto de guías/ en S3, llama a Bedrock Converse
con us.anthropic.claude-haiku-4-5-20251001-v1:0 y devuelve solo JSON: cliente, numeroGuia, ordenCompra,
proveedor, pesoKg, volumenM3, fecha. Permiso mínimo bedrock:InvokeModel. Ruta /leer-guia en la API.
En la web, botón "Leer guía" que prellena y el usuario confirma. Si el modelo no responde, dime qué
pantalla de Bedrock debo revisar.
```

```text
8) PRUEBAS
Usa el subagente tester con Playwright MCP: login admin y operador; el operador no ve Clientes ni
puede borrar; crear carga recibida con 2 fotos; crear carga despachada; error si falta cliente o foto.
```

```text
9) SEGURIDAD
/security-review
Luego corrige solo hallazgos reales; confirma que no hay claves, contraseñas ni .env en el repo,
que los buckets son privados y que el autorregistro de Cognito está desactivado. 5 líneas.
```

```text
10) ENTREGABLES
README.md en español: problema, solución, diagrama de arquitectura en texto, servicios AWS y para qué,
cómo correrlo, usuarios de demo (sin contraseñas), uso de Claude Code y Kiro, próximos pasos.
Guion de video de 2 minutos: 20 s problema, 60 s demo en celular, 25 s arquitectura AWS, 15 s impacto.
```

## 7. Costos y cuidados

- **Créditos:** USD 100 y 173 días de plan gratuito (visto en tu consola). En el plan gratuito AWS no cobra a la tarjeta; al acabar los créditos pausa los recursos (propio, según lo investigado el 12 dic, sin verificar hoy).
- **Lambda y DynamoDB:** capa siempre gratuita amplia ([Serverless free](https://aws.amazon.com/free/serverless)).
- **Bedrock:** para unas decenas de fotos se estiman centavos (propio, sin fuente). [Precios](https://aws.amazon.com/bedrock/pricing/).
- **Limpieza al final del hackathon:** borrar distribución CloudFront, buckets, API, Lambdas, tablas y user pool si ya no se usan (propio, sin fuente).
- **Datos:** solo datos ficticios en la demo.
- **Ahorro de tokens:** `/clear` entre prompts, `/compact` en sesiones largas, haiku para lo simple ([Manage costs](https://code.claude.com/docs/en/costs)).
- **RAM 8 GB:** cierra otras apps mientras corren el servidor de desarrollo y el navegador.

## 8. Fuentes y links

- AWS cuenta nueva: [Servicios del plan](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.md) · [Regiones](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.md) · [Características avanzadas](https://docs.aws.amazon.com/accounts/latest/reference/activate-advanced-features.md)
- AWS CLI: [aws login](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.md)
- Cognito: [Ejemplo React](https://docs.aws.amazon.com/cognito/latest/developerguide/getting-started-test-application-react.html) · [Crear usuarios como admin](https://docs.aws.amazon.com/cognito/latest/developerguide/how-to-create-user-accounts.html)
- Bedrock: [Acceso a modelos](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html) · [Haiku 4.5](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-4-5.html) · [Converse](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html)
- Claude Code: [Subagentes](https://code.claude.com/docs/en/sub-agents) · [Plan mode](https://code.claude.com/docs/en/permission-modes) · [Costos](https://code.claude.com/docs/en/costs) · [Buenas prácticas](https://code.claude.com/docs/en/best-practices)
- Skills: [anthropics/skills](https://github.com/anthropics/skills)
- Escaneo: [react-zxing](https://www.npmjs.com/package/react-zxing) · [caniuse BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector)
- Cursos: [Anthropic Academy](https://anthropic.skilljar.com/) · [Claude Code in Action (Coursera)](https://www.coursera.org/learn/claude-code-in-action)
- Hackathon: [Código Facilito AWS](https://codigofacilito.com/aws/hackathon)

## 9. Tareas

| ID | Bloque | Tarea | Criterio de aceptación | Quién | Marca |
|---|---|---|---|---|---|
| T01 | Sáb 12:30 | CLI, `aws login`, Prompt 0 | `aws sts get-caller-identity` responde, `aws configure get region` = us-east-2 y `npm run build` sin errores ni `aws-amplify` | Tú + Claude Code | MV |
| T02 | Sáb 13:15 | Plan de tareas | PLAN.md tiene la sección 9 con IDs, criterios y subagentes | planificador | MV |
| T03 | Sáb 14:00 | `infra/01-dynamodb.ps1` | DynamoDB > Tablas muestra `bodega-cargas` (GSI `numeroGuia`) y `bodega-clientes` on-demand. Campos de cliente (propuesta): id, nombre, rut ficticio, contacto, email. Al correrlo 2 veces no falla y escribe `salidas.json` | constructor-backend | MV (hecha) |
| T04 | Sáb 14:00 | `infra/02-s3-fotos.ps1` | S3 > bucket con "Bloquear todo el acceso público" activo y CORS para localhost:5173; nombre guardado en `salidas.json` | constructor-backend | MV (hecha) |
| T05 | Sáb 14:00 | `infra/03-cognito.ps1` | Cognito > user pool con login por email, autorregistro off, grupos ADMINS/OPERADORES, cliente público con USER_PASSWORD_AUTH y 2 usuarios de prueba ficticios; las contraseñas solo salen en la terminal | constructor-backend | MV (hecha) |
| T06 | Sáb 16:00 | Lambda `api` (backend/api) + rol IAM | Lambda > `api` con Node 22; el rol solo da acceso a las 2 tablas y al bucket de fotos; DELETE devuelve 403 si el grupo no es ADMINS | constructor-backend | MV (hecha) |
| T07 | Sáb 16:00 | `infra/04-api.ps1` | API Gateway > HTTP API con autorizador JWT y las 5 rutas; sin token da 401; operador: GET/POST /cargas 200 y DELETE 403; admin: todo 200 | constructor-backend | MV (hecha) |
| T08 | Sáb 17:30 | Login + `src/config.ts` | En localhost:5173 ingresa el usuario de prueba, pide cambiar la contraseña temporal y luego muestra el menú | constructor-frontend | MV |
| T09 | Sáb 17:30 | Menú + lista de cargas | El menú muestra Recibida/Despachada/Clientes; el operador no ve Clientes; la lista carga desde GET /cargas | constructor-frontend | MV |
| T10 | Sáb 17:30 | Pantalla Carga recibida | El formulario valida cliente y foto de carga obligatorios, toma 1 foto de guía y 1-2 de carga con la cámara, las comprime a ~1600 px y las sube por URL firmada; S3 muestra `guias/` y `carga/` | constructor-frontend | MV |
| T11 | Sáb 17:30 | Pantalla Carga despachada | Mismo formulario con `tipo=DESPACHADA`; el ítem aparece en DynamoDB > Explorar elementos | constructor-frontend | MV |
| T12 | Sáb 17:30 | Pantalla Clientes (solo ADMINS) | El admin crea y edita clientes ficticios; si el operador entra por URL lo redirige o ve 403 | constructor-frontend | MV |
| T13 | Sáb 19:30 | Prueba local por rol | Informe de 5 líneas: login de los 2 roles, alta de carga y validaciones en localhost:5173 | tester | MV |
| T14 | Dom mañana | Escaneo con `@zxing/browser` (PDF417 del Timbre Electrónico SII + códigos lineales) | "Escanear" lee el TED: folio → `numeroGuia`, FE → fecha, y muestra RUT emisor y razón social receptor para elegir proveedor/cliente; si no es TED usa el texto tal cual; si la guía existe, ofrece copiar cliente/proveedor; se puede escribir a mano (lector USB) | constructor-frontend | MV (hecha; lector cambiado a barcode-detector + zxing-wasm con .wasm propio y botón "Foto del timbre" con respaldo readBarcodes; falta probar la cámara y un timbre real en el celular) |
| T15 | Dom mañana | `infra/05-web.ps1` | CloudFront con OAC y HTTPS sirve el build; bucket web privado; CORS de fotos y API con el dominio; la URL abre y la cámara funciona en el celular (lo prueba Tú) | constructor-backend + Tú | MV (PLAN B publicado con `infra/05b-web-api.ps1`: HTTP API + Lambda `bodega-tev-web` sirven el bucket privado por HTTPS, URL en `salidas.json` UrlWebApi; falta probar la cámara en el celular. `05-web.ps1` (CloudFront) BLOQUEADO: CloudFront rechaza create-distribution con "Your account must be verified"; abrir caso en AWS Support y volver a correr el script) |
| T16 | Dom tarde | Habilitar acceso a Haiku 4.5 | Bedrock > Acceso a modelos muestra Claude Haiku 4.5 "Acceso concedido" en us-east-2 | Tú | ST |
| T17 | Dom tarde | Lambda `leerGuia` + `/leer-guia` + botón | Con una guía ficticia devuelve solo JSON y prellena el formulario; el rol solo tiene `bedrock:InvokeModel` | constructor-backend + constructor-frontend | ST |
| T18 | Dom tarde | Pruebas Playwright (Prompt 8) | Pasan los 5 casos del Prompt 8 en la URL de CloudFront | tester | MV |
| T19 | Dom tarde | Seguridad (Prompt 9) | `/security-review` sin hallazgos abiertos; el repo no tiene .env ni claves; buckets privados; autorregistro off | Claude Code | MV |
| T20 | Dom tarde | Crear los 3 usuarios reales | Cognito > Usuarios: 1 en ADMINS y 2 en OPERADORES; sus datos no quedan en el repo; se borran los de prueba | Tú | MV |
| T21 | Dom noche | README + guion de video (Prompt 10) | README en español con todas las secciones del Prompt 10 y sin contraseñas | Claude Code | MV |
| T22 | Lun 14 | Video de 2 min, push final y entrega | Video subido, repo `main` al día en GitHub, formulario del hackathon enviado | Tú | MV |

> **PENDIENTE (T16 y T17):** la IA con Bedrock queda sin hacer porque la cuenta tiene cuota 0 para Claude Haiku 4.5 (Service Quotas). La app funciona sin ella: la guía se registra con el escaneo del timbre SII o a mano. Se retoma si AWS sube la cuota.

> **Resultado T18 (12 dic, probado en el Plan B porque CloudFront sigue bloqueado):** build OK; 7/7 pruebas sin login; humo: web 200 y API 401 sin token y con token falso; API por rol 22/22; web por rol 5/5 en la segunda corrida (en la primera falló "consola sin errores" por un 404 intermitente que no se reprodujo; el test ahora registra la URL). Usuarios temporales borrados.

> **Seguridad (Prompt 9, 12 dic) — corregido:**
> - Cabeceras de seguridad y CSP en la Lambda web (`backend/web/index.mjs`); probado en la web publicada: login, fotos, foto del timbre y cámara 6/6, consola sin errores. Al probar apareció que el polyfill del lector bajaba el `.wasm` de jsdelivr: ahora sale de nuestro sitio (`src/lectorCodigos.ts`) y `e2e/lector.spec.ts` falla si vuelve a pedir el CDN.
> - Contraseña mínima de 12 (Cognito `03-cognito.ps1` y `src/auth.ts`). Rige para contraseñas nuevas; `admin.prueba` conserva la suya.
> - Límite de peticiones: API de datos 20/s (ráfaga 40) y web 50/s (ráfaga 100) (`04-api.ps1`, `05b-web-api.ps1`).
> - Usuarios: se borró `operador.prueba` y se creó `operador.demo@example.com` (clave temporal en un archivo fuera del repo). `admin.prueba` queda solo para el video.
>
> **Seguridad — PENDIENTE (de mayor a menor):**
> 1. **Antes de entregar:** borrar `admin.prueba` y `operador.demo` y dejar solo los 3 usuarios reales (T20).
> 2. MFA TOTP opcional para ADMINS: no se activó porque la web no tiene pantalla para inscribirlo ni para el desafío de MFA; activarlo sin eso podría bloquear el login.
> 3. Subida de fotos sin límite de tamaño ni validación de contenido: cambiar a POST prefirmado con `content-length-range` (0 a 5 MB).
> 4. Sin protección contra borrado: activar `DeletionProtection` en las 2 tablas DynamoDB y en el user pool (PITR es opcional y tiene costo). Ojo con la limpieza final.
> 5. Validación en la Lambda `api`: comprobar que `clienteId` existe, validar `fecha`, que las claves de fotos sean de la carga, y `ConditionExpression: attribute_exists(id)` al editar.
> 6. Quitar `http://localhost:5173` del CORS (API y bucket de fotos) y acotar `AllowedHeaders` del bucket.
> 7. Política en los buckets que niegue `aws:SecureTransport=false`.
> 8. Fotos de prueba en el bucket de fotos (10 objetos ficticios) y borrar una carga no borra sus fotos.
> 9. Quitar a alguien de un grupo no corta su sesión hasta que expire el token (1 h): acortar `IdTokenValidity` si hace falta.
> 10. `03-cognito.ps1` imprime claves temporales en la terminal y `usuarios-web-temp.ps1` las deja en `%TEMP%` hasta correr `-Borrar`.
> 11. Sin verificar: si el repo de GitHub es público (el ID de cuenta está en `infra/salidas.json` y `src/config.ts`; no son secretos, pero identifican la cuenta).

**Riesgos / por verificar**
- ~~Que el perfil `us.anthropic.claude-haiku-4-5-20251001-v1:0` funcione desde us-east-2 con el plan gratuito.~~ Confirmado el 12 dic: la cuenta tiene cuota 0, T17 queda fuera (pendiente).
- Login con `USER_PASSWORD_AUTH` y el SDK JS: confirmarlo con la doc oficial de Cognito.
- Que Kiro funcione entrando con GitHub/Google, sin la cuenta AWS (el reto lo pide).
- Que ZXing funcione en Safari iOS (plan B: lector USB).
- Que ZXing lea el PDF417 del timbre SII con la cámara del celular (guía impresa, buena luz). No guardar fotos de guías reales en el repo (`muestras-guias/` está en .gitignore).
- Al terminar el hackathon, limpiar los recursos para no gastar créditos.
