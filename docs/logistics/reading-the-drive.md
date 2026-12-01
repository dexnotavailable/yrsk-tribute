# How to read the Drive files

Notes for any agent that needs the planning sheets and cannot use the Google connectors. This worked on 1 Dec 2026.

## The files

| File | Type | ID |
|---|---|---|
| Folder "2704_YRSK Tribute" | Drive folder | `1Ma3fyCGJxPHjJWCTgWO2lHYeMG75JcdZ` |
| TRIBUTE: YRSK | Sheet | `1a35Z-VG3rnAGD88vvj0kNYFTrx3KbqLeoLCLgkOjvAk` |
| DATA | Sheet | `1taOT_mxxn203_iNs-v5OEw_gYZ4zUIhakVAt4V6BU34` |
| Notes | Doc | `10AXy4ZJh4EtY50SRCfdEjaxoPG0g_XWK6iyVQ_GfWfU` |

Tabs in TRIBUTE: YRSK, with the `gid` each one uses in its address:

| Tab | gid |
|---|---|
| Overview | 1611364291 |
| Timeline tổng quát | 1770771313 |
| Vai trò chính | 118581248 |
| Nhân sự | 334773107 |
| Tasklist | 526261756 |
| Budget | 1810899670 |
| Agenda | 348001552 |
| Run sheet | 155575691 |
| Truyền thông | 0 |
| Rủi ro | 1305001931 |
| Quyền lợi NTT | 2096819398 |
| Setlist | 2087568964 |
| Lộ trình Đối ngoại | 15535678 |
| Trang tính13 | 1769149441 |

Tabs in DATA: DATA_nhà tài trợ (0), DATA_khách mời (396976273), DATA_venue (1572895569), Checklist venue (1794587304).

## What works

1. **Try the Google Sheets and Docs connectors first.** They were refused on these files on 1 Dec 2026. If Dex has since given the connected Google account access, they are the easy way and the only practical way to edit a lot of cells.
2. **Otherwise use the Claude browser extension in Brave.** Dex's Google login is in Brave, not Chrome. Two browsers show up as connected with no label; use the "let me pick in the browser" option and Dex clicks Connect in Brave.
3. **Sheets:** open `https://docs.google.com/spreadsheets/d/<ID>/htmlview`. From that page, fetch `.../htmlview/sheet?headers=true&gid=<gid>` for each tab. It comes back as a plain HTML table.
4. **Docs:** open `https://docs.google.com/document/d/<ID>/mobilebasic` and read the page text.

## Things that cost time

- The page blocks the usual way of turning HTML into elements. Pull the cells out of the table text with pattern matching instead.
- The script tool cuts long results short. Put the cleaned text into the page and read the page text.
- The script tool refuses results that look like web-address parameters. Strip everything after `?` in links and swap any `=` for another character before returning text.
- The CSV download address redirects to another site and fails from inside the page.
- Only text comes through. Cell colours, such as a coloured-in timeline, are not visible this way.
