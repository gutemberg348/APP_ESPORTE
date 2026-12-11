[CmdletBinding(DefaultParameterSetName = 'BuildAndSubmit')]
param(
    [Parameter(Mandatory, ParameterSetName = 'ByBuildId')]
    [Guid]$BuildId,

    [Parameter(Mandatory, ParameterSetName = 'ByIpaUrl')]
    [ValidatePattern('^https://\S+$')]
    [string]$IpaUrl
)

$ErrorActionPreference = 'Stop'
$mobilePath = Join-Path $PSScriptRoot '..\apps\mobile'
Push-Location -LiteralPath $mobilePath
try {
    if ($PSCmdlet.ParameterSetName -eq 'ByBuildId') {
        & npx.cmd --yes eas-cli@latest submit --platform ios --profile production --id $BuildId.ToString() --wait
    } elseif ($PSCmdlet.ParameterSetName -eq 'ByIpaUrl') {
        & npx.cmd --yes eas-cli@latest submit --platform ios --profile production --url $IpaUrl --wait
    } else {
        & npx.cmd --yes eas-cli@latest build --platform ios --profile production --auto-submit --wait
    }
    $result = $LASTEXITCODE
} finally {
    Pop-Location
}

exit $result
