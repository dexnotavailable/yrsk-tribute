param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-zA-Z0-9._-]+$')]
  [string]$Target,
  [Parameter(Mandatory = $true)][string]$File,
  [string]$Username = ''
)
# Same Credential Manager write as dex-control's Set-DexWinCredential.ps1,
# but the secret comes from a file so nothing has to be typed or passed as an argument.
# Prints metadata only.
$ErrorActionPreference = 'Stop'

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskCredWrite {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
        public UInt32 Flags;
        public UInt32 Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public UInt32 CredentialBlobSize;
        public IntPtr CredentialBlob;
        public UInt32 Persist;
        public UInt32 AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }
    [DllImport("Advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool CredWrite(ref CREDENTIAL credential, UInt32 flags);
}
"@

$value = [IO.File]::ReadAllText($File).Trim()
if ([string]::IsNullOrEmpty($value)) { throw 'Secret file is empty.' }
$blob = [Runtime.InteropServices.Marshal]::StringToCoTaskMemUni($value)
try {
  $credential = New-Object YrskCredWrite+CREDENTIAL
  $credential.Flags = 0
  $credential.Type = 1
  $credential.TargetName = $Target
  $credential.Comment = 'Dex Control secret ref'
  $credential.CredentialBlobSize = [uint32]($value.Length * 2)
  $credential.CredentialBlob = $blob
  $credential.Persist = 2
  $credential.AttributeCount = 0
  $credential.Attributes = [IntPtr]::Zero
  $credential.TargetAlias = $null
  $credential.UserName = $Username
  if (-not [YrskCredWrite]::CredWrite([ref]$credential, 0)) {
    $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    throw "CredWrite failed. Win32=$code"
  }
} finally {
  if ($blob -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($blob) }
}

[pscustomobject]@{
  ref = "wincred://$Target"
  target = $Target
  usernameConfigured = -not [string]::IsNullOrWhiteSpace($Username)
  stored = $true
  scope = 'Windows Credential Manager current user'
} | ConvertTo-Json -Depth 4
