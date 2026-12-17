# Music bingo

Music bingo for a quiz night of about 22 people: unique 5×5 cards printed on A4 (two per sheet, one cut), one Spotify playlist per round in the play order, a host screen for half a laptop screen, and automatic spotting of who has a line.

Live until 27 December 2026 at **https://aniskovics.github.io/music-bingo/**. After that, the site shows a "game has ended" page, and the repository is deleted from GitHub. This folder is the only copy kept.

## How the game works

- **One playlist, split randomly into rounds:** 2 rounds plus a backup round by default, around 50–60 songs each. Each round has its own cards, labelled "Round 1 · No. 7", and no song appears in two rounds.
- **A round ends when 3 different players have a line** (row, column or diagonal; the centre square counts as marked). Anyone who completes a line on the same song as the 3rd winner also wins.
- **Spotify plays a playlist per round, in the tool's order:** "Bingo Round 1", "Bingo Round 2", "Bingo Round 3". Nothing connects to Spotify on the night.
- **The host screen** (made for half a screen next to Spotify) shows the song number, which matches Spotify's # column, plus Now playing and Up next. A countdown (45 s by default) is only a cue: the music never stops by itself. Cards with a line appear automatically, and you confirm each winner when the player calls bingo.
- **Cards can't drift:** songs, game code and rounds decide every card and the play order. Copying playlist links, printing or exporting locks them, so cards, playlists and host screen always match.

## Before the night

1. **Songs:** on https://exportify.app, log in with Spotify and click Export next to the playlist. Drop the downloaded .csv on the Songs page. Aim for 150+ songs (about 50 per round).
2. **Playlists:** on the Prepare page, click **Copy links** for Round 1. In the Spotify desktop app, create a playlist "Bingo Round 1", click inside it and press Cmd+V (Windows: Ctrl+V). Check the song count matches. Repeat for each round.
3. **Print:** open the printable cards and print at A4, 100% scale, margins None. Cut each sheet once along the dashed line. 25 cards per round: 22 players plus 3 spares.
4. **Export game file**, and carry it to the host laptop (email, USB stick, AirDrop). On the host laptop, open the link and use Prepare → Import game file. The playlists are in your Spotify account already.

## On the night

Split the screen: Spotify on one side, this tool on the other. Play "Bingo Round 1" with **shuffle off**. After each clip, press the keyboard's next-track key (⏭) for Spotify and Space (or Next song) in the tool. The big number in the tool should match the number Spotify is playing; if they slip apart, use Undo or Next in the tool to line them up again.

If a song won't play, skip it in Spotify and press **Couldn't play** in the tool. If the tool fails, the printed host sheets list every round's songs in order.

## Optional: automatic playback

Not needed for the playlists above. With a Spotify developer app the tool can start each song itself. Spotify limits these apps to 5 users and to playlists owned by the logged-in account.

1. Go to https://developer.spotify.com/dashboard and log in with the Premium account that will play the music.
2. **Create app:** any name; Redirect URI `https://aniskovics.github.io/music-bingo/` (exactly, including the trailing slash); tick **Web API**. Save.
3. Copy the **Client ID** into Songs → "Automatic playback" → client ID, then click **Connect**.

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
