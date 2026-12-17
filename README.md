# Music bingo

Music bingo for a quiz night of about 22 people: unique 5×5 cards printed on A4 (two per sheet, one cut), a host screen that plays songs through Spotify, and automatic spotting of who has a line.

Live until 27 December 2026 at **https://aniskovics.github.io/music-bingo/**. After that, the site shows a "game has ended" page, and the repository is deleted from GitHub. This folder is the only copy kept.

## How the game works

- **One playlist, split randomly into rounds:** 2 rounds plus a backup round by default, around 50–60 songs each. Each round has its own cards, labelled "Round 1 · No. 7", and no song appears in two rounds.
- **A round ends when 3 different players have a line** (row, column or diagonal; the centre square counts as marked). Anyone who completes a line on the same song as the 3rd winner also wins.
- **The host screen** shows Now playing and Up next. Next plays the following song in Spotify, and a countdown (45 s by default) is only a cue: the music never stops by itself. Cards with a line appear automatically, and you confirm each winner when the player calls bingo.
- **Cards can't drift:** songs, game code and rounds decide every card. Printing or exporting locks them, so the host screen always matches the printed cards.

## Before the night

1. **Songs:** import the Spotify playlist (needs the Spotify setup below) or paste "Title - Artist" lines.
2. **Print:** open the printable cards and print at A4, 100% scale, margins None. Cut each sheet once along the dashed line. 25 cards per round: 22 players plus 3 spares.
3. **Export game file**, and carry it to the host laptop (email, USB stick, AirDrop).
4. **On the host laptop:** open the link, use Print → Import game file, connect Spotify, open the Spotify app, and play any song for a second so the tool can find the player.

If the internet or Spotify fails, keep going: play songs by hand and press Next. The host sheets printed after the cards list every round's songs in order as a paper backup.

## Spotify setup (once, about 5 minutes)

Spotify Premium is needed to control playback.

1. Go to https://developer.spotify.com/dashboard and log in with the Spotify account that will play the music.
2. **Create app:** any name; Redirect URI `https://aniskovics.github.io/music-bingo/` (exactly, including the trailing slash); tick **Web API**. Save.
3. Copy the **Client ID** into Songs → "Spotify app client ID", then click **Connect**.
4. If the account playing the music is not the one that created the app, add its name and email under the app's **User Management**.

For local testing, also add the redirect URI `http://127.0.0.1:8080/`.

## Development

Plain HTML and JavaScript modules, with no build step and no dependencies.

```bash
npm run serve          # http://127.0.0.1:8080
npm test               # core logic (Node only)
npm run test:browser   # print layout, screen, host flow, Spotify adapter (uses installed Google Chrome)
npm run test:all
```

The tests sit at five seams: song list → songs; songs + code + round → cards; card + played songs → result; game state and memory; printed sheet and screen in a real browser.

`tests/core/cards.test.js` pins one known card. If it fails, a code change would make already-printed cards disagree with the host screen: don't update the expected card after cards have been printed.

## Expiry

- `.github/workflows/pages.yml` republishes daily and switches to `ended.html` from 27 Dec 2026 (UTC).
- `scripts/install-expiry.sh` (already run) copies `scripts/delete-repo.sh` to `~/Library/Application Support/music-bingo/` and runs it daily with launchd. macOS doesn't let background jobs read Downloads, so the script never touches this folder. From 27 Dec it compares GitHub's latest commit with the last commit pushed from here (recorded by a pre-push hook), and deletes the repository only if they match. Log: `~/Library/Application Support/music-bingo/delete-repo.log`.
- Deleting needs one extra GitHub permission, granted once with `gh auth refresh -h github.com -s delete_repo`.
