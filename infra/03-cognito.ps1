# 03-cognito.ps1: login de Bodega TEV (Cognito, us-east-2). Se puede correr de nuevo.
# Las contraseñas temporales de los usuarios de prueba se muestran SOLO en esta terminal;
# no se guardan en ningún archivo. Si un usuario ya existe, no se le cambia la contraseña.
# Autorregistro desactivado: solo el admin crea usuarios (AllowAdminCreateUserOnly=true).

. "$PSScriptRoot\_comun.ps1"
$ErrorActionPreference = "Stop"

$nombrePool   = "bodega-tev-usuarios"
$nombreClient = "bodega-tev-web"
$usuarios = @(
    @{ Email = "admin.prueba@example.com";    Grupo = "ADMINS" },
    @{ Email = "operador.demo@example.com";   Grupo = "OPERADORES" }
)

function New-ContrasenaTemporal {
    $rng = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
    function Elegir([string]$juego, [int]$n) {
        $bytes = New-Object byte[] $n
        $rng.GetBytes($bytes)
        -join ($bytes | ForEach-Object { $juego[$_ % $juego.Length] })
    }
    $mezcla = (Elegir "ABCDEFGHJKLMNPQRSTUVWXYZ" 3) + (Elegir "abcdefghijkmnpqrstuvwxyz" 4) +
              (Elegir "23456789" 3) + (Elegir "!#*-_" 2)
    # Barajar para que las clases no queden en orden fijo
    $orden = New-Object byte[] $mezcla.Length
    $rng.GetBytes($orden)
    $barajada = for ($i = 0; $i -lt $mezcla.Length; $i++) { [pscustomobject]@{ c = $mezcla[$i]; k = $orden[$i] } }
    -join ($barajada | Sort-Object k | ForEach-Object { $_.c })
}

# --- User pool ---
$pools = (Invoke-AwsOk cognito-idp list-user-pools --max-results 60 --output json) | ConvertFrom-Json
$pool = $pools.UserPools | Where-Object { $_.Name -eq $nombrePool } | Select-Object -First 1
if ($pool) {
    $poolId = $pool.Id
    Write-Existe "user pool $nombrePool ($poolId)"
    # Reaplica la política de contraseña (mínimo 12). update-user-pool reinicia lo que no se pasa, así que se
    # repiten los demás ajustes actuales. Rige para contraseñas nuevas; las ya creadas no cambian.
    Write-Host "  Reaplicando política de contraseña (mínimo 12)..." -ForegroundColor Cyan
    Write-Host "  Consola: Cognito > $nombrePool > Métodos de inicio de sesión / Política de contraseñas" -ForegroundColor DarkGray
    Invoke-AwsOk cognito-idp update-user-pool --user-pool-id $poolId `
        --policies "PasswordPolicy={MinimumLength=12,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true,RequireSymbols=true,TemporaryPasswordValidityDays=7}" `
        --admin-create-user-config "AllowAdminCreateUserOnly=true" `
        --auto-verified-attributes email `
        --account-recovery-setting "RecoveryMechanisms=[{Priority=1,Name=verified_email},{Priority=2,Name=verified_phone_number}]" `
        --verification-message-template "DefaultEmailOption=CONFIRM_WITH_CODE" `
        --email-configuration "EmailSendingAccount=COGNITO_DEFAULT" `
        --mfa-configuration OFF --deletion-protection INACTIVE | Out-Null
} else {
    Write-Creando "user pool $nombrePool (login por email, sin autorregistro, nivel Lite)" "Cognito > Grupos de usuarios > $nombrePool"
    $json = Invoke-AwsOk cognito-idp create-user-pool --pool-name $nombrePool `
        --user-pool-tier LITE `
        --username-attributes email `
        --auto-verified-attributes email `
        --admin-create-user-config "AllowAdminCreateUserOnly=true" `
        --policies "PasswordPolicy={MinimumLength=12,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true,RequireSymbols=true}" `
        --output json
    $poolId = ($json | ConvertFrom-Json).UserPool.Id
    Write-Host "  Creado: $poolId" -ForegroundColor Green
}

# --- Grupos ---
foreach ($grupo in "ADMINS", "OPERADORES") {
    Invoke-Aws cognito-idp get-group --user-pool-id $poolId --group-name $grupo | Out-Null
    if ($global:AwsCodigo -eq 0) {
        Write-Existe "grupo $grupo"
    } else {
        Write-Creando "grupo $grupo" "Cognito > $nombrePool > pestaña Grupos"
        Invoke-AwsOk cognito-idp create-group --user-pool-id $poolId --group-name $grupo | Out-Null
        Write-Host "  Creado." -ForegroundColor Green
    }
}

# --- Cliente de app (público, sin secreto) ---
$clientes = (Invoke-AwsOk cognito-idp list-user-pool-clients --user-pool-id $poolId --max-results 60 --output json) | ConvertFrom-Json
$cli = $clientes.UserPoolClients | Where-Object { $_.ClientName -eq $nombreClient } | Select-Object -First 1
if ($cli) {
    $clientId = $cli.ClientId
    Write-Existe "cliente de app $nombreClient ($clientId)"
} else {
    Write-Creando "cliente de app público $nombreClient (USER_PASSWORD_AUTH, sin secreto)" "Cognito > $nombrePool > Clientes de aplicación"
    $json = Invoke-AwsOk cognito-idp create-user-pool-client --user-pool-id $poolId `
        --client-name $nombreClient --no-generate-secret `
        --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH `
        --prevent-user-existence-errors ENABLED --output json
    $clientId = ($json | ConvertFrom-Json).UserPoolClient.ClientId
    Write-Host "  Creado: $clientId" -ForegroundColor Green
}

# --- Usuarios de prueba (ficticios) ---
$mostrar = @()
foreach ($u in $usuarios) {
    Invoke-Aws cognito-idp admin-get-user --user-pool-id $poolId --username $u.Email | Out-Null
    if ($global:AwsCodigo -eq 0) {
        Write-Existe "usuario $($u.Email)"
        continue
    }
    Write-Creando "usuario de prueba $($u.Email) en el grupo $($u.Grupo)" "Cognito > $nombrePool > pestaña Usuarios"
    $clave = New-ContrasenaTemporal
    Invoke-AwsOk cognito-idp admin-create-user --user-pool-id $poolId --username $u.Email `
        --user-attributes "Name=email,Value=$($u.Email)" "Name=email_verified,Value=true" `
        --temporary-password $clave --message-action SUPPRESS | Out-Null
    Invoke-AwsOk cognito-idp admin-add-user-to-group --user-pool-id $poolId --username $u.Email `
        --group-name $u.Grupo | Out-Null
    Write-Host "  Creado." -ForegroundColor Green
    $mostrar += [pscustomobject]@{ Usuario = $u.Email; Grupo = $u.Grupo; ContrasenaTemporal = $clave }
}

Set-Salidas @{ UserPoolId = $poolId; ClientId = $clientId }

if ($mostrar.Count -gt 0) {
    Write-Host "`n=== CONTRASEÑAS TEMPORALES (solo se muestran ahora; el primer ingreso pide cambiarlas) ===" -ForegroundColor Magenta
    $mostrar | Format-Table -AutoSize | Out-String | Write-Host
}
Write-Host "Listo. IDs guardados en infra/salidas.json" -ForegroundColor Green
