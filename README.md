# Games hub

A Steam-style page for games. One data file (`games.json`), one build step, one fast static page.

## Add a game

Add an entry to `games` in `games.json`:

```json
{
  "id": "my-game",
  "name": "My Game",
  "url": "https://example.com/my-game",
  "action": "play",
  "image": "images/my-game.png",
  "description": "One or two sentences.",
  "tags": ["Puzzle", "Casual"]
}
```

- `id`: lowercase letters, numbers and dashes. Must be unique. It is also the page link (`#/game/my-game`).
- `action`: `"play"` shows a Play button, `"download"` shows a Download button. Required.
- `image`: a full link, or a file you put in the `images/` folder. Files in `images/` are the most reliable. Google Drive and Google Sites links often stop working outside Google.
- `tags`: drive search, the filter chips and "More like this".

To change the logo in the top bar, replace `src/logo.svg`.

## Publish with GitHub

1. Create a repository and push this folder to the `main` branch.
2. In the repository go to **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/pages.yml`, which runs `node build.mjs` and deploys `dist/`.

A mistake in `games.json` (duplicate id, missing name, bad link, missing action) fails the build with a message, and the live site stays as it was.

To build on your own computer: `node build.mjs`, then open `dist/index.html`. Add `?demo` to the address to preview with fake numbers.

## People online

The big number in the top right is how many people have the page open right now, and "peak" is the most there have ever been at once.

GitHub Pages has no server, so this needs a small free database. It uses Firebase Realtime Database over plain web requests (no library to load).

1. Create a Firebase project and a **Realtime Database**.
2. Open the **Rules** tab and paste in `database.rules.json`.
3. Copy the database address, like `https://your-project-default-rtdb.firebaseio.com`.
4. In the GitHub repository go to **Settings > Secrets and variables > Actions > Variables** and add `COUNTER_URL` with that address. You can also set `counterUrl` in `games.json`.
5. Push, or re-run the workflow.

How it counts: each open copy of the page writes a heartbeat every 30 seconds. A page counts as open until `presenceTtl` seconds (default 90) after its last heartbeat, so a closed tab disappears from the count within about a minute and a half. Without the database the number shows 1 (you). The recorded peak only ever goes up. Anyone can write to this database, so the numbers are not cheat-proof.

## How recommendations work

- Popularity is hidden from the page. It is built from how many people launched each game from the hub and still have it open (60%) and each game's recorded peak (40%), both log-scaled.
- Once you have played something, "Recommended for you" scores games you have not played by shared tags with what you played (60%) plus popularity (40%). Games you played move to "Play again".
- Before that, the top row is "Popular".
- Your play history stays in your browser only.
- Search matches name (best), tags, then description, and ties go to the more popular game.

## Settings (`games.json`)

`title`, `description`, `links.games`, `links.chat`, `tabNames` (the choices in the incognito menu), `counterUrl`, `presenceTtl`, `maxSession` (minutes a launched game keeps counting toward popularity while the hub stays open).
