$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/../../docker/diagnostics/Read-PrivateDesktopPreflight.ps1"

$pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
$allowed = @(
    'context|show',
    'context|inspect|desktop-linux|--format|{{.Endpoints.docker.Host}}',
    "--host|$pipe|info|--format|{{.OSType}}/{{.Architecture}}",
    "--host|$pipe|compose|version|--short"
)
function Assert-Case {
    param([hashtable]$Responses, [string]$Status, [int]$CallCount, [string]$Platform = 'not-checked')
    $calls = New-Object 'System.Collections.Generic.List[string]'
    # GetNewClosure captures function-local values, not the script's variables.
    $expectedCalls = @($script:allowed)
    $docker = {
        param([string[]]$Arguments)
        $key = $Arguments -join '|'
        if ($calls.Count -ge $expectedCalls.Length -or $key -cne $expectedCalls[$calls.Count]) {
            throw "Unexpected Docker call: $key"
        }
        $calls.Add($key)
        if (-not $Responses.ContainsKey($key)) { throw "Missing mock response: $key" }
        return $Responses[$key]
    }.GetNewClosure()
    $report = Get-ArrPilotPrivateDesktopPreflight -Docker $docker
    if ($report.status -cne $Status -or $calls.Count -ne $CallCount -or
        $report.platform -cne $Platform -or $report.effect -cne 'none') {
        throw "Unexpected preflight result: $($report | ConvertTo-Json -Compress)"
    }
    foreach ($key in @('hostNetworking', 'loopback', 'privateMounts', 'catalogue')) {
        if ($report.$key -cne 'not-tested') { throw "Unexpected readiness claim: $key" }
    }
}

$previousHost = $env:DOCKER_HOST
$previousContext = $env:DOCKER_CONTEXT
try {
    $env:DOCKER_HOST = 'tcp://unreachable.invalid:2376'
    $env:DOCKER_CONTEXT = $null
    Assert-Case @{} 'docker-environment-override' 0
    $env:DOCKER_HOST = $null
    $env:DOCKER_CONTEXT = 'desktop-linux'
    Assert-Case @{} 'docker-environment-override' 0
    $env:DOCKER_CONTEXT = $null

    $mock = @{}
    $mock[$allowed[0]] = 'remote'
    Assert-Case $mock 'desktop-linux-context-not-active' 1
    $mock[$allowed[0]] = 'desktop-linux'
    $mock[$allowed[1]] = 'tcp://unreachable.invalid:2376'
    Assert-Case $mock 'desktop-linux-endpoint-not-local' 2
    $mock[$allowed[1]] = $pipe
    $mock[$allowed[2]] = $null
    Assert-Case $mock 'desktop-engine-unavailable' 3
    $mock[$allowed[2]] = 'windows/x86_64'
    Assert-Case $mock 'desktop-engine-platform-not-supported' 3
    $mock[$allowed[2]] = 'linux/x86_64'
    $mock[$allowed[3]] = '1.29.2'
    Assert-Case $mock 'compose-plugin-not-confirmed' 4 'linux/amd64'
    $mock[$allowed[3]] = 'v2.39.4-desktop.1'
    Assert-Case $mock 'candidate-only' 4 'linux/amd64'
    $mock[$allowed[2]] = 'linux/aarch64'
    $mock[$allowed[3]] = '5.1.0'
    Assert-Case $mock 'candidate-only' 4 'linux/arm64'
} finally {
    $env:DOCKER_HOST = $previousHost
    $env:DOCKER_CONTEXT = $previousContext
}
Write-Output 'Windows PowerShell private Desktop metadata contract: 9 cases passed, no effect and no readiness claim.'
