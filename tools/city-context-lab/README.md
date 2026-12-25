# City Context Lab（街廓情境 3D・合成）

Synthetic-only, explanatory Three.js lab. Not a production Viewer, not a Case Truth source,
not part of the four-step flow, and not published to Pages. Adding this second lab needs the
ADR scope extension listed in `docs/architecture/CITY_CONTEXT_INTEGRATION_PROPOSAL.md` §7.

同一個合成老街廓，切換「現況／老宅延壽／危老／都更」四種路徑或和現況左右對照，
看量體分棟、開放空間與周邊脈絡。量體高度是外部教學沙盒的示意值，原樣複製到 fixture；
頁面不計算容積、面積、財務或法規門檻，也不判定申請資格。屋齡分組（`age_band`）是合成 fixture 欄位，
頁面不做任何年份運算。

## Run

From the repository root (three.js preparation is shared with the spatial prototype):

```powershell
python tools/prepare_spatial_prototype.py
python tools/serve_city_context_lab.py --port 8768
```

Open `http://127.0.0.1:8768/` (add `?embed=1` for the iframe layout). The loopback server serves only the
lab page, its three module/style files, the four vendor files and `/os-unified.css`; every other path is a 404,
so the header link back to ① works only in the Pages build. Verification:

```powershell
node tests/web/test_city_context_lab.mjs
python -m pytest tests/test_city_context_lab.py -q
node tools/browser/verify_city_context.mjs
```

## Boundaries

- Fixture contract `city-context-lab-0.1`: synthetic district, four fixed scenarios, no case binding
  (`case_id`, `scenario_id`, `input_hash`, `core_version` all null), local coordinates only, no floors or years.
- Same three 0.180.0 supply chain and import-map CSP as the spatial prototype. Budget is **per frame**, compare
  mode included: ≤ 12 draw calls and < 2,000 triangles. Shared layers are drawn once per frame, then each
  side's site in a scissored pass; `frameTriangles()` in `fixture.mjs` is the static worst case and the browser
  check asserts the measured frame equals it. Pixel ratio ≤ 1.5, render on demand, no textures, no dynamic
  shadows, no external requests.
- No CaseBus, persistent storage, Activity, Core runtime or production navigation integration.
  Gate 25 is a word and access guard (domain vocabulary, storage, Core calls), not formula detection.
- Accessibility: every coloured layer has a legend; buildings of the current path are buttons in the inspector;
  context buildings are listed in a table; the compare divider is a keyboard slider (arrows, Home, End) that
  never moves the camera.
- Missing WebGL, a lost context or missing vendor files fall back to the synthetic data tables; never to a CDN.
- Homepage 3D stage (`stage.html`, `stage.mjs`, `stage.css`, published as `city-stage.html`): a separate page that
  draws the same `fixture.mjs` as a white card model on a cutting mat. The homepage frames it (same origin) and sends
  its full state in every `builder-stage` message: path, bounded tower preview `{floors, fit, typH}`, a two-colour
  split, the highlighted old home, label texts, camera focus and panel insets. The stage validates each field, draws
  it and replies only with `builder-stage-ready`, `builder-stage-pick` (label id) or `builder-stage-failed`.
  It computes no result, reads no case and stores nothing. Budget: ADR addendum 2026-12-25.
- Integration plan, pending decisions and ready-to-apply wiring:
  `docs/architecture/CITY_CONTEXT_INTEGRATION_PROPOSAL.md`.
