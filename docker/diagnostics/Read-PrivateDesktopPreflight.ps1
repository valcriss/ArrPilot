# Read-only candidate check for the private Windows rehearsal. This script
# does not establish that Docker Desktop can run the private read journey.
function Get-ArrPilotPrivateDesktopPreflight {
    param([Parameter(Mandatory = $true)][scriptblock]$Docker)

    $report = [ordered]@{
        status = 'not-checked'
        engine = 'not-checked'
        platform = 'not-checked'
        compose = 'not-checked'
        hostNetworking = 'not-tested'
        loopback = 'not-tested'
        privateMounts = 'not-tested'
        catalogue = 'not-tested'
        effect = 'none'
    }
    # The caller might intentionally use another engine. Never change it,
    # contact it, or fall back to another context in this diagnostic.
    foreach ($name in @('DOCKER_HOST', 'DOCKER_CONTEXT')) {
        if (-not [string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($name))) {
            $report.status = 'docker-environment-override'
            return [pscustomobject]$report
        }
    }

    $context = & $Docker @('context', 'show')
    if ($context -cne 'desktop-linux') {
        $report.status = 'desktop-linux-context-not-active'
        return [pscustomobject]$report
    }
    $endpoint = & $Docker @(
        'context', 'inspect', 'desktop-linux', '--format', '{{.Endpoints.docker.Host}}'
    )
    $local = 'npipe:////./pipe/dockerDesktopLinuxEngine'
    if ($endpoint -cne $local) {
        $report.status = 'desktop-linux-endpoint-not-local'
        return [pscustomobject]$report
    }

    # Pin the pipe, not merely its mutable context name. Output from Docker
    # is intentionally not copied into the report.
    $facts = & $Docker @('--host', $local, 'info', '--format', '{{.OSType}}/{{.Architecture}}')
    if ($null -eq $facts) {
        $report.status = 'desktop-engine-unavailable'
        return [pscustomobject]$report
    }
    $report.engine = 'local-desktop-pipe'
    switch -CaseSensitive ($facts) {
        'linux/x86_64'  { $report.platform = 'linux/amd64' }
        'linux/amd64'   { $report.platform = 'linux/amd64' }
        'linux/aarch64' { $report.platform = 'linux/arm64' }
        'linux/arm64'   { $report.platform = 'linux/arm64' }
        default {
            $report.status = 'desktop-engine-platform-not-supported'
            return [pscustomobject]$report
        }
    }
    $compose = & $Docker @('--host', $local, 'compose', 'version', '--short')
    if ($compose -cnotmatch '^v?(?:2|5)\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.+-]+)?$' -or
        $null -eq $compose) {
        $report.status = 'compose-plugin-not-confirmed'
        return [pscustomobject]$report
    }
    $report.compose = 'modern-plugin-observed'
    $report.status = 'candidate-only'
    return [pscustomobject]$report
}

if ($MyInvocation.InvocationName -ne '.') {
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
        [pscustomobject]@{ status = 'windows-required'; effect = 'none' } | ConvertTo-Json -Compress
        exit 2
    }
    $cli = Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if ($null -eq $cli) {
        [pscustomobject]@{ status = 'docker-cli-unavailable'; effect = 'none' } | ConvertTo-Json -Compress
        exit 2
    }
    $invokeDocker = {
        param([string[]]$Arguments)
        $ErrorActionPreference = 'Continue'
        $PSNativeCommandUseErrorActionPreference = $false
        $lines = @(& $cli.Source @Arguments 2>$null)
        if ($LASTEXITCODE -eq 0 -and $lines.Count -eq 1) {
            return $lines[0].Trim()
        }
        return $null
    }
    $result = Get-ArrPilotPrivateDesktopPreflight -Docker $invokeDocker
    $result | ConvertTo-Json -Compress
    if ($result.status -ne 'candidate-only') { exit 2 }
}
