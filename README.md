# Slack Lead Claimer

When a new lead lands in a channel you're watching, this replies a lowercase **t** in its thread as you, within a second. You manage it from your own **Bot Control** channel. No SDK, no dependencies (Node 22+, works on Mac and Windows).

## Windows: one line in PowerShell
Open PowerShell and run:
```
irm https://raw.githubusercontent.com/alfiejohnson72-web/Ai-store-builder/claude/intelligent-turing-0qpxxz/windows.ps1 | iex
```
It installs Node.js if needed, downloads the newest bot to `%USERPROFILE%\LeadClaimer`, asks for your 3 Slack keys the first time, keeps the PC awake and starts the bot. Run the same line again any time to update and restart (your keys are kept).

## Setup
1. Create a private channel called **Bot Control**.
2. https://api.slack.com/apps → **Create New App → From manifest** → paste `manifest.json`.
3. **Basic Information → App-Level Tokens**: create one with `connections:write` → `SLACK_APP_TOKEN`.
4. **Install to Workspace**. Copy the Bot token (`xoxb-`) and User token (`xoxp-`).
5. In Bot Control run `/invite @Lead Claimer`. Invite it to each lead channel too.
6. `cp .env.example .env` and fill it in (`CONTROL_CHANNEL` = Bot Control's channel ID: View details, bottom of the pane).
7. `npm start` and leave it running.

## Using it
The bot posts two small panels in Bot Control, each with its own **On** and **Off**:
- **Opt-in 1** (watching #optin-leads-1)
- **Opt-in 2** (watching #optin-leads-2)

They are separate: turn on one, the other, or both. **On** claims the next lead in that channel with a lowercase `t` as you, then turns only that channel off. Both use the same instant reply. To keep claiming every lead until Off, type `on 1 all` or `on 2 all`.

Opt-in 2 is set up out of the box as #optin-leads-2. To use a different channel, type `second #channel`. `second off` folds it back into opt-in 1.

Typed commands do the same (only you are obeyed): `on` / `off` (both channels), `on 1`, `on 1 all`, `off 1`, `on 2`, `on 2 all`, `off 2`, `status`, `check`, `ping`, `watch #channel`, `unwatch #channel`.

Bot- or form-posted leads are claimed too. Set `CLAIM_MATCH` (regex) if a channel has non-lead chatter.

## Running on a server in Virginia (fastest)
1. Render dashboard -> **New +** -> **Blueprint** -> connect this repository (GitHub).
2. Render reads `render.yaml` and asks for the six values marked `sync: false` (the three Slack keys, `CLAIM_USER_ID`, `CONTROL_CHANNEL`, `CLAIM_CHANNELS`).
3. Apply. Open the worker's **Logs**; wait for "Connected.". In Bot Control, press **On**.
4. Type `ping` in Bot Control to see the round trip to Slack from the server, and compare with your own computer.
Stop any copy running on your own computer first: only one copy may run at a time.

## If the buttons show a ⚠️
Slack shows a ⚠️ next to a button when nothing answered the press within 3 seconds. The bot answers every press first, before doing anything else, so a ⚠️ means the press never reached a working copy of the bot:
- **The connection had died silently** (Wi-Fi blip, or the Mac went to sleep). The bot now pings Slack every 5 seconds and opens a fresh connection within about 12 seconds of the line going quiet, or straight away after the computer wakes up. Presses made while the computer is asleep can still get a ⚠️, so keep the Mac awake and plugged in, or run the bot on the server.
- **Two copies are running** (two Terminal windows, two computers, or your Mac plus the server). Slack hands each press to just one of them. The bot now posts a warning in Bot Control when it sees another copy. Stop all but one.

Tests: `node tests/claim.test.js && node tests/socket.test.js`
