param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$previewUrl = 'http://127.0.0.1:3099'
$projectApp = Join-Path $PSScriptRoot 'app'
$expectedMark = [IO.File]::ReadAllText((Join-Path $projectApp 'public/klivebox/mark.svg')).Trim()
$readPreview = {
    param($url, $expected)
    try {
        $client = New-Object Net.WebClient
        $client.Proxy = $null
        try { return ($client.DownloadString("$url/klivebox/mark.svg").Trim() -eq $expected) }
        finally { $client.Dispose() }
    } catch { return $false }
}

if (& $readPreview $previewUrl $expectedMark) {
    Write-Host "K 라이브 박스 미리보기 실행 중  $previewUrl"
    if (!$NoBrowser) { Start-Process $previewUrl }
    exit 0
}

$browserJob = $null
Push-Location -LiteralPath $projectApp
try {
    npm.cmd run db:local
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    Write-Host "K 라이브 박스 미리보기  $previewUrl"
    if (!$NoBrowser) {
        $browserJob = Start-Job -ArgumentList $previewUrl,$expectedMark,$readPreview.ToString() -ScriptBlock {
            param($url,$expected,$source)
            $ready = [scriptblock]::Create($source)
            for ($attempt = 0; $attempt -lt 120; $attempt++) {
                if (& $ready $url $expected) { Start-Process $url; break }
                Start-Sleep -Seconds 1
            }
        }
    }
    npm.cmd run dev
    exit $LASTEXITCODE
} finally {
    if ($null -ne $browserJob) { Remove-Job $browserJob -Force }
    Pop-Location
}
