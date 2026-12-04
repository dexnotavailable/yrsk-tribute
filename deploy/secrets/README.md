# Secrets

How passwords, keys and tokens are kept out of this repo.

Real values live in **Windows Credential Manager** on Dex's PC. The code and config only ever hold a reference like `wincred://yrsk-tribute-discord-bot`.

## What is stored

| Reference | What it is | Stored |
|---|---|---|
| `wincred://yrsk-tribute-discord-bot` | Discord bot token (application ID 1577141918461198467) | 1 Dec 2026 |
| `wincred://yrsk-tribute-sepay-api` | SePay API token named `yrsk-tribute-server`. Reads the payment list; SePay gives tokens full API rights, see [../sepay.md](../sepay.md) | 1 Dec 2026 |

Add a row here whenever a new secret is stored. Never write the value.

## Storing a new secret

From the clipboard (recommended when a dashboard has a Copy button — stores the value, prints only its length/shape, and clears the clipboard):

```powershell
powershell.exe -NoProfile -STA -File '.\deploy\secrets\store-secret-from-clipboard.ps1' -Target yrsk-tribute-NAME -Pattern '^[A-Za-z0-9]{32,128}$'
```

From a temporary file outside this repo (delete the temp file immediately afterward):

```powershell
& '.\deploy\secrets\store-secret-from-file.ps1' -Target yrsk-tribute-NAME -File '<path-to-temp-file>'
```

`check-secret-matches-file.ps1` compares what is stored against a file and prints only yes or no, never the value.

## Rules

- Never paste a secret into a command line, a commit, a doc or a chat.
- Settings files hold references and non-secret values only. The list of settings is in [../settings.md](../settings.md). A local `.env` file is never committed.
