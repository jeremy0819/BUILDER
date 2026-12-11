import {fixture, geometryHash, validateDistrict, SCENARIO_IDS} from "./fixture.mjs";

// Presentation only: every number on screen is fixture geometry (synthetic). No floor area, finance, legal threshold
// or eligibility is computed here; age_band is synthetic metadata shown as-is.
const $ = id => document.getElementById(id);
const embedded = new URLSearchParams(location.search).get("embed") === "1";
document.documentElement.classList.toggle("is-embedded", embedded);
const scenarioById = Object.fromEntries(fixture.scenarios.map(s => [s.id, s]));
const AGE_LABEL = {lt15: "15 年內", "15-30": "15–30 年", "30-45": "30–45 年", "45plus": "45 年以上"};
const DEFAULT_LAYERS = {zoning: false, roads: false, walk: false, disaster: false, age: false, labels: true};
const LAYERS = {...DEFAULT_LAYERS};
const state = {scenario: "urban", compare: false, left: "now", right: "urban", split: .5};
let selected = null, cleanup = () => {}, resume = () => {};
// Hooks installed by the 3D view; the data panel keeps working without them (WebGL fallback).
const view = {scenario() {}, select() {}, tower() {}};
const topOf = b => (b.y0 || 0) + b.height;
const metres = v => Math.round(v * 10) / 10 + " m";
// Stage mode: the BUILDER homepage (same origin, the parent frame) may pick the scenario and preview a tower
// height for the synthetic block. Geometry only; no case data crosses the frame.
const stage = embedded && new URLSearchParams(location.search).get("stage") === "1";
document.documentElement.classList.toggle("is-stage", stage);
const stageState = {tower: null};
const urbanDef = scenarioById.urban;
const TOWER = urbanDef.buildings.findIndex(b => b.id === "urban-tower"), ROOF = urbanDef.buildings.findIndex(b => b.id === "urban-roof");
function validTower(t) {
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  return t && typeof t === "object" && int(t.floors, 1, 40) && int(t.fit, 0, 40) && typeof t.typH === "number" && t.typH >= 2.5 && t.typH <= 5
    ? {floors: t.floors, fit: t.fit, typH: t.typH} : null;
}
// Boxes drawn for a scenario: the fixture, or for "urban" the previewed tower (floors stacked at the given floor height).
function boxesFor(id) {
  const list = scenarioById[id].buildings, t = id === "urban" ? stageState.tower : null;
  if (!t) return list;
  const tower = list[TOWER], base = tower.y0 || 0, keep = Math.min(t.floors, t.fit);
  const out = list.map((b, i) => (i === TOWER ? {...b, height: keep * t.typH} : i === ROOF ? {...b, y0: base + t.floors * t.typH} : b));
  if (t.floors > t.fit) out.push({id: "urban-over", label: "超出上限的樓層（首頁預覽）", rect: tower.rect, y0: base + t.fit * t.typH, height: (t.floors - t.fit) * t.typH, kind: "over"});
  return out;
}

function inspect(open) {
  $("object-inspector").hidden = !open;
  $("inspect").setAttribute("aria-expanded", String(open));
}
// Embedded: the inspector overlays the scene only, between the toolbar and the help/caption (the synthetic caption stays visible).
function placeInspector() {
  if (!embedded) return;
  const root = document.documentElement.style;
  root.setProperty("--inspector-top", Math.round(document.querySelector(".toolbar").getBoundingClientRect().bottom + 8) + "px");
  root.setProperty("--inspector-bottom", Math.round(innerHeight - $("interaction-help").getBoundingClientRect().top + 8) + "px");
}
$("inspect").hidden = !embedded;
$("close-inspector").hidden = !embedded;
inspect(!embedded);
$("inspect").onclick = () => inspect($("object-inspector").hidden);
$("close-inspector").onclick = () => {inspect(false); $("inspect").focus();};
$("object-inspector").addEventListener("keydown", e => {if (embedded && e.key === "Escape") {inspect(false); $("inspect").focus();}});
addEventListener("resize", placeInspector);
placeInspector();

function fallback(message) {
  $("fallback").hidden = false;
  $("fallback").textContent = message;
  $("viewer-status").textContent = "3D 不可用 · 合成資料可讀";
  document.querySelectorAll(".toolbar button:not([data-scenario]):not(#inspect), #layers input").forEach(b => {b.disabled = true;});
  $("layers").open = false; $("layers").hidden = true;
  $("scene").hidden = true; $("divider").hidden = true; $("divider").tabIndex = -1;
  view.scenario = () => {}; view.select = () => {};
  inspect(true); $("inspect").disabled = false;
  placeInspector();
}
function row(body, values) {
  const tr = document.createElement("tr");
  for (const value of values) {const td = document.createElement("td"); td.textContent = value; tr.append(td);}
  body.append(tr);
}
function showSourceData() {
  $("source-version").textContent = fixture.geometry_source_version;
  $("generated-at").textContent = fixture.generated_at;
  $("coordinate-system").textContent = fixture.coordinate_system;
  $("context-count").textContent = fixture.context.length + " 棟";
  for (const s of fixture.scenarios) for (const b of s.buildings) row($("scenario-rows"), [s.label, b.label, b.rect.join(", "), (b.y0 ? b.y0 + "–" : "") + Math.round(topOf(b) * 10) / 10]);
  for (const c of fixture.context) row($("context-rows"), [c.label + " · " + c.id, c.rect.join(", "), String(c.height), AGE_LABEL[c.age_band]]);
}
function describeScenario(id) {
  const s = scenarioById[id];
  $("scenario-title").textContent = s.label;
  $("scenario-notes").replaceChildren(...s.notes.map(n => {const li = document.createElement("li"); li.textContent = n; return li;}));
  $("scenario-height").textContent = metres(Math.max(...boxesFor(id).map(topOf)));
  $("scenario-count").textContent = s.buildings.filter(b => b.kind !== "roof" && b.kind !== "elevator").length + " 棟";
  $("object-list").replaceChildren(...s.buildings.map((b, index) => {
    const button = document.createElement("button");
    button.type = "button"; button.dataset.object = b.id; button.textContent = b.label;
    button.setAttribute("aria-pressed", "false");
    button.onclick = () => select({kind: "site", scenario: id, index});
    return button;
  }));
}
function select(sel) {
  selected = sel;
  const item = !sel ? null : sel.kind === "context" ? fixture.context[sel.index] : boxesFor(sel.scenario)[sel.index];
  $("selection").textContent = item ? item.label : "尚未選取";
  $("object-id").textContent = item ? item.id : "—";
  $("object-height").textContent = item ? (item.y0 ? "離地 " + item.y0 + " m，" : "") + "高 " + item.height + " m" : "—";
  $("object-age").textContent = item?.age_band ? AGE_LABEL[item.age_band] + "（合成分組）" : "—";
  $("object-scenario").textContent = !item ? "—" : sel.kind === "site" ? scenarioById[sel.scenario].label : "周邊脈絡";
  document.querySelectorAll("[data-object]").forEach(b => b.setAttribute("aria-pressed", String(sel?.kind === "site" && sel.scenario === state.scenario && b.dataset.object === item.id)));
  if (embedded && item) inspect(true);
  view.select();
}
function setScenario(id) {
  if (!SCENARIO_IDS.includes(id)) return;
  state.scenario = id; state.right = id;
  document.querySelectorAll("[data-scenario]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.scenario === id)));
  describeScenario(id);
  $("compare-right").textContent = scenarioById[id].label;
  if (selected?.kind === "site") select(null);
  view.scenario();
}
document.querySelectorAll("[data-scenario]").forEach(b => {b.onclick = () => setScenario(b.dataset.scenario);});
addEventListener("message", e => {
  if (!stage || e.source !== parent || e.origin !== location.origin) return;
  const d = e.data;
  if (!d || d.type !== "builder-stage") return;
  if (typeof d.scenario === "string") setScenario(d.scenario);
  if ("tower" in d) {stageState.tower = validTower(d.tower); describeScenario(state.scenario); view.tower();}
});
if (stage && parent !== window) parent.postMessage({type: "builder-stage-ready"}, location.origin);

try {
  validateDistrict(fixture);
  showSourceData();
  setScenario(state.scenario);
  $("geometry-hash").textContent = await geometryHash(fixture);
  const THREE = await import("three");
  const {OrbitControls} = await import("./vendor/OrbitControls.js");
  const host = $("scene"), renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setClearColor(0x111b1a);
  // One frame = one shared pass + one site pass per visible scenario. Counters accumulate over the whole frame,
  // so the ≤ 12 draw calls / < 2,000 triangles budget holds per frame, compare mode included.
  renderer.autoClear = false; renderer.info.autoReset = false;
  const canvas = renderer.domElement;
  host.append(canvas);
  const scene = new THREE.Scene(), siteScene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 2000);
  const controls = new OrbitControls(camera, canvas);
  const resources = [];
  let observer, overlayGeometry = new THREE.BufferGeometry(), mode = "iso", renders = 0, disposed = false, queued = false;
  let frameInfo = {calls: 0, triangles: 0, passes: []};
  cleanup = () => {if (disposed) return; disposed = true; observer?.disconnect(); controls.dispose(); resources.forEach(r => r.dispose()); overlayGeometry.dispose(); previewGeometries.forEach(g => g.dispose()); renderer.dispose();};
  controls.enableDamping = false;
  controls.minZoom = .6; controls.maxZoom = 8;
  controls.maxPolarAngle = Math.PI / 2 - .02;
  controls.listenToKeyEvents(host);
  for (const target of [scene, siteScene]) {
    target.add(new THREE.HemisphereLight(0xffffff, 0x7d8a84, 2.1));
    const light = new THREE.DirectionalLight(0xffffff, 1.6); light.position.set(-120, 260, 160); target.add(light);
  }
  const own = r => {resources.push(r); return r;};
  const color = hex => new THREE.Color(hex);

  // Shared unit geometries; every box and plate is an instance of these.
  const box = own(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0));
  const plate = own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), rot = new THREE.Quaternion();
  function place(mesh, i, r, y0, h) {
    pos.set((r[0] + r[2]) / 2, y0, (r[1] + r[3]) / 2); scl.set(r[2] - r[0], h, r[3] - r[1]);
    mesh.setMatrixAt(i, m4.compose(pos, rot, scl));
  }
  // Instanced plates use a white material: the material colour multiplies the instance colour.
  function plates(items, target, opacity) {
    const material = own(new THREE.MeshBasicMaterial({color: 0xffffff, transparent: opacity < 1, opacity, depthWrite: opacity >= 1}));
    const mesh = new THREE.InstancedMesh(plate, material, Math.max(1, items.length));
    items.forEach(([r, y, hex], i) => {place(mesh, i, r, y, 1); mesh.setColorAt(i, color(hex));});
    mesh.count = items.length; mesh.visible = items.length > 0; mesh.instanceMatrix.needsUpdate = true;
    target.add(mesh); return mesh;
  }
  function edgeGeometry(items, hex, extra) {
    const pts = [], cols = [], tint = color(hex), accent = color(0xff6b7d);
    for (const b of items) {
      const [x0, z0, x1, z1] = b.rect, y0 = b.y0 || 0, y1 = y0 + b.height;
      const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (let k = 0; k < 4; k++) {
        const [ax, az] = c[k], [bx, bz] = c[(k + 1) % 4];
        pts.push(ax, y0, az, bx, y0, bz, ax, y1, az, bx, y1, bz, ax, y0, az, ax, y1, az);
        for (let v = 0; v < 6; v++) cols.push(tint.r, tint.g, tint.b);
      }
    }
    // Extra segments (the synthetic block outline) share this draw call with their own colour.
    for (const [a, b] of extra) {pts.push(...a, ...b); cols.push(accent.r, accent.g, accent.b, accent.r, accent.g, accent.b);}
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    return geometry;
  }
  function edges(items, hex, extra, target) {
    const line = new THREE.LineSegments(own(edgeGeometry(items, hex, extra)), own(new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: .7})));
    target.add(line); return line;
  }

  // Shared layers. Ground, blocks and roads: one instanced draw call.
  const ZONE = {res: 0x8a7a3a, com: 0x8a4c43, park: 0x3f7350, school: 0x3d6683};
  const TIER = {emergency: 0xc95a4f, rescue: 0xd08a3e, aux: 0xb6a04a, lane: 0x8f8a6a};
  const BLOCK = 0x26332f, ROAD = 0x3a4643, PICK = 0xe8823d;
  const ground = plates([[[-420, -320, 430, 320], -.06, 0x1a2724], ...fixture.blocks.map(b => [b.rect, 0, BLOCK]), ...fixture.roads.map(r => [r.rect, .02, ROAD])], scene, 1);
  function paintDistrict() {
    fixture.blocks.forEach((b, i) => ground.setColorAt(1 + i, color(LAYERS.zoning ? ZONE[b.zone] : BLOCK)));
    fixture.roads.forEach((r, i) => ground.setColorAt(1 + fixture.blocks.length + i, color(LAYERS.roads ? TIER[r.tier] : ROAD)));
    ground.instanceColor.needsUpdate = true;
  }
  // Context buildings: one instanced draw call; their edges and the block outline: one line draw call.
  const AGE = {lt15: 0xdfe9e5, "15-30": 0xb9c8c2, "30-45": 0xd9b77d, "45plus": 0xc9774f}, CONTEXT = 0xcfd8d4;
  const context = new THREE.InstancedMesh(box, own(new THREE.MeshLambertMaterial({color: 0xffffff})), fixture.context.length);
  fixture.context.forEach((c, i) => place(context, i, c.rect, 0, c.height));
  context.instanceMatrix.needsUpdate = true; scene.add(context);
  function paintContext() {
    fixture.context.forEach((c, i) => context.setColorAt(i, color(selected?.kind === "context" && selected.index === i ? PICK : LAYERS.age ? AGE[c.age_band] : CONTEXT)));
    context.instanceColor.needsUpdate = true;
  }
  const outline = (() => {
    const [x0, z0, x1, z1] = fixture.site.rect, y = .12, c = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
    return c.map((p, k) => [p, c[(k + 1) % 4]]);
  })();
  edges(fixture.context, 0x5f6f69, outline, scene);
  // Walk routes, evacuation routes and refuge areas: one rebuildable vertex-coloured mesh, one draw call for any layer mix.
  const overlay = new THREE.Mesh(overlayGeometry, own(new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true})));
  overlay.renderOrder = 3; scene.add(overlay);
  function rebuildOverlay() {
    const p = [], c = [];
    const rgba = (hex, a) => {const k = color(hex); return [k.r, k.g, k.b, a];};
    const quad = (q, y, col) => {for (const k of [0, 1, 2, 0, 2, 3]) {p.push(q[k][0], y, q[k][1]); c.push(...col);}};
    const ribbon = (lines, width, y, col) => {
      for (const r of lines) for (let k = 0; k < r.points.length - 1; k++) {
        const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], len = Math.hypot(bx - ax, bz - az) || 1;
        const nx = -(bz - az) / len * width / 2, nz = (bx - ax) / len * width / 2;
        quad([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]], y, col);
      }
    };
    if (LAYERS.disaster) {
      for (const r of fixture.routes.refuge) {const [x0, z0, x1, z1] = r.rect; quad([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], .1, rgba(0x3fd082, .28));}
      ribbon(fixture.routes.evac, 1.6, .32, rgba(0x3fd082, .92));
    }
    if (LAYERS.walk) ribbon(fixture.routes.walk, 1.4, .3, rgba(0x6ea2ff, .92));
    overlayGeometry.dispose();
    overlayGeometry = new THREE.BufferGeometry();
    overlayGeometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    overlayGeometry.setAttribute("color", new THREE.Float32BufferAttribute(c, 4));
    overlay.geometry = overlayGeometry; overlay.visible = p.length > 0;
  }

  // Site scenarios live in their own scene: instanced boxes, edges and open-space plates (three draw calls each).
  const SITE = {now: 0xc9a26f, renovate: 0x9cc9b8, dangerous: 0xa9a2d6, urban: 0x7cc2c3};
  const KIND = {roof: 0x5d86ad, elevator: 0x3e6e6c, podium: 0xe9e3d8, over: 0xd8344a};
  const sites = {};
  for (const s of fixture.scenarios) {
    // "urban" keeps one spare instance for the homepage's over-height preview.
    const mesh = new THREE.InstancedMesh(box, own(new THREE.MeshLambertMaterial({color: 0xffffff})), s.buildings.length + (s.id === "urban" ? 1 : 0));
    siteScene.add(mesh);
    sites[s.id] = {mesh, edges: edges(boxesFor(s.id), 0x23453f, [], siteScene), open: plates(s.open.map(r => [r, .08, 0x2fb3a8]), siteScene, .55)};
    layoutSite(s.id);
  }
  function layoutSite(id) {
    const s = sites[id], boxes = boxesFor(id);
    boxes.forEach((b, i) => place(s.mesh, i, b.rect, b.y0 || 0, b.height));
    s.mesh.count = boxes.length; s.mesh.instanceMatrix.needsUpdate = true; s.mesh.boundingSphere = null;
  }
  const previewGeometries = new Set();
  function rebuildEdges(id) {
    const line = sites[id].edges;
    if (previewGeometries.delete(line.geometry)) line.geometry.dispose();
    line.geometry = edgeGeometry(boxesFor(id), 0x23453f, []);
    previewGeometries.add(line.geometry);
  }
  function paintSites() {
    for (const s of fixture.scenarios) {
      boxesFor(s.id).forEach((b, i) => sites[s.id].mesh.setColorAt(i, color(selected?.kind === "site" && selected.scenario === s.id && selected.index === i ? PICK : KIND[b.kind] || SITE[s.id])));
      sites[s.id].mesh.instanceColor.needsUpdate = true;
    }
  }
  function showSite(id) {
    for (const [sid, s] of Object.entries(sites)) {const on = sid === id; s.mesh.visible = on; s.edges.visible = on; s.open.visible = on && s.open.count > 0;}
  }

  // HTML labels (no WebGL draw calls).
  const labelHost = $("labels"), labels = [];
  function label(text, p, test) {
    const el = document.createElement("div"); el.className = "tag"; el.textContent = text; labelHost.append(el);
    const entry = {el, p: new THREE.Vector3(p[0], p[1], p[2]), test};
    labels.push(entry); return entry;
  }
  const centre = r => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  label(fixture.site.label, [centre(fixture.site.rect)[0], .5, fixture.site.rect[3] + 3], () => true);
  const scenarioLabels = {};
  function tallestLabel(id) {
    const L = scenarioLabels[id], tallest = boxesFor(id).reduce((a, b) => (topOf(b) > topOf(a) ? b : a)), [cx, cz] = centre(tallest.rect);
    L.el.textContent = scenarioById[id].label + " · " + metres(topOf(tallest));
    L.p.set(cx, topOf(tallest) + 3, cz);
  }
  for (const s of fixture.scenarios) {
    scenarioLabels[s.id] = label("", [0, 0, 0], () => !state.compare && state.scenario === s.id);
    tallestLabel(s.id);
  }
  for (const r of fixture.roads.filter(r => r.tier !== "lane" || r.id === "road-east")) {
    const [cx, cz] = centre(r.rect);
    label(r.label, [Math.max(-150, Math.min(180, cx)), .5, Math.max(-118, Math.min(105, cz))], () => LAYERS.roads);
  }
  for (const w of fixture.routes.walk) {const p = w.points[w.points.length - 1]; label(w.label, [p[0], 2, p[1]], () => LAYERS.walk);}
  for (const r of fixture.routes.refuge) {const [cx, cz] = centre(r.rect); label(r.label, [cx, 2, cz], () => LAYERS.disaster);}
  const proj = new THREE.Vector3();
  function placeLabels() {
    const w = host.clientWidth, h = host.clientHeight, taken = [];
    for (const L of labels) {
      let show = LAYERS.labels && L.test();
      if (show) {
        proj.copy(L.p).project(camera);
        const x = (proj.x + 1) / 2 * w, y = (1 - proj.y) / 2 * h;
        const bw = L.el.offsetWidth || 80, bh = L.el.offsetHeight || 20;
        const rect = {x0: x - bw / 2, x1: x + bw / 2, y0: y - bh, y1: y};
        show = rect.x0 > 4 && rect.x1 < w - 4 && rect.y0 > 4 && rect.y1 < h - 4 && !taken.some(t => !(rect.x1 < t.x0 || rect.x0 > t.x1 || rect.y1 < t.y0 || rect.y0 > t.y1));
        if (show) {taken.push(rect); L.el.style.transform = `translate(${Math.round(rect.x0)}px, ${Math.round(rect.y0)}px)`;}
      }
      L.el.hidden = !show;
    }
  }

  function applyLayers() {
    rebuildOverlay(); paintDistrict(); paintContext();
    document.querySelectorAll("[data-layer]").forEach(input => {input.checked = LAYERS[input.dataset.layer];});
    for (const [id, on] of [["zone-legend", LAYERS.zoning], ["road-legend", LAYERS.roads], ["walk-legend", LAYERS.walk], ["disaster-legend", LAYERS.disaster], ["age-legend", LAYERS.age]]) $(id).hidden = !on;
  }
  function render() {
    if (disposed) return;
    const w = host.clientWidth, h = host.clientHeight, sx = Math.round(w * state.split);
    const passes = state.compare ? [[state.left, 0, sx], [state.right, sx, w - sx]] : [[state.scenario, 0, w]];
    renderer.info.reset();
    renderer.setScissorTest(false); renderer.clear();
    renderer.render(scene, camera); // shared layers: drawn once per frame
    renderer.setScissorTest(state.compare);
    for (const [id, x, width] of passes) {
      showSite(id);
      if (state.compare) renderer.setScissor(x, 0, width, h);
      renderer.render(siteScene, camera); // keeps the shared depth buffer, so context buildings still occlude the site
    }
    renderer.setScissorTest(false);
    frameInfo = {calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, passes: passes.map(([scenario, x, width]) => ({scenario, x, width}))};
    renders++;
    placeLabels();
  }
  const schedule = () => {if (!queued && !disposed) {queued = true; requestAnimationFrame(() => {queued = false; render();});}};
  const districtView = new THREE.Box3(new THREE.Vector3(-210, 0, -130), new THREE.Vector3(230, 70, 115)).getBoundingSphere(new THREE.Sphere());
  const blockView = new THREE.Box3(new THREE.Vector3(-75, 0, -70), new THREE.Vector3(75, 75, 50)).getBoundingSphere(new THREE.Sphere());
  let viewSphere = blockView.clone();
  function resize() {
    const width = host.clientWidth, height = host.clientHeight; if (!width || !height) return;
    const aspect = width / height, half = viewSphere.radius * 1.1 / Math.min(aspect, 1);
    camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix(); renderer.setSize(width, height, false); placeInspector(); schedule();
  }
  function frame(sphere, value = mode) {
    viewSphere = sphere.clone(); mode = value; controls.target.copy(viewSphere.center); camera.zoom = 1;
    camera.position.copy(viewSphere.center).add(value === "top" ? new THREE.Vector3(0, 600, .01) : new THREE.Vector3(260, 230, 300));
    camera.up.set(0, 1, 0); camera.lookAt(viewSphere.center); camera.updateProjectionMatrix(); controls.update();
    $("iso").setAttribute("aria-pressed", String(value === "iso")); $("top").setAttribute("aria-pressed", String(value === "top"));
    resize();
  }
  function setSplit(f) {
    state.split = Math.min(.92, Math.max(.08, f));
    const pct = Math.round(state.split * 100);
    host.style.setProperty("--split", (state.split * 100).toFixed(2) + "%");
    $("divider").setAttribute("aria-valuenow", String(pct));
    $("divider").setAttribute("aria-valuetext", `左側現況 ${pct}%，右側${scenarioById[state.right].label} ${100 - pct}%`);
    schedule();
  }
  function setCompare(on) {
    state.compare = on; state.right = state.scenario;
    $("compare").setAttribute("aria-pressed", String(on));
    $("divider").hidden = !on; $("compare-tags").hidden = !on;
    setSplit(state.split);
  }
  view.scenario = () => setSplit(state.split);
  view.select = () => {paintContext(); paintSites(); schedule();};
  view.tower = () => {
    if (selected?.kind === "site" && selected.scenario === "urban" && selected.index >= boxesFor("urban").length) select(null);
    layoutSite("urban"); rebuildEdges("urban"); paintSites(); tallestLabel("urban"); schedule();
  };

  $("iso").onclick = () => frame(viewSphere, "iso"); $("top").onclick = () => frame(viewSphere, "top");
  $("frame-block").onclick = () => frame(blockView); $("frame-district").onclick = () => frame(districtView);
  $("reset").onclick = () => {Object.assign(LAYERS, DEFAULT_LAYERS); applyLayers(); setCompare(false); setScenario("urban"); select(null); frame(blockView, "iso");};
  for (const [id, factor] of [["zoom-in", 1.25], ["zoom-out", 1 / 1.25]]) $(id).onclick = () => {camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom); camera.updateProjectionMatrix(); schedule();};
  $("compare").onclick = () => setCompare(!state.compare);
  document.querySelectorAll("[data-layer]").forEach(input => {input.onchange = () => {LAYERS[input.dataset.layer] = input.checked; applyLayers(); schedule();};});
  const divider = $("divider");
  divider.addEventListener("pointerdown", e => {
    divider.setPointerCapture(e.pointerId);
    const move = ev => {const r = host.getBoundingClientRect(); setSplit((ev.clientX - r.left) / r.width);};
    const up = () => {divider.removeEventListener("pointermove", move); divider.removeEventListener("pointerup", up); divider.removeEventListener("pointercancel", up);};
    divider.addEventListener("pointermove", move); divider.addEventListener("pointerup", up); divider.addEventListener("pointercancel", up);
  });
  // Keys on the divider move the split only; stopPropagation keeps OrbitControls (listening on #scene) from panning.
  divider.addEventListener("keydown", e => {
    const step = {ArrowLeft: -.05, ArrowDown: -.05, ArrowRight: .05, ArrowUp: .05, PageDown: -.2, PageUp: .2}[e.key];
    if (step !== undefined) setSplit(state.split + step);
    else if (e.key === "Home") setSplit(0);
    else if (e.key === "End") setSplit(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  });

  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hit(event) {
    const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left;
    raycaster.setFromCamera(ndc.set(x / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
    const scenario = state.compare ? (x < rect.width * state.split ? state.left : state.right) : state.scenario;
    const found = raycaster.intersectObjects([sites[scenario].mesh, context], false)[0];
    if (!found) return null;
    return found.object === context ? {kind: "context", index: found.instanceId} : {kind: "site", scenario, index: found.instanceId};
  }
  let start = null, multi = false;
  const pointers = new Set();
  canvas.addEventListener("pointerdown", e => {pointers.add(e.pointerId); if (pointers.size === 1) {start = {x: e.clientX, y: e.clientY, id: e.pointerId}; multi = false;} else multi = true;});
  canvas.addEventListener("pointerup", e => {if (!multi && start?.id === e.pointerId && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) select(hit(e)); pointers.delete(e.pointerId); if (!pointers.size) start = null;});
  canvas.addEventListener("pointercancel", e => {pointers.delete(e.pointerId); start = null;});
  resume = () => {if (!disposed) {pointers.clear(); start = null; multi = false; resize();}};
  controls.addEventListener("change", schedule);
  observer = new ResizeObserver(resize); observer.observe(host);
  applyLayers(); paintSites(); setSplit(.5); frame(blockView, "iso");
  canvas.addEventListener("webglcontextlost", e => {e.preventDefault(); cleanup(); fallback("3D 顯示已中斷；合成資料表保留，重新載入後可重試。");});
  $("viewer-status").textContent = "合成街廓 · 同源載入";

  // Read-only diagnostics for browser verification. calls/triangles are totals for the last whole frame.
  window.cityDiagnostics = () => ({
    scenario: state.scenario, compare: state.compare, split: state.split, mode, renders,
    calls: frameInfo.calls, triangles: frameInfo.triangles, passes: frameInfo.passes,
    pixelRatio: renderer.getPixelRatio(), zoom: camera.zoom, position: camera.position.toArray(), target: controls.target.toArray(),
    tower: stageState.tower, urbanInstances: sites.urban.mesh.count,
    layers: {...LAYERS}, visibleLabels: labels.filter(L => !L.el.hidden).map(L => L.el.textContent), selected: selected ? {...selected} : null,
  });
  window.cityScreenPoint = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera), r = canvas.getBoundingClientRect();
    return {x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height};
  };
  window.cityPixelCheck = () => {
    render(); const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let different = 0; for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) + Math.abs(pixels[i + 2] - pixels[2]) > 30) different++;
    return {different, total: w * h};
  };
  window.cityPixelAt = (x, y, z) => {
    render(); const p = window.cityScreenPoint(x, y, z), r = canvas.getBoundingClientRect(), k = renderer.getPixelRatio(), gl = renderer.getContext(), out = new Uint8Array(4);
    gl.readPixels(Math.round((p.x - r.left) * k), Math.round((r.bottom - p.y) * k), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return Array.from(out.subarray(0, 3));
  };
} catch (e) {
  cleanup(); fallback("3D 尚不可用；請確認本機資源與 WebGL 支援。合成街廓資料表仍可檢視。");
}

window.addEventListener("pagehide", event => {if (!event.persisted) cleanup();});
window.addEventListener("pageshow", event => {if (event.persisted) resume();});
