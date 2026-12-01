param([Parameter(Mandatory = $true)][string]$Target)
# Stores the text on standard input as a Windows Credential Manager secret named $Target.
# Used by tools/make-bot-key.ts, which pipes a fresh key in. Prints only whether it worked.
$ErrorActionPreference = 'Stop'
$value = [Console]::In.ReadToEnd()
if ([string]::IsNullOrEmpty($value)) { Write-Output 'Nothing on standard input; nothing stored.'; exit 1 }
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskCredWrite {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
        public UInt32 Flags; public UInt32 Type; public string TargetName; public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public UInt32 CredentialBlobSize; public IntPtr CredentialBlob; public UInt32 Persist;
        public UInt32 AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
    }
    [DllImport("Advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool CredWrite(ref CREDENTIAL credential, UInt32 flags);
}
"@
$blob = [Runtime.InteropServices.Marshal]::StringToCoTaskMemUni($value)
try {
  $cred = New-Object YrskCredWrite+CREDENTIAL
  $cred.Type = 1; $cred.TargetName = $Target; $cred.Persist = 2; $cred.UserName = 'yrsk-tribute'
  $cred.CredentialBlobSize = [UInt32]($value.Length * 2); $cred.CredentialBlob = $blob
  if (-not [YrskCredWrite]::CredWrite([ref]$cred, 0)) { Write-Output "CredWrite failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"; exit 1 }
} finally { [Runtime.InteropServices.Marshal]::ZeroFreeCoTaskMemUnicode($blob) }
Write-Output "Stored $Target ($($value.Length) characters)."
