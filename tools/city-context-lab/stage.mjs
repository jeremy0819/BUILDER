import {fixture, validateDistrict, SCENARIO_IDS} from "./fixture.mjs";

// 模型桌：BUILDER 首頁的 3D 舞台。只畫合成街廓；所有文字與數值都由首頁（同源父框架）送來，
// 這裡不計算、不判斷資格、不保存資料。每則訊息都是完整狀態，所以重送或漏送都不會留下殘影。
const $ = id => document.getElementById(id);
const scenarioById = Object.fromEntries(fixture.scenarios.map(s => [s.id, s]));
const urban = scenarioById.urban.buildings;
const TOWER = urban.findIndex(b => b.id === "urban-tower"), ROOF = urban.findIndex(b => b.id === "urban-roof");
const STOREY = 3.2, OLD_STOREY = 3;
// 標籤錨點（合成街廓座標）；focus 是鏡頭要看的範圍。
const ANCHORS = {
  supply: {at: [-54, 57.6, 38], focus: [-40, 26, 20, 100]},
  credit: {at: [60, 21, -49], focus: [58, 14, -52, 74]},
  renew: {at: [-60, 12, 94], focus: [-74, 4, 62, 78]},
  household: {at: [153, 21.7, 93.4], focus: [128, 10, 66, 84]},
  trend: {at: [-18, 45, -55], focus: [44, 16, -34, 108]},
};
const HOME_VIEW = [-4, 22, -10, 134], SITE_VIEW = [0, 34, 0, 78];
const text = (v, n) => typeof v === "string" ? v.slice(0, n) : "";
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const px = v => int(v, 0, 2400) ? v : 0;
function readMessage(d) {
  const t = d.tower, o = d.owner, f = d.flag, i = d.inset || {};
  return {
    theme: d.theme === "light" ? "light" : "dark",
    scenario: SCENARIO_IDS.includes(d.scenario) ? d.scenario : "now",
    tower: t && int(t.floors, 1, 40) && int(t.fit, 0, 40) && typeof t.typH === "number" && t.typH >= 2.5 && t.typH <= 5 ? {floors: t.floors, fit: t.fit, typH: t.typH} : null,
    split: typeof d.split === "number" && d.split > 0 && d.split < 1 ? d.split : null,
    owner: o && int(o.floor, 1, 12) && scenarioById.now.buildings.some(b => b.id === o.building) ? {building: o.building, floor: o.floor} : null,
    flag: f && text(f.value, 24) ? {label: text(f.label, 24), value: text(f.value, 24)} : null,
    pins: Array.isArray(d.pins) ? d.pins.filter(p => p && Object.hasOwn(ANCHORS, p.id)).slice(0, 8).map(p => ({id: p.id, label: text(p.label, 24), value: text(p.value, 24)})) : [],
    focus: typeof d.focus === "string" && Object.hasOwn(ANCHORS, d.focus) ? d.focus : d.focus === "site" ? "site" : null,
    inset: {left: px(i.left), right: px(i.right), top: px(i.top), bottom: px(i.bottom)},
  };
}
let state = readMessage({scenario: "now"}), apply = () => {}, cleanup = () => {}, resume = () => {};
try {state.theme = localStorage.getItem("uros.theme") === "light" ? "light" : "dark";} catch {/* 無法讀取偏好時用深色 */}
document.documentElement.dataset.theme = state.theme;
const toParent = msg => {if (parent !== window) parent.postMessage(msg, location.origin);};
addEventListener("message", e => {
  if (e.source !== parent || e.origin !== location.origin || e.data?.type !== "builder-stage") return;
  const before = state; state = readMessage(e.data);
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.style.setProperty("--inset-r", state.inset.right + "px");
  $("legend").hidden = state.focus !== "renew";
  apply(before);
});

// 舞台要畫的方塊：fixture 原樣；都更塔樓可由首頁給樓層數，超過 fit 的樓層另成一塊，split 只是把塔樓分兩色。
function boxes() {
  const list = scenarioById[state.scenario].buildings, t = state.scenario === "urban" ? state.tower : null;
  if (state.scenario !== "urban") {
    const home = state.owner && list.find(b => b.id === state.owner.building);
    if (!home) return list;
    const y0 = Math.min((state.owner.floor - 1) * OLD_STOREY, home.height - OLD_STOREY), r = home.rect;
    return [...list.map(b => (b === home ? {...b, kind: "home"} : b)), {id: "owner-floor", rect: [r[0] - .5, r[1] - .5, r[2] + .5, r[3] + .5], y0, height: OLD_STOREY, kind: "mine"}];
  }
  const tower = urban[TOWER], base = tower.y0, h = t ? Math.min(t.floors, t.fit) * t.typH : tower.height;
  const top = base + (t ? t.floors * t.typH : tower.height);
  const out = urban.filter((_, i) => i !== TOWER && i !== ROOF);
  if (state.split === null) out.push({...tower, height: h});
  else out.push({...tower, id: "urban-tower-shared", height: h * state.split, kind: "shared"}, {...tower, id: "urban-tower-return", y0: base + h * state.split, height: h * (1 - state.split)});
  if (t && t.floors > t.fit) out.push({id: "urban-over", rect: tower.rect, y0: base + t.fit * t.typH, height: (t.floors - t.fit) * t.typH, kind: "over"});
  out.push({...urban[ROOF], y0: top});
  return out;
}

try {
  validateDistrict(fixture);
  const THREE = await import("three");
  const {OrbitControls} = await import("./vendor/OrbitControls.js");
  const host = $("scene"), renderer = new THREE.WebGLRenderer({antialias: true});
  const canvas = renderer.domElement, still = matchMedia("(prefers-reduced-motion: reduce)");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // 陰影只在幾何改變時重算，旋轉與縮放不重算
  host.append(canvas);
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2400), controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false; controls.minZoom = .55; controls.maxZoom = 6; controls.maxPolarAngle = Math.PI / 2 - .06;
  controls.listenToKeyEvents(host);
  const resources = [], own = r => {resources.push(r); return r;};
  let disposed = false, queued = false, renders = 0, frameInfo = {calls: 0, triangles: 0}, observer, tween = null, grow = null, topView = false;
  cleanup = () => {if (disposed) return; disposed = true; observer?.disconnect(); controls.dispose(); resources.forEach(r => r.dispose()); sun.shadow.map?.dispose(); renderer.dispose();};

  const LOOK = {
    light: {mat: 0x1c7560, line: 0x7fc4ad, card: 0xffffff, plate: 0xdcebe2, site: 0xf3f8f3, kraft: 0xd9ae78, park: 0x8cc79a, tree: 0x4f9e74, sky: 2.05, sun: 1.75, shade: .3},
    dark: {mat: 0x0d3b31, line: 0x3f8f79, card: 0xc6d6cd, plate: 0x2f6152, site: 0x3f7565, kraft: 0xb98d5a, park: 0x2f7a57, tree: 0x3f8f68, sky: 1.35, sun: 1.7, shade: .42},
  };
  const PAINT = {change: 0xf0701a, over: 0xc4163a, shared: 0x24473d, sharedDark: 0x2b5c4d, roof: 0x8fa79c, age: {lt15: 0xffffff, "15-30": 0xcfe0d6, "30-45": 0xf6b46f, "45plus": 0xf0701a}};
  const look = () => LOOK[state.theme], color = hex => new THREE.Color(hex);

  const sky = new THREE.HemisphereLight(0xffffff, 0x8fb5a6, 2), sun = new THREE.DirectionalLight(0xfff3e0, 1.7);
  sun.position.set(-170, 230, 150); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .6;
  Object.assign(sun.shadow.camera, {left: -300, right: 300, top: 220, bottom: -220, near: 10, far: 700});
  scene.add(sky, sun);

  // 卡紙模型的樓層線與開窗：只在著色器裡畫，不增加三角形，也不用貼圖。
  function cardMaterial() {
    const uniforms = {uBase: {value: 0}, uStorey: {value: STOREY}};
    const material = own(new THREE.MeshLambertMaterial({color: 0xffffff}));
    material.onBeforeCompile = s => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCard; varying vec3 vFace;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvec4 cardP = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\ncardP = instanceMatrix * cardP;\n#endif\nvCard = (modelMatrix * cardP).xyz; vFace = normal;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCard; varying vec3 vFace; uniform float uBase; uniform float uStorey;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          float side = step(abs(vFace.y), .5), f = (vCard.y - uBase) / uStorey, u = (abs(vFace.x) > .5 ? vCard.z : vCard.x) / 3.4;
          float wf = fwidth(f), wu = fwidth(u), near = 1. - smoothstep(.12, .45, max(wf, wu));
          float cut = 1. - clamp(abs(fract(f + .5) - .5) / max(wf, .0001), 0., 1.);
          vec2 c = vec2(fract(u), fract(f));
          float pane = smoothstep(.24 - wu, .24 + wu, c.x) * (1. - smoothstep(.76 - wu, .76 + wu, c.x)) * smoothstep(.3 - wf, .3 + wf, c.y) * (1. - smoothstep(.74 - wf, .74 + wf, c.y));
          diffuseColor.rgb *= 1. - side * (.16 * cut * near + .13 * pane * near);`);
    };
    return {material, uniforms};
  }
  const box = own(new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0));
  const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), rot = new THREE.Quaternion();
  const place = (mesh, i, r, y0, h) => {pos.set((r[0] + r[2]) / 2, y0, (r[1] + r[3]) / 2); scl.set(r[2] - r[0], Math.max(h, .01), r[3] - r[1]); mesh.setMatrixAt(i, m4.compose(pos, rot, scl));};
  const instanced = (geometry, material, n) => {const m = new THREE.InstancedMesh(geometry, material, n); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m;};

  // 切割墊：底色＋10 m／50 m 格線；陰影另用一層，背景色才能和墊子完全一致。
  const plane = own(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2));
  const matUniforms = {uMat: {value: color(0)}, uLine: {value: color(0)}};
  const mat = new THREE.Mesh(plane, own(new THREE.ShaderMaterial({uniforms: matUniforms,
    vertexShader: "varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec2 p; uniform vec3 uMat; uniform vec3 uLine;
      float grid(float s, float w){ vec2 g = p / s, d = abs(fract(g + .5) - .5) / fwidth(g) / w; return 1. - min(min(d.x, d.y), 1.); }
      void main(){ float fade = 1. - smoothstep(260., 620., length(p)); float g = max(grid(10., 1.) * .16, grid(50., 1.3) * .42) * fade;
        gl_FragColor = vec4(mix(uMat, uLine, g), 1.);
        #include <colorspace_fragment>
      }`})));
  mat.position.y = -.4; scene.add(mat);
  const shade = new THREE.Mesh(plane, own(new THREE.ShadowMaterial({color: 0x03140f})));
  shade.position.y = -.38; shade.receiveShadow = true; scene.add(shade);

  // 街廓底板（含示範街廓與開放空間）、周邊建物、樹、示範街廓建物：各一個繪製呼叫。
  const maxOpen = Math.max(...fixture.scenarios.map(s => s.open.length));
  const plates = instanced(box, own(new THREE.MeshLambertMaterial({color: 0xffffff})), fixture.blocks.length + 1 + maxOpen); plates.castShadow = false;
  fixture.blocks.forEach((b, i) => place(plates, i, b.rect, -.4, .7));
  place(plates, fixture.blocks.length, fixture.site.rect, -.4, 1);
  const context = instanced(box, cardMaterial().material, fixture.context.length);
  fixture.context.forEach((c, i) => place(context, i, c.rect, .3, c.height));
  const siteCard = cardMaterial(), siteMax = Math.max(...fixture.scenarios.map(s => s.buildings.length)) + 3, site = instanced(box, siteCard.material, siteMax);
  const trees = (() => {
    const at = [], push = (x, z, s) => at.push([x, z, s]);
    for (let k = 0; k < 22; k++) push(-119 + (k * 37 % 71), -15 + (k * 23 % 31), 2.2 + k % 4 * .5); // 鄰里公園
    for (let x = -36; x <= 116; x += 9) push(x, -42.3, 1.7); // 主要道路行道樹
    for (let k = 0; k < 12; k++) push(-20 + k * 10.5, 96, 1.9); // 校園南側
    const ball = own(new THREE.IcosahedronGeometry(1, 0)), m = instanced(ball, own(new THREE.MeshLambertMaterial({color: 0xffffff, flatShading: true})), at.length);
    at.forEach(([x, z, s], i) => {pos.set(x, s * 1.05 + .3, z); scl.set(s, s * 1.15, s); m.setMatrixAt(i, m4.compose(pos, rot, scl));});
    return m;
  })();
  // 步行到捷運的路線：只在看「區域」時出現，像一條拉在模型上的線。
  const route = (() => {
    const pts = fixture.routes.walk.find(r => r.id === "walk-mrt").points, p = [], w = .9;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], n = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / n * w, nz = (bx - ax) / n * w;
      const q = [[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]];
      for (const v of [0, 1, 2, 0, 2, 3]) p.push(q[v][0], .9, q[v][1]);
    }
    const g = own(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    const m = new THREE.Mesh(g, own(new THREE.MeshBasicMaterial({color: PAINT.change, side: THREE.DoubleSide}))); m.visible = false; scene.add(m); return m;
  })();

  function paint() {
    const L = look(), tint = (mesh, i, hex) => mesh.setColorAt(i, color(hex));
    renderer.setClearColor(L.mat); matUniforms.uMat.value.set(L.mat); matUniforms.uLine.value.set(L.line);
    sky.intensity = L.sky; sun.intensity = L.sun; shade.material.opacity = L.shade;
    fixture.blocks.forEach((b, i) => tint(plates, i, b.zone === "park" ? L.park : L.plate));
    tint(plates, fixture.blocks.length, L.site);
    const open = scenarioById[state.scenario].open;
    open.forEach((_, i) => tint(plates, fixture.blocks.length + 1 + i, L.park));
    fixture.context.forEach((c, i) => tint(context, i, state.focus === "renew" ? PAINT.age[c.age_band] : state.focus === "supply" && c.age_band === "lt15" ? PAINT.change : L.card));
    trees.count && Array.from({length: trees.count}, (_, i) => tint(trees, i, L.tree));
    boxes().forEach((b, i) => tint(site, i, ({roof: PAINT.roof, elevator: PAINT.change, podium: L.card, over: PAINT.over, shared: state.theme === "light" ? PAINT.shared : PAINT.sharedDark, new: PAINT.change, home: PAINT.age["30-45"], mine: PAINT.change})[b.kind] || L.kraft));
    for (const m of [plates, context, trees, site]) m.instanceColor.needsUpdate = true;
    route.visible = state.focus === "trend";
  }
  function layout(g = 1) {
    const list = boxes(), open = scenarioById[state.scenario].open;
    list.forEach((b, i) => place(site, i, b.rect, .6 + (b.y0 || 0) * g, b.height * g));
    site.count = list.length; site.instanceMatrix.needsUpdate = true;
    open.forEach((r, i) => place(plates, fixture.blocks.length + 1 + i, r, .5, .25));
    plates.count = fixture.blocks.length + 1 + open.length; plates.instanceMatrix.needsUpdate = true;
    siteCard.uniforms.uBase.value = state.scenario === "urban" ? .6 + urban[TOWER].y0 : .6;
    siteCard.uniforms.uStorey.value = state.scenario === "urban" ? state.tower?.typH || STOREY : state.scenario === "dangerous" ? STOREY : OLD_STOREY;
    renderer.shadowMap.needsUpdate = true;
  }

  // 標籤：大頭針＋紙標籤。放不下時先加長針腳往上讓，仍放不下就隱藏（右側面板有同一份清單）。
  const labelHost = $("labels"), pins = new Map(), flag = document.createElement("div");
  flag.className = "pin flag"; flag.append(document.createElement("small"), document.createElement("b")); labelHost.append(flag);
  const fill = (el, d) => {el.firstChild.textContent = d.label; el.firstChild.hidden = !d.label; el.lastChild.textContent = d.value;};
  function syncLabels() {
    const keep = new Set(state.pins.map(p => p.id));
    for (const [id, el] of pins) if (!keep.has(id)) {el.remove(); pins.delete(id);}
    for (const p of state.pins) {
      let el = pins.get(p.id);
      if (!el) {
        el = document.createElement("button"); el.type = "button"; el.className = "pin"; el.dataset.pin = p.id;
        el.append(document.createElement("small"), document.createElement("b"));
        el.onclick = () => toParent({type: "builder-stage-pick", pin: p.id});
        labelHost.append(el); pins.set(p.id, el);
      }
      fill(el, p); el.setAttribute("aria-pressed", String(state.focus === p.id));
    }
    if (state.flag) fill(flag, state.flag);
  }
  const proj = new THREE.Vector3();
  function placeLabels() {
    const w = host.clientWidth, h = host.clientHeight, I = state.inset, bar = $("view").getBoundingClientRect(), taken = [[bar.left, bar.top, bar.right, bar.bottom]];
    const small = w < 640, base = small ? 14 : 26;
    const drawn = boxes(), siteTop = drawn.find(b => b.kind === "home") || drawn.reduce((a, b) => (b.y0 || 0) + b.height > (a.y0 || 0) + a.height ? b : a), r = siteTop.rect;
    const items = [];
    if (state.flag) items.push([flag, [(r[0] + r[2]) / 2, (siteTop.y0 || 0) + siteTop.height + .6, (r[1] + r[3]) / 2]]);
    const order = [...pins].sort(([a], [b]) => (b === state.focus) - (a === state.focus));
    for (const [id, el] of order) items.push([el, ANCHORS[id].at]);
    flag.hidden = !state.flag;
    for (const [el, at] of items) {
      proj.set(...at).project(camera);
      const x = (proj.x + 1) / 2 * w, y = (1 - proj.y) / 2 * h, bw = el.offsetWidth || 110, bh = el.offsetHeight || 44;
      const x0 = x - bw / 2; let stem = base, ok = false;
      for (let k = 0; k < 6 && !ok; k++, stem += bh * .6) {
        const y0 = y - stem - bh, y1 = y - stem + 4;
        const clear = (a0, b0, a1, b1) => !taken.some(t => !(a1 + 6 < t[0] || a0 - 6 > t[2] || b1 + 4 < t[1] || b0 - 4 > t[3]));
        ok = x0 > I.left + 6 && x0 + bw < w - I.right - 6 && y0 > I.top + 4 && y1 < h - I.bottom - 4 && clear(x0, y0, x0 + bw, y1) && clear(x - 2, y1, x + 2, y);
        if (ok) {taken.push([x0, y0, x0 + bw, y1], [x - 2, y1, x + 2, y]); el.style.setProperty("--stem", Math.round(stem) + "px"); el.style.transform = `translate(${Math.round(x0)}px,${Math.round(y0)}px)`; break;}
      }
      el.classList.toggle("is-off", !ok); if (el !== flag) el.tabIndex = ok ? 0 : -1;
    }
  }

  function render() {
    if (disposed) return;
    renderer.render(scene, camera); frameInfo = {calls: renderer.info.render.calls, triangles: renderer.info.render.triangles}; renders++;
    placeLabels();
  }
  const schedule = () => {if (!queued && !disposed) {queued = true; requestAnimationFrame(now => {queued = false; step(now); render();});}};
  const ease = t => 1 - (1 - t) ** 3;
  function step(now) {
    if (tween) {
      tween.t0 ??= now; const t = Math.min(1, (now - tween.t0) / 700), k = ease(t);
      controls.target.lerpVectors(tween.from.target, tween.to.target, k); camera.position.lerpVectors(tween.from.position, tween.to.position, k);
      radius = tween.from.radius + (tween.to.radius - tween.from.radius) * k; camera.zoom = tween.from.zoom + (1 - tween.from.zoom) * k;
      camera.lookAt(controls.target); project(); if (t >= 1) {tween = null; controls.update();} schedule();
    }
    if (grow) {grow.t0 ??= now; const t = Math.min(1, (now - grow.t0) / 520); layout(ease(t)); if (t >= 1) grow = null; schedule();}
  }
  let radius = HOME_VIEW[3];
  // 面板蓋住的部分不算可視範圍：用 view offset 把畫面中心移到剩下的區域。
  function project() {
    const w = host.clientWidth, h = host.clientHeight, I = state.inset; if (!w || !h) return;
    const vw = Math.max(160, w - I.left - I.right), vh = Math.max(160, h - I.top - I.bottom), unit = Math.max(2 * radius / vw, 1.7 * radius / vh);
    camera.left = -w / 2 * unit; camera.right = w / 2 * unit; camera.top = h / 2 * unit; camera.bottom = -h / 2 * unit;
    camera.setViewOffset(w, h, (I.right - I.left) / 2, (I.bottom - I.top) / 2, w, h);
  }
  function resize() {const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); project(); schedule();}
  function look2(v, now) {
    const target = new THREE.Vector3(v[0], v[1], v[2]), position = target.clone().add(topView ? new THREE.Vector3(0, 620, .01) : new THREE.Vector3(250, 250, 330));
    const to = {target, position, radius: v[3]};
    if (now || still.matches) {tween = null; controls.target.copy(target); camera.position.copy(position); radius = v[3]; camera.zoom = 1; camera.lookAt(target); project(); controls.update(); schedule(); return;}
    tween = {from: {target: controls.target.clone(), position: camera.position.clone(), radius, zoom: camera.zoom}, to}; schedule();
  }
  const viewFor = () => state.focus === "site" ? SITE_VIEW : state.focus ? ANCHORS[state.focus].focus : HOME_VIEW;

  apply = before => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    syncLabels();
    if (before.scenario !== state.scenario && !still.matches) grow = {}; else if (!grow) layout();
    paint();
    if (!same(before.inset, state.inset)) project();
    if (before.focus !== state.focus) look2(viewFor());
    schedule();
  };
  for (const [id, k] of [["zoom-in", 1.3], ["zoom-out", 1 / 1.3]]) $(id).onclick = () => {tween = null; camera.zoom = THREE.MathUtils.clamp(camera.zoom * k, controls.minZoom, controls.maxZoom); camera.updateProjectionMatrix(); schedule();};
  $("top").onclick = () => {topView = !topView; $("top").setAttribute("aria-pressed", String(topView)); look2(viewFor());};
  $("reset").onclick = () => {topView = false; $("top").setAttribute("aria-pressed", "false"); look2(viewFor());};
  controls.addEventListener("start", () => {tween = null;}); controls.addEventListener("change", schedule);
  observer = new ResizeObserver(resize); observer.observe(host);
  resume = () => {if (!disposed) resize();};
  layout(); paint(); syncLabels(); look2(viewFor(), true); resize();
  canvas.addEventListener("webglcontextlost", e => {e.preventDefault(); cleanup(); fallback();});

  // 唯讀診斷，供瀏覽器驗證使用。
  window.stageDiagnostics = () => ({...structuredClone(state), renders, ...frameInfo, moving: !!(tween || grow), pixelRatio: renderer.getPixelRatio(),
    boxes: boxes().map(b => b.id), siteCount: site.count, target: controls.target.toArray(), zoom: camera.zoom,
    visiblePins: [...pins].filter(([, el]) => !el.classList.contains("is-off")).map(([id]) => id), flagText: state.flag && !flag.classList.contains("is-off") ? flag.textContent : null});
  window.stagePixelCheck = () => {
    render(); const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
    let different = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - p[0]) + Math.abs(p[i + 1] - p[1]) + Math.abs(p[i + 2] - p[2]) > 30) different++;
    return {different, total: w * h};
  };
} catch {cleanup(); fallback();}
function fallback() {apply = () => {}; for (const id of ["scene", "labels", "view", "corner"]) $(id).hidden = true; $("fallback").hidden = false; toParent({type: "builder-stage-failed"});}
toParent({type: "builder-stage-ready"});
addEventListener("pagehide", e => {if (!e.persisted) cleanup();});
addEventListener("pageshow", e => {if (e.persisted) resume();});
