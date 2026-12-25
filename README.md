# Points Rummy

A phone-friendly score sheet for Points Rummy. Name the players, set the dollar value of one point, and enter each game. The sheet keeps a running total. The lowest total is ahead. A new session starts at $0.10 per point.

This tracks Points Rummy only. It does not deal cards, and it does not score Pool or Deals Rummy.

## Scoring

- One winner per game. Everyone else gets penalty points.
- A loser's score is rounded to the nearest 10, with 5 rounding up, then capped at 80. 64 is stored as 60, 66 as 70, 65 as 70, and 75 as 80.
- Pack is 20, double pack is 40, and a full count is 80.
- The winner's points start as the negative of the other players' stored points. Type over that field to save a different number. The typed value is not rounded.
- The dollars owed on a game are the opponents' stored points added together, times the dollar value. An overridden winner score does not change that amount.
- Number cards count as their face value. Jacks, queens, kings, and aces are 10. Jokers are 0. The card counter can drop that total into a loser's field.

## Google Sheet setup

Scores live in one Google spreadsheet. The server reads and writes it as a service account. Do this once:

1. Create a Google spreadsheet. A blank file is enough. The app creates the `Sessions`, `Players`, `Games`, and `Scores` tabs.
2. In Google Cloud, create or pick a project and enable the **Google Sheets API**.
3. Create a service account and download its JSON key. Keep that file off the repo.
4. Share the spreadsheet with the service account email as **Editor**. Uncheck notify.
5. Copy the spreadsheet ID from the URL: `https://docs.google.com/spreadsheets/d/<ID>/edit`.

Set these on the server, not in the browser:

```bash
GOOGLE_SHEETS_SPREADSHEET_ID=your-spreadsheet-id
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
```

On the NixOS service, `rummy-env` already sets `GOOGLE_SHEETS_SPREADSHEET_ID`, and `GOOGLE_APPLICATION_CREDENTIALS` already points at the systemd credential `google-sa`.

If either value is missing, the app stops with a clear error instead of opening a score sheet.

## Setup

Requires Node.js 22. Install the dependencies and start the dev server:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Refreshing or coming back later keeps the sheet. Past sessions stay in the list.

```bash
npm test
npm run lint
npm run build
```

`npm run build` produces the production server. It listens on `PORT` (default 3000).
