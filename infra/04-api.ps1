# 04-api.ps1: API de Bodega TEV (IAM + Lambda + API Gateway HTTP API, us-east-2). Se puede correr de nuevo.
# Requiere haber corrido 01, 02 y 03 (lee los IDs de infra/salidas.json). No guarda secretos.

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$s = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
foreach ($k in "TablaCargas", "TablaClientes", "IndiceGuia", "BucketFotos", "UserPoolId", "ClientId") {
    if (-not $s.$k) { throw "Falta $k en infra/salidas.json. Corre antes 01, 02 y 03." }
}
$cuenta     = (Invoke-AwsOk sts get-caller-identity --query Account --output text).Trim()
$nombreRol  = "bodega-tev-api-rol"
$nombreFn   = "bodega-tev-api"
$nombreApi  = "bodega-tev-api"
$rolArn     = "arn:aws:iam::${cuenta}:role/$nombreRol"
$fnArn      = "arn:aws:lambda:${Region}:${cuenta}:function:$nombreFn"
$arnTablas  = "arn:aws:dynamodb:${Region}:${cuenta}:table/$($s.TablaCargas)"
$arnClientes = "arn:aws:dynamodb:${Region}:${cuenta}:table/$($s.TablaClientes)"

# --- 1. Rol IAM de la Lambda ---
Invoke-Aws iam get-role --role-name $nombreRol | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "rol IAM $nombreRol"
} else {
    Write-Creando "rol IAM $nombreRol (identidad que usa la Lambda)" "IAM > Roles > $nombreRol"
    $confianza = New-JsonTemporal '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
    try {
        Invoke-AwsOk iam create-role --role-name $nombreRol `
            --assume-role-policy-document (ConvertTo-FileUri $confianza) | Out-Null
    } finally { Remove-Item $confianza -ErrorAction SilentlyContinue }
    Write-Host "  Creado. Esperando 10 s a que IAM lo propague..." -ForegroundColor Green
    Start-Sleep -Seconds 10
}

Write-Host "`nAplicando permisos mínimos al rol (logs, 2 tablas DynamoDB, fotos guias/ y carga/ de S3)..." -ForegroundColor Cyan
Write-Host "  Consola: IAM > Roles > $nombreRol > pestaña Permisos" -ForegroundColor DarkGray
Invoke-AwsOk iam attach-role-policy --role-name $nombreRol `
    --policy-arn "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" | Out-Null
$politica = New-JsonTemporal (@"
{"Version":"2012-10-17","Statement":[
 {"Effect":"Allow","Action":["dynamodb:GetItem","dynamodb:PutItem","dynamodb:DeleteItem","dynamodb:Scan","dynamodb:Query"],
  "Resource":["$arnTablas","$arnTablas/index/$($s.IndiceGuia)","$arnClientes"]},
 {"Effect":"Allow","Action":["s3:PutObject","s3:GetObject"],
  "Resource":["arn:aws:s3:::$($s.BucketFotos)/guias/*","arn:aws:s3:::$($s.BucketFotos)/carga/*"]}
]}
"@)
try {
    Invoke-AwsOk iam put-role-policy --role-name $nombreRol --policy-name "acceso-bodega" `
        --policy-document (ConvertTo-FileUri $politica) | Out-Null
} finally { Remove-Item $politica -ErrorAction SilentlyContinue }

# --- 2. Lambda ---
Write-Host "`nEmpaquetando backend/api (npm install + zip)..." -ForegroundColor Cyan
$carpetaApi = Join-Path (Split-Path $PSScriptRoot -Parent) "backend\api"
Push-Location $carpetaApi
try {
    & npm install --omit=dev --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install falló" }
} finally { Pop-Location }
$zip = Join-Path $env:TEMP "bodega-tev-api.zip"
if (Test-Path $zip) { Remove-Item $zip }
Add-Type -AssemblyName System.IO.Compression.FileSystem
# CreateFromDirectory usa "/" en las rutas del zip (Compress-Archive de PS 5.1 usa "\" y rompe en Linux).
[System.IO.Compression.ZipFile]::CreateFromDirectory($carpetaApi, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$entorno = New-JsonTemporal (@{ Variables = @{
    TABLA_CARGAS = $s.TablaCargas; TABLA_CLIENTES = $s.TablaClientes
    INDICE_GUIA = $s.IndiceGuia; BUCKET_FOTOS = $s.BucketFotos } } | ConvertTo-Json -Depth 4)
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
        Write-Creando "función Lambda $nombreFn (Node.js 22, 256 MB, 10 s)" "Lambda > Funciones > $nombreFn"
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

# --- 3. HTTP API ---
# Si 05-web.ps1 ya corrió, conserva el dominio de CloudFront en el CORS.
$origenes = @("http://localhost:5173")
if ($s.DominioWeb) { $origenes += "https://$($s.DominioWeb)" }
if ($s.UrlWebApi) { $origenes += $s.UrlWebApi }
$cors = New-JsonTemporal (@{ AllowOrigins = $origenes; AllowMethods = @("GET","POST","PUT","DELETE")
    AllowHeaders = @("authorization","content-type"); MaxAge = 3000 } | ConvertTo-Json -Depth 5)
try {
    $apis = (Invoke-AwsOk apigatewayv2 get-apis --output json) | ConvertFrom-Json
    $api = $apis.Items | Where-Object { $_.Name -eq $nombreApi } | Select-Object -First 1
    if ($api) {
        $apiId = $api.ApiId
        Write-Existe "HTTP API $nombreApi ($apiId); se reaplica el CORS"
        Invoke-AwsOk apigatewayv2 update-api --api-id $apiId --cors-configuration (ConvertTo-FileUri $cors) | Out-Null
    } else {
        Write-Creando "HTTP API $nombreApi (puerta de entrada HTTPS con CORS)" "API Gateway > APIs > $nombreApi"
        $json = Invoke-AwsOk apigatewayv2 create-api --name $nombreApi --protocol-type HTTP `
            --cors-configuration (ConvertTo-FileUri $cors) --output json
        $apiId = ($json | ConvertFrom-Json).ApiId
        Write-Host "  Creada: $apiId" -ForegroundColor Green
    }
} finally { Remove-Item $cors -ErrorAction SilentlyContinue }

# --- 4. Autorizador JWT de Cognito ---
$auts = (Invoke-AwsOk apigatewayv2 get-authorizers --api-id $apiId --output json) | ConvertFrom-Json
$aut = $auts.Items | Where-Object { $_.Name -eq "cognito-jwt" } | Select-Object -First 1
if ($aut) {
    $autId = $aut.AuthorizerId
    Write-Existe "autorizador cognito-jwt ($autId)"
} else {
    Write-Creando "autorizador JWT cognito-jwt (valida el token de Cognito)" "API Gateway > $nombreApi > Autorización"
    $emisor = "https://cognito-idp.$Region.amazonaws.com/$($s.UserPoolId)"
    $json = Invoke-AwsOk apigatewayv2 create-authorizer --api-id $apiId --name cognito-jwt `
        --authorizer-type JWT --identity-source '$request.header.Authorization' `
        --jwt-configuration "Audience=$($s.ClientId),Issuer=$emisor" --output json
    $autId = ($json | ConvertFrom-Json).AuthorizerId
    Write-Host "  Creado: $autId" -ForegroundColor Green
}

# --- 5. Integración con la Lambda ---
$ints = (Invoke-AwsOk apigatewayv2 get-integrations --api-id $apiId --output json) | ConvertFrom-Json
$int = $ints.Items | Where-Object { $_.IntegrationUri -eq $fnArn } | Select-Object -First 1
if ($int) {
    $intId = $int.IntegrationId
    Write-Existe "integración con $nombreFn ($intId)"
} else {
    Write-Creando "integración AWS_PROXY hacia la Lambda $nombreFn" "API Gateway > $nombreApi > Integraciones"
    $json = Invoke-AwsOk apigatewayv2 create-integration --api-id $apiId --integration-type AWS_PROXY `
        --integration-uri $fnArn --payload-format-version 2.0 --output json
    $intId = ($json | ConvertFrom-Json).IntegrationId
    Write-Host "  Creada: $intId" -ForegroundColor Green
}

# --- 6. Rutas (todas con el autorizador JWT) ---
$rutas = @(
    "GET /cargas", "GET /cargas/{id}", "POST /cargas", "PUT /cargas/{id}", "DELETE /cargas/{id}",
    "GET /clientes", "POST /clientes", "PUT /clientes/{id}", "DELETE /clientes/{id}",
    "POST /fotos/url-subida", "GET /fotos/url-ver"
)
$existentes = ((Invoke-AwsOk apigatewayv2 get-routes --api-id $apiId --output json) | ConvertFrom-Json).Items
foreach ($r in $rutas) {
    if ($existentes | Where-Object { $_.RouteKey -eq $r }) {
        Write-Existe "ruta $r"
    } else {
        Write-Creando "ruta $r (requiere token)" "API Gateway > $nombreApi > Rutas"
        Invoke-AwsOk apigatewayv2 create-route --api-id $apiId --route-key $r `
            --target "integrations/$intId" --authorization-type JWT --authorizer-id $autId | Out-Null
        Write-Host "  Creada." -ForegroundColor Green
    }
}

# --- 7. Etapa $default con despliegue automático ---
Invoke-Aws apigatewayv2 get-stage --api-id $apiId --stage-name '$default' | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe 'etapa $default'
} else {
    Write-Creando 'etapa $default con despliegue automático' "API Gateway > $nombreApi > Etapas"
    Invoke-AwsOk apigatewayv2 create-stage --api-id $apiId --stage-name '$default' --auto-deploy | Out-Null
    Write-Host "  Creada." -ForegroundColor Green
}

# Límite de peticiones (se reaplica siempre). Frena abusos y gasto; el uso normal de la bodega es muy inferior.
Invoke-AwsOk apigatewayv2 update-stage --api-id $apiId --stage-name '$default' `
    --default-route-settings "ThrottlingRateLimit=20,ThrottlingBurstLimit=40" | Out-Null
Write-Host "  Límite de la API: 20 peticiones/s (ráfaga 40)." -ForegroundColor Green

# --- 8. Permiso para que API Gateway invoque la Lambda ---
$politicaFn = Invoke-Aws lambda get-policy --function-name $nombreFn
if ($global:AwsCodigo -eq 0 -and $politicaFn -match "apigw-invoke") {
    Write-Existe "permiso apigw-invoke en la Lambda"
} else {
    Write-Creando "permiso de invocación API Gateway -> Lambda" "Lambda > $nombreFn > Configuración > Permisos > Política basada en recursos"
    Invoke-AwsOk lambda add-permission --function-name $nombreFn --statement-id apigw-invoke `
        --action lambda:InvokeFunction --principal apigateway.amazonaws.com `
        --source-arn "arn:aws:execute-api:${Region}:${cuenta}:${apiId}/*/*" | Out-Null
    Write-Host "  Creado." -ForegroundColor Green
}

$apiUrl = "https://$apiId.execute-api.$Region.amazonaws.com"
Set-Salidas @{ ApiId = $apiId; ApiUrl = $apiUrl; LambdaApi = $nombreFn; RolApi = $nombreRol }
Write-Host "`nListo. URL de la API: $apiUrl (guardada en infra/salidas.json)" -ForegroundColor Green
