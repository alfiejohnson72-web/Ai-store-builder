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
The bot posts a panel in Bot Control with two rows of buttons, one for each lead channel:

| Opt-in 1 (#optin-leads-1) | Opt-in 2 (#optin-leads-2) |
|---|---|
| **Watch opt-in 1 (1 lead)** | **Watch opt-in 2 (1 lead)** |
| **Watch opt-in 1 (keep going)** | **Watch opt-in 2 (keep going)** |
| **Stop opt-in 1** | **Stop opt-in 2** |

- The two channels are separate. Turn on one, the other, or both.
- **(1 lead)** claims the next lead in that channel with a lowercase `t` as you, then turns only that channel off.
- **(keep going)** claims every new lead in that channel until you press Stop.
- Both channels use the same instant reply.

Opt-in 2 is set up out of the box as #optin-leads-2. To use a different channel, type `second #channel`. `second off` folds it back into opt-in 1.

Typed commands do the same (only you are obeyed): `on` / `off` (both channels), `on 1`, `on 1 all`, `off 1`, `on 2`, `on 2 all`, `off 2`, `status`, `check`, `ping`, `watch #channel`, `unwatch #channel`.

Bot- or form-posted leads are claimed too. Set `CLAIM_MATCH` (regex) if a channel has non-lead chatter.

## Running on a server in Virginia (fastest)
1. Render dashboard -> **New +** -> **Blueprint** -> connect this repository (GitHub).
2. Render reads `render.yaml` and asks for the six values marked `sync: false` (the three Slack keys, `CLAIM_USER_ID`, `CONTROL_CHANNEL`, `CLAIM_CHANNELS`).
3. Apply. Open the worker's **Logs**; wait for "Connected.". In Bot Control, press **On**.
4. Type `ping` in Bot Control to see the round trip to Slack from the server, and compare with your own computer.
Stop any copy running on your own computer first: only one copy may run at a time.
