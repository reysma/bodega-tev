# probar-api.ps1: prueba la API de Bodega TEV con 2 usuarios desechables (ficticios).
# Las contraseñas se generan en memoria y NUNCA se muestran ni se guardan.
# Al terminar (incluso con error) se borran los usuarios, la carga, el cliente y la foto de prueba.

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$s = [System.IO.File]::ReadAllText($ArchivoSalidas) | ConvertFrom-Json
$api = $s.ApiUrl
$usuarios = @{
    admin    = @{ Email = "api.admin.temp@example.com";    Grupo = "ADMINS" }
    operador = @{ Email = "api.operador.temp@example.com"; Grupo = "OPERADORES" }
}
$resultados = New-Object System.Collections.ArrayList
$fotoKey = $null; $cargaId = $null; $clienteId = $null

function New-Clave {
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    $b = New-Object byte[] 24; $rng.GetBytes($b)
    "Aa1!" + ([Convert]::ToBase64String($b) -replace "[^A-Za-z0-9]", "x")
}

# Llama a la API y devuelve @{ Codigo; Cuerpo }. No lanza error con 4xx/5xx.
function Invoke-Api {
    param([string]$Metodo, [string]$Ruta, [string]$Token, $Cuerpo)
    $h = @{}
    if ($Token) { $h["Authorization"] = "Bearer $Token" }
    $p = @{ Uri = "$api$Ruta"; Method = $Metodo; Headers = $h; UseBasicParsing = $true }
    if ($null -ne $Cuerpo) { $p["Body"] = ($Cuerpo | ConvertTo-Json -Depth 5); $p["ContentType"] = "application/json" }
    try {
        $r = Invoke-WebRequest @p
        $codigo = [int]$r.StatusCode; $texto = $r.Content
    } catch {
        if (-not $_.Exception.Response) { throw }
        $codigo = [int]$_.Exception.Response.StatusCode
        $texto = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd()
    }
    $obj = $null
    if ($texto) { try { $obj = $texto | ConvertFrom-Json } catch { } }
    return @{ Codigo = $codigo; Cuerpo = $obj }
}

function Test-Caso {
    param([string]$Nombre, [int]$Esperado, [int]$Obtenido)
    $ok = ($Esperado -eq $Obtenido)
    [void]$resultados.Add([pscustomobject]@{ Caso = $Nombre; Esperado = $Esperado; Obtenido = $Obtenido; OK = $(if ($ok) { "SI" } else { "NO" }) })
}

try {
    # --- Usuarios desechables y tokens ---
    $tokens = @{}
    foreach ($rol in $usuarios.Keys) {
        $u = $usuarios[$rol]
        $clave = New-Clave
        Write-Creando "usuario desechable $($u.Email) en $($u.Grupo)" "Cognito > bodega-tev-usuarios > Usuarios (se borra al terminar)"
        Invoke-AwsOk cognito-idp admin-create-user --user-pool-id $s.UserPoolId --username $u.Email `
            --user-attributes "Name=email,Value=$($u.Email)" "Name=email_verified,Value=true" `
            --message-action SUPPRESS | Out-Null
        Invoke-AwsOk cognito-idp admin-set-user-password --user-pool-id $s.UserPoolId --username $u.Email `
            --password $clave --permanent | Out-Null
        Invoke-AwsOk cognito-idp admin-add-user-to-group --user-pool-id $s.UserPoolId --username $u.Email `
            --group-name $u.Grupo | Out-Null
        $json = Invoke-AwsOk cognito-idp initiate-auth --client-id $s.ClientId --auth-flow USER_PASSWORD_AUTH `
            --auth-parameters "USERNAME=$($u.Email),PASSWORD=$clave" --output json
        $tokens[$rol] = ($json | ConvertFrom-Json).AuthenticationResult.IdToken
        $clave = $null
    }
    $op = $tokens.operador; $ad = $tokens.admin

    # --- Sin token ---
    Test-Caso "sin token: GET /cargas" 401 (Invoke-Api GET "/cargas" $null).Codigo

    # --- Operador ---
    Test-Caso "operador: GET /cargas" 200 (Invoke-Api GET "/cargas" $op).Codigo
    Test-Caso "operador: GET /clientes" 200 (Invoke-Api GET "/clientes" $op).Codigo
    Test-Caso "operador: POST /clientes (solo admin)" 403 (Invoke-Api POST "/clientes" $op @{ nombre = "Cliente Ficticio" }).Codigo

    $r = Invoke-Api POST "/fotos/url-subida" $op @{ carpeta = "carga"; contentType = "image/jpeg" }
    Test-Caso "operador: POST /fotos/url-subida" 200 $r.Codigo
    $fotoKey = $r.Cuerpo.key
    $bytes = [byte[]](0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0xFF, 0xD9)
    try {
        $put = Invoke-WebRequest -Uri $r.Cuerpo.url -Method Put -Body $bytes -ContentType "image/jpeg" -UseBasicParsing
        Test-Caso "subida real de la foto a S3 (PUT firmado)" 200 ([int]$put.StatusCode)
    } catch { Test-Caso "subida real de la foto a S3 (PUT firmado)" 200 ([int]$_.Exception.Response.StatusCode) }
    $v = Invoke-Api GET "/fotos/url-ver?key=$fotoKey" $op
    Test-Caso "operador: GET /fotos/url-ver" 200 $v.Codigo
    try {
        $get = Invoke-WebRequest -Uri $v.Cuerpo.url -UseBasicParsing
        Test-Caso "descarga real de la foto (GET firmado)" 200 ([int]$get.StatusCode)
    } catch { Test-Caso "descarga real de la foto (GET firmado)" 200 ([int]$_.Exception.Response.StatusCode) }
    Test-Caso "operador: url-ver con key fuera de guias/carga" 400 (Invoke-Api GET "/fotos/url-ver?key=../secreto" $op).Codigo

    # El admin crea un cliente ficticio para poder crear la carga
    $c = Invoke-Api POST "/clientes" $ad @{ nombre = "Cliente Ficticio Prueba"; rut = "11.111.111-1"; contacto = "Contacto Ficticio"; email = "cliente@example.com" }
    Test-Caso "admin: POST /clientes" 201 $c.Codigo
    $clienteId = $c.Cuerpo.id
    Test-Caso "admin: PUT /clientes/{id}" 200 (Invoke-Api PUT "/clientes/$clienteId" $ad @{ contacto = "Otro Contacto" }).Codigo

    Test-Caso "operador: POST /cargas sin foto (validación)" 400 (Invoke-Api POST "/cargas" $op @{ tipo = "RECIBIDA"; clienteId = $clienteId }).Codigo
    $carga = @{ tipo = "RECIBIDA"; clienteId = $clienteId; fecha = "2026-12-12"; numeroGuia = "GUIA-PRUEBA-001"
        ordenCompra = "OC-001"; proveedor = "Proveedor Ficticio"; descripcion = "Carga de prueba"
        pesoKg = 120.5; volumenM3 = 1.2; fotosCarga = @($fotoKey) }
    $r = Invoke-Api POST "/cargas" $op $carga
    Test-Caso "operador: POST /cargas" 201 $r.Codigo
    $cargaId = $r.Cuerpo.id
    Test-Caso "operador: GET /cargas/{id}" 200 (Invoke-Api GET "/cargas/$cargaId" $op).Codigo
    Test-Caso "operador: PUT /cargas/{id}" 200 (Invoke-Api PUT "/cargas/$cargaId" $op @{ descripcion = "Carga de prueba editada" }).Codigo
    $q = Invoke-Api GET "/cargas?numeroGuia=GUIA-PRUEBA-001" $op
    Test-Caso "operador: GET /cargas?numeroGuia= (índice)" 200 $q.Codigo
    Test-Caso "  el índice devuelve la carga creada" 1 @($q.Cuerpo.items).Count
    Test-Caso "operador: DELETE /cargas/{id} (solo admin)" 403 (Invoke-Api DELETE "/cargas/$cargaId" $op).Codigo
    Test-Caso "operador: DELETE /clientes/{id} (solo admin)" 403 (Invoke-Api DELETE "/clientes/$clienteId" $op).Codigo

    # --- Admin ---
    Test-Caso "admin: GET /cargas" 200 (Invoke-Api GET "/cargas" $ad).Codigo
    Test-Caso "admin: DELETE /cargas/{id}" 200 (Invoke-Api DELETE "/cargas/$cargaId" $ad).Codigo
    $cargaId = $null
    Test-Caso "admin: DELETE /clientes/{id}" 200 (Invoke-Api DELETE "/clientes/$clienteId" $ad).Codigo
    $clienteId = $null
} finally {
    Write-Host "`nLimpiando datos y usuarios de prueba..." -ForegroundColor Cyan
    if ($fotoKey) { Invoke-Aws s3api delete-object --bucket $s.BucketFotos --key $fotoKey | Out-Null }
    foreach ($rol in $usuarios.Keys) {
        Invoke-Aws cognito-idp admin-delete-user --user-pool-id $s.UserPoolId --username $usuarios[$rol].Email | Out-Null
    }
    if ($tokens -and $cargaId)   { Invoke-Api DELETE "/cargas/$cargaId" $tokens.admin | Out-Null }
    if ($tokens -and $clienteId) { Invoke-Api DELETE "/clientes/$clienteId" $tokens.admin | Out-Null }
}

$resultados | Format-Table -AutoSize | Out-String | Write-Host
$fallos = @($resultados | Where-Object { $_.OK -eq "NO" }).Count
if ($fallos -eq 0) { Write-Host "TODOS LOS CASOS OK ($($resultados.Count))" -ForegroundColor Green }
else { Write-Host "$fallos caso(s) fallaron" -ForegroundColor Red; exit 1 }
