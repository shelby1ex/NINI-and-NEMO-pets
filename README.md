# Nemo & Nini — desktop pets

Two tiny companions living on your real Windows desktop. Nemo is a white puppy;
Nini is pink and keeps a butterfly on her head. They wander along the taskbar,
sit, nap, look at your cursor, and get petted, fed and played with.

No AI, no chat, no accounts — just pets.

```
┌───────────────────────────────────────────────────────────────┐
│  [ your work ]                                                │
│                                                               │
│                          🦋                                    │
│          ☁ Nemo                              ☁ Nini          │
│  ─────────────────────────────────────────────────           │
│  ▔▔▔ real taskbar ▔▔▔        [ Feed  Play  Call  Nap ]        │
└───────────────────────────────────────────────────────────────┘
```

## What they do

- **Live on the desktop.** A transparent, always-on-top, click-through overlay
  reads the real taskbar height and the real cursor, so the pets stand on your
  taskbar and turn their heads to follow your mouse. Clicks land on your apps
  everywhere except the pets and their dock.
- **Pet them.** Click or stroke a pet: hearts, blush, a purr, and a name tag
  with a three-heart mood meter. Mood persists between sessions (and drops just
  a little while you are away).
- **Feed them.** The cookie drops where your cursor is and both pets run for
  it — only one gets it, the other looks appropriately betrayed.
- **Play with them.** A butterfly drifts around your cursor and they chase and
  hop after it, then celebrate when playtime ends.
- **Call them, or let them nap.** The dock and the tray menu have both.
- **Drag them.** Pick a pet up and it dangles from the cursor, then falls and
  squashes when you let go.
- **Self-updates.** The app checks the GitHub release feed after launch and from
  the tray menu, downloads the signed update in the background, and relaunches
  into the new version.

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
