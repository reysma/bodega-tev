# 05b-web-api.ps1: Plan B para publicar la web con HTTPS sin CloudFront.
# HTTP API "bodega-tev-web" + Lambda "bodega-tev-web" que lee el bucket privado de la web. Se puede correr de nuevo.
# Requiere 02 y 04 (BucketFotos y ApiId en infra/salidas.json). Todo en us-east-2 con el perfil de _comun.ps1.

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$s = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
foreach ($k in "BucketFotos", "ApiId") {
    if (-not $s.$k) { throw "Falta $k en infra/salidas.json. Corre antes 02 y 04." }
}
$cuenta    = (Invoke-AwsOk sts get-caller-identity --query Account --output text).Trim()
$bucket    = "bodega-tev-web-$cuenta"
$nombreRol = "bodega-tev-web-rol"
$nombreFn  = "bodega-tev-web"
$nombreApi = "bodega-tev-web"
$rolArn    = "arn:aws:iam::${cuenta}:role/$nombreRol"
$fnArn     = "arn:aws:lambda:${Region}:${cuenta}:function:$nombreFn"
$raiz      = Split-Path $PSScriptRoot -Parent

# --- 1. Bucket privado de la web ---
Invoke-Aws s3api head-bucket --bucket $bucket | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "bucket $bucket"
} else {
    Write-Creando "bucket privado $bucket (archivos de la web)" "S3 > Buckets > $bucket"
    Invoke-AwsOk s3api create-bucket --bucket $bucket `
        --create-bucket-configuration "LocationConstraint=$Region" | Out-Null
    Write-Host "  Creado." -ForegroundColor Green
}
Write-Host "`nAplicando: bloqueo de acceso público y cifrado al bucket web..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $bucket > Permisos / Propiedades" -ForegroundColor DarkGray
Invoke-AwsOk s3api put-public-access-block --bucket $bucket `
    --public-access-block-configuration "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true" | Out-Null
$cifrado = New-JsonTemporal '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
try {
    Invoke-AwsOk s3api put-bucket-encryption --bucket $bucket `
        --server-side-encryption-configuration (ConvertTo-FileUri $cifrado) | Out-Null
} finally { Remove-Item $cifrado -ErrorAction SilentlyContinue }

# --- 2. Rol IAM (solo s3:GetObject sobre el bucket web) ---
Invoke-Aws iam get-role --role-name $nombreRol | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "rol IAM $nombreRol"
} else {
    Write-Creando "rol IAM $nombreRol (identidad de la Lambda web)" "IAM > Roles > $nombreRol"
    $confianza = New-JsonTemporal '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
    try {
        Invoke-AwsOk iam create-role --role-name $nombreRol `
            --assume-role-policy-document (ConvertTo-FileUri $confianza) | Out-Null
    } finally { Remove-Item $confianza -ErrorAction SilentlyContinue }
    Write-Host "  Creado. Esperando 10 s a que IAM lo propague..." -ForegroundColor Green
    Start-Sleep -Seconds 10
}
Write-Host "`nAplicando permisos mínimos al rol (logs y s3:GetObject sobre $bucket)..." -ForegroundColor Cyan
Write-Host "  Consola: IAM > Roles > $nombreRol > pestaña Permisos" -ForegroundColor DarkGray
Invoke-AwsOk iam attach-role-policy --role-name $nombreRol `
    --policy-arn "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" | Out-Null
$politica = New-JsonTemporal (@"
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Action":["s3:GetObject"],"Resource":["arn:aws:s3:::$bucket/*"]}
]}
"@)
try {
    Invoke-AwsOk iam put-role-policy --role-name $nombreRol --policy-name "leer-web" `
        --policy-document (ConvertTo-FileUri $politica) | Out-Null
} finally { Remove-Item $politica -ErrorAction SilentlyContinue }

# --- 3. Lambda ---
Write-Host "`nEmpaquetando backend/web (npm install + zip)..." -ForegroundColor Cyan
$carpetaWeb = Join-Path $raiz "backend\web"
Push-Location $carpetaWeb
try {
    & npm install --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install falló" }
} finally { Pop-Location }
$zip = Join-Path $env:TEMP "bodega-tev-web.zip"
if (Test-Path $zip) { Remove-Item $zip }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($carpetaWeb, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

# BUCKET_FOTOS y URL_API solo alimentan el CSP de las cabeceras (no son secretos).
$entorno = New-JsonTemporal (@{ Variables = @{ BUCKET_WEB = $bucket; BUCKET_FOTOS = $s.BucketFotos; URL_API = $s.ApiUrl } } | ConvertTo-Json -Depth 4)
try {
    Invoke-Aws lambda get-function --function-name $nombreFn | Out-Null
    if ($global:AwsCodigo -eq 0) {
        Write-Existe "Lambda $nombreFn (se actualiza su código y configuración)"
        Invoke-AwsOk lambda update-function-code --function-name $nombreFn --zip-file "fileb://$($zip -replace '\\','/')" | Out-Null
        Invoke-AwsOk lambda wait function-updated --function-name $nombreFn | Out-Null
        Invoke-AwsOk lambda update-function-configuration --function-name $nombreFn `
            --runtime nodejs22.x --handler index.handler --timeout 10 --memory-size 256 `
            --role $rolArn --environment (ConvertTo-FileUri $entorno) | Out-Null
        Invoke-AwsOk lambda wait function-updated --function-name $nombreFn | Out-Null
    } else {
        Write-Creando "función Lambda $nombreFn (Node.js 22, sirve la web desde S3)" "Lambda > Funciones > $nombreFn"
        Invoke-AwsOk lambda create-function --function-name $nombreFn --runtime nodejs22.x `
            --handler index.handler --role $rolArn --timeout 10 --memory-size 256 `
            --zip-file "fileb://$($zip -replace '\\','/')" --environment (ConvertTo-FileUri $entorno) | Out-Null
        Invoke-AwsOk lambda wait function-active-v2 --function-name $nombreFn | Out-Null
        Write-Host "  Creada." -ForegroundColor Green
    }
} finally {
    Remove-Item $entorno -ErrorAction SilentlyContinue
    Remove-Item $zip -ErrorAction SilentlyContinue
}

# --- 4. HTTP API de la web ---
$apis = (Invoke-AwsOk apigatewayv2 get-apis --output json) | ConvertFrom-Json
$api = $apis.Items | Where-Object { $_.Name -eq $nombreApi } | Select-Object -First 1
if ($api) {
    $webApiId = $api.ApiId
    Write-Existe "HTTP API $nombreApi ($webApiId)"
} else {
    Write-Creando "HTTP API $nombreApi (URL HTTPS de la web)" "API Gateway > APIs > $nombreApi"
    $json = Invoke-AwsOk apigatewayv2 create-api --name $nombreApi --protocol-type HTTP --output json
    $webApiId = ($json | ConvertFrom-Json).ApiId
    Write-Host "  Creada: $webApiId" -ForegroundColor Green
}
$urlWeb = "https://$webApiId.execute-api.$Region.amazonaws.com"

$ints = (Invoke-AwsOk apigatewayv2 get-integrations --api-id $webApiId --output json) | ConvertFrom-Json
$int = $ints.Items | Where-Object { $_.IntegrationUri -eq $fnArn } | Select-Object -First 1
if ($int) {
    $intId = $int.IntegrationId
    Write-Existe "integración con $nombreFn ($intId)"
} else {
    Write-Creando "integración AWS_PROXY hacia la Lambda $nombreFn" "API Gateway > $nombreApi > Integraciones"
    $json = Invoke-AwsOk apigatewayv2 create-integration --api-id $webApiId --integration-type AWS_PROXY `
        --integration-uri $fnArn --payload-format-version 2.0 --output json
    $intId = ($json | ConvertFrom-Json).IntegrationId
    Write-Host "  Creada: $intId" -ForegroundColor Green
}

$rutas = ((Invoke-AwsOk apigatewayv2 get-routes --api-id $webApiId --output json) | ConvertFrom-Json).Items
if ($rutas | Where-Object { $_.RouteKey -eq '$default' }) {
    Write-Existe 'ruta $default'
} else {
    Write-Creando 'ruta $default (todas las rutas van a la Lambda; la web es pública, los datos los protege el login)' "API Gateway > $nombreApi > Rutas"
    Invoke-AwsOk apigatewayv2 create-route --api-id $webApiId --route-key '$default' --target "integrations/$intId" | Out-Null
    Write-Host "  Creada." -ForegroundColor Green
}

Invoke-Aws apigatewayv2 get-stage --api-id $webApiId --stage-name '$default' | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe 'etapa $default'
} else {
    Write-Creando 'etapa $default con despliegue automático' "API Gateway > $nombreApi > Etapas"
    Invoke-AwsOk apigatewayv2 create-stage --api-id $webApiId --stage-name '$default' --auto-deploy | Out-Null
    Write-Host "  Creada." -ForegroundColor Green
}

# Límite de peticiones de la web (más amplio que el de la API de datos: cada visita baja ~10 archivos).
Invoke-AwsOk apigatewayv2 update-stage --api-id $webApiId --stage-name '$default' `
    --default-route-settings "ThrottlingRateLimit=50,ThrottlingBurstLimit=100" | Out-Null
Write-Host "  Límite de la web: 50 peticiones/s (ráfaga 100)." -ForegroundColor Green

$politicaFn = Invoke-Aws lambda get-policy --function-name $nombreFn
if ($global:AwsCodigo -eq 0 -and $politicaFn -match "apigw-invoke") {
    Write-Existe "permiso apigw-invoke en la Lambda"
} else {
    Write-Creando "permiso de invocación API Gateway -> Lambda" "Lambda > $nombreFn > Configuración > Permisos > Política basada en recursos"
    Invoke-AwsOk lambda add-permission --function-name $nombreFn --statement-id apigw-invoke `
        --action lambda:InvokeFunction --principal apigateway.amazonaws.com `
        --source-arn "arn:aws:execute-api:${Region}:${cuenta}:${webApiId}/*/*" | Out-Null
    Write-Host "  Creado." -ForegroundColor Green
}

Set-Salidas @{ BucketWeb = $bucket; ApiWebId = $webApiId; UrlWebApi = $urlWeb; LambdaWeb = $nombreFn; RolWeb = $nombreRol }

# --- 5. CORS con la URL de la web (fotos y API de datos) ---
$origenes = @("http://localhost:5173", $urlWeb)
if ($s.DominioWeb) { $origenes += "https://$($s.DominioWeb)" }
Write-Host "`nAgregando $urlWeb al CORS del bucket de fotos y de la API de datos..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $($s.BucketFotos) > Permisos > CORS  |  API Gateway > $($s.ApiId) > CORS" -ForegroundColor DarkGray
$corsFotos = New-JsonTemporal (@{ CORSRules = @(@{ AllowedOrigins = $origenes; AllowedMethods = @("GET","PUT","HEAD")
    AllowedHeaders = @("*"); ExposeHeaders = @("ETag"); MaxAgeSeconds = 3000 }) } | ConvertTo-Json -Depth 5)
$corsApi = New-JsonTemporal (@{ AllowOrigins = $origenes; AllowMethods = @("GET","POST","PUT","DELETE")
    AllowHeaders = @("authorization","content-type"); MaxAge = 3000 } | ConvertTo-Json -Depth 5)
try {
    Invoke-AwsOk s3api put-bucket-cors --bucket $s.BucketFotos --cors-configuration (ConvertTo-FileUri $corsFotos) | Out-Null
    Invoke-AwsOk apigatewayv2 update-api --api-id $s.ApiId --cors-configuration (ConvertTo-FileUri $corsApi) | Out-Null
} finally { Remove-Item $corsFotos, $corsApi -ErrorAction SilentlyContinue }
Write-Host "  Listo." -ForegroundColor Green

# --- 6. Build y subida ---
Write-Host "`nCompilando la web (npm run build)..." -ForegroundColor Cyan
Push-Location $raiz
try {
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build falló" }
} finally { Pop-Location }
$carpetaDist = Join-Path $raiz "dist"
if (-not (Test-Path (Join-Path $carpetaDist "index.html"))) { throw "No existe dist/index.html tras el build" }
$grandes = Get-ChildItem $carpetaDist -Recurse -File | Where-Object { $_.Length -gt 4MB }
if ($grandes) { throw "Hay archivos de más de 4 MB que la Lambda no puede devolver (tope 6 MB en base64): $($grandes.FullName -join ', ')" }

Write-Host "`nSubiendo dist/ a s3://$bucket ..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $bucket > Objetos" -ForegroundColor DarkGray
Invoke-AwsOk s3 sync $carpetaDist "s3://$bucket" --delete | Out-Null
Write-Host "  Subido." -ForegroundColor Green

Write-Host "`nListo. Abre en el celular: $urlWeb" -ForegroundColor Green
Write-Host "IDs guardados en infra/salidas.json" -ForegroundColor Green
