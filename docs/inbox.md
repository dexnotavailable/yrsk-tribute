# Inbox

Loose thoughts waiting to be filed. One line each, with the date and who said it.
Any lane can add here. The coordinator moves each line to where it belongs and deletes it from this list.

- 1 Dec 2026, Server: the account linked in SePay is VPBank ending 2003, in one person's name, not a project account. Dex to confirm it is the ticket account. Details in `deploy/sepay.md`.
- 1 Dec 2026, Server: spec §4 "How SePay fits" still holds. Add: detection by polling SePay's payment list works today without a domain; only the webhook waits for the domain. SePay retries only when it cannot reach us, 7 times over about 33 minutes.
