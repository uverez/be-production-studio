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
6. Also store `hf_job` (the Higgsfield job id) on each take. The take's `prompt` is the full prompt sent.

## Requests from the app ("בצע" in chat) — v0.5+
`project.json` has `requests[]` and `prompts[]` (prompt library).
- Request: `{id: "R001", shot, kind: "still"|"video"|"storyboard", count, text, base: <take id or null>, libs: [prompt ids], status: "pending"|"done"|"cancelled", created, takes: [], note}`.
- Prompt library entry: `{id: "P01", title, cat, text}`.
When Yuval says "בצע" (execute) in a production thread:
1. Read `project.json` fresh. Collect `status == "pending"` requests.
2. For each, build an English prompt from: `text` (may be Hebrew, translate), the texts of `libs`, and the shot context (desc, size, move, location, characters). If `base` is set, upload that take's file as the start frame / reference.
3. Show Yuval one cost summary for all requests (Higgsfield estimate tools) and wait for his OK. Always show cost before generating.
4. Generate (`count` options each), download results from the Higgsfield file host (allowed in the cloud environment "be-production-studio (Higgsfield downloads)"), file them per the contract above.
5. Set the request `status: "done"`, `doneDate`, `takes: [new take ids]`, optional `note`.
6. Write `project.json` (back up first). The app (v0.5+) polls `project.json` and reloads by itself; it refuses to overwrite a file changed outside it, so Yuval does not need to close the production.

## Folders inside sections — v0.6+
`project.folders = {locations: [], characters: [], references: [], prompts: []}`: folder paths like `"אודי"` or `"אודי/פריימים"`. Items (location, character, reference, prompt) carry an optional `folder` path; missing/empty = root. New reference files added inside a folder are written to `06_references/<folder path>/`.
