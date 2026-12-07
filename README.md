# PlayPixo

A free home for 2D games. **Play** in the browser, **build** your own in the Studio, **share** it with everyone.

- 🎮 **Library**: play games on phone or PC (guests welcome, no sign-up needed)
- 🛠 **Studio**: sprite animator, level editor, block + JavaScript logic, AI helper (`studio.html`)
- 🌐 **Publish**: one click from the Studio, or upload any single-file HTML game
- 🔒/🔓 **Locked or open source**: each creator chooses for their own game
- 👤 **Accounts**: guest mode, or email sign-up / log-in
- ⭐ **Official game**: *Battle of Gods: Goku vs Vegeta* (keyboard + touch controls)

No build step, no dependencies. It is plain HTML, CSS and JavaScript.

## Files

```
index.html               the site (home, library, game player, accounts, publishing)
css/style.css            styles
js/backend.js            Demo backend (this browser only) + Cloud backend (Supabase)
js/app.js                the site's logic
config.js                the ONE file you edit to switch on the shared cloud library
studio.html              the Studio (opens inside the site; also works on its own)
games/battle-of-gods.html  the official game
supabase_setup.sql       paste into Supabase once to create the database
LICENSE, NOTICE.md       MIT for the code; artwork is NOT covered (see NOTICE.md)
```

## Run it on your computer

```
python3 -m http.server 8000
```

Open <http://localhost:8000>. (Opening `index.html` by double-click also works for most things,
but a tiny web server is closer to the real site.)

## Put it online (GitHub Pages)

1. Upload all these files and folders to your repository (keep the folder structure).
2. Repository **Settings → Pages**: source = *Deploy from a branch*, branch = `main`, folder = `/ (root)`.
3. After a minute your site is live at `https://YOUR-NAME.github.io/REPO-NAME/`.

## Demo mode vs Cloud mode

| | Demo mode (default) | Cloud mode |
|---|---|---|
| Accounts | Stored in the visitor's own browser | Real email accounts |
| Published games | Only visible on that device | One shared library for everyone |
| Setup | None | 5 minutes, free Supabase project |

The footer shows which mode you are in ("Demo mode" or "Live library").

### Turn on Cloud mode

1. Create a free project at <https://supabase.com>.
2. **SQL Editor → New query**: paste all of `supabase_setup.sql` and press **Run**.
3. **Authentication → URL Configuration**: set **Site URL** to your site address
   (for example `https://YOUR-NAME.github.io/REPO-NAME/`) and add it to **Redirect URLs**.
   Keep **Confirm email** switched on (recommended) so people can't sign up with fake emails.
4. **Project Settings → API**: copy the **Project URL** and the **anon public** key into `config.js`
   and commit it. The anon key is designed to be public. Never put the `service_role` key anywhere in this repo.
5. Reload your site. The footer now says "Live library".

Moderating: in Supabase open **Table Editor**. `reports` shows what people reported;
delete a row in `games` to remove a game.
Supabase's built-in email sending is rate-limited; add your own SMTP provider
(**Authentication → SMTP**) before a big launch.

## Open source and locked source

PlayPixo is both, on purpose:

- **The platform is open.** This repository is MIT-licensed.
- **Each game's source is up to its creator.** On publish they choose:
  - 🔒 **Locked**: people can play it but are not offered a download or remix. For games built in the
    Studio, the editable project is protected by a database rule (see `game_sources` in the SQL), so only the author can fetch it.
  - 🔓 **Open source**: people can download the `.html` and remix the project in the Studio.

Honest limit: a game has to reach the player's browser to run, so the *playable build* of a locked game
can still be inspected by a determined person. "Locked" means not offered, not licensed for reuse, and
the editable project stays private; it does not mean impossible to copy. Don't publish secrets.

## How published games are kept safe

Games from the community are untrusted code. They run in a sandboxed `<iframe>` with no access
to the site, to your login, or to the network: `sandbox="allow-scripts allow-pointer-lock"` plus a
Content-Security-Policy that blocks outside requests, forms and nested frames. Titles, descriptions
and names are always escaped before being shown. Players can report games, and each author is
limited to 5 new games per day.

## Make it yours

- Name, colours and text: `index.html` and `css/style.css` (colours are variables at the top).
- Official games: the `OFFICIAL` list at the top of `js/app.js`.
- The AI helper in the Studio needs a Gemini API key typed into the Studio sidebar (stored only in that browser).

## Credits

*Battle of Gods* is a non-commercial fan game; Dragon Ball characters belong to their owners.
Sprite sheets are community work (including SrMax2207's). See `NOTICE.md`.
