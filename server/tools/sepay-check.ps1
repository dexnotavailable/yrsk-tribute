param(
  # Credential Manager name of the SePay API token (wincred://yrsk-tribute-sepay-api).
  [string]$Target = 'yrsk-tribute-sepay-api',
  [string]$ApiBase = 'https://my.sepay.vn/userapi'
)
# Checks that the stored SePay API token works.
# Reads the token from Windows Credential Manager, asks SePay for the transaction list,
# and prints only: how many transactions came back, and the newest one's date and amount.
# Never prints the token, account numbers or transfer notes.
# Run: powershell.exe -NoProfile -File server\tools\sepay-check.ps1
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskSepayCred {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
        public UInt32 Flags; public UInt32 Type; public IntPtr TargetName; public IntPtr Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public UInt32 CredentialBlobSize; public IntPtr CredentialBlob; public UInt32 Persist;
        public UInt32 AttributeCount; public IntPtr Attributes; public IntPtr TargetAlias; public IntPtr UserName;
    }
    [DllImport("Advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool CredRead(string target, int type, int reservedFlag, out IntPtr credentialPtr);
    [DllImport("Advapi32.dll", SetLastError = true)]
    public static extern void CredFree(IntPtr buffer);
}
"@

$ptr = [IntPtr]::Zero
if (-not [YrskSepayCred]::CredRead($Target, 1, 0, [ref]$ptr)) {
  [pscustomobject]@{ ok = $false; reason = "No credential named $Target in Windows Credential Manager." } | ConvertTo-Json
  exit 1
}
try {
  $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][YrskSepayCred+CREDENTIAL])
  $token = [Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, [int]($cred.CredentialBlobSize / 2))
} finally {
  [YrskSepayCred]::CredFree($ptr)
}

$headers = @{ Authorization = "Bearer $token"; 'Content-Type' = 'application/json' }
$token = $null

try {
  $response = Invoke-RestMethod -Method Get -Uri "$ApiBase/transactions/list" -Headers $headers -TimeoutSec 30
} catch {
  $status = $null
  if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
  [pscustomobject]@{
    ok = $false
    httpStatus = $status
    reason = 'SePay refused or did not answer. 401 means the token is wrong or was deleted; 429 means too many calls, wait and retry.'
  } | ConvertTo-Json
  exit 1
} finally {
  $headers = $null
}

$transactions = @($response.transactions)
$newest = $transactions | Sort-Object { [datetime]$_.transaction_date } -Descending | Select-Object -First 1

$amount = $null
$direction = $null
if ($newest) {
  if ([decimal]$newest.amount_in -gt 0) { $amount = [decimal]$newest.amount_in; $direction = 'in' }
  else { $amount = [decimal]$newest.amount_out; $direction = 'out' }
}

[pscustomobject]@{
  ok = ($response.status -eq 200)
  sepayStatus = $response.status
  transactionCount = $transactions.Count
  newestDate = if ($newest) { $newest.transaction_date } else { $null }
  newestAmountVnd = $amount
  newestDirection = $direction
} | ConvertTo-Json
