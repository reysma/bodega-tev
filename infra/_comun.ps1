# Funciones comunes de los scripts de infra/ (se cargan con: . "$PSScriptRoot\_comun.ps1")
# Compatible con Windows PowerShell 5.1.

$Perfil = "agentes-reyaws"
$Region = "us-east-2"
$ArchivoSalidas = Join-Path $PSScriptRoot "salidas.json"
$Utf8SinBom = New-Object System.Text.UTF8Encoding($false)

# Ejecuta aws con el perfil y la región fijos. Devuelve el texto de salida y deja el
# código de salida en $global:AwsCodigo (no lanza error: el script decide qué hacer).
function Invoke-Aws {
    $previo = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salida = & aws @args --profile $Perfil --region $Region 2>&1
    $global:AwsCodigo = $LASTEXITCODE
    $ErrorActionPreference = $previo
    return (($salida | ForEach-Object { $_.ToString() }) -join "`n")
}

# Igual que Invoke-Aws, pero detiene el script si el comando falla.
function Invoke-AwsOk {
    $salida = Invoke-Aws @args
    if ($global:AwsCodigo -ne 0) {
        throw "Falló: aws $($args -join ' ')`n$salida"
    }
    return $salida
}

# Escribe un archivo JSON temporal (UTF-8 sin BOM) y devuelve la ruta para usar con file://
function New-JsonTemporal {
    param([string]$Json)
    $ruta = Join-Path $env:TEMP ("bodega-" + [guid]::NewGuid().ToString("N") + ".json")
    [System.IO.File]::WriteAllText($ruta, $Json, $Utf8SinBom)
    return $ruta
}

function ConvertTo-FileUri {
    param([string]$Ruta)
    return "file://" + ($Ruta -replace "\\", "/")
}

# Fusiona valores en infra/salidas.json (solo IDs y nombres, nunca secretos).
function Set-Salidas {
    param([hashtable]$Valores)
    $obj = [pscustomobject]@{}
    if (Test-Path $ArchivoSalidas) {
        $texto = [System.IO.File]::ReadAllText($ArchivoSalidas)
        if ($texto.Trim()) { $obj = $texto | ConvertFrom-Json }
    }
    foreach ($clave in $Valores.Keys) {
        $obj | Add-Member -NotePropertyName $clave -NotePropertyValue $Valores[$clave] -Force
    }
    [System.IO.File]::WriteAllText($ArchivoSalidas, ($obj | ConvertTo-Json -Depth 5), $Utf8SinBom)
}

# Antes de crear algo: 1 línea con qué es y dónde verlo en la consola.
function Write-Creando {
    param([string]$Que, [string]$Donde)
    Write-Host ""
    Write-Host "CREANDO: $Que" -ForegroundColor Cyan
    Write-Host "  Consola: $Donde" -ForegroundColor DarkGray
}

function Write-Existe {
    param([string]$Que)
    Write-Host "YA EXISTE: $Que (no se toca)" -ForegroundColor Yellow
}
