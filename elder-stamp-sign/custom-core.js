/* 客製化手寫印章：共用資料、點位生成與 3D 模型 */
(function (global) {
  "use strict";
  const PROFILES_KEY = "elder-stamp-sign-profiles-v2";
  const LEGACY_KEY = "elder-stamp-sign-enrollment-v1";
  const DEFAULT_POINTS = [[1.5, 11.8], [-11.6, 8.8], [-5.2, -10.1], [11.6, -12.1]];
  const TOLERANCE = 0.12;
  const MIN_SEPARATION = 0.15;

  function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
  function distances(points) {
    const ds = [];
    for (let i = 0; i < points.length; i++)
      for (let j = i + 1; j < points.length; j++) ds.push(dist(points[i], points[j]));
    return ds.sort((a, b) => a - b);
  }
  function ratios(points) {
    const ds = distances(points);
    const max = ds[ds.length - 1] || 1;
    return ds.map(d => d / max);
  }
  function l2(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  }
  function stampId(rs) {
    const txt = rs.map(r => r.toFixed(3)).join("-");
    let h = 2166136261;
    for (let i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
    return "STAMP-" + (h >>> 0).toString(16).toUpperCase().padStart(8, "0");
  }
  function readJSON(key, fallback) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function validStrokes(strokes) {
    return Array.isArray(strokes) && strokes.length > 0 && strokes.length <= 300 &&
      strokes.every(s => Array.isArray(s) && s.length > 0 && s.length <= 10000 &&
        s.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.w) && p.w > 0));
  }
  function loadProfiles() {
    const arr = readJSON(PROFILES_KEY, []);
    if (!Array.isArray(arr)) return [];
    return arr.filter(p => p && typeof p.id === "string" && typeof p.name === "string" &&
      Array.isArray(p.sockets) && p.sockets.length === 4 && Array.isArray(p.fingerprint) &&
      p.fingerprint.length === 6 &&
      (validStrokes(p.signature && p.signature.strokes) || (p.noSignature === true && !p.signature)));
  }
  function saveProfiles(arr) {
    global.localStorage.setItem(PROFILES_KEY, JSON.stringify(arr));
  }
  function loadLegacy() {
    const o = readJSON(LEGACY_KEY, null);
    return o && Array.isArray(o.ratios) && o.ratios.length === 6 ? o : null;
  }

  // 所有可比對的印章：v1 預設、舊版配對、客製手寫印章
  function allProfiles() {
    const legacy = loadLegacy();
    const defRatios = ratios(DEFAULT_POINTS);
    const def = {
      id: "default", name: "林阿嬤", sockets: DEFAULT_POINTS, fingerprint: defRatios,
      kind: "default", label: "預設印章 v1"
    };
    const out = [def];
    if (legacy) {
      if (legacy.source === "default") {
        def.name = legacy.name || def.name;
      } else {
        out.push({
          id: "legacy", name: legacy.name || "林阿嬤", sockets: legacyPoints(legacy.ratios),
          fingerprint: legacy.ratios, kind: "legacy", label: "手動配對印章", points: legacy.points
        });
        const last = out[out.length - 1];
        if (Array.isArray(legacy.normalizedPoints) && legacy.normalizedPoints.length === 4)
          last.sockets = legacy.normalizedPoints;
      }
    }
    for (const p of loadProfiles()) out.push(Object.assign({}, p, { kind: "custom", label: "客製手寫印章" }));
    return out;
  }

  // 舊版配對只存比例；用比例粗略重建前後不一致時，仍可由新版儲存的點位模擬。
  function legacyPoints(rs) {
    const stored = readJSON(LEGACY_KEY, null);
    if (stored && Array.isArray(stored.pointsMm) && stored.pointsMm.length === 4) return stored.pointsMm;
    // 舊資料沒有座標時，嘗試從預設點開始找一組符合比例的點。
    let best = DEFAULT_POINTS.map(p => p.slice());
    let bestErr = l2(ratios(best), rs);
    let cur = best, ce = bestErr;
    for (let it = 0; it < 6000 && bestErr > 0.005; it++) {
      const q = cur.map(p => p.slice());
      const i = 1 + Math.floor(Math.random() * 3);
      const j = Math.floor(Math.random() * 2);
      q[i][j] += (Math.random() * 2 - 1) * (it < 3000 ? 5 : 1);
      const e = l2(ratios(q), rs);
      if (e <= ce) { cur = q; ce = e; }
      if (e < bestErr) { best = q; bestErr = e; }
    }
    return best;
  }

  function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
  function hull(points) {
    const p = points.map(a => a.slice()).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const lower = [], upper = [];
    for (const a of p) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], a) <= 0) lower.pop();
      lower.push(a);
    }
    for (let i = p.length - 1; i >= 0; i--) {
      const a = p[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], a) <= 0) upper.pop();
      upper.push(a);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }
  function pointSeg(p, a, b) {
    const vx = b[0] - a[0], vy = b[1] - a[1];
    const len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len)) : 0;
    return dist(p, [a[0] + t * vx, a[1] + t * vy]);
  }

  // 沿四邊形外圈連接凹槽，再由最接近前緣的凹槽直通前側。
  function copperRoute(points) {
    const h = hull(points);
    if (h.length !== 4) return null;
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = h[i], b = h[(i + 1) % 4];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (Math.abs(area) / 2 < 150) return null;
    const segments = h.map((a, i) => [a.slice(), h[(i + 1) % 4].slice()]);
    const candidates = points.map((p, i) => ({ p, i })).sort((a, b) => a.p[1] - b.p[1]);
    for (const { p, i } of candidates) {
      if (Math.abs(p[0]) > 13) continue;
      const end = [p[0], -21];
      let clear = true;
      for (let j = 0; j < points.length; j++) {
        if (j !== i && pointSeg(points[j], p, end) < 6.1) clear = false;
      }
      if (!clear) continue;
      // 出口槽不可與其他外圈銅箔槽長距離重疊；從同一凹槽出發的兩條外圈除外。
      for (const s of segments) {
        if (dist(s[0], p) < 1e-6 || dist(s[1], p) < 1e-6) continue;
        for (let t = 1; t <= 10; t++) {
          const q = [p[0], p[1] + (end[1] - p[1]) * t / 10];
          if (pointSeg(q, s[0], s[1]) < 3.0) clear = false;
        }
      }
      if (!clear) continue;
      segments.push([p.slice(), end]);
      return { segments, exitX: p[0], width: 5, depth: 0.8 };
    }
    return null;
  }

  function minGap(r) {
    let g = Infinity;
    for (let i = 1; i < r.length; i++) g = Math.min(g, r[i] - r[i - 1]);
    return g;
  }
  function patternCheck(points, existing) {
    if (!Array.isArray(points) || points.length !== 4 || !points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))
      return { ok: false, reason: "凹槽座標不正確" };
    const ds = distances(points), r = ratios(points);
    const inside = points.every(p => Math.abs(p[0]) + 3.1 <= 16.001 && Math.abs(p[1]) + 3.1 <= 16.001);
    const route = copperRoute(points);
    const separation = existing.length ? Math.min(...existing.map(q => l2(r, q))) : Infinity;
    const gap = minGap(r);
    const ok = inside && ds[0] >= 12 && !!route && gap >= 0.03 && separation >= MIN_SEPARATION;
    return { ok, inside, minDistance: ds[0], gap, separation, route, ratios: r };
  }

  function generatePattern(existing) {
    const lim = 12.8;
    const t0 = performance.now();
    function score(p) {
      const d = distances(p);
      if (d[5] < 1) return -99;
      const r = d.map(x => x / d[5]);
      let sep = 0.30;
      for (const q of existing) sep = Math.min(sep, l2(r, q));
      let s = Math.min(minGap(r), 0.055) * 2 + sep;
      s -= Math.max(0, 12.15 - d[0]);
      if (!copperRoute(p)) s -= 0.35;
      return s;
    }
    let overall = null;
    for (let restart = 0; restart < 16; restart++) {
      let cur = null, cs = -Infinity;
      for (let k = 0; k < 350; k++) {
        const p = [0, 1, 2, 3].map(() => [(Math.random() * 2 - 1) * lim, (Math.random() * 2 - 1) * lim]);
        const s = score(p);
        if (s > cs) { cs = s; cur = p; }
      }
      let best = cur, bs = cs;
      for (let it = 0; it < 900; it++) {
        const q = cur.map(p => p.slice());
        const i = Math.floor(Math.random() * 4);
        const step = it < 450 ? 3.5 : 1.0;
        for (let j = 0; j < 2; j++) q[i][j] = Math.max(-lim, Math.min(lim, q[i][j] + (Math.random() * 2 - 1) * step));
        const s = score(q);
        const temp = 0.008 * (1 - it / 900);
        if (s >= cs || Math.random() < Math.exp((s - cs) / Math.max(temp, 1e-6))) { cur = q; cs = s; }
        if (s > bs) { bs = s; best = q.map(p => p.slice()); }
      }
      const rounded = best.map(p => p.map(v => Math.round(v * 10) / 10));
      const check = patternCheck(rounded, existing);
      if (check.ok) {
        if (!overall || bs > overall.score) overall = { points: rounded, check, score: bs };
        if (check.separation >= 0.25) break;
      }
      if (performance.now() - t0 > 2500 && overall) break;
      if (performance.now() - t0 > 5000) break;
    }
    if (!overall) throw new Error("找不到足夠不同的點位。已登記的印章可能太多，請先刪除不需要的印章再試。");
    const ordered = hull(overall.points);
    return { sockets: ordered, check: patternCheck(ordered, existing) };
  }

  function bounds(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const p of s) {
      x0 = Math.min(x0, p.x - p.w / 2); x1 = Math.max(x1, p.x + p.w / 2);
      y0 = Math.min(y0, p.y - p.w / 2); y1 = Math.max(y1, p.y + p.w / 2);
    }
    return { x0, y0, x1, y1 };
  }

  function drawStrokes(ctx, strokes, x, y, w, h, color) {
    if (!strokes || !strokes.length) return;
    const b = bounds(strokes);
    const bw = Math.max(1e-6, b.x1 - b.x0), bh = Math.max(1e-6, b.y1 - b.y0);
    const scale = Math.min(w / bw, h / bh);
    const ox = x + (w - bw * scale) / 2 - b.x0 * scale;
    const oy = y + (h - bh * scale) / 2 - b.y0 * scale;
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const s of strokes) {
      for (let i = 0; i < s.length; i++) {
        const a = s[Math.max(0, i - 1)], c = s[i];
        // 分段畫，保持每一小段的粗細
        const pieces = 1;
        ctx.beginPath();
        ctx.lineWidth = Math.max(0.6, (a.w + c.w) / 2 * scale);
        ctx.moveTo(ox + a.x * scale, oy + a.y * scale);
        ctx.lineTo(ox + c.x * scale, oy + c.y * scale);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ox + c.x * scale, oy + c.y * scale, Math.max(0.3, c.w * scale / 2), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function renderSignatureCard(profile, when) {
    const c = document.createElement("canvas");
    c.width = 900; c.height = 510;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fffdf8";
    ctx.strokeStyle = "#dc8b83";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(8, 8, 884, 494, 22);
    ctx.fill(); ctx.stroke();
    drawStrokes(ctx, profile.signature.strokes, 45, 30, 810, 325, "#123b7a");
    ctx.fillStyle = "#a9433b";
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.font = "700 42px 'Noto Sans TC', sans-serif";
    const label = profile.name + "　" + when;
    ctx.fillText(label, 450, 455, 830);
    return c;
  }

  // 將簽名轉成印章頂面座標（+Y 向上），不鏡像。
  function topSignature(strokes) {
    const b = bounds(strokes);
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    let maxR = 1e-6;
    for (const s of strokes) for (const p of s)
      maxR = Math.max(maxR, Math.hypot(p.x - cx, p.y - cy) + p.w / 2);
    const widths = strokes.flat().map(p => p.w).sort((a, b) => a - b);
    const median = widths[Math.floor(widths.length / 2)] || 0.01;
    const scale = 16.2 / maxR;
    return strokes.map(s => s.map(p => ({
      x: (p.x - cx) * scale,
      y: -(p.y - cy) * scale,
      w: Math.max(0.85, Math.min(2.2, 1.35 * p.w / median))
    })));
  }

  let wasmPromise = null;
  function initManifold() {
    if (!wasmPromise) {
      wasmPromise = (async () => {
        const url = new URL("./vendor/manifold.js", document.baseURI).href;
        const mod = await import(url);
        const wasm = await mod.default({
          locateFile: (file) => new URL("./vendor/" + file, document.baseURI).href
        });
        wasm.setup();
        return wasm;
      })().catch(e => { wasmPromise = null; throw e; });
    }
    return wasmPromise;
  }

  const PROFILE = [
    [0, 40], [9, 40], [16, 33], [22, 36], [30, 42],
    [38, 44], [46, 43], [51, 40.5], [54, 38]
  ];
  function radiusAt(z) {
    for (let i = 0; i < PROFILE.length - 1; i++) {
      const a = PROFILE[i], b = PROFILE[i + 1];
      if (z <= b[0]) return (a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0])) / 2;
    }
    return PROFILE[PROFILE.length - 1][1] / 2;
  }

  function circlePoly(x, y, r, n = 12) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n;
      out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
    return out;
  }
  function capsulePoly(a, b, ra, rb, n = 12) {
    return hull(circlePoly(a[0], a[1], ra, n).concat(circlePoly(b[0], b[1], rb, n)));
  }
  function roundedSquare(w, r) {
    const out = [];
    const cs = [[w / 2 - r, w / 2 - r, 0], [-w / 2 + r, w / 2 - r, 90],
      [-w / 2 + r, -w / 2 + r, 180], [w / 2 - r, -w / 2 + r, 270]];
    for (const [x, y, start] of cs)
      for (let i = 0; i <= 6; i++) {
        const a = (start + i * 15) * Math.PI / 180;
        out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
      }
    return out;
  }

  function encodeSTL(mesh) {
    const vp = mesh.vertProperties, tv = mesh.triVerts, np = mesh.numProp;
    const count = tv.length / 3;
    const buffer = new ArrayBuffer(84 + count * 50);
    const dv = new DataView(buffer);
    const header = new TextEncoder().encode("elder-stamp-sign custom signature stamp v2; mm");
    new Uint8Array(buffer, 0, 80).set(header);
    dv.setUint32(80, count, true);
    let o = 84;
    for (let t = 0; t < count; t++) {
      const v = [0, 1, 2].map(k => {
        const i = tv[t * 3 + k] * np;
        return [vp[i], vp[i + 1], vp[i + 2]];
      });
      const u = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]];
      const q = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
      let n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
      const len = Math.hypot(n[0], n[1], n[2]);
      if (len > 0) n = n.map(x => x / len);
      for (const x of n.concat(v[0], v[1], v[2])) { dv.setFloat32(o, x, true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return new Uint8Array(buffer);
  }

  function verifySTL(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = dv.getUint32(80, true);
    if (bytes.byteLength !== 84 + count * 50 || count === 0) throw new Error("STL 檔案格式不正確");
    const ids = new Map(), edges = new Map();
    let degenerate = 0, volume = 0;
    const parent = [];
    function find(a) { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; }
    function vid(x, y, z) {
      const k = x + "," + y + "," + z;
      if (!ids.has(k)) { ids.set(k, parent.length); parent.push(parent.length); }
      return ids.get(k);
    }
    for (let t = 0; t < count; t++) {
      const o = 84 + t * 50 + 12;
      const v = [0, 1, 2].map(k => [0, 1, 2].map(j => dv.getFloat32(o + k * 12 + j * 4, true)));
      const ids3 = v.map(p => vid(p[0], p[1], p[2]));
      const u = v[1].map((x, j) => x - v[0][j]), q = v[2].map((x, j) => x - v[0][j]);
      const n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
      if (Math.hypot(...n) < 1e-10) degenerate++;
      volume += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) +
        v[0][1] * (v[1][2] * v[2][0] - v[1][0] * v[2][2]) +
        v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
      for (let k = 0; k < 3; k++) {
        const a = ids3[k], b = ids3[(k + 1) % 3];
        const key = a + ">" + b;
        edges.set(key, (edges.get(key) || 0) + 1);
        const ra = find(a), rb = find(b);
        if (ra !== rb) parent[ra] = rb;
      }
    }
    let badEdges = 0;
    for (const [key, n] of edges) {
      const [a, b] = key.split(">");
      if (n !== 1 || edges.get(b + ">" + a) !== 1) badEdges++;
    }
    const components = new Set(parent.map((_, i) => find(i))).size;
    return { triangles: count, badEdges, degenerate, components, volume,
      ok: badEdges === 0 && degenerate === 0 && components === 1 && volume > 0 };
  }

  async function buildSTL(profile) {
    const wasm = global.__manifoldNode || await initManifold();
    const M = wasm.Manifold, C = wasm.CrossSection;
    const trash = new Set();
    const k = obj => { trash.add(obj); return obj; };
    try {
      function makeBody(inset) {
        const rot = k(M.revolve([[[0, -inset ? 0 : 0], ...PROFILE.map(([z, d]) => [d / 2 - inset, z]), [0, 54]]], 72));
        const sq = roundedSquare(40 - 2 * inset, 5 - inset);
        const pts = [];
        for (const [x, y] of sq) { pts.push([x, y, 0]); pts.push([x, y, 9.6]); }
        for (const [x, y] of circlePoly(0, 0, 16.6 - inset, 72)) {
          pts.push([x, y, 15.5]); pts.push([x, y, 16.1]);
        }
        const base = k(M.hull(pts));
        return k(M.union(rot, base));
      }
      const body = makeBody(0);
      const cuts = [];
      const z0 = 31, z1 = 41, depth = 1.2;
      cuts.push(k(M.revolve([[
        [radiusAt(z0) - depth, z0], [radiusAt(z0) + 3, z0 - 1.2],
        [radiusAt(z1) + 3, z1 + 1.2], [radiusAt(z1) - depth, z1]
      ]], 72)));
      for (const [x, y] of profile.sockets)
        cuts.push(k(k(M.cylinder(3.5, 3.1, 3.1, 36)).translate([x, y, -1])));

      const route = profile.copper && Array.isArray(profile.copper.segments) ? profile.copper : copperRoute(profile.sockets);
      if (!route) throw new Error("無法建立銅箔槽，請重新產生點位。");
      const channelPolys = route.segments.map(([a, b]) => capsulePoly(a, b, 2.5, 2.5, 20));
      cuts.push(k(k(k(new C(channelPolys)).extrude(1.8)).translate([0, 0, -1])));

      // 側面銅箔槽：外層往內切 0.8 mm，從底面延伸到握把。
      const inner = makeBody(0.8);
      const sideBox = k(k(M.cube([5, 35, 37])).translate([route.exitX - 2.5, -35, -1]));
      cuts.push(k(M.difference([sideBox, inner])));

      const carved = k(M.difference([body].concat(cuts)));

      const top = profile.signature && validStrokes(profile.signature.strokes) ? topSignature(profile.signature.strokes) : [];
      const polys = [];
      for (const s of top) {
        if (s.length === 1) polys.push(circlePoly(s[0].x, s[0].y, s[0].w / 2, 12));
        for (let i = 1; i < s.length; i++)
          polys.push(capsulePoly([s[i - 1].x, s[i - 1].y], [s[i].x, s[i].y], s[i - 1].w / 2, s[i].w / 2, 10));
      }
      let result = carved;
      if (polys.length) {
        const relief = k(k(k(new C(polys)).extrude(1.5)).translate([0, 0, 53.7]));
        result = k(M.union(carved, relief));
      }
      result = k(result.simplify(0.005));
      if (result.status() !== "NoError") throw new Error("3D 模型產生失敗：" + result.status());
      const parts = result.decompose();
      parts.forEach(k);
      if (parts.length !== 1) throw new Error("3D 模型不是單一實體，請重新檢查簽名。");
      const mesh = result.getMesh();
      const bytes = encodeSTL(mesh);
      const verification = verifySTL(bytes);
      if (!verification.ok) throw new Error("STL 封閉性檢查未通過：" + JSON.stringify(verification));
      return {
        bytes, verification,
        positions: new Float32Array(mesh.vertProperties),
        indices: new Uint32Array(mesh.triVerts),
        numProp: mesh.numProp,
        bounds: result.boundingBox()
      };
    } finally {
      for (const obj of trash) { try { obj.delete(); } catch (e) {} }
    }
  }

  function download(data, filename, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  function safeName(name) { return String(name).replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "stamp"; }

  global.StampCustom = {
    PROFILES_KEY, LEGACY_KEY, DEFAULT_POINTS, TOLERANCE, MIN_SEPARATION,
    ratios, l2, stampId, loadProfiles, saveProfiles, loadLegacy, allProfiles,
    generatePattern, patternCheck, copperRoute, validStrokes, drawStrokes,
    renderSignatureCard, topSignature, buildSTL, encodeSTL, verifySTL,
    download, safeName, initManifold
  };
})(typeof window !== "undefined" ? window : globalThis);
