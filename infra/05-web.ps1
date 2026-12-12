# 05-web.ps1: publica la web (S3 privado + CloudFront con OAC y HTTPS). Se puede correr de nuevo.
# Requiere 02 y 04 (lee BucketFotos y ApiId de infra/salidas.json). Todo va en us-east-2 con el perfil de _comun.ps1.
# Al final agrega el dominio de CloudFront al CORS del bucket de fotos y de la API.

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$s = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
foreach ($k in "BucketFotos", "ApiId") {
    if (-not $s.$k) { throw "Falta $k en infra/salidas.json. Corre antes 02 y 04." }
}
$cuenta    = (Invoke-AwsOk sts get-caller-identity --query Account --output text).Trim()
$bucket    = "bodega-tev-web-$cuenta"
$nombreOac = "bodega-tev-web-oac"
$comentario = "bodega-tev-web"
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

# --- 2. Origin Access Control (OAC) ---
$oacs = (Invoke-AwsOk cloudfront list-origin-access-controls --output json) | ConvertFrom-Json
$oac = $oacs.OriginAccessControlList.Items | Where-Object { $_.Name -eq $nombreOac } | Select-Object -First 1
if ($oac) {
    $oacId = $oac.Id
    Write-Existe "OAC $nombreOac ($oacId)"
} else {
    Write-Creando "OAC $nombreOac (CloudFront firma sus pedidos a S3)" "CloudFront > Seguridad > Controles de acceso al origen"
    $cfg = New-JsonTemporal (@{ Name = $nombreOac; Description = "Acceso de CloudFront al bucket web de Bodega TEV"
        SigningProtocol = "sigv4"; SigningBehavior = "always"; OriginAccessControlOriginType = "s3" } | ConvertTo-Json)
    try {
        $json = Invoke-AwsOk cloudfront create-origin-access-control --origin-access-control-config (ConvertTo-FileUri $cfg) --output json
    } finally { Remove-Item $cfg -ErrorAction SilentlyContinue }
    $oacId = ($json | ConvertFrom-Json).OriginAccessControl.Id
    Write-Host "  Creado: $oacId" -ForegroundColor Green
}

# --- 3. Distribución de CloudFront ---
$dists = (Invoke-AwsOk cloudfront list-distributions --output json) | ConvertFrom-Json
$dist = $dists.DistributionList.Items | Where-Object { $_.Comment -eq $comentario } | Select-Object -First 1
$yaExistia = [bool]$dist
if ($dist) {
    $distId = $dist.Id
    $dominio = $dist.DomainName
    Write-Existe "distribución $comentario ($distId, $dominio)"
} else {
    Write-Creando "distribución CloudFront $comentario (HTTPS, origen = bucket web con OAC)" "CloudFront > Distribuciones"
    $origen = "$bucket.s3.$Region.amazonaws.com"
    $config = New-JsonTemporal (@"
{
 "CallerReference":"bodega-tev-web-$([guid]::NewGuid().ToString('N'))",
 "Comment":"$comentario",
 "Enabled":true,
 "DefaultRootObject":"index.html",
 "PriceClass":"PriceClass_100",
 "HttpVersion":"http2",
 "Origins":{"Quantity":1,"Items":[{"Id":"web-s3","DomainName":"$origen","OriginAccessControlId":"$oacId","S3OriginConfig":{"OriginAccessIdentity":""}}]},
 "DefaultCacheBehavior":{
   "TargetOriginId":"web-s3","ViewerProtocolPolicy":"redirect-to-https","Compress":true,
   "AllowedMethods":{"Quantity":2,"Items":["GET","HEAD"],"CachedMethods":{"Quantity":2,"Items":["GET","HEAD"]}},
   "CachePolicyId":"658327ea-f89d-4fab-a63d-7e88639e58f6"},
 "CustomErrorResponses":{"Quantity":2,"Items":[
   {"ErrorCode":403,"ResponsePagePath":"/index.html","ResponseCode":"200","ErrorCachingMinTTL":10},
   {"ErrorCode":404,"ResponsePagePath":"/index.html","ResponseCode":"200","ErrorCachingMinTTL":10}]}
}
"@)
    try {
        $json = Invoke-AwsOk cloudfront create-distribution --distribution-config (ConvertTo-FileUri $config) --output json
    } finally { Remove-Item $config -ErrorAction SilentlyContinue }
    $d = ($json | ConvertFrom-Json).Distribution
    $distId = $d.Id
    $dominio = $d.DomainName
    Write-Host "  Creada: $distId ($dominio)" -ForegroundColor Green
}

# --- 4. Política del bucket web: solo esta distribución puede leer ---
Write-Host "`nAplicando política del bucket web (solo lectura desde la distribución $distId)..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $bucket > Permisos > Política del bucket" -ForegroundColor DarkGray
$politica = New-JsonTemporal (@"
{"Version":"2012-10-17","Statement":[{"Sid":"SoloCloudFront","Effect":"Allow",
 "Principal":{"Service":"cloudfront.amazonaws.com"},"Action":"s3:GetObject",
 "Resource":"arn:aws:s3:::$bucket/*",
 "Condition":{"StringEquals":{"AWS:SourceArn":"arn:aws:cloudfront::${cuenta}:distribution/$distId"}}}]}
"@)
try {
    Invoke-AwsOk s3api put-bucket-policy --bucket $bucket --policy (ConvertTo-FileUri $politica) | Out-Null
} finally { Remove-Item $politica -ErrorAction SilentlyContinue }

Set-Salidas @{ BucketWeb = $bucket; OacId = $oacId; DistribucionId = $distId
               DominioWeb = $dominio; UrlWeb = "https://$dominio" }

# --- 5. CORS con el dominio de CloudFront (fotos y API) ---
$origenes = @("http://localhost:5173", "https://$dominio")
if ($s.UrlWebApi) { $origenes += $s.UrlWebApi }  # conserva el Plan B (05b-web-api.ps1)
Write-Host "`nAgregando https://$dominio al CORS del bucket de fotos y de la API..." -ForegroundColor Cyan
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
$dist_dir = Join-Path $raiz "dist"
if (-not (Test-Path (Join-Path $dist_dir "index.html"))) { throw "No existe dist/index.html tras el build" }

Write-Host "`nSubiendo dist/ a s3://$bucket ..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $bucket > Objetos" -ForegroundColor DarkGray
Invoke-AwsOk s3 sync $dist_dir "s3://$bucket" --delete --exclude "index.html" `
    --cache-control "public,max-age=31536000,immutable" | Out-Null
Invoke-AwsOk s3 cp (Join-Path $dist_dir "index.html") "s3://$bucket/index.html" `
    --cache-control "no-cache" --content-type "text/html; charset=utf-8" | Out-Null
Write-Host "  Subido." -ForegroundColor Green

if ($yaExistia) {
    Write-Host "`nInvalidando la caché de CloudFront..." -ForegroundColor Cyan
    Invoke-AwsOk cloudfront create-invalidation --distribution-id $distId --paths "/*" | Out-Null
}

# --- 7. Espera a que CloudFront termine de desplegar ---
Write-Host "`nEsperando a que CloudFront despliegue (puede tardar 5-15 min)..." -ForegroundColor Cyan
Invoke-AwsOk cloudfront wait distribution-deployed --id $distId | Out-Null

Write-Host "`nListo. Abre en el celular: https://$dominio" -ForegroundColor Green
Write-Host "IDs guardados en infra/salidas.json" -ForegroundColor Green
