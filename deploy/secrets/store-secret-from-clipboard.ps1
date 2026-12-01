param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-zA-Z0-9._-]+$')]
  [string]$Target,
  # What the copied value must look like. Stops us storing (and wiping) whatever
  # else happened to be on the clipboard if the page's copy button did not work.
  [string]$Pattern = '^\S{16,}$',
  [string]$Username = ''
)
# Stores whatever is on the Windows clipboard as a Credential Manager secret,
# then clears the clipboard. Same Credential Manager write as dex-control's
# Set-DexWinCredential.ps1 and store-secret-from-file.ps1.
# Use it with a website's own "copy" button so the value never has to be read,
# typed, saved to a file or passed as an argument.
# Prints metadata only, never the value.
# Run in Windows PowerShell (powershell.exe), which talks to the clipboard by default.
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskCredWriteClip {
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

function Get-ClipboardHistoryOn {
  try {
    $v = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Clipboard' -Name EnableClipboardHistory -ErrorAction Stop).EnableClipboardHistory
    return ($v -eq 1)
  } catch { return $false }
}

$value = [Windows.Forms.Clipboard]::GetText()
if ($null -ne $value) { $value = $value.Trim() }

if ([string]::IsNullOrEmpty($value)) {
  [pscustomobject]@{ target = $Target; stored = $false; reason = 'Clipboard is empty or holds no text.' } | ConvertTo-Json
  exit 1
}
if ($value -notmatch $Pattern) {
  # Not what we expected, so it is probably not the secret: leave the clipboard alone.
  $length = $value.Length
  $value = $null
  [pscustomobject]@{
    target = $Target
    stored = $false
    reason = 'Clipboard text does not match the expected pattern. Nothing stored, clipboard left as it was.'
    clipboardLength = $length
    pattern = $Pattern
  } | ConvertTo-Json
  exit 1
}

$length = $value.Length
$shape = if ($value -cmatch '^[A-Z0-9]+$') { 'upper-case letters and digits' }
         elseif ($value -match '^[A-Za-z0-9]+$') { 'letters and digits' }
         else { 'mixed characters' }

$blob = [Runtime.InteropServices.Marshal]::StringToCoTaskMemUni($value)
try {
  $credential = New-Object YrskCredWriteClip+CREDENTIAL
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
  if (-not [YrskCredWriteClip]::CredWrite([ref]$credential, 0)) {
    $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
    throw "CredWrite failed. Win32=$code"
  }
} finally {
  if ($blob -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($blob) }
  $value = $null
}

[Windows.Forms.Clipboard]::Clear()
$cleared = [string]::IsNullOrEmpty([Windows.Forms.Clipboard]::GetText())

[pscustomobject]@{
  ref = "wincred://$Target"
  target = $Target
  stored = $true
  length = $length
  shape = $shape
  usernameConfigured = -not [string]::IsNullOrWhiteSpace($Username)
  clipboardCleared = $cleared
  clipboardHistoryOn = (Get-ClipboardHistoryOn)
  scope = 'Windows Credential Manager current user'
} | ConvertTo-Json -Depth 4
