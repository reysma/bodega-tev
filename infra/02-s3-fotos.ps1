# 02-s3-fotos.ps1: bucket privado de fotos (S3, us-east-2). Se puede correr de nuevo.
# Las rutas guias/ y carga/ se crean solas con la primera subida.
# Cuando exista CloudFront (05-web.ps1), ese script agrega su dominio al CORS.

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$cuenta = (Invoke-AwsOk sts get-caller-identity --query Account --output text).Trim()
$bucket = "bodega-tev-fotos-$cuenta"

Invoke-Aws s3api head-bucket --bucket $bucket | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "bucket $bucket"
} else {
    Write-Creando "bucket privado $bucket" "S3 > Buckets > $bucket"
    Invoke-AwsOk s3api create-bucket --bucket $bucket `
        --create-bucket-configuration "LocationConstraint=$Region" | Out-Null
    Write-Host "  Creado." -ForegroundColor Green
}

# Estos ajustes se reaplican siempre (son idempotentes).
Write-Host "`nAplicando: bloqueo de acceso público, cifrado y CORS..." -ForegroundColor Cyan
Write-Host "  Consola: S3 > $bucket > pestaña Permisos (bloqueo público y CORS) y Propiedades (cifrado)" -ForegroundColor DarkGray

Invoke-AwsOk s3api put-public-access-block --bucket $bucket `
    --public-access-block-configuration "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true" | Out-Null

$cifrado = New-JsonTemporal '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
# Si 05-web.ps1 ya corrió, conserva el dominio de CloudFront en el CORS.
$origenes = @("http://localhost:5173")
if (Test-Path $ArchivoSalidas) {
    $previas = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
    if ($previas.DominioWeb) { $origenes += "https://$($previas.DominioWeb)" }
    if ($previas.UrlWebApi) { $origenes += $previas.UrlWebApi }
}
$cors = New-JsonTemporal (@{ CORSRules = @(@{ AllowedOrigins = $origenes; AllowedMethods = @("GET","PUT","HEAD")
    AllowedHeaders = @("*"); ExposeHeaders = @("ETag"); MaxAgeSeconds = 3000 }) } | ConvertTo-Json -Depth 5)
try {
    Invoke-AwsOk s3api put-bucket-encryption --bucket $bucket `
        --server-side-encryption-configuration (ConvertTo-FileUri $cifrado) | Out-Null
    Invoke-AwsOk s3api put-bucket-cors --bucket $bucket `
        --cors-configuration (ConvertTo-FileUri $cors) | Out-Null
} finally {
    Remove-Item $cifrado, $cors -ErrorAction SilentlyContinue
}

Set-Salidas @{ BucketFotos = $bucket }
Write-Host "`nListo. IDs guardados en infra/salidas.json" -ForegroundColor Green
