# usuarios-web-temp.ps1: crea (o borra con -Borrar) 2 usuarios desechables ficticios para probar la web.
# Quedan con contraseña temporal (para probar el cambio obligatorio). Las credenciales se escriben
# SOLO en el archivo indicado en -ArchivoCredenciales (fuera del repo) y nunca en la terminal.
param(
    [switch]$Borrar,
    [string]$ArchivoCredenciales = (Join-Path $env:TEMP "bodega-web-temp.json")
)

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$s = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
$usuarios = @(
    @{ Rol = "admin";    Email = "web.admin.temp@example.com";    Grupo = "ADMINS" },
    @{ Rol = "operador"; Email = "web.operador.temp@example.com"; Grupo = "OPERADORES" }
)

function New-Clave {
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    $b = New-Object byte[] 18; $rng.GetBytes($b)
    "Aa1!" + ([Convert]::ToBase64String($b) -replace "[^A-Za-z0-9]", "x")
}

if ($Borrar) {
    foreach ($u in $usuarios) {
        Invoke-Aws cognito-idp admin-delete-user --user-pool-id $s.UserPoolId --username $u.Email | Out-Null
        Write-Host "Borrado (o no existía): $($u.Email)"
    }
    Remove-Item $ArchivoCredenciales -ErrorAction SilentlyContinue
    return
}

$cred = @{}
foreach ($u in $usuarios) {
    Invoke-Aws cognito-idp admin-delete-user --user-pool-id $s.UserPoolId --username $u.Email | Out-Null
    $clave = New-Clave
    Write-Creando "usuario desechable $($u.Email) en $($u.Grupo)" "Cognito > bodega-tev-usuarios > Usuarios (se borra con -Borrar)"
    Invoke-AwsOk cognito-idp admin-create-user --user-pool-id $s.UserPoolId --username $u.Email `
        --user-attributes "Name=email,Value=$($u.Email)" "Name=email_verified,Value=true" `
        --temporary-password $clave --message-action SUPPRESS | Out-Null
    Invoke-AwsOk cognito-idp admin-add-user-to-group --user-pool-id $s.UserPoolId --username $u.Email `
        --group-name $u.Grupo | Out-Null
    $cred[$u.Rol] = @{ email = $u.Email; clave = $clave }
}
[System.IO.File]::WriteAllText($ArchivoCredenciales, ($cred | ConvertTo-Json -Depth 4), $Utf8SinBom)
Write-Host "Credenciales guardadas en $ArchivoCredenciales (no se muestran)."
