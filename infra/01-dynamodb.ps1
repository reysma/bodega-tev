# 01-dynamodb.ps1: tablas de datos de Bodega TEV (DynamoDB, us-east-2). Se puede correr de nuevo.
#
# Campos de bodega-cargas (DynamoDB no tiene esquema; solo id y numeroGuia son clave):
#   id, tipo (RECIBIDA/DESPACHADA), clienteId, fecha, numeroGuia, ordenCompra, proveedor,
#   descripcion, pesoKg, volumenM3, fotoGuia, fotosCarga (1-2), creadoPor, creadoEn
# Campos de bodega-clientes (propuesta): id, nombre, rut (ficticio), contacto, email

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$consola = "DynamoDB > Tablas"

# --- bodega-cargas (clave id + índice por numeroGuia para el escaneo) ---
$tablaCargas = "bodega-cargas"
Invoke-Aws dynamodb describe-table --table-name $tablaCargas | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "tabla $tablaCargas"
} else {
    Write-Creando "tabla $tablaCargas (on-demand, con índice numeroGuia-index)" "$consola > $tablaCargas > pestaña Índices"
    $gsi = New-JsonTemporal '[{"IndexName":"numeroGuia-index","KeySchema":[{"AttributeName":"numeroGuia","KeyType":"HASH"}],"Projection":{"ProjectionType":"ALL"}}]'
    try {
        Invoke-AwsOk dynamodb create-table --table-name $tablaCargas `
            --attribute-definitions "AttributeName=id,AttributeType=S" "AttributeName=numeroGuia,AttributeType=S" `
            --key-schema "AttributeName=id,KeyType=HASH" `
            --global-secondary-indexes (ConvertTo-FileUri $gsi) `
            --billing-mode PAY_PER_REQUEST | Out-Null
    } finally { Remove-Item $gsi -ErrorAction SilentlyContinue }
    Invoke-AwsOk dynamodb wait table-exists --table-name $tablaCargas | Out-Null
    Write-Host "  Lista." -ForegroundColor Green
}

# --- bodega-clientes ---
$tablaClientes = "bodega-clientes"
Invoke-Aws dynamodb describe-table --table-name $tablaClientes | Out-Null
if ($global:AwsCodigo -eq 0) {
    Write-Existe "tabla $tablaClientes"
} else {
    Write-Creando "tabla $tablaClientes (on-demand)" "$consola > $tablaClientes"
    Invoke-AwsOk dynamodb create-table --table-name $tablaClientes `
        --attribute-definitions "AttributeName=id,AttributeType=S" `
        --key-schema "AttributeName=id,KeyType=HASH" `
        --billing-mode PAY_PER_REQUEST | Out-Null
    Invoke-AwsOk dynamodb wait table-exists --table-name $tablaClientes | Out-Null
    Write-Host "  Lista." -ForegroundColor Green
}

Set-Salidas @{
    Region        = $Region
    TablaCargas   = $tablaCargas
    IndiceGuia    = "numeroGuia-index"
    TablaClientes = $tablaClientes
}
Write-Host "`nListo. IDs guardados en infra/salidas.json" -ForegroundColor Green
