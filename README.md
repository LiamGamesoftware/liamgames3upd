# Games hub

A Steam-style page for games. One data file (`games.json`), one build step, one fast static page.

## Add a game

You can add games from the site itself (see "Add games from the site" below), or add an entry to `games` in `games.json`:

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
- `developer`, `released`, `screenshots`: optional. They show on the game's page. `screenshots` is a list of images (links or `images/` paths) shown as a gallery with thumbnails, like Steam.

Every game has its own page at `#/game/<id>` (for example `https://your-site/#/game/key-master`). The Play or Download button on that page opens the game's link.

To change the logo in the top bar, replace `logo.svg`.

## Publish with GitHub

The files in the root folder run as they are, so no build is needed:

1. Create a repository and upload everything in this folder to the `main` branch.
2. Go to **Settings > Pages**, set **Source** to **Deploy from a branch**, choose `main` and `/ (root)`, and save.
3. Wait a minute, then open the address Pages shows.

The page loads `games.json` when it opens, so editing that file is all it takes to change the games. To test on your own computer, run a local server (for example `python3 -m http.server`) and open it. Opening `index.html` by double-clicking can't load `games.json`.

### Optional: build step

`node build.mjs` checks `games.json` and writes `dist/index.html` with the CSS, script and data inlined. That is one request instead of four. The workflow in `.github/workflows/pages.yml` runs this check on every push, so a mistake in `games.json` (duplicate id, missing name, bad link, missing action) shows as a red mark. To publish the built version, set **Source** to **GitHub Actions** and run the workflow by hand from the Actions tab. GitHub only reads workflows from `.github/workflows/`, which is why the file lives there.

## People online

The big number in the top right is how many people have the page open right now, and "peak" is the most there have ever been at once.

GitHub Pages has no server, so this needs a small free database. It uses Firebase Realtime Database over plain web requests (no library to load).

1. Create a Firebase project and a **Realtime Database**.
2. Open the **Rules** tab and paste in `database.rules.json`.
3. Copy the database address, like `https://your-project-default-rtdb.firebaseio.com`.
4. Set `counterUrl` in `games.json` to that address. Or, if you use the build step, in the GitHub repository go to **Settings > Secrets and variables > Actions > Variables** and add `COUNTER_URL` with that address (used by the build step). Or set `counterUrl` in `games.json`, which works with or without the build.
5. Push, or re-run the workflow.

How it counts: each open copy of the page writes a heartbeat every 30 seconds. A page counts as open until `presenceTtl` seconds (default 90) after its last heartbeat, so a closed tab disappears from the count within about a minute and a half. Without the database the number shows 1 (you). The recorded peak only ever goes up. Anyone can write to this database, so the numbers are not cheat-proof.

## Add games from the site

Signed-in contributors can add and remove games from the page itself. The "+" button in the top bar appears once this is set up. It opens a password box, then a form with title, link, Play or Download, logo upload, and optional description and tags. Games added this way are saved in the database (not in `games.json`) and show up for everyone.

Setup, in the same Firebase project as the player count:

1. Go to **Build > Authentication > Sign-in method** and turn on **Email/Password**.
2. Go to **Authentication > Users > Add user**. Use any email (it does not need to be real, for example `admin@games.example`) and a long password. The password is what you type on the site. Copy the **User UID** shown in the list.
3. In `database.rules.json`, replace `PASTE_ADMIN_UID_HERE` with that UID, then paste the whole file into the database **Rules** tab and publish.
4. Go to **Project settings > General** and copy the **Web API key**. In `games.json`, fill in `settings.admin`:

```json
"admin": { "apiKey": "your web api key", "email": "admin@games.example" }
```

5. Make sure `counterUrl` is set too, then push.

Only someone signed in as that one user can add or remove games. The database rules check this on the server, so the check can't be skipped from the browser. The API key is not a secret. The password is, so make it long. Firebase blocks repeated wrong guesses for a while.

Logos are shrunk in the browser to at most 480 x 240 and saved inside the database entry (the rules cap them at about 100 KB). Removing a game removes its logo too. To keep a game permanently in your files, add it to `games.json` instead.

## How recommendations work

- Popularity is hidden from the page. It is built from how many people launched each game from the hub and still have it open (60%) and each game's recorded peak (40%), both log-scaled.
- Once you have played something, "Recommended for you" scores games you have not played by shared tags with what you played (60%) plus popularity (40%). Games you played move to "Play again".
- Before that, the top row is "Popular".
- Your play history stays in your browser only.
- Search matches name (best), tags, then description, and ties go to the more popular game.

## Settings (`games.json`)

`title`, `description`, `links.games`, `links.chat`, `tabNames` (the choices in the incognito menu), `counterUrl`, `presenceTtl`, `maxSession` (minutes a launched game keeps counting toward popularity while the hub stays open).
