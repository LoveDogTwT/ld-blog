param(
	[string]$Url = "http://127.0.0.1:4400/",
	[string]$HealthUrl = "http://127.0.0.1:4400/api/session"
)

for ($i = 0; $i -lt 60; $i++) {
	try {
		$response = Invoke-WebRequest -UseBasicParsing -Uri $HealthUrl -TimeoutSec 1
		if ($response.StatusCode -eq 200) {
			Start-Process $Url
			exit 0
		}
	} catch {
		# Admin is still starting.
	}
	Start-Sleep -Milliseconds 400
}

exit 1
