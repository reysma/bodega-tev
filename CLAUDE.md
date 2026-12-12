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
