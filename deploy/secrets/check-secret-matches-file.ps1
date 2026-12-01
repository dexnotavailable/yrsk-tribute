param(
  [Parameter(Mandatory = $true)][string]$Target,
  [Parameter(Mandatory = $true)][string]$File
)
# Compares a stored Windows credential with a file's content by hash.
# Prints only match/length facts, never the value.
$ErrorActionPreference = 'Stop'

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskCredCheck {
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

function Get-Hash([string]$s) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($s))) } finally { $sha.Dispose() }
}

$ptr = [IntPtr]::Zero
if (-not [YrskCredCheck]::CredRead($Target, 1, 0, [ref]$ptr)) {
  [pscustomobject]@{ found = $false } | ConvertTo-Json
  exit 1
}
try {
  $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][YrskCredCheck+CREDENTIAL])
  $stored = [Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, [int]($cred.CredentialBlobSize / 2))
  $user = [Runtime.InteropServices.Marshal]::PtrToStringUni($cred.UserName)
} finally {
  [YrskCredCheck]::CredFree($ptr)
}
$expected = [IO.File]::ReadAllText($File).Trim()
[pscustomobject]@{
  found = $true
  storedLength = $stored.Length
  fileLength = $expected.Length
  matchesFile = ((Get-Hash $stored) -eq (Get-Hash $expected))
  username = $user
} | ConvertTo-Json
