# bot

The Discord bot. Owned by the Bot lane. What it does is in [docs/spec.md](../docs/spec.md) section 8.

**What works (2 Dec 2026):** the ticket KPI post (picture and text), the one-line sale ping, the 5-hour timer with quiet hours, the `/kpi` command, and reading the server's `GET /stats`. The bot logs in and is in the TRIBUTE YRSK server.

**Where it may speak:** only #general and #thông-báo (the server's announcements channel), set by Dex on 2 Dec 2026 in [config/channels.json](config/channels.json). Every send is checked against that list in code; anything else is refused, whatever the settings say.

**Nothing runs on its own.** Posting, the timer and the sale ping are all off, and stay off until Dex says exactly what runs on the clock and when. No test posts either, unless Dex asks for one.

## Look at it

Sample posts from made-up numbers, in [samples/](samples/):

| Case | Picture | Text that goes with it |
|---|---|---|
| Ahead of the plan | [kpi-ahead.png](samples/kpi-ahead.png) | [kpi-ahead.md](samples/kpi-ahead.md) |
| On track | [kpi-on-track.png](samples/kpi-on-track.png) | [kpi-on-track.md](samples/kpi-on-track.md) |
| Far behind | [kpi-behind.png](samples/kpi-behind.png) | [kpi-behind.md](samples/kpi-behind.md) |
| Sale pings | | [sale-pings.md](samples/sale-pings.md) |

English versions sit beside them as `*-en.*`. The team's Discord gets the Vietnamese ones.

## What the KPI post says

Dex asked for it to be dark and to stress the team out. Every number on it is real; nothing is faked.

- **The headline: tickets still to sell today** ("VÉ CÒN PHẢI BÁN HÔM NAY"), huge and red. Today's quota is set at midnight: the tickets left then, spread evenly over the days left then. It counts down as tickets sell. A missed day makes tomorrow's quota bigger by itself.
- Beside it, today's quota as a row of boxes, one per ticket, filled in as they sell. Below that, how many sold today and the hours left before midnight.
- Top right: ahead, on track, behind or far behind the plan, and by how many tickets.
- The chart: tickets sold (white) against the plan (blue), the dotted pace needed from now to a full hall, and break-even as a dashed line. The gap between sold and plan is shaded red when behind and green when ahead. Far behind adds a red bar across the top.
- Right column: tickets left, days left, how many a day are needed from now against the last 7 days, and the profit or loss so far.
- Made-up numbers carry a yellow "DỮ LIỆU MẪU" (sample data) label. The server's preview data carries "DỮ LIỆU THỬ" (test data). Real sales carry no label.

The text sent with the picture: the headline, one line of numbers, and one line from [copy/insults.txt](copy/insults.txt). **The team writes that file.** It holds only `[copy needed]` for now. Those placeholder lines show in previews and are never posted for real.

## Run it

Needs Node 24 or newer. From this folder:

```powershell
npm install
```

```powershell
npm start
```

That logs in and runs the bot. With the defaults it posts nothing and the timer is off.

| Command | What it does |
|---|---|
| `npm start` | Runs the bot |
| `npm run check-login` | Logs in, lists the servers the bot is in, and exits |
| `npm run list-channels` | Logs in, lists every text channel with its id and whether the bot may send there, and exits |
| `npm run kpi` | Writes one KPI post from the current data to `bot/outbox/`. Never posts |
| `npm run samples` | Redraws `bot/samples/` from the three made-up files (`npm run samples -- en` for English) |
| `npm run fixtures` | Remakes the three made-up files in `bot/fixtures/` |
| `npm run register` | Shows the `/kpi` command it would register. With `-- --yes` it registers it, which makes `/kpi` appear in the server. Do that only once Dex names a channel |
| `npm test` | The tests: timer slots, quiet hours, price ladder, today's quota, break-even, sale pings |
| `npm run typecheck` | Checks the TypeScript |

## Settings

Put them in `bot/.env` (never committed), or set them in the environment. Leaving one out gives the default shown. No secrets go here, only references to them.

```
POSTING=off
KPI_CHANNEL_ID=
KPI_TIMER=off
DATA_SOURCE=fixture
```

| Setting | Default | What it does |
|---|---|---|
| `POSTING` | `off` | **The master switch.** Off: nothing is ever sent to Discord, and posts go to `bot/outbox/`. On: posts go to the channels below |
| `KPI_CHANNEL_ID` | not set | The channel for the KPI post. Must be one of the channels in `config/channels.json`, or nothing is posted |
| `SALES_CHANNEL_ID` | the KPI channel | The channel for sale pings |
| `KPI_TIMER` | `off` | Posts the KPI on the timer |
| `KPI_EVERY_HOURS` | `5` | Hours between posts, counted from the end of quiet hours. 5 gives 07:00, 12:00, 17:00, 22:00 |
| `QUIET_HOURS` | `00:00-07:00` | No posts and no pings in this window, Vietnam time. Sale pings that come in then are rolled into one line when it ends |
| `SALE_PING` | `off` | The one-line ping on every sale ("vé #124 — còn 276"). `on` switches it on |
| `SALE_POLL_SECONDS` | `60` | How often it checks for new sales |
| `BOT_LANG` | `vi` | `vi` or `en`, for the picture and the text |
| `DATA_SOURCE` | `fixture` | `fixture`: the made-up files. `api`: the server |
| `FIXTURE` | `behind` | Which made-up file: `ahead`, `on-track` or `behind` |
| `API_URL` | `http://localhost:8787` | The server. Changes when the domain arrives |
| `BOT_API_KEY_REF` | `wincred://yrsk-tribute-bot-api-key` | The key that opens the server's `GET /stats` |
| `DISCORD_TOKEN_REF` | `wincred://yrsk-tribute-discord-bot` | The bot token |
| `DISCORD_APP_ID` | `1577141918461198467` | The bot's public ID |
| `DISCORD_GUILD_ID` | not set | The team's server. Set it to register `/kpi` there only, which shows up at once |

When Dex says what should run: set `POSTING=on` and the channel for each kind of post (`KPI_CHANNEL_ID`, `SALES_CHANNEL_ID`, each one of #general or #thông-báo), then switch on only what he named (`KPI_TIMER`, `SALE_PING`). `npm run register -- --yes` makes `/kpi` appear in the server; it answers only in the allowed channels.

The channel ids: #general `1576959648534106182`, #thông-báo `1576939624599658617`.

### The plan the chart measures against

[config/plan.json](config/plan.json), read fresh at every post. Every number in it says where it came from:

- Show day and door time, sales opening (Sat 9 Jan, 20:00), the hall size (400): from `docs/selling.md`, `docs/spec.md` and `server/config/tiers.json`.
- The price ladder (100 Early Bird at 150k, then 200k, then 250k from 29 March; VIP 400k from 8 Feb): from `docs/selling.md`, proposed. Early Bird is "60 to 100" there; 100 matches its money table. Used to price the tickets still to sell for the break-even line.
- **Total cost: 50M, assumed.** `docs/logistics/budget-draft.md` gives 40M as the floor and 50–60M as likelier. Change it when quotes come in.
- **The plan line's shape is the Bot lane's proposal.** It follows the calendar and the U-shaped sales curve in `docs/selling.md`: 70 by the end of the opening weekend (Color Fiesta), Early Bird gone in the first week, a slow January, a jump when VIP opens at Tết, bumps at the reveals, 300 with ten days to go, a full hall on show day. Only the end point is agreed. Move the points and the next post follows.

## Made-up data to the real server

Both data sources give the bot the same thing: the server's `GET /stats` answer (see [docs/api.md](../docs/api.md)).

- **Today:** `DATA_SOURCE=fixture`. The files in [fixtures/](fixtures/) are pretend `GET /stats` answers, plus the pretend "now" they describe (Wednesday 10 March 2027, noon).
- **The server:** `DATA_SOURCE=api`. The bot calls `GET /health` for the server's clock, which preview mode can set to a pretend date, and `GET /stats` with the bot's key. The key is made on the server side (`server/README.md`) and stored as `wincred://yrsk-tribute-bot-api-key`. Sale pings come from the sold count going up between checks.

Nothing else changes between the two.

## How it is built

- **Node 24, TypeScript run directly** (Node strips the types itself, so there is no build step). discord.js 14.28.
- **The picture is hand-drawn SVG, turned into PNG by resvg** (`@resvg/resvg-js`). No browser and no system graphics libraries. Fonts ship in [assets/fonts/](assets/fonts/), so it looks the same on any PC: Bricolage Grotesque for numbers, Be Vietnam Pro for words, both from `docs/design.md`, both under the SIL Open Font License (texts beside them). Bricolage comes from Google Fonts' variable font, cut into two fixed weights.
- Colours are the site's own: Night ground, Paper text, Sky for the plan, Alarm red for warnings, Leaf for ahead, Marker for "now". The logo is the band's own, with its plum letters turned cream so they show on the dark ground (`assets/kodomare-logo-wide-dark.png`).
- **Secrets are read by reference, read-only.** `wincred://name` goes through [tools/read-wincred.ps1](tools/read-wincred.ps1), which only calls Windows' `CredRead` and hands the value back through a pipe. `env://NAME` reads an environment variable, for a host without Credential Manager. Nothing is printed or passed on a command line. **Do not use a keyring library here:** `@napi-rs/keyring` blanked the token on 1 Dec 2026 (see Token below).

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

The bot only ever reads this entry. `npm run check-login` says whether the token works and which servers the bot is in. On 1 Dec 2026 it logged in as `máy chạy thận#9122` and was in one server, TRIBUTE YRSK (1576604008196342004).

**What happened on 1 Dec 2026.** The first version of the bot read the token with `@napi-rs/keyring`. Its `getPassword()` overwrote the entry with an empty value while reading. A throwaway entry tested the same way went from 48 bytes to 0, its write time moving to the moment of the read. That blanked the token at 13:26:51. The coordinator stored it again, and the bot now reads through `tools/read-wincred.ps1`, which was tested on a throwaway entry and left it unchanged.

If the token ever does need storing again: Discord Developer Portal → the app → Bot → Reset Token → Copy, then from the repo folder:

```powershell
powershell.exe -NoProfile -STA -File '.\deploy\secrets\store-secret-from-clipboard.ps1' -Target yrsk-tribute-discord-bot -Pattern '^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$'
```
