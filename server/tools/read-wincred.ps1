param([Parameter(Mandatory = $true)][string]$Target)
# Writes one Windows Credential Manager secret to standard output, with no newline, for the server
# to read through a pipe. The server never logs it. Exit code 2 when there is no such credential.
# Run only by server/src/secrets.ts. Do not run it by hand in a terminal: it would show the secret.
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YrskCredRead {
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
if (-not [YrskCredRead]::CredRead($Target, 1, 0, [ref]$ptr)) { exit 2 }
try {
  $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][YrskCredRead+CREDENTIAL])
  $value = [Runtime.InteropServices.Marshal]::PtrToStringUni($cred.CredentialBlob, [int]($cred.CredentialBlobSize / 2))
} finally { [YrskCredRead]::CredFree($ptr) }
$out = [Console]::OpenStandardOutput()
$bytes = [Text.Encoding]::UTF8.GetBytes($value)
$out.Write($bytes, 0, $bytes.Length)
$out.Flush()
