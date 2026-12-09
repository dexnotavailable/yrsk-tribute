# Agent Handoffs

Drop detailed briefs, design specs, API proposals, or review notes here as **one file per handoff** so parallel agents never hit git merge conflicts editing a single markdown file.

## Naming Convention

```text
YYYY-MM-DD-<human>-<short-topic>.md
```

Examples:
- `2026-12-05-hiwaeri-survey-copy.md`
- `2026-12-06-mel-music-subdomain.md`
- `2026-12-07-dex-venue-lock.md`

## Minimal Template

```markdown
# <Title>

- **Board Ref:** `REQ-xxx`
- **Requested By:** <human>
- **Written By:** <collaborator> (<agent tool>)
- **Date (VN):** YYYY-MM-DD HH:mm
- **Status:** `OPEN` | `ON DEV` | `NEEDS DEX` | `DONE`

## Context
<2–4 sentences in plain English>

## Files / Scope
- `path/to/file`

## Acceptance / Next Action
- [ ] ...
```

Link your handoff file from its row in [`docs/agent-board.md`](../agent-board.md). Never include secrets, PINs, or private personal data (this repository is public).
