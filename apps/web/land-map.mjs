// 全台土地地圖（首頁的同源子頁）。職責只有三件：畫圖層、回報點到哪裡、替首頁向公開服務查位置。
// 開發數字一律由 Core 算；這裡收到的是樓板面積與「有沒有超出容積」，只負責畫。
// 送出去的只有圖磚座標、使用者點的座標、使用者按下查詢的地名；案件名稱、清冊、財務數字從不進到這一頁以外。
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const TAIWAN = [
    [119.95, 21.85],
    [122.1, 25.35],
  ],
  RELIEF = 1.4,
  FLOOR_GAP = 0.35;
const NLSC = "https://wmts.nlsc.gov.tw/wmts/";
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const OFM = "https://tiles.openfreemap.org/planet";
const POINT_API = "https://api.nlsc.gov.tw/other/TownVillagePointQuery/",
  USE_API = "https://api.nlsc.gov.tw/other/LandUsePointQuery/";
const QUAKES =
  "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=4&minlatitude=21&maxlatitude=26.5&minlongitude=118&maxlongitude=123.5&orderby=time&limit=200&starttime=";
const SEARCH =
  "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=tw&accept-language=zh-TW&limit=5&q=";
const EMPTY = { type: "FeatureCollection", features: [] };

const finite = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;
const lngLat = (v) => (Array.isArray(v) && finite(v[0], 114, 128) && finite(v[1], 18, 30) ? [v[0], v[1]] : null);
const ringOf = (v) => {
  const r = Array.isArray(v) ? v.slice(0, 60).map(lngLat) : [];
  return r.length >= 3 && r.every(Boolean) ? r : null;
};
const px = (v) => (Number.isInteger(v) && v >= 0 && v <= 2400 ? v : 0);
function readState(d) {
  const i = d.inset || {},
    p = d.plan;
  return {
    theme: d.theme === "light" ? "light" : "dark",
    inset: { left: px(i.left), right: px(i.right), top: px(i.top), bottom: px(i.bottom) },
    cases: Array.isArray(d.cases)
      ? d.cases
          .filter((c) => c && lngLat(c.point))
          .slice(0, 40)
          .map((c) => ({
            id: String(c.id).slice(0, 80),
            name: String(c.name || "案件").slice(0, 24),
            point: lngLat(c.point),
          }))
      : [],
    layers: Array.isArray(d.layers)
      ? d.layers
          .filter((l) => l && /^[A-Za-z0-9_]{2,40}$/.test(l.id) && ["wmts", "quake", "price"].includes(l.kind))
          .slice(0, 8)
          .map((l) => ({
            id: l.id,
            kind: l.kind,
            base: l.base === true,
            solid: l.solid === true,
            minzoom: finite(l.minzoom, 0, 18) ? l.minzoom : 0,
            source: String(l.source || "").slice(0, 40),
          }))
      : [],
    point: lngLat(d.point),
    town: /^\d{8}$/.test(d.town) ? d.town : null,
    outline: ringOf(d.outline),
    drawing: d.drawing === true,
    plan:
      p && finite(p.site, 1, 1e6) && Array.isArray(p.floors)
        ? { site: p.site, over: p.over === true, floors: p.floors.filter((f) => finite(f, 1, 1e6)).slice(0, 80) }
        : null,
  };
}
let state = readState({}),
  map = null,
  ready = false,
  boundaries = null,
  marker = null,
  vertices = [],
  status = {};
try {
  state.theme = localStorage.getItem("uros.theme") === "light" ? "light" : "dark";
} catch {
  /* 讀不到偏好時用深色 */
}
root.dataset.theme = state.theme;
const toParent = (msg) => {
  if (parent !== window) parent.postMessage(msg, location.origin);
};

const PALETTE = {
  light: {
    sea: "#1c7560",
    land: "#eef2ea",
    line: "#7d9a8d",
    county: "#33594c",
    text: "#12332a",
    halo: "#f6faf5",
    road: "#c4d2c8",
    water: "#a9cdbf",
    building: "#ffffff",
    shadow: "#3c6655",
    glow: "#ffffff",
  },
  dark: {
    sea: "#0d3b31",
    land: "#1d4a3e",
    line: "#4d7d6d",
    county: "#9cc4b3",
    text: "#eef6f1",
    halo: "#0c2a22",
    road: "#3a6a5a",
    water: "#11372e",
    building: "#d3e2d9",
    shadow: "#071d17",
    glow: "#5f9a86",
  },
};
const MINE = "#ff8b3d",
  OVER = "#e5304f";

// ── TopoJSON 解碼：只處理本站自帶的 land-boundaries.json ─────────────
function decode(topo) {
  const {
    scale: [sx, sy],
    translate: [tx, ty],
  } = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0,
      y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty];
    });
  });
  const line = (refs) =>
    refs.flatMap((r, i) => {
      const a = r < 0 ? arcs[~r].slice().reverse() : arcs[r];
      return i ? a.slice(1) : a;
    });
  const features = (name) =>
    topo.objects[name].geometries.map((g) => ({
      type: "Feature",
      properties: { code: g.id },
      geometry: { type: g.type, coordinates: g.type === "Polygon" ? g.arcs.map(line) : g.arcs.map((p) => p.map(line)) },
    }));
  return {
    towns: { type: "FeatureCollection", features: features("towns") },
    counties: { type: "FeatureCollection", features: features("counties") },
    // 臺灣以外的地形不畫：海是一整片，中間挖掉國土輪廓。
    sea: {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [100, 10],
            [140, 10],
            [140, 40],
            [100, 40],
            [100, 10],
          ],
          ...features("nation").flatMap((f) => polygons(f.geometry).map((p) => p[0])),
        ],
      },
    },
  };
}
function inRing([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const polygons = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
function townAt(point) {
  const f = boundaries?.towns.features.find((t) =>
    polygons(t.geometry).some((p) => inRing(point, p[0]) && !p.slice(1).some((h) => inRing(point, h))),
  );
  return f ? f.properties.code : null;
}

// ── 平面幾何：以地點為原點的公尺座標，只用來畫圖與量描出的範圍 ─────────
// 一度有幾公尺，用 GRS80 橢球（TWD97 的基準）的展開式；當成正球面在臺灣會差 0.2%。
const metres = ([, lat]) => {
  const f = (lat * Math.PI) / 180;
  return [111412.84 * Math.cos(f) - 93.5 * Math.cos(3 * f), 111132.92 - 559.82 * Math.cos(2 * f) + 1.175 * Math.cos(4 * f)];
};
const toLocal = (o, p) => {
  const [mx, my] = metres(o);
  return [(p[0] - o[0]) * mx, (p[1] - o[1]) * my];
};
const toLngLat = (o, q) => {
  const [mx, my] = metres(o);
  return [o[0] + q[0] / mx, o[1] + q[1] / my];
};
function areaAndCentre(ring) {
  let twice = 0,
    x = 0,
    y = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      c = a[0] * b[1] - b[0] * a[1];
    twice += c;
    x += (a[0] + b[0]) * c;
    y += (a[1] + b[1]) * c;
  });
  return { area: Math.abs(twice) / 2, centre: twice ? [x / (3 * twice), y / (3 * twice)] : ring[0] };
}
function crosses(ring) {
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return ring.some((a, i) =>
    ring.some((c, j) => {
      if (Math.abs(i - j) < 2 || Math.abs(i - j) === ring.length - 1) return false;
      const b = ring[(i + 1) % ring.length],
        d = ring[(j + 1) % ring.length];
      return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
    }),
  );
}
// 有描範圍就照形狀等比縮放；沒有就畫同面積的正方形。形狀只是示意，不是配置建議。
function planShapes() {
  const origin = state.outline ? state.outline[0] : state.point,
    p = state.plan;
  if (!origin || (!p && !state.outline)) return { site: EMPTY, floors: EMPTY }; // 還沒試算也要看得到描好的範圍
  const half = Math.sqrt(p?.site || 0) / 2,
    base = state.outline
      ? state.outline.map((q) => toLocal(origin, q))
      : [
          [-half, -half],
          [half, -half],
          [half, half],
          [-half, half],
        ];
  const { area, centre } = areaAndCentre(base);
  const shape = (size) => {
    const k = Math.sqrt(size / area),
      r = base.map(([x, y]) => toLngLat(origin, [centre[0] + (x - centre[0]) * k, centre[1] + (y - centre[1]) * k]));
    return { type: "Polygon", coordinates: [[...r, r[0]]] };
  };
  const STOREY = 3.3;
  return {
    site: { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: shape(area) }] },
    floors: {
      type: "FeatureCollection",
      features: (p?.floors || []).map((size, i) => ({
        type: "Feature",
        properties: { base: i * STOREY, top: (i + 1) * STOREY - FLOOR_GAP, over: p.over },
        geometry: shape(size),
      })),
    },
  };
}

// ── 地圖樣式 ─────────────────────────────────────────────────
const MAJOR = ["台北市", "新北市", "桃園市", "台中市", "台南市", "高雄市"];
const labels = () => ({
  county: {
    type: "FeatureCollection",
    features: Object.values(Object.groupBy(window.LAND_GAZETTEER, (t) => t[1])).map((list) => {
      const box = list.reduce(
        (b, t) => [Math.min(b[0], t[5][0]), Math.min(b[1], t[5][1]), Math.max(b[2], t[5][2]), Math.max(b[3], t[5][3])],
        [180, 90, -180, -90],
      );
      const near = list.reduce(
        (a, t) => {
          const d = Math.hypot(t[3] - (box[0] + box[2]) / 2, t[4] - (box[1] + box[3]) / 2);
          return d < a.d ? { d, t } : a;
        },
        { d: 1e9 },
      ).t;
      return {
        type: "Feature",
        properties: { name: list[0][1], rank: MAJOR.indexOf(list[0][1]) >= 0 ? MAJOR.indexOf(list[0][1]) : 9 },
        geometry: { type: "Point", coordinates: [near[3], near[4]] },
      };
    }),
  },
  town: {
    type: "FeatureCollection",
    features: window.LAND_GAZETTEER.map((t) => ({
      type: "Feature",
      properties: { name: t[2] },
      geometry: { type: "Point", coordinates: [t[3], t[4]] },
    })),
  },
});
function style() {
  const c = PALETTE[state.theme],
    text = labels(),
    font = ["Noto Sans TC"];
  const line = (id, source, color, width, extra) => ({
    id,
    type: "line",
    source,
    layout: { "line-join": "round" },
    paint: { "line-color": color, "line-width": width },
    ...extra,
  });
  return {
    version: 8,
    sources: {
      towns: { type: "geojson", data: boundaries.towns, attribution: "界線：內政部開放資料（taiwan-atlas）" },
      counties: { type: "geojson", data: boundaries.counties },
      ocean: { type: "geojson", data: boundaries.sea },
      "county-names": { type: "geojson", data: text.county },
      "town-names": { type: "geojson", data: text.town },
      dem: {
        type: "raster-dem",
        tiles: ["sealevel://" + DEM.slice(8)],
        tileSize: 256,
        encoding: "terrarium",
        minzoom: 5,
        maxzoom: 13,
        bounds: [118, 21.5, 122.6, 26.5],
        attribution: "地形：Mapzen Terrain Tiles（SRTM、GMTED2010、ETOPO1）",
      },
      osm: {
        type: "vector",
        url: OFM,
        attribution:
          '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © OpenMapTiles，資料 ' +
          '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>',
      },
      quakes: { type: "geojson", data: EMPTY, attribution: "地震：USGS" },
      site: { type: "geojson", data: EMPTY },
      floors: { type: "geojson", data: EMPTY },
      sketch: { type: "geojson", data: EMPTY },
    },
    layers: [
      { id: "sea", type: "background", paint: { "background-color": c.sea } },
      { id: "land", type: "fill", source: "towns", paint: { "fill-color": c.land, "fill-antialias": false } },
      {
        id: "relief",
        type: "hillshade",
        source: "dem",
        paint: {
          "hillshade-shadow-color": c.shadow,
          "hillshade-highlight-color": c.glow,
          "hillshade-accent-color": c.shadow,
          "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 7, 0.55, 14, 0.2],
        },
      },
      { id: "ocean", type: "fill", source: "ocean", paint: { "fill-color": c.sea, "fill-antialias": false } },
      {
        id: "water",
        type: "fill",
        source: "osm",
        "source-layer": "water",
        minzoom: 9,
        paint: { "fill-color": c.water },
      },
      {
        id: "roads",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        minzoom: 9,
        filter: [
          "match",
          ["get", "class"],
          ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service"],
          true,
          false,
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": c.road,
          "line-width": [
            "interpolate",
            ["exponential", 1.6],
            ["zoom"],
            9,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 1, 0.2],
            17,
            ["match", ["get", "class"], ["motorway", "trunk", "primary"], 18, ["secondary", "tertiary"], 11, 6],
          ],
        },
      },
      {
        id: "rail",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        minzoom: 11,
        filter: ["match", ["get", "class"], ["rail", "transit"], true, false],
        paint: { "line-color": c.county, "line-width": 1.6, "line-dasharray": [3, 2] },
      },
      {
        id: "prices",
        type: "fill",
        source: "towns",
        layout: { visibility: "none" },
        paint: { "fill-color": c.land, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.92, 14.5, 0.3] },
      },
      line("town-lines", "towns", c.line, ["interpolate", ["linear"], ["zoom"], 7, 0.3, 12, 1.2], { maxzoom: 15 }),
      line("county-lines", "counties", c.county, ["interpolate", ["linear"], ["zoom"], 6, 0.8, 12, 2], { maxzoom: 15 }),
      line("chosen-town", "towns", MINE, 2.5, { maxzoom: 15, filter: ["==", ["get", "code"], ""] }),
      { id: "site-fill", type: "fill", source: "site", paint: { "fill-color": MINE, "fill-opacity": 0.22 } },
      line("site-line", "site", MINE, 2.5),
      {
        id: "sketch-fill",
        type: "fill",
        source: "sketch",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": MINE, "fill-opacity": 0.25 },
      },
      line("sketch-line", "sketch", MINE, 3, { filter: ["!=", ["geometry-type"], "Point"] }),
      {
        id: "sketch-dots",
        type: "circle",
        source: "sketch",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-radius": ["case", ["get", "first"], 9, 7], "circle-color": "#fff", "circle-stroke-color": MINE, "circle-stroke-width": 3 },
      },
      {
        id: "buildings",
        type: "fill-extrusion",
        source: "osm",
        "source-layer": "building",
        minzoom: 13,
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": c.building,
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.92,
        },
      },
      {
        id: "floors",
        type: "fill-extrusion",
        source: "floors",
        paint: {
          "fill-extrusion-color": ["case", ["get", "over"], OVER, MINE],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "top"],
          "fill-extrusion-opacity": 0.95,
        },
      },
      {
        id: "quake-dots",
        type: "circle",
        source: "quakes",
        paint: {
          "circle-radius": ["interpolate", ["exponential", 1.8], ["get", "mag"], 4, 5, 7, 34],
          "circle-color": OVER,
          "circle-opacity": 0.55,
          "circle-stroke-color": "#fff",
          "circle-stroke-width": 1.5,
        },
      },
      {
        id: "town-names",
        type: "symbol",
        source: "town-names",
        minzoom: 9,
        maxzoom: 14.5,
        layout: {
          "text-field": ["get", "name"],
          "text-font": font,
          "text-size": ["interpolate", ["linear"], ["zoom"], 9, 12, 13, 18],
          "text-padding": 6,
        },
        paint: { "text-color": c.text, "text-halo-color": c.halo, "text-halo-width": 1.6 },
      },
      {
        id: "county-names",
        type: "symbol",
        source: "county-names",
        maxzoom: 9.4,
        layout: {
          "text-field": ["get", "name"],
          "text-font": font,
          "text-size": ["interpolate", ["linear"], ["zoom"], 6, 13, 9, 21],
          "text-padding": 1,
          "symbol-sort-key": ["get", "rank"],
          "text-variable-anchor": ["center", "bottom", "top", "left", "right"],
          "text-radial-offset": 0.7,
        },
        paint: { "text-color": c.text, "text-halo-color": c.halo, "text-halo-width": 1.8 },
      },
      {
        id: "road-names",
        type: "symbol",
        source: "osm",
        "source-layer": "transportation_name",
        minzoom: 14,
        layout: {
          "symbol-placement": "line",
          "text-field": ["coalesce", ["get", "name:zh-Hant"], ["get", "name"]],
          "text-font": font,
          "text-size": 13,
        },
        paint: { "text-color": c.text, "text-halo-color": c.halo, "text-halo-width": 1.4 },
      },
    ],
  };
}

// 行情面量圖：同一組分級給預售與成屋，兩張可以直接比。沒有足夠成交的行政區不上色。
const priceOf = (id, code) => window.LAND_PRICES.towns[code]?.[id === "priceNew" ? 0 : 1] || null;
const pricedTowns = (id) => Object.keys(window.LAND_PRICES.towns).filter((code) => priceOf(id, code));
function priceColours(id) {
  const { breaks, [state.theme]: ramp } = window.LandSources.PRICE,
    groups = ramp.map(() => []);
  for (const code of pricedTowns(id)) groups[breaks.filter((b) => priceOf(id, code)[0] >= b).length].push(code);
  return [
    "match",
    ["get", "code"],
    ...groups.flatMap((codes, i) => (codes.length ? [codes, ramp[i]] : [])),
    "rgba(0,0,0,0)",
  ];
}
function tip(e) {
  const id = state.layers.find((l) => l.kind === "price")?.id,
    code = id && map.queryRenderedFeatures(e.point, { layers: ["prices"] })[0]?.properties.code,
    p = code && priceOf(id, code);
  $("tip").hidden = !p;
  if (!p) return;
  const t = window.LAND_GAZETTEER.find((g) => g[0] === code);
  $("tip").textContent = t[1] + t[2] + "　" + p[0].toFixed(1) + " 萬／坪（" + p[3].toLocaleString("zh-TW") + " 筆）";
  $("tip").style.transform =
    "translate(" +
    Math.round(Math.min(e.point.x + 14, innerWidth - state.inset.right - 280)) +
    "px," +
    Math.round(e.point.y + 18) +
    "px)";
}

// 高程圖磚含海床深度。海面以下一律當 0，否則島會像立在懸崖上。
async function seaLevel({ url }, controller) {
  const response = await fetch("https://" + url.slice("sealevel://".length), {
    signal: controller.signal,
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("dem " + response.status);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height),
    d = image.data;
  for (let i = 0; i < d.length; i += 4)
    if (d[i] < 128) {
      d[i] = 128;
      d[i + 1] = d[i + 2] = 0;
    }
  ctx.putImageData(image, 0, 0);
  return { data: await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer() };
}

// ── 狀態 → 畫面 ───────────────────────────────────────────────
const sourceId = (id) => "nlsc-" + id;
function report(id, value) {
  if (status[id] === value) return;
  status[id] = value;
  toParent({ type: "land-map-status", status: { ...status } });
  if (state.layers.some((l) => l.base && l.id === id)) showPhoto();
}
/* 空照圖：載入中、取不到、還是看得到。取不到時道路要留著，也不能再叫人「對著空照圖」描。 */
const photoState = () => status[state.layers.find((l) => l.base)?.id];
function showPhoto() {
  const photo = state.layers.some((l) => l.base) && photoState() !== "failed";
  for (const id of ["water", "roads", "rail", "relief", "ocean"])
    map.setLayoutProperty(id, "visibility", photo ? "none" : "visible");
  // 描範圍時建物只留淡淡的輪廓，才看得到空照圖上的邊界。
  map.setPaintProperty("buildings", "fill-extrusion-opacity", photo ? (state.drawing ? 0.2 : 0.55) : 0.92);
  if (state.drawing) sketch();
}
function syncLayers() {
  const wanted = new Map(state.layers.filter((l) => l.kind === "wmts").map((l) => [sourceId(l.id), l]));
  for (const l of map.getStyle().layers.filter((l) => l.id.startsWith("nlsc-") && !wanted.has(l.id))) {
    map.removeLayer(l.id);
    map.removeSource(l.id);
    delete status[l.id.slice(5)];
  }
  for (const [id, l] of wanted)
    if (!map.getSource(id)) {
      report(l.id, "loading");
      map.addSource(id, {
        type: "raster",
        tiles: [NLSC + l.id + "/default/GoogleMapsCompatible/{z}/{y}/{x}"],
        tileSize: 256,
        minzoom: l.minzoom,
        maxzoom: 19,
        bounds: [118, 21.5, 122.6, 26.5],
        attribution: "圖層：" + l.source,
      });
      map.addLayer(
        { id, type: "raster", source: id, minzoom: l.minzoom, paint: { "raster-opacity": l.solid ? 0.62 : 1 } },
        l.base ? "town-lines" : "chosen-town",
      );
    }
  showPhoto();
  const price = state.layers.find((l) => l.kind === "price")?.id;
  map.setLayoutProperty("prices", "visibility", price ? "visible" : "none");
  if (price) {
    map.setPaintProperty("prices", "fill-color", priceColours(price));
    map.setFilter("prices", ["in", ["get", "code"], ["literal", pricedTowns(price)]]);
    report(price, "ok");
  }
  for (const id of ["priceOld", "priceNew"]) if (id !== price) delete status[id];
  if (!price) $("tip").hidden = true;
  const quake = state.layers.some((l) => l.kind === "quake");
  map.setLayoutProperty("quake-dots", "visibility", quake ? "visible" : "none");
  if (quake && !status.quake) loadQuakes();
  if (!quake && status.quake) {
    delete status.quake;
    map.getSource("quakes").setData(EMPTY);
  }
}
function syncShapes() {
  const shapes = planShapes();
  map.getSource("site").setData(state.drawing ? EMPTY : shapes.site);
  map.getSource("floors").setData(state.drawing ? EMPTY : shapes.floors);
  map.setFilter("chosen-town", ["==", ["get", "code"], state.town || ""]);
  if (state.point && !state.outline) {
    marker ??= new maplibre.Marker({ element: Object.assign(document.createElement("div"), { className: "pin" }) });
    marker.setLngLat(state.point).addTo(map);
  } else marker?.remove();
}
let casePins = [];
function syncCases(before) {
  if (casePins.length && JSON.stringify(before.cases) === JSON.stringify(state.cases)) return;
  casePins.forEach((m) => m.remove());
  casePins = state.cases.map((c) => {
    const b = Object.assign(document.createElement("button"), {
      type: "button",
      className: "case-pin",
      textContent: c.name,
    });
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      toParent({ type: "land-map-case", id: c.id });
    });
    return new maplibre.Marker({ element: b, anchor: "bottom" }).setLngLat(c.point).addTo(map);
  });
}
/* 描範圍要看得到一棟一棟的房子才描得準。縮得太小時，點地圖只會放大，不會標點。 */
const DRAW_ZOOM = 16,
  SITE_ZOOM = 19; // 放到這裡，四公尺的邊約 29 px，手指也不會點成同一個角
const drawable = () => map.getZoom() >= DRAW_ZOOM - 0.05;
const PING = 0.3025; // 1 ㎡ ＝ 0.3025 坪
const sizeText = (m2) =>
  "約 " +
  Math.round(m2).toLocaleString("zh-TW") +
  " ㎡（" +
  Math.round(m2 * PING).toLocaleString("zh-TW") +
  " 坪）";
function drawHint(m2, bad) {
  if (!drawable())
    return vertices.length
      ? "地圖縮得太小，放大後再繼續。"
      : "先找到你的基地：點一下附近，地圖會放大。也可以先在對話框輸入地址。";
  if (bad) return "邊線交叉了。拖動角點，或退一點再標。";
  if (photoState() === "failed")
    return (m2 ? sizeText(m2) + "。" : "") + "空照圖現在取不到，只看得到建物輪廓，描出來會很不準。可以取消，直接填謄本上的面積。";
  if (!vertices.length)
    return photoState() === "loading"
      ? "空照圖載入中，等看得到房子再開始描。"
      : "對著空照圖，點基地的第一個角。影像可能是幾年前拍的，現場也許已經改變。";
  if (!m2) return "沿著邊界點下一個角，至少三點（已標 " + vertices.length + " 點）。";
  return sizeText(m2) + (m2 > 1e5 ? "，超過 10 公頃，請確認描的是一塊基地。" : "。角點可以拖動；描好按「完成」。");
}
function sketch() {
  const points = vertices.map((v, i) => ({
    type: "Feature",
    properties: { first: i === 0 },
    geometry: { type: "Point", coordinates: v },
  }));
  if (vertices.length > 1)
    points.unshift({
      type: "Feature",
      properties: {},
      geometry:
        vertices.length > 2
          ? { type: "Polygon", coordinates: [[...vertices, vertices[0]]] }
          : { type: "LineString", coordinates: vertices },
    });
  map.getSource("sketch").setData(state.drawing ? { type: "FeatureCollection", features: points } : EMPTY);
  const local = vertices.map((v) => toLocal(vertices[0], v)),
    bad = vertices.length > 3 && crosses(local);
  const m2 = vertices.length > 2 && !bad ? areaAndCentre(local).area : 0;
  $("draw-hint").textContent = drawHint(m2, bad);
  $("draw-undo").disabled = $("draw-clear").disabled = !vertices.length;
  $("draw-done").disabled = !m2;
  return m2;
}
function apply(before, fresh) {
  if (!ready) return;
  if (before.theme !== state.theme) {
    ready = false;
    status = {};
    map.setStyle(style());
    return;
  }
  // setPadding 會中斷進行中的飛行，所以只有版面真的變了才設。
  if (fresh || JSON.stringify(before.inset) !== JSON.stringify(state.inset)) map.setPadding(state.inset);
  if (before.drawing !== state.drawing) {
    // 已經描過的，從上次的形狀接著改；只是換了深淺色就留著描到一半的角。
    if (!fresh || !vertices.length || !state.drawing)
      vertices = state.drawing && state.outline ? state.outline.map((v) => [...v]) : [];
    $("draw").hidden = !state.drawing;
    $("map").classList.toggle("is-drawing", state.drawing);
    map.doubleClickZoom[state.drawing ? "disable" : "enable"]();
    if (state.drawing) {
      foldSources(); // 不然手機上會蓋住描範圍的按鈕
      map.easeTo({
        ...(state.outline
          ? map.cameraForBounds(boundsOf(state.outline), { padding: 60, maxZoom: SITE_ZOOM })
          : state.point || drawable()
            ? { center: state.point || map.getCenter(), zoom: Math.max(map.getZoom(), SITE_ZOOM) }
            : {}),
        pitch: 0,
        bearing: 0,
        duration: still() ? 0 : 500,
      });
    }
    sketch();
  }
  syncLayers();
  syncShapes();
  syncCases(before);
}
const boundsOf = (ring) => [0, 1].map((side) => [0, 1].map((k) => Math[side ? "max" : "min"](...ring.map((p) => p[k]))));
function foldSources() {
  const a = document.querySelector(".maplibregl-ctrl-attrib");
  a?.classList.remove("maplibregl-compact-show");
  a?.removeAttribute("open");
}
const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
function fly(d) {
  const box =
      Array.isArray(d.bbox) && d.bbox.length === 4 ? [lngLat(d.bbox.slice(0, 2)), lngLat(d.bbox.slice(2))] : null,
    at = lngLat(d.centre);
  const move = {
    duration: still() ? 0 : 1800,
    pitch: finite(d.pitch, 0, 70) ? d.pitch : 45,
    bearing: finite(d.bearing, -180, 180) ? d.bearing : 0,
  };
  if (box && box[0] && box[1]) map.fitBounds(box, { ...move, padding: 40, maxZoom: 15 });
  else if (at) map.flyTo({ ...move, center: at, zoom: finite(d.zoom, 6, 19) ? d.zoom : 16 });
}
// 傾斜後南端會掉出畫面，所以比剛好框住再退一點。
function goHome(duration = 1200) {
  const camera = map.cameraForBounds(TAIWAN, { padding: 12, bearing: 0 });
  if (camera)
    map.easeTo({ ...camera, zoom: camera.zoom - 0.15, pitch: 30, bearing: 0, duration: still() ? 0 : duration });
}

// ── 公開服務 ───────────────────────────────────────────────
async function get(url, as) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), credentials: "omit" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response[as]();
}
async function xmlAt(api, point) {
  const doc = new DOMParser().parseFromString(
    await get(api + point[0].toFixed(6) + "/" + point[1].toFixed(6) + "/4326", "text"),
    "text/xml",
  );
  return (name) => {
    const n = doc.getElementsByTagName(name)[0];
    return n ? n.textContent.trim().slice(0, 40) : "";
  };
}
// 現況用途是另一支服務；查不到或沒有調查資料時各自說明，不影響地段。
const landUse = (point) =>
  xmlAt(USE_API, point).then(
    (pick) =>
      pick("NAME")
        ? { name: pick("NAME"), group: pick("Lname_C1"), year: pick("LYEAR"), month: pick("LMONTH") }
        : { name: "" },
    () => null,
  );
async function pointFacts(point) {
  const [pick, use] = await Promise.all([xmlAt(POINT_API, point), landUse(point)]);
  if (!pick("ctyName") && !pick("townName")) throw new Error("no answer");
  return {
    county: pick("ctyName"),
    town: pick("townName"),
    office: pick("officeName"),
    section: pick("sectName"),
    sectionCode: pick("sectCode"),
    village: pick("villageName"),
    use,
  };
}
// 讀那一點周圍 size×size 個像素（size 是奇數）。不問畫面上的圖：鏡頭還沒飛到時會讀到空的。
async function pixelsAt(template, z, [lng, lat], size) {
  const n = 2 ** z,
    rad = (lat * Math.PI) / 180,
    x = ((lng + 180) / 360) * n,
    y = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n;
  const response = await fetch(
    template.replace("{z}", z).replace("{x}", Math.floor(x)).replace("{y}", Math.floor(y)),
    { signal: AbortSignal.timeout(12000), referrerPolicy: "no-referrer" },
  );
  if (!response.ok) throw new Error("tile " + response.status);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  // 靠近圖磚邊緣時往內收，視窗才不會超出這一張。
  const from = (part, full) => Math.max(0, Math.min(full - size, Math.floor(part * full) - (size - 1) / 2));
  const ctx = new OffscreenCanvas(size, size).getContext("2d");
  ctx.drawImage(bitmap, -from(x % 1, bitmap.width), -from(y % 1, bitmap.height));
  return ctx.getImageData(0, 0, size, size).data;
}
async function elevationAt(point) {
  const [r, g, b] = await pixelsAt(DEM, 13, point, 1);
  return Math.round(r * 256 + g + b / 256 - 32768);
}
// 非都市土地的分區與使用地類別，只有圖，沒有查詢服務。這裡只回報顏色，對照圖例在 land-zoning-national.js。
async function colorsAt(layer, point) {
  const data = await pixelsAt(NLSC + layer + "/default/GoogleMapsCompatible/{z}/{y}/{x}", 19, point, 9),
    count = new Map();
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] === 255) {
      const hex = [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
      count.set(hex, (count.get(hex) || 0) + 1);
    }
  return [...count];
}
const paintAt = (point) =>
  Promise.all([colorsAt("nURBAN1", point), colorsAt("nURBAN2", point)]).then(
    ([zone, use]) => ({ zone, use }),
    () => null,
  );
async function lookup({ id, point }) {
  const at = lngLat(point);
  if (!at) return;
  toParent({ type: "land-map-facts", id, town: townAt(at), elevation: null, live: null, pending: true });
  const [answer, elevation, paint] = await Promise.all([
    pointFacts(at).then(
      (live) => ({ live }),
      () => ({ live: null, failed: true }),
    ),
    elevationAt(at).catch(() => null),
    paintAt(at),
  ]);
  toParent({ type: "land-map-facts", id, town: townAt(at), elevation, paint, ...answer });
}
let lastSearch = 0;
async function search({ id, q }) {
  const text = String(q || "").slice(0, 80),
    road = text.replace(/(?:\d+巷)?(?:\d+弄)?\d+(?:之\d+)?號.*$/, "");
  const ask = async (words) => {
    await new Promise((done) => setTimeout(done, Math.max(0, lastSearch + 1100 - Date.now())));
    lastSearch = Date.now(); // 服務規定每秒最多一次
    return (await get(SEARCH + encodeURIComponent(words), "json"))
      .map((r) => ({ name: String(r.display_name || "").slice(0, 120), point: lngLat([Number(r.lon), Number(r.lat)]) }))
      .filter((r) => r.point);
  };
  try {
    let items = await ask(text),
      roadOnly = false;
    if (!items.length && road && road !== text) {
      items = await ask(road);
      roadOnly = true;
    }
    toParent({ type: "land-map-search", id, items, roadOnly });
  } catch {
    toParent({ type: "land-map-search", id, items: [], failed: true });
  }
}
async function loadQuakes() {
  report("quake", "loading");
  try {
    const data = await get(QUAKES + new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), "json");
    const list = data.features
      .filter((f) => finite(f.properties?.mag, 0, 10) && lngLat(f.geometry?.coordinates))
      .map((f) => ({
        mag: f.properties.mag,
        time: f.properties.time,
        depth: f.geometry.coordinates[2],
        point: lngLat(f.geometry.coordinates),
      }));
    if (!state.layers.some((l) => l.kind === "quake")) return;
    map.getSource("quakes").setData({
      type: "FeatureCollection",
      features: list.map((q) => ({
        type: "Feature",
        properties: { mag: q.mag },
        geometry: { type: "Point", coordinates: q.point },
      })),
    });
    toParent({ type: "land-map-quakes", list: list.slice(0, 200).map((q) => ({ ...q, town: townAt(q.point) })) });
    report("quake", "ok");
  } catch {
    report("quake", "failed");
  }
}

addEventListener("message", (e) => {
  if (e.source !== parent || e.origin !== location.origin || !e.data) return;
  const d = e.data;
  if (d.type === "land-map-state") {
    const before = state;
    state = readState(d);
    root.dataset.theme = state.theme;
    root.style.setProperty("--inset-r", state.inset.right + "px");
    apply(before);
  }
  if (d.type === "land-map-fly" && map) d.home ? goHome() : fly(d);
  if (d.type === "land-map-lookup") lookup(d);
  if (d.type === "land-map-search") search(d);
});

// ── 啟動 ────────────────────────────────────────────────────
let maplibre;
try {
  const [lib, topo] = await Promise.all([
    import("./land-map-vendor/maplibre-gl.mjs"),
    fetch("land-boundaries.json").then((r) => r.json()),
    import("./land-gazetteer.js"),
    import("./land-prices.js"),
    import("./land-sources.js"),
    new Promise((done, fail) =>
      document.head.prepend(
        Object.assign(document.createElement("link"), {
          rel: "stylesheet",
          href: "land-map-vendor/maplibre-gl.css",
          onload: done,
          onerror: fail,
        }),
      ),
    ),
  ]);
  maplibre = lib;
  boundaries = decode(topo);
  maplibre.addProtocol("sealevel", seaLevel);
  map = new maplibre.Map({
    container: "map",
    style: style(),
    bounds: TAIWAN,
    fitBoundsOptions: { padding: 16 },
    pitch: 32,
    maxPitch: 70,
    minZoom: 5.5,
    maxZoom: 19.5,
    maxBounds: [
      [111, 17],
      [131, 31],
    ],
    attributionControl: false,
    localIdeographFontFamily: '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif',
    canvasContextAttributes: { antialias: true },
    pixelRatio: Math.min(devicePixelRatio, 2),
  });
  map.addControl(new maplibre.AttributionControl({ compact: true }), "bottom-left");
  // 來源標示先完整顯示，八秒後收成按鈕，不擋住手機上的地圖。
  setTimeout(foldSources, 8000);
  map.getCanvas().setAttribute("aria-label", $("map").getAttribute("aria-label"));
  $("map").removeAttribute("aria-label");
  let first = true;
  map.on("style.load", () => {
    ready = true;
    map.setTerrain({ source: "dem", exaggeration: RELIEF });
    const now = state;
    apply({ ...now, drawing: false }, true);
    if (first) {
      first = false;
      goHome(0);
      $("fallback").hidden = true;
      toParent({ type: "land-map-ready" });
    }
  });
  // 曾經成功過的圖層，連續六塊都失敗才算取不到；之後又成功會自己改回來。
  const missed = {};
  map.on("error", (e) => {
    const id = e.sourceId?.startsWith("nlsc-") ? e.sourceId.slice(5) : { osm: "osm", dem: "dem" }[e.sourceId];
    if (!id) return;
    missed[id] = (missed[id] || 0) + 1;
    if (status[id] !== "ok" || missed[id] >= 6) report(id, "failed");
  });
  map.on("data", (e) => {
    if (e.dataType !== "source" || !e.tile || e.tile.state !== "loaded") return;
    const id = e.sourceId.startsWith("nlsc-") ? e.sourceId.slice(5) : { osm: "osm", dem: "dem" }[e.sourceId];
    if (!id) return;
    missed[id] = 0;
    report(id, "ok");
  });
  const cornerAt = (point, reach) => {
    const near = vertices
      .map((v, i) => [map.project(v).dist(point), i])
      .filter((x) => x[0] <= reach)
      .sort((a, b) => a[0] - b[0])[0];
    return near ? near[1] : -1;
  };
  // 幾個 px 以內算同一個角。抓來拖動可以寬一點；標新的點要窄，不然面寬四、五公尺的基地標不出來。
  const reach = (kind) => ({ drag: [14, 26], close: [10, 22], same: [4, 8] })[kind][byTouch ? 1 : 0];
  let held = -1,
    from = null,
    byTouch = false,
    touched = -1e9;
  const finish = () => {
    const area = sketch();
    if (!area) return;
    const { centre } = areaAndCentre(vertices.map((v) => toLocal(vertices[0], v)));
    toParent({ type: "land-map-outline", ring: vertices, centre: toLngLat(vertices[0], centre), area: Math.round(area * 10) / 10 });
  };
  const grab = (e) => {
    // 手指點一下，瀏覽器隨後還會補送一個 mousedown；一秒內的都算手指。
    if (e.type === "touchstart") touched = performance.now();
    byTouch = performance.now() - touched < 1000;
    held = -1; // 第二根手指放下來是要縮放，不是拖角
    if (!state.drawing || !drawable() || (byTouch && e.points?.length > 1)) return;
    held = cornerAt(e.point, reach("drag"));
    from = e.point;
    if (held >= 0) e.preventDefault(); // 抓著角點時地圖不跟著移動
  };
  const drag = (e) => {
    if (held < 0 || (from && from.dist(e.point) < 4)) return; // 手抖一下不算拖動
    from = null;
    vertices[held] = [e.lngLat.lng, e.lngLat.lat];
    sketch();
  };
  const drop = () => {
    held = -1;
  };
  for (const type of ["mousedown", "touchstart"]) map.on(type, grab);
  for (const type of ["mousemove", "touchmove"]) map.on(type, drag);
  for (const type of ["mouseup", "touchend", "touchcancel", "blur"]) addEventListener(type, drop);
  map.on("zoomend", () => state.drawing && sketch());
  const choose = ({ lng, lat }) => {
    if (state.drawing) {
      if (!drawable()) {
        map.easeTo({ center: [lng, lat], zoom: Math.min(map.getZoom() + 4, SITE_ZOOM), duration: still() ? 0 : 700 });
        return;
      }
      const at = map.project([lng, lat]);
      if (vertices.length > 2 && map.project(vertices[0]).dist(at) <= reach("close")) return finish();
      if (cornerAt(at, reach("same")) >= 0) {
        $("draw-hint").textContent = "這裡已經有一個角了。基地很窄的話，放大一點再標。";
        return;
      }
      if (vertices.length < 60) {
        vertices.push([lng, lat]);
        sketch();
      }
      return;
    }
    toParent({ type: "land-map-pick", point: [lng, lat], town: townAt([lng, lat]), zoom: map.getZoom() });
  };
  map.on("click", (e) => choose(e.lngLat));
  map.on("mousemove", tip);
  map.on("mouseout", () => {
    $("tip").hidden = true;
  });
  map.on("movestart", () => {
    $("tip").hidden = true;
  });
  map.getCanvas().addEventListener("keydown", (e) => {
    if (e.key === "Enter") choose(map.getCenter());
  });
  map.on("moveend", () => toParent({ type: "land-map-view", zoom: Math.round(map.getZoom() * 10) / 10 }));
  $("zoom-in").onclick = () => map.zoomIn();
  $("zoom-out").onclick = () => map.zoomOut();
  $("home").onclick = () => goHome();
  $("tilt").onclick = () => map.easeTo({ pitch: map.getPitch() > 5 ? 0 : 55, bearing: 0, duration: still() ? 0 : 600 });
  map.on("pitchend", () => $("tilt").setAttribute("aria-pressed", String(map.getPitch() <= 5)));
  $("draw-undo").onclick = () => {
    vertices.pop();
    sketch();
  };
  $("draw-clear").onclick = () => {
    vertices = [];
    sketch();
  };
  $("draw-done").onclick = finish;
  $("draw-cancel").onclick = () => toParent({ type: "land-map-outline", ring: null });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.drawing) $("draw-cancel").click();
  });
  window.landDiagnostics = () => ({
    ready,
    moving: map.isMoving(),
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    centre: map.getCenter().toArray(),
    theme: state.theme,
    layers: (map.getStyle()?.layers || []).map((l) => l.id),
    status: { ...status },
    roads: ready && map.getLayoutProperty("roads", "visibility") !== "none",
    town: state.town,
    point: state.point,
    outline: state.outline,
    drawing: state.drawing,
    vertices: vertices.length,
    siteShown: ready && map.queryRenderedFeatures({ layers: ["site-line"] }).length > 0,
    plan: state.plan && { floors: state.plan.floors.length, over: state.plan.over },
    cases: state.cases.length,
  });
  window.landProject = (p) => {
    const { x, y } = map.project(p);
    return [x, y];
  };
  addEventListener("pagehide", () => map.remove(), { once: true });
} catch (error) {
  console.warn("land map unavailable:", error?.message || error);
  $("fallback").textContent = "這台裝置無法顯示 3D 地圖。右側的對話、試算與資料照常可用。";
  $("view").hidden = true;
  toParent({ type: "land-map-unavailable" });
}
