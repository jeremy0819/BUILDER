# City Context Lab（街廓情境 3D・合成）

Synthetic-only Three.js lab. Not a production Viewer, not a Case Truth source,
not part of the four-step flow, and not published to Pages (pending approval).

同一個合成老街廓，切換「現況／老宅延壽／危老／都更」四種路徑或左右對照，
看量體分棟、開放空間與周邊脈絡。量體高度是外部教學沙盒的示意值，
**不由容積、面積或樓層推導**；頁面不計算容積、財務或法規門檻。

## Run

From the repository root (three.js preparation is shared with the spatial prototype):

```powershell
python tools/prepare_spatial_prototype.py
python tools/serve_city_context_lab.py --port 8768
```

Open `http://127.0.0.1:8768/`. Verification:

```powershell
node tests/web/test_city_context_lab.mjs
python -m pytest tests/test_city_context_lab.py -q
node tools/browser/verify_city_context.mjs
```

## Boundaries

- Fixture contract `city-context-lab-0.1`: synthetic district, four fixed scenarios, no case binding
  (`case_id`, `scenario_id`, `input_hash`, `core_version` all null), local coordinates only.
- Same three 0.180.0 supply chain, import-map CSP and scene budget as the spatial prototype:
  ≤ 12 draw calls and < 2,000 triangles per render pass, pixel ratio ≤ 1.5, render on demand,
  no textures, no dynamic shadows, no external requests. Compare mode renders two scissored passes.
- No CaseBus, persistent storage, Activity, Core runtime or production navigation integration.
- Missing WebGL or vendor files fall back to the synthetic data table; never to a CDN.
- Integration plan, pending decisions and ready-to-apply wiring:
  `docs/architecture/CITY_CONTEXT_INTEGRATION_PROPOSAL.md`.
