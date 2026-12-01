# bot

The Discord bot. Owned by the Server lane. What it does is in [docs/spec.md](../docs/spec.md) section 8.

Nothing built yet.

## Inviting it to a server

https://discord.com/oauth2/authorize?client_id=1577141918461198467&permissions=274878155840&scope=bot%20applications.commands

Whoever opens the link needs the "Manage Server" permission on that Discord.

What it asks for, and why:

| Permission | Why |
|---|---|
| View channels | To find the channels it posts in |
| Send messages, and in threads | The reminders and KPI posts |
| Embed links | Tidy formatted posts |
| Attach files | The graphs are pictures |
| Read message history | To edit or follow up its own posts |
| Add reactions | Simple acknowledgements |
| Mention roles | To ping a whole team, not just one person |
| Slash commands | Commands typed with `/` |

It does not ask for admin, kicking or banning, deleting messages, or managing channels.

## Token

Stored on Dex's PC as `wincred://yrsk-tribute-discord-bot`. Never in this repo. See [deploy/secrets/README.md](../deploy/secrets/README.md).
