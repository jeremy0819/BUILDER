import {fixture, geometryHash, validateDistrict, SCENARIO_IDS} from "./fixture.mjs";

// Presentation only: every number on screen is fixture geometry (synthetic). No floor area, finance or legal threshold is computed here.
const $ = id => document.getElementById(id);
const embedded = new URLSearchParams(location.search).get("embed") === "1";
document.documentElement.classList.toggle("is-embedded", embedded);
const scenarioById = Object.fromEntries(fixture.scenarios.map(s => [s.id, s]));
const contextById = Object.fromEntries(fixture.context.map(c => [c.id, c]));
const LAYERS = {zoning: false, roads: false, walk: false, disaster: false, age: false, labels: true};
let state = {scenario: "urban", compare: false, left: "now", right: "urban", split: .5};
let cleanup = () => {}, resume = () => {}, schedule = () => {};

function fallback(message) {
  $("fallback").hidden = false;
  $("fallback").textContent = message;
  $("viewer-status").textContent = "3D 不可用 · 原始資料可讀";
  document.querySelectorAll(".toolbar button, .toolbar input, #layers input, #divider").forEach(b => {b.disabled = true;});
  $("scene").hidden = true;
  $("divider").hidden = true;
}
function showSourceData() {
  $("source-version").textContent = fixture.geometry_source_version;
  $("generated-at").textContent = fixture.generated_at;
  $("coordinate-system").textContent = fixture.coordinate_system;
  $("context-count").textContent = fixture.context.length + " 棟";
  const body = $("scenario-rows");
  for (const s of fixture.scenarios) for (const b of s.buildings) {
    const row = document.createElement("tr");
    for (const value of [s.label, b.label, b.rect.join(", "), (b.y0 ? b.y0 + "–" : "") + String(b.y0 ? Math.round((b.y0 + b.height) * 10) / 10 : b.height)]) {
      const cell = document.createElement("td"); cell.textContent = value; row.append(cell);
    }
    body.append(row);
  }
}
function describeScenario(id) {
  const s = scenarioById[id];
  $("scenario-title").textContent = s.label;
  const list = $("scenario-notes");
  list.replaceChildren(...s.notes.map(n => {const li = document.createElement("li"); li.textContent = n; return li;}));
  const tallest = s.buildings.reduce((m, b) => Math.max(m, (b.y0 || 0) + b.height), 0);
  $("scenario-height").textContent = Math.round(tallest * 10) / 10 + " m";
  $("scenario-count").textContent = s.buildings.filter(b => b.kind !== "roof" && b.kind !== "elevator").length + " 棟";
}
function showObject(item, scenario) {
  $("selection").textContent = item ? item.label : "尚未選取";
  $("object-id").textContent = item ? item.id : "—";
  $("object-height").textContent = item ? ((item.y0 ? "離地 " + item.y0 + " m，" : "") + "高 " + item.height + " m") : "—";
  $("object-year").textContent = item && item.year ? item.year + "（合成）" : "—";
  $("object-scenario").textContent = scenario ? scenarioById[scenario].label : item ? "周邊脈絡" : "—";
}

try {
  validateDistrict(fixture);
  showSourceData();
  describeScenario(state.scenario);
  $("geometry-hash").textContent = await geometryHash(fixture);
  const THREE = await import("three");
  const {OrbitControls} = await import("./vendor/OrbitControls.js");
  const host = $("scene"), renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setClearColor(0x111b1a);
  host.append(renderer.domElement);
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  const resources = [];
  let observer, mode = "iso", renders = 0, passes = [], disposed = false, queued = false, selected = null;
  cleanup = () => {if (disposed) return; disposed = true; observer?.disconnect(); controls.dispose(); resources.forEach(r => r.dispose()); renderer.dispose();};
  controls.enableDamping = false;
  controls.minZoom = .6; controls.maxZoom = 8;
  controls.maxPolarAngle = Math.PI / 2 - .02;
  controls.listenToKeyEvents(host);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8a84, 2.1));
  const light = new THREE.DirectionalLight(0xffffff, 1.6); light.position.set(-120, 260, 160); scene.add(light);
  const own = r => {resources.push(r); return r;};
  const color = hex => new THREE.Color(hex);

  // Shared unit geometries; every box and plate is an instance of these.
  const box = own(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0));
  const plate = own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), rot = new THREE.Quaternion();
  function placeBox(mesh, i, r, y0, h) {
    pos.set((r[0] + r[2]) / 2, y0, (r[1] + r[3]) / 2); scl.set(r[2] - r[0], h, r[3] - r[1]);
    mesh.setMatrixAt(i, m4.compose(pos, rot, scl));
  }
  function placePlate(mesh, i, r, y) {
    pos.set((r[0] + r[2]) / 2, y, (r[1] + r[3]) / 2); scl.set(r[2] - r[0], 1, r[3] - r[1]);
    mesh.setMatrixAt(i, m4.compose(pos, rot, scl));
  }
  function plates(rects, y, hex, opacity) {
    const material = own(new THREE.MeshBasicMaterial({color: hex, transparent: opacity < 1, opacity, depthWrite: opacity >= 1}));
    const mesh = new THREE.InstancedMesh(plate, material, Math.max(1, rects.length));
    rects.forEach((r, i) => placePlate(mesh, i, r, y));
    mesh.count = rects.length; mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh); return mesh;
  }
  function boxEdges(items, hex, extra) {
    const pts = [], cols = [];
    const tint = color(hex), accent = color(0xff6b7d);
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
    for (const [a, b] of extra || []) { pts.push(...a, ...b); cols.push(accent.r, accent.g, accent.b, accent.r, accent.g, accent.b); }
    const geometry = own(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    const line = new THREE.LineSegments(geometry, own(new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: .7})));
    scene.add(line); return line;
  }

  // Ground, district blocks (zoning), roads.
  const ground = plates([[-420, -320, 430, 320]], -.06, 0x1a2724, 1);
  const zoneHex = {res: 0x8a7a3a, com: 0x8a4c43, park: 0x3f7350, school: 0x3d6683};
  const blocks = plates(fixture.blocks.map(b => b.rect), 0, 0x26332f, 1);
  const tierHex = {emergency: 0xc95a4f, rescue: 0xd08a3e, aux: 0xb6a04a, lane: 0x8f8a6a};
  const roads = plates(fixture.roads.map(r => r.rect), .02, 0x3a4643, 1);
  function paintDistrict() {
    fixture.blocks.forEach((b, i) => blocks.setColorAt(i, color(LAYERS.zoning ? zoneHex[b.zone] : 0x26332f)));
    fixture.roads.forEach((r, i) => roads.setColorAt(i, color(LAYERS.roads ? tierHex[r.tier] : 0x3a4643)));
    blocks.instanceColor.needsUpdate = true; roads.instanceColor.needsUpdate = true;
  }

  // Context buildings: one instanced draw call.
  const contextMat = own(new THREE.MeshLambertMaterial({color: 0xffffff}));
  const context = new THREE.InstancedMesh(box, contextMat, fixture.context.length);
  fixture.context.forEach((c, i) => placeBox(context, i, c.rect, 0, c.height));
  context.instanceMatrix.needsUpdate = true; scene.add(context);
  const ageHex = age => age < 15 ? 0xdfe9e5 : age < 30 ? 0xb9c8c2 : age < 45 ? 0xd9b77d : 0xc9774f;
  function paintContext() {
    fixture.context.forEach((c, i) => context.setColorAt(i, color(selected?.kind === "context" && selected.index === i ? 0xe8823d : LAYERS.age ? ageHex(2026 - c.year) : 0xcfd8d4)));
    context.instanceColor.needsUpdate = true;
  }
  const outline = (() => {
    const [x0, z0, x1, z1] = fixture.site.rect, y = .12, c = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
    return c.map((p, k) => [p, c[(k + 1) % 4]]);
  })();
  const contextEdges = boxEdges(fixture.context, 0x5f6f69, outline);

  // Site scenarios: each has its own instanced boxes, edges and open-space plates; one is visible per render pass.
  const siteHex = {now: 0xc9a26f, renovate: 0x9cc9b8, dangerous: 0xa9a2d6, urban: 0x7cc2c3};
  const kindHex = {roof: 0x5d86ad, elevator: 0x3e6e6c, podium: 0xe9e3d8};
  const sites = {};
  for (const s of fixture.scenarios) {
    const mesh = new THREE.InstancedMesh(box, own(new THREE.MeshLambertMaterial({color: 0xffffff})), s.buildings.length);
    s.buildings.forEach((b, i) => {placeBox(mesh, i, b.rect, b.y0 || 0, b.height); mesh.setColorAt(i, color(kindHex[b.kind] || siteHex[s.id]));});
    mesh.instanceMatrix.needsUpdate = true; mesh.userData.scenario = s.id; scene.add(mesh);
    sites[s.id] = {mesh, edges: boxEdges(s.buildings, 0x23453f), open: plates(s.open, .08, 0x2fb3a8, .55)};
  }

  // Routes and refuge areas (one merged ribbon mesh per layer group).
  function ribbons(lines, width, y, hex) {
    const pos3 = [];
    for (const r of lines) for (let k = 0; k < r.points.length - 1; k++) {
      const [ax, az] = r.points[k], [bx, bz] = r.points[k + 1], len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / len * width / 2, nz = (bx - ax) / len * width / 2;
      pos3.push(ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz);
    }
    const geometry = own(new THREE.BufferGeometry()); geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos3, 3));
    const mesh = new THREE.Mesh(geometry, own(new THREE.MeshBasicMaterial({color: hex, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, opacity: .92, depthWrite: false})));
    mesh.renderOrder = 3; scene.add(mesh); return mesh;
  }
  const walk = ribbons(fixture.routes.walk, 1.4, .3, 0x6ea2ff);
  const evac = ribbons(fixture.routes.evac, 1.6, .32, 0x3fd082);
  const refuge = plates(fixture.routes.refuge.map(r => r.rect), .1, 0x3fd082, .28);

  // HTML labels (no WebGL draw calls).
  const labelHost = $("labels");
  const labels = [];
  function label(text, p, test) {
    const el = document.createElement("div"); el.className = "tag"; el.textContent = text; labelHost.append(el);
    labels.push({el, p: new THREE.Vector3(p[0], p[1], p[2]), test});
  }
  const centre = r => [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2];
  label(fixture.site.label, [centre(fixture.site.rect)[0], .5, fixture.site.rect[3] + 3], () => true);
  for (const s of fixture.scenarios) {
    const top = s.buildings.reduce((a, b) => ((b.y0 || 0) + b.height > (a.y0 || 0) + a.height ? b : a));
    const [cx, cz] = centre(top.rect);
    label(s.label + " · " + Math.round(((top.y0 || 0) + top.height) * 10) / 10 + " m", [cx, (top.y0 || 0) + top.height + 3, cz], () => !state.compare && state.scenario === s.id);
  }
  for (const r of fixture.roads.filter(r => r.tier !== "lane" || r.id === "road-east")) {
    const [cx, cz] = centre(r.rect);
    label(r.label, [Math.max(-150, Math.min(180, cx)), .5, Math.max(-118, Math.min(105, cz))], () => LAYERS.roads);
  }
  for (const w of fixture.routes.walk) { const p = w.points[w.points.length - 1]; label(w.label, [p[0], 2, p[1]], () => LAYERS.walk); }
  for (const r of fixture.routes.refuge) { const [cx, cz] = centre(r.rect); label(r.label, [cx, 2, cz], () => LAYERS.disaster); }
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
        if (show) { taken.push(rect); L.el.style.transform = `translate(${Math.round(rect.x0)}px, ${Math.round(rect.y0)}px)`; }
      }
      L.el.hidden = !show;
    }
  }

  function applyLayers() {
    walk.visible = LAYERS.walk; evac.visible = LAYERS.disaster; refuge.visible = LAYERS.disaster;
    paintDistrict(); paintContext();
    document.querySelectorAll("[data-layer]").forEach(input => {input.checked = LAYERS[input.dataset.layer];});
    $("zone-legend").hidden = !LAYERS.zoning;
  }
  function showOnly(id) {
    for (const [sid, s] of Object.entries(sites)) { const on = sid === id; s.mesh.visible = on; s.edges.visible = on; s.open.visible = on; }
  }
  function render() {
    if (disposed) return;
    const w = host.clientWidth, h = host.clientHeight;
    passes = [];
    if (state.compare) {
      const sx = Math.round(w * state.split);
      renderer.setScissorTest(true);
      for (const [id, x, width] of [[state.left, 0, sx], [state.right, sx, w - sx]]) {
        showOnly(id); renderer.setScissor(x, 0, width, h); renderer.render(scene, camera);
        passes.push({scenario: id, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles});
      }
      renderer.setScissorTest(false);
    } else {
      showOnly(state.scenario); renderer.render(scene, camera);
      passes.push({scenario: state.scenario, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles});
    }
    renders++;
    placeLabels();
  }
  schedule = () => {if (!queued && !disposed) {queued = true; requestAnimationFrame(() => {queued = false; render();});}};
  const bounds = new THREE.Box3(new THREE.Vector3(-210, 0, -130), new THREE.Vector3(230, 70, 115));
  const district = bounds.getBoundingSphere(new THREE.Sphere());
  const block = new THREE.Box3(new THREE.Vector3(-75, 0, -70), new THREE.Vector3(75, 75, 50)).getBoundingSphere(new THREE.Sphere());
  let viewSphere = block.clone();
  function resize() {
    const width = host.clientWidth, height = host.clientHeight; if (!width || !height) return;
    const aspect = width / height, half = viewSphere.radius * 1.1 / Math.min(aspect, 1);
    camera.left = -half * aspect; camera.right = half * aspect; camera.top = half; camera.bottom = -half;
    camera.updateProjectionMatrix(); renderer.setSize(width, height, false); schedule();
  }
  function frame(sphere, value = mode) {
    viewSphere = sphere.clone(); mode = value; controls.target.copy(viewSphere.center); camera.zoom = 1;
    camera.position.copy(viewSphere.center).add(value === "top" ? new THREE.Vector3(0, 600, .01) : new THREE.Vector3(260, 230, 300));
    camera.up.set(0, 1, 0); camera.lookAt(viewSphere.center); camera.updateProjectionMatrix(); controls.update();
    $("iso").setAttribute("aria-pressed", String(value === "iso")); $("top").setAttribute("aria-pressed", String(value === "top"));
    resize();
  }
  function setScenario(id) {
    if (!SCENARIO_IDS.includes(id)) return;
    state.scenario = id; state.right = id;
    document.querySelectorAll("[data-scenario]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.scenario === id)));
    describeScenario(id); $("compare-right").textContent = scenarioById[id].label;
    if (selected?.kind === "site") select(null);
    schedule();
  }
  function setCompare(on) {
    state.compare = on; state.right = state.scenario;
    $("compare").setAttribute("aria-pressed", String(on));
    $("divider").hidden = !on; $("compare-tags").hidden = !on;
    $("compare-right").textContent = scenarioById[state.scenario].label;
    if (on) setSplit(state.split);
    schedule();
  }
  function setSplit(f) {
    state.split = Math.min(.92, Math.max(.08, f));
    host.style.setProperty("--split", (state.split * 100).toFixed(2) + "%");
    $("divider").setAttribute("aria-valuenow", String(Math.round(state.split * 100)));
    schedule();
  }
  function select(sel) {
    selected = sel;
    if (!sel) showObject(null);
    else if (sel.kind === "context") showObject(fixture.context[sel.index]);
    else showObject(scenarioById[sel.scenario].buildings[sel.index], sel.scenario);
    paintContext();
    for (const s of fixture.scenarios) {
      const mesh = sites[s.id].mesh;
      s.buildings.forEach((b, i) => mesh.setColorAt(i, color(sel?.kind === "site" && sel.scenario === s.id && sel.index === i ? 0xe8823d : kindHex[b.kind] || siteHex[s.id])));
      mesh.instanceColor.needsUpdate = true;
    }
    schedule();
  }

  $("iso").onclick = () => frame(viewSphere, "iso"); $("top").onclick = () => frame(viewSphere, "top");
  $("frame-block").onclick = () => frame(block); $("frame-district").onclick = () => frame(district);
  $("reset").onclick = () => {Object.assign(LAYERS, {zoning: false, roads: false, walk: false, disaster: false, age: false, labels: true}); applyLayers(); setCompare(false); setScenario("urban"); select(null); frame(block, "iso");};
  for (const [id, factor] of [["zoom-in", 1.25], ["zoom-out", 1 / 1.25]]) $(id).onclick = () => {camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, .6, 8); camera.updateProjectionMatrix(); schedule();};
  document.querySelectorAll("[data-scenario]").forEach(b => {b.onclick = () => setScenario(b.dataset.scenario);});
  $("compare").onclick = () => setCompare($("compare").getAttribute("aria-pressed") !== "true");
  document.querySelectorAll("[data-layer]").forEach(input => {input.onchange = () => {LAYERS[input.dataset.layer] = input.checked; applyLayers(); schedule();};});
  const divider = $("divider");
  divider.addEventListener("pointerdown", e => {
    divider.setPointerCapture(e.pointerId);
    const move = ev => {const r = host.getBoundingClientRect(); setSplit((ev.clientX - r.left) / r.width);};
    const up = () => {divider.removeEventListener("pointermove", move); divider.removeEventListener("pointerup", up); divider.removeEventListener("pointercancel", up);};
    divider.addEventListener("pointermove", move); divider.addEventListener("pointerup", up); divider.addEventListener("pointercancel", up);
  });
  divider.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft") {setSplit(state.split - .05); e.preventDefault();}
    if (e.key === "ArrowRight") {setSplit(state.split + .05); e.preventDefault();}
  });

  const raycaster = new THREE.Raycaster();
  function hit(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    raycaster.setFromCamera(new THREE.Vector2(x / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
    const scenario = state.compare ? (x < rect.width * state.split ? state.left : state.right) : state.scenario;
    showOnly(scenario);
    const found = raycaster.intersectObjects([sites[scenario].mesh, context], false)[0];
    if (!found) return null;
    return found.object === context ? {kind: "context", index: found.instanceId} : {kind: "site", scenario, index: found.instanceId};
  }
  let start, multi = false;
  const pointers = new Set();
  renderer.domElement.addEventListener("pointerdown", e => {pointers.add(e.pointerId); if (pointers.size === 1) {start = {x: e.clientX, y: e.clientY, id: e.pointerId}; multi = false;} else multi = true;});
  renderer.domElement.addEventListener("pointerup", e => {if (!multi && start?.id === e.pointerId && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) select(hit(e)); pointers.delete(e.pointerId); if (!pointers.size) start = null;});
  renderer.domElement.addEventListener("pointercancel", e => {pointers.delete(e.pointerId); start = null;});
  resume = () => {if (!disposed) {pointers.clear(); start = null; multi = false; resize();}};
  controls.addEventListener("change", schedule);
  observer = new ResizeObserver(resize); observer.observe(host);
  applyLayers(); setScenario(state.scenario); setSplit(.5); frame(block, "iso");
  renderer.domElement.addEventListener("webglcontextlost", e => {e.preventDefault(); cleanup(); fallback("3D 顯示已中斷；合成資料表保留，重新載入後可重試。");});
  $("viewer-status").textContent = "合成街廓 · 同源載入";

  // Read-only diagnostics for browser verification.
  window.cityDiagnostics = () => ({
    scenario: state.scenario, compare: state.compare, split: state.split, mode, renders, passes,
    maxCalls: Math.max(...passes.map(p => p.calls)), maxTriangles: Math.max(...passes.map(p => p.triangles)),
    pixelRatio: renderer.getPixelRatio(), zoom: camera.zoom, layers: {...LAYERS},
    visibleLabels: labels.filter(L => !L.el.hidden).map(L => L.el.textContent), selected: selected ? {...selected} : null,
  });
  window.cityScreenPoint = (x, y, z) => {
    const v = new THREE.Vector3(x, y, z).project(camera), r = renderer.domElement.getBoundingClientRect();
    return {x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height};
  };
  window.cityPixelCheck = () => {
    render(); const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let different = 0; for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) + Math.abs(pixels[i + 2] - pixels[2]) > 30) different++;
    return {different, total: w * h};
  };
} catch (e) {
  cleanup(); fallback("3D 尚不可用；請確認本機資源與 WebGL 支援。合成街廓資料表仍可檢視。");
}

window.addEventListener("pagehide", event => {if (!event.persisted) cleanup();});
window.addEventListener("pageshow", event => {if (event.persisted) resume();});
