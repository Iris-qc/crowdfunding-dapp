param(
  [ValidateRange(1024,65535)][int]$WebPort = 15173,
  [ValidateRange(1024,65535)][int]$RpcPort = 18545,
  [switch]$FreshBuild,
  [switch]$KeepRunning,
  [string]$LogFile = 'docs/evidence/v3-docker-acceptance.log'
)

$ErrorActionPreference = 'Stop'
$project = 'crowdfunding-v3-check-' + (Get-Date -Format 'yyyyMMddHHmmss')
$originalWeb = $env:DAPP_PORT
$originalRpc = $env:RPC_PORT
$env:DAPP_PORT = [string]$WebPort
$env:RPC_PORT = [string]$RpcPort
$origin = "http://127.0.0.1:$WebPort"
$rpcOrigin = "http://127.0.0.1:$RpcPort"

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
  $LogFile = [IO.Path]::GetFullPath($LogFile, (Get-Location).Path)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $LogFile) | Out-Null
  Set-Content -LiteralPath $LogFile -Encoding utf8 -Value "V3 Docker acceptance $project $(Get-Date -Format o) web=$WebPort rpc=$RpcPort"
  function Record([string]$Message) {
    Add-Content -LiteralPath $LogFile -Value $Message -Encoding utf8
    Write-Host $Message
  }
  function Compose {
    Record ('> docker compose -p ' + $project + ' ' + ($args -join ' '))
    & docker compose -p $project @args 2>&1 | ForEach-Object { Record ($_ | Out-String).TrimEnd() }
    if ($LASTEXITCODE -ne 0) { throw "Compose failed: $($args -join ' ')" }
  }
  function Rpc($Method, [object[]]$Params = @()) {
    $payload = @{ jsonrpc = '2.0'; id = 1; method = $Method; params = $Params } | ConvertTo-Json -Depth 5 -Compress
    $reply = Invoke-RestMethod -Uri $rpcOrigin -Method Post -ContentType 'application/json' -Body $payload
    if ($reply.error) { throw $reply.error.message }
    return $reply.result
  }
  function Inspect($previous = $null) {
    $manifest = Invoke-RestMethod -Uri "$origin/deployment.json"
    $response = Invoke-WebRequest -Uri $origin -UseBasicParsing
    if ($response.StatusCode -ne 200 -or $response.Content -notmatch 'assets/index-') { throw 'Built front-end bundle missing' }
    if ($manifest.version -ne '3.0.0' -or $manifest.chainId -ne 31337 -or !$manifest.factoryAbi -or !$manifest.projectAbi) {
      throw 'Invalid manifest version, chain or ABI'
    }
    if ((Rpc 'eth_chainId') -ne '0x7a69') { throw 'Unexpected RPC chain' }
    $block = Rpc 'eth_getBlockByNumber' @(('0x{0:x}' -f $manifest.block), $false)
    if ($block.hash -ne $manifest.blockHash) { throw 'Manifest block differs from RPC' }
    if ($previous -and $block.hash -eq $previous.blockHash) { throw 'Expected a new chain and refreshed deployment' }
    $demos = $manifest.demo.PSObject.Properties
    if (@($demos).Count -ne 5) { throw 'Missing demo projects' }
    foreach ($address in @($manifest.factory) + @($demos | ForEach-Object Value)) {
      $code = Rpc 'eth_getCode' @($address, 'latest')
      if (!$code -or $code -eq '0x') { throw "No bytecode at $address" }
    }
    Record ('Validated ' + (@{ version = $manifest.version; rpc = '0x7a69'; factory = $manifest.factory; blockHash = $manifest.blockHash; demos = $manifest.demo } | ConvertTo-Json -Depth 4 -Compress))
    return $manifest
  }

  Compose config --quiet
  if ($FreshBuild) { Compose build --no-cache }
  Compose up --build -d --wait --wait-timeout 120
  Compose ps
  $first = Inspect
  Compose exec -T frontend env LOCAL_RPC=http://127.0.0.1:5173/rpc npm run smoke
  Compose exec -T chain npm run deploy
  Compose exec -T chain npm run demo
  $duplicate = Inspect
  if (($first | ConvertTo-Json -Depth 20 -Compress) -ne ($duplicate | ConvertTo-Json -Depth 20 -Compress)) {
    throw 'Deployment or demo changed on repeated initialization'
  }
  Record 'Repeated deployment and demo seeding reused the same manifest.'
  Compose stop
  Compose up -d --wait --wait-timeout 120
  $afterStop = Inspect $first
  Compose down
  Compose up -d --wait --wait-timeout 120
  $afterDown = Inspect $afterStop
  Compose ps
  Compose exec -T frontend env LOCAL_RPC=http://127.0.0.1:5173/rpc npm run smoke
  if (!$KeepRunning) { Compose down }
  Record "PASS  $project"
} finally {
  $env:DAPP_PORT = $originalWeb
  $env:RPC_PORT = $originalRpc
  Pop-Location
}
