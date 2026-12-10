# be-Production-studio — notes for Claude

Vanilla JS PWA (no build step): `index.html`, `styles.css`, `app.js`, `sw.js`. Hosted on GitHub Pages from `main` at https://uverez.github.io/be-production-studio/. UI is Hebrew, RTL, dark.

- After any change: `node --check app.js`, bump `VERSION` in `sw.js`, test with `python3 -m http.server` and `?demo&section=<id>` (headless Chrome screenshot works).
- The user (Yuval) is not a developer. Explain in plain Hebrew.

## Filing generations into a production folder (Claude as Higgsfield bridge)
A production folder holds `project.json` (source of truth). To file AI generations without the app:
1. Back up `project.json` to `project.bak.json`.
2. For each file: `counter += 1`; `id = <counter 4 digits>_<shot>_TK<nn>` where nn = count of existing non-upload takes for that shot+kind, plus 1. The counter is shared by stills, video and storyboard (AI only). User uploads (`source: "upload"`) never touch the counter or cost; temp id `UP_<shot>_<nn>`.
3. Save to `08_production/<shot>/stills/drafts/` or `.../video/drafts/` (storyboard: `07_storyboard/<shot>/drafts/`), file name = id + extension.
4. Append to `takes`: `{id, shot, kind: "still"|"video"|"storyboard", source: "ai", file, tool: "Higgsfield", model, credits, prompt, refs: [], date: "YYYY-MM-DD", selected: false, notes: ""}`.
5. Never delete or overwrite existing takes or files.
