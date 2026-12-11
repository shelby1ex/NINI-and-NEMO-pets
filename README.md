# Nemo & Nini — desktop pets

Two tiny companions living on your real Windows desktop. Nemo is a white puppy;
Nini is pink and keeps a butterfly on her head. They wander along the taskbar,
sit, nap, get petted and fed, play together, and quietly take care of each
other — all without ever saying a word.

No AI, no chat, no accounts — just pets.

```
┌───────────────────────────────────────────────────────────────┐
│              ( ⌄ · Nemo · Nini · ⋯ )   ← the island            │
│  [ your work ]                                                │
│                                                               │
│                          🦋                                    │
│          ☁ Nemo                              ☁ Nini          │
│  ─────────────────────────────────────────────────           │
│  ▔▔▔ real taskbar ▔▔▔                                          │
└───────────────────────────────────────────────────────────────┘
```

## What they do

- **Live on the desktop.** A transparent, always-on-top, click-through overlay
  reads the real taskbar height and the real cursor, so the pets stand on your
  taskbar. Clicks land on your apps everywhere except the pets and their island.
- **Never say a word.** There are no speech bubbles and no sentences. Every
  feeling is told with the body: a tilt of the head, a hop, a blush, a heart,
  a slow blink. They look around and at each other instead of staring at your
  cursor all day.
- **Pet them.** Click or stroke a pet: hearts, blush, a purr, and a name tag
  with a three-heart mood meter. Double-tap a nose to boop it for a surprised
  little hop. Mood persists between sessions (and drops just a little while you
  are away — they are only too happy to see you back).
- **Feed them from your hand.** Pick a treat from the dock — cookie, donut or
  strawberry — and it swings in your hand as it follows the cursor. Click the pet
  you want to give it to and the treat arcs into its mouth. Each pet has a
  favourite treat, and the other one always looks a little betrayed.
- **Play with them.** A butterfly drifts around your cursor and they chase and
  hop after it, then celebrate when playtime ends.
- **Throw the ball.** It flies with real air drag, bounces, rolls to a stop with
  a squash on impact, and the nearest pet fetches it, carries it back to your
  cursor and drops it proudly.
- **Brush and groom.** A brush follows your cursor; stroke a pet and its fur
  sparkles, hearts float up and its mood climbs.
- **Little shows, unprompted.** Every so often, when the desktop is calm and
  both are in view, one of them spins, dances, bows or stretches all by itself
  and the other applauds. There is no button for it.
- **Chase the dot.** A red laser dot glides after your cursor on a soft spring
  while they pounce and run after it.
- **Let them play together.** Every minute or two they meet in the middle on
  their own: a little circular dance, then a nuzzle with purrs and hearts. All
  scripted, no button.
- **Kiss, piggyback and cuddle.** Now and then Nini kisses Nemo (approach,
  nuzzle, kiss), or hops onto his head for a ride around the desktop. When she
  falls asleep first, Nemo wanders over, nuzzles her, and lies down beside her;
  waking either one wakes both. The moments chain into each other naturally.
- **The island.** The pill at the top folds and unfolds with a soft squeeze,
  and holds two little beds. Drop a pet on the island (or click an empty bed)
  to tuck it in; click a full bed to let it back out. The island remembers
  whether it was folded and who was sleeping.
- **Dress them up.** The **Style** button opens a wardrobe right in the island:
  per-pet tabs, a live preview, and swatches/chips for fur colour, patterns,
  outfits (tee, hoodie, dress, vest, PJs), eye style and colour, mouth, hats
  (beanie, crown, flower, bow) and neck accessories (collar, scarf, bow tie,
  bell). Their looks are remembered between launches, and a hat tucks Nini's
  butterfly away for the moment.
- **Slip behind your windows.** When a real window or the Start menu covers
  them, the pets fade away instead of floating on top of your work; the island
  and the toys do too, and the island peeks back when your pointer comes to the
  top of the screen.
- **Drag them.** Pick a pet up and it dangles from the cursor, then falls and
  squashes when you let go. Drop one on a window's title bar to let it ride
  along on top of that window — it now stays glued when you drag the window and
  moves with it at the full frame rate — or into the island to tuck it in.
- **Self-updates.** The app checks the GitHub release feed after launch and from
  the tray menu, downloads the signed update in the background, and relaunches
  into the new version. A tiny wordless ring in the island shows progress.

The tray icon is the only way in and out — there is no titlebar and no taskbar
button. Right-click it for feed / play / call / nap / **Check for updates** /
quit; double-click it to call the pets to your cursor.

## Install

Download `Nemo & Nini_<version>_x64-setup.exe` from
[Releases](https://github.com/shelby1ex/NINI-and-NEMO-pets/releases/latest) and
run it. The installer is per-user, so no admin prompt.

The app starts in the notification area. It is a desktop toy, not a background
service: quit it from the tray when you are done.

## Develop

```powershell
npm install
npm run tauri dev      # pets overlay + hot reload
npm run build          # front end only (dist/)
npm run tauri build    # signed installer + updater artifacts
```

Rust side: `src-tauri/` (overlay, click-through bridge, taskbar/cursor watcher,
tray, updater wiring). Front end: `pets.html` + `src/pets/app.js` (scene,
interactions, persistence, update UI) + `src/pets/character.js` (the canvas
renderer).

## Releases and the updater

The updater endpoint is:

```
https://github.com/shelby1ex/NINI-and-NEMO-pets/releases/latest/download/latest.json
```

`latest.json` (built and uploaded by the release workflow) plus the
`.exe.sig` signature of the installer are what running copies download. The
public key lives in `src-tauri/tauri.conf.json`; the private key is **never**
committed.

To publish an update:

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and
   `src-tauri/tauri.conf.json` (all three must match).
2. Push a tag: `git tag v0.3.0 && git push origin v0.3.0`.
3. `.github/workflows/release.yml` builds, signs, and publishes the release —
   including `latest.json` — on `windows-latest`.

Repository secrets required by the workflow:

| Secret | Value |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | contents of the private key file |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | the key's password |

Losing the private key or its password means existing installs can no longer
verify updates. Keep a copy somewhere safe.
