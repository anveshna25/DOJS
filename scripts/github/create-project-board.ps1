<#
.SYNOPSIS
Creates and populates the GitHub Projects v2 board for DOJS (M01-M30 tracking).
Requires GitHub CLI scope: project and read:project.
Run: gh auth refresh -s project,read:project
#>

$ErrorActionPreference = "Stop"

$repo = "anveshna25/DOJS"
$owner = "anveshna25"

Write-Host "Checking GitHub CLI project scope..."
$status = gh project list --owner $owner 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Error "Missing project scope. Authenticate first by running:`n  gh auth refresh -s project,read:project"
    exit 1
}

$existing = gh project list --owner $owner --format json | ConvertFrom-Json
$project = $existing.projects | Where-Object { $_.title -eq "DOJS Engineering Control Plane" } | Select-Object -First 1

if (-not $project) {
    Write-Host "Creating GitHub Project: DOJS Engineering Control Plane"
    $project = gh project create --owner $owner --title "DOJS Engineering Control Plane" --format json | ConvertFrom-Json
}

$projectNumber = $project.number
Write-Host "Linking repository $repo to Project #$projectNumber..."
gh project link $projectNumber --owner $owner --repo $repo | Out-Null

$issues = gh issue list --repo $repo --state all --limit 200 --json url | ConvertFrom-Json
Write-Host "Adding $($issues.Count) issues to Project #$projectNumber..."
foreach ($issue in $issues) {
    gh project item-add $projectNumber --owner $owner --url $issue.url | Out-Null
}

Write-Host "Done! Project URL: https://github.com/users/$owner/projects/$projectNumber"
