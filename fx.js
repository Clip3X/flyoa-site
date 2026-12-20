"use strict";
/* FLY OA particle stage.
   A WebGL canvas lives INSIDE the element marked [data-fx], so it scrolls with the page like any picture.
   Points form a shape and morph to the next one: the aircraft, its log, FLY OA Cloud, the ATOM engine, the
   report and the whole fleet (with plane, helicopter, robot dog and bulldozer shapes).
   app.js drives it with window.FX.show(name), FX.busy(on) and FX.say(text).
   Without WebGL the page works without it. Visual only: no data, no engine logic. */
(function () {
  const api = { show: function () {}, auto: function () {}, busy: function () {}, say: function () {}, ready: false };
  window.FX = api;
  const host = document.querySelector("[data-fx]");
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fail = function () { if (cv) cv.remove(); document.documentElement.classList.add("nogl"); };
  let cv = null;
  if (!host) { fail(); return; }
  cv = document.createElement("canvas");
  cv.className = "fx-cv"; cv.setAttribute("aria-hidden", "true");
  host.appendChild(cv);
  let gl = null;
  try { gl = cv.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: true, depth: false, stencil: false }); } catch (e) { gl = null; }
  if (!gl) { fail(); return; }

  const small = Math.min(innerWidth, innerHeight) < 700 || innerWidth < 700;
  const N = small ? 6000 : 12000;
  const TAU = Math.PI * 2;

  let s0 = 0x0f1a0a;                                   // seeded, so every visit draws the same shapes
  const R = function () {
    s0 = (s0 + 0x6D2B79F5) | 0;
    let t = Math.imul(s0 ^ (s0 >>> 15), 1 | s0);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hex = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; }); };
  const K = {                                           // brand colours: logo + report palette
    orange: hex("#F47B2A"), red: hex("#E23B2B"), ember: hex("#B4532A"),
    steel: hex("#3F7396"), deep: hex("#21445E"), sky: hex("#8FC1E3"),
    slate: hex("#56697A"), white: hex("#EEF2F6"), green: hex("#34D399"), amber: hex("#F2B33D"), grey: hex("#9AA6B2")
  };
  const sc = function (c, k) { return [c[0] * k, c[1] * k, c[2] * k]; };
  const mix = function (a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  const clamp01 = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };
  // row-major 3x3, Rz * Ry * Rx
  const rot = function (ax, ay, az) {
    const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az);
    return [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
            sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
            -sy, cy * sx, cy * cx];
  };
  const sph = function (r) {
    const a = R() * TAU, b = Math.acos(2 * R() - 1);
    return [Math.sin(b) * Math.cos(a) * r, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r];
  };

  /* A formation: base positions + colours, plus per-point motion.
     g  = spin group (rotates about y around a pivot, then an optional matrix)
     md = motion: 1 float, 2 bar pulse, 3 rising stream (y = base + loop * 0.9) */
  const F = function () {
    return { p: new Float32Array(N * 3), c: new Float32Array(N * 3), g: new Uint8Array(N), md: new Uint8Array(N),
             ph: new Float32Array(N), G: [null], m: rot(0, 0, 0), k: 1, hw: 1.6, hh: 1.05 };
  };
  const group = function (f, spin, px, pz, m) { f.G.push({ spin: spin, px: px || 0, pz: pz || 0, m: m || null, c: 1, s: 0 }); return f.G.length - 1; };
  const put = function (f, i, x, y, z, c, g, md, ph) {
    const j = i * 3;
    f.p[j] = x; f.p[j + 1] = y; f.p[j + 2] = z;
    f.c[j] = c[0]; f.c[j + 1] = c[1]; f.c[j + 2] = c[2];
    f.g[i] = g || 0; f.md[i] = md || 0; f.ph[i] = ph || 0;
  };
  // background dust; md 5 has no motion and marks it as "not part of the shape" (the fleet view skips it)
  const dust = function (f, i) { const q = sph(2.2 + R() * 1.5); put(f, i, q[0], q[1], q[2], sc(K.sky, 0.04 + R() * 0.05), 0, 5); };

  const MOT = [[0.62, 0.58], [-0.62, 0.58], [-0.62, -0.58], [0.62, -0.58]];   // X frame, nose towards +z

  /* 1. the aircraft: a real X quad. Carbon plate stack with the battery underneath and a GPS mast, tapered tube arms
        in the logo's orange-to-red, motors with a lit top ring, two-blade props that turn, a camera and nav lights. */
  function aircraft() {
    const f = F(); let i = 0;
    const n = function (fr) { return Math.max(8, N * fr | 0); };
    const gs = MOT.map(function (m, q) { return group(f, q % 2 ? -6.5 : 6.5, m[0], m[1]); });
    const armCol = function (x) { return mix(K.orange, K.red, clamp01((x + 0.62) / 1.24)); };
    const PY = 0.165;                                                     // prop plane
    // props: two blades with a real planform (wide near the root, rounded tip) and a little pitch
    for (let k = 0, K1 = n(0.2); k < K1; k++) {
      const q = k % 4, m = MOT[q], blade = R() < 0.5 ? 0 : Math.PI, a0 = q * 0.8 + blade;
      const u = 0.045 + Math.pow(R(), 0.85) * 0.29, t = (u - 0.045) / 0.29;
      const chord = 0.064 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.92)), 0.55) * (1 - 0.25 * t);
      const w = (R() - 0.5) * chord, edge = Math.abs(w) / (chord * 0.5 + 1e-6);
      const ca = Math.cos(a0), sa = Math.sin(a0);
      put(f, i++, m[0] + ca * u - sa * w, PY + w * 0.35 * (q % 2 ? -1 : 1), m[1] + sa * u + ca * w,
          sc(mix(K.white, K.orange, 0.15 + 0.5 * t), (0.5 + 0.35 * edge + 0.2 * t) * (0.8 + R() * 0.25)), gs[q]);
    }
    // the turning disc: a faint fill and the brighter tip path
    for (let k = 0, K1 = n(0.075); k < K1; k++) {
      const q = k % 4, m = MOT[q], a = R() * TAU, rim = R() < 0.3, r = rim ? 0.335 + (R() - 0.5) * 0.008 : 0.06 + Math.sqrt(R()) * 0.27;
      put(f, i++, m[0] + Math.cos(a) * r, PY, m[1] + Math.sin(a) * r, sc(K.sky, rim ? 0.22 + R() * 0.12 : 0.05 + R() * 0.08), gs[q]);
    }
    // spinner on each prop
    for (let k = 0, K1 = n(0.012); k < K1; k++) {
      const q = k % 4, m = MOT[q], a = R() * TAU, h = R(), r = 0.028 * (1 - h);
      put(f, i++, m[0] + Math.cos(a) * r, PY - 0.01 + h * 0.035, m[1] + Math.sin(a) * r, sc(K.white, 0.95));
    }
    // arms: tapered tubes from the hull edge to the motor, lit from above
    for (let k = 0, K1 = n(0.2); k < K1; k++) {
      const m = MOT[k % 4], L = Math.hypot(m[0], m[1]), dx = m[0] / L, dz = m[1] / L;
      const u = 0.24 / L + R() * (1 - 0.24 / L - 0.07 / L), x0 = m[0] * u, z0 = m[1] * u, y0 = 0.018 + 0.03 * u;
      const r = 0.034 - 0.014 * u, ph = R() * TAU, cy = Math.cos(ph), sy = Math.sin(ph);
      const lit = 0.45 + 0.45 * Math.max(0, sy) + 0.25 * Math.pow(Math.max(0, cy), 4);
      put(f, i++, x0 - dz * r * cy, y0 + r * sy, z0 + dx * r * cy, sc(armCol(x0), lit * (0.85 + R() * 0.2)));
    }
    // motors: dark bell, lit top ring in the arm colour, nav light underneath
    for (let k = 0, K1 = n(0.1); k < K1; k++) {
      const q = k % 4, m = MOT[q], a = R() * TAU, part = R();
      if (part < 0.55) {                                   // side of the bell
        const h = R();
        put(f, i++, m[0] + Math.cos(a) * 0.07, 0.03 + h * 0.1, m[1] + Math.sin(a) * 0.07,
            sc(mix(K.deep, K.steel, 0.6), 0.45 + 0.5 * Math.max(0, Math.cos(a - 2.2)) + 0.15 * h));
      } else if (part < 0.85) {                            // top ring
        const r = 0.05 + R() * 0.022;
        put(f, i++, m[0] + Math.cos(a) * r, 0.13, m[1] + Math.sin(a) * r, sc(armCol(m[0]), 1.0));
      } else {                                              // top cap
        const r = Math.sqrt(R()) * 0.05;
        put(f, i++, m[0] + Math.cos(a) * r, 0.135, m[1] + Math.sin(a) * r, sc(K.slate, 0.7));
      }
    }
    for (let k = 0, K1 = n(0.012); k < K1; k++) {        // nav lights: front white-blue, back red, slow blink
      const q = k % 4, m = MOT[q], v = sph(0.018);
      put(f, i++, m[0] + v[0], 0.0 + v[1] * 0.6, m[1] + v[2], m[1] > 0 ? mix(K.sky, K.white, 0.5) : K.red, 0, 4, q < 2 ? 0 : 1.6);
    }
    // body: a carbon plate stack (the arms clamped between top and bottom plate), the battery strapped
    // underneath and the GPS puck on a short mast. No shell and no skids: most real multirotors have neither.
    const PW = 0.17, PL = 0.23, CH = 0.06;                                // plate half-width, half-length, corner cut
    const inPlate = function (x, z, s) { const ax = Math.abs(x), az = Math.abs(z); return ax <= PW * s && az <= PL * s && ax + az <= (PW + PL - CH) * s; };
    for (let k = 0, K1 = n(0.1); k < K1;) {              // top and bottom plates, with a lit edge
      const x = (R() * 2 - 1) * PW, z = (R() * 2 - 1) * PL;
      if (!inPlate(x, z, 1)) continue;
      const top = R() < 0.6, edge = !inPlate(x, z, 0.9);
      const c = edge ? mix(K.sky, K.white, 0.3) : mix(K.deep, K.slate, 0.35 + 0.3 * R());
      put(f, i++, x, top ? 0.05 : -0.005, z, sc(c, edge ? 0.55 + R() * 0.25 : (top ? 0.5 : 0.35) + R() * 0.2)); k++;
    }
    for (let k = 0, K1 = n(0.012); k < K1; k++) {        // standoffs between the plates
      const sx = k % 2 ? 1 : -1, sz = (k >> 1) % 2 ? 1 : -1;
      put(f, i++, sx * (PW - 0.025), -0.005 + R() * 0.055, sz * (PL - 0.05), sc(K.steel, 0.7));
    }
    const BW = 0.11, BH = 0.075, BL = 0.2, BY = -0.055;   // battery: a long brick with an ember strap
    for (let k = 0, K1 = n(0.07); k < K1; k++) {
      const face = R() * 3 | 0, s = R() < 0.5 ? -1 : 1;
      let x = (R() * 2 - 1) * BW, y = BY + (R() * 2 - 1) * BH * 0.5, z = (R() * 2 - 1) * BL;
      if (face === 0) x = s * BW; else if (face === 1) y = BY + s * BH * 0.5; else z = s * BL;
      const strap = Math.abs(Math.abs(z) - 0.08) < 0.018;
      const lit = 0.45 + 0.3 * clamp01((y - BY) / BH + 0.5) + 0.15 * clamp01(-x / BW);
      put(f, i++, x, y, z, strap ? sc(mix(K.orange, K.ember, 0.4), 0.9) : sc(mix(K.deep, K.steel, 0.25), lit));
    }
    for (let k = 0, K1 = n(0.025); k < K1; k++) {        // GPS: a short mast and a puck on top, towards the back
      if (k % 3 === 0) { put(f, i++, (R() - 0.5) * 0.008, 0.05 + R() * 0.1, -0.12 + (R() - 0.5) * 0.008, sc(K.slate, 0.7)); continue; }
      const a = R() * TAU, r = Math.sqrt(R()) * 0.06, top = R() < 0.7;
      put(f, i++, Math.cos(a) * r, top ? 0.17 : 0.15 + R() * 0.02, -0.12 + Math.sin(a) * r, sc(mix(K.white, K.sky, 0.35), 0.7 + R() * 0.25));
    }
    for (let k = 0, K1 = n(0.01); k < K1; k++) {         // the logo's ember mark on the nose of the top plate
      const x = (R() - 0.5) * 0.07, z = PL * 0.72 + (R() - 0.5) * 0.05;
      put(f, i++, x, 0.052, z, sc(mix(K.orange, K.ember, R()), 0.95));
    }
    for (let k = 0, K1 = n(0.018); k < K1; k++) {        // camera at the front, under the top plate
      const v = sph(0.04), lens = v[2] > 0.028;
      put(f, i++, v[0], -0.03 + v[1], PL + 0.03 + v[2], lens ? sc(K.orange, 0.95) : sc(mix(K.deep, K.slate, 0.5), 0.55 + 0.4 * (v[1] / 0.04 + 1) / 2));
    }
    while (i < N) dust(f, i++);
    f.m = rot(0.5, 0.62, 0); f.k = 1.22; f.hw = 1.42; f.hh = 0.95; f.bob = 1; f.oy = -0.1;   // visual weight sits high: lower it
    return f;
  }

  /* 2. its log: the signal bars from the logo, a baseline and two slow traces */
  function log() {
    const f = F(); let i = 0;
    const NB = 47, W = 2.4;
    const env = function (b) { const u = b / (NB - 1) * 2 - 1, s = Math.sin(b * 1.7); return 0.1 + 0.5 * Math.exp(-u * u * 3.2) + 0.12 * s * s; };
    const nBar = N * 0.6 | 0, nBase = N * 0.07 | 0, nTr = N * 0.14 | 0;
    for (let k = 0; k < nBar; k++) {
      const b = k % NB, x = -W / 2 + b * W / (NB - 1), u = Math.abs(x) / (W / 2);
      const c = mix(mix(K.red, K.orange, clamp01(u * 2.2)), K.steel, clamp01((u - 0.4) / 0.45));
      put(f, i++, x + (R() - 0.5) * 0.012, (R() * 2 - 1) * env(b), (R() - 0.5) * 0.02, sc(c, 0.6 + R() * 0.35), 0, 2, b * 0.37);
    }
    for (let k = 0; k < nBase; k++) put(f, i++, -W / 2 + R() * W, 0, 0, sc(K.white, 0.22));
    for (let k = 0; k < nTr; k++) {
      const x = -W / 2 + R() * W, up = k % 2 === 0;
      const y = up ? 0.82 + 0.05 * Math.sin(x * 7) + 0.025 * Math.sin(x * 19) : -0.82 + 0.05 * Math.sin(x * 5 + 1) + 0.02 * Math.sin(x * 23);
      put(f, i++, x, y, 0, sc(up ? K.sky : K.ember, 0.35 + R() * 0.2), 0, 1);
    }
    while (i < N) dust(f, i++);
    f.m = rot(0.16, -0.28, 0); f.k = 1.0; f.hw = 1.4;
    return f;
  }

  /* 3. FLY OA Cloud: a cloud surface with the upload rising into it */
  function cloud() {
    const f = F(); let i = 0;
    const S = [[-0.52, 0.0, 0.34], [-0.1, 0.2, 0.42], [0.36, 0.12, 0.36], [0.7, -0.03, 0.26], [-0.86, -0.07, 0.22], [0.12, -0.06, 0.3]];
    const floor = -0.2, wsum = S.reduce(function (s, q) { return s + q[2] * q[2]; }, 0);
    const nSurf = N * 0.56 | 0, nFloor = N * 0.05 | 0, nUp = N * 0.2 | 0;
    for (let k = 0; k < nSurf;) {
      let u = R() * wsum, q = 0;
      while (q < S.length - 1 && u > S[q][2] * S[q][2]) { u -= S[q][2] * S[q][2]; q++; }
      const d = sph(S[q][2]), x = S[q][0] + d[0], y = S[q][1] + d[1], z = d[2];
      if (y < floor) continue;
      let inside = false;
      for (let o = 0; o < S.length && !inside; o++) {
        if (o !== q && Math.hypot(x - S[o][0], y - S[o][1], z) < S[o][2] * 0.985) inside = true;
      }
      if (inside) continue;
      put(f, i++, x, y, z * 0.55, sc(mix(K.deep, K.sky, clamp01((y + 0.25) / 0.85)), 0.45 + R() * 0.45), 0, 1); k++;
    }
    for (let k = 0; k < nFloor; k++) put(f, i++, -1.02 + R() * 1.92, floor, (R() - 0.5) * 0.3, sc(K.steel, 0.35));
    for (let k = 0; k < nUp; k++) {                       // the upload: streaks rising and converging into the cloud
      const col = k % 7, pk = (k >> 3) % 3, x = (-0.6 + col * 0.2) * 1.3 + (R() - 0.5) * 0.012;
      const u = Math.pow(R(), 1.6), head = (pk / 3 + col * 0.11) % 1;   // u = 0 at the head, 1 at the end of the tail
      put(f, i++, x, -1.0, (R() - 0.5) * 0.015, sc(mix(mix(K.white, K.orange, 0.45), K.red, u), (1 - u) * (0.7 + R() * 0.3)), 0, 3,
          (head - u * 0.16 + 1) % 1);
    }
    while (i < N) dust(f, i++);
    f.m = rot(0.12, 0.3, 0); f.k = 1.05; f.hw = 1.25; f.hh = 1.12;
    return f;
  }

  /* 4. the ATOM engine: a nucleus and three orbits */
  function atom() {
    const f = F(); let i = 0;
    const nNuc = N * 0.15 | 0, nHalo = N * 0.04 | 0;
    for (let k = 0; k < nNuc; k++) { const q = sph(Math.pow(R(), 0.6) * 0.17); put(f, i++, q[0], q[1], q[2], sc(mix(K.red, K.orange, R()), 0.7 + R() * 0.3)); }
    for (let k = 0; k < nHalo; k++) { const q = sph(0.18 + R() * 0.12); put(f, i++, q[0], q[1], q[2], sc(K.orange, 0.18)); }
    for (let j = 0; j < 3; j++) {
      const mt = rot(1.15, 0, j * TAU / 3), g = group(f, j === 1 ? -1.2 : 1.0 + j * 0.15, 0, 0, mt), a0 = j * 2.1, r0 = 0.82;
      const nRing = N * 0.16 | 0, nE = N * 0.022 | 0, nTrail = N * 0.022 | 0;
      for (let k = 0; k < nRing; k++) {
        const a = R() * TAU, r = r0 + (R() - 0.5) * 0.012;
        put(f, i++, Math.cos(a) * r, (R() - 0.5) * 0.01, Math.sin(a) * r, sc(mix(K.steel, K.sky, 0.4), 0.3 + R() * 0.25), g);
      }
      for (let k = 0; k < nE; k++) {
        const q = sph(Math.pow(R(), 0.7) * 0.045);
        put(f, i++, Math.cos(a0) * r0 + q[0], q[1], Math.sin(a0) * r0 + q[2], sc(mix(K.orange, K.white, 0.3), 1), g);
      }
      for (let k = 0; k < nTrail; k++) {
        const u = R(), a = a0 - u * 0.9 * (j === 1 ? -1 : 1);
        put(f, i++, Math.cos(a) * r0, (R() - 0.5) * 0.012, Math.sin(a) * r0, sc(K.orange, 0.85 * (1 - u)), g);
      }
    }
    while (i < N) dust(f, i++);
    f.m = rot(0.1, 0.2, 0); f.k = 1.12; f.hw = 1.15; f.hh = 1.1;
    return f;
  }

  /* 5. the report: a ring and a mark. ok = green check, settings = amber check, warn = amber "!",
        bad = red "!", none = grey dash (no flight / not supported: no health claim) */
  function report(kind) {
    return function () {
      const f = F(); let i = 0;
      const col = { ok: K.green, settings: K.amber, warn: K.amber, bad: K.red, none: K.grey }[kind];
      const nRing = N * 0.28 | 0, nOrb = N * 0.06 | 0, nGlyph = N * 0.3 | 0, nDisc = N * 0.07 | 0;
      for (let k = 0; k < nRing; k++) {
        const a = R() * TAU, r = 0.86 + (R() - 0.5) * 0.025;
        put(f, i++, Math.cos(a) * r, Math.sin(a) * r, (R() - 0.5) * 0.02, sc(col, 0.5 + R() * 0.35));
      }
      const go = group(f, 0.25, 0, 0, rot(-Math.PI / 2, 0, 0));
      for (let k = 0; k < nOrb; k++) {
        const s = k % 64, a = s * TAU / 64 + (R() - 0.5) * 0.03, r = 1.02 + (R() - 0.5) * 0.01;
        put(f, i++, Math.cos(a) * r, (R() - 0.5) * 0.01, Math.sin(a) * r, sc(col, 0.35), go);
      }
      const segs = (kind === "ok" || kind === "settings") ? [[-0.36, 0.02, -0.1, -0.24], [-0.1, -0.24, 0.38, 0.3]]
        : (kind === "none") ? [[-0.34, 0, 0.34, 0]] : [[0, 0.38, 0, -0.06]];
      const dot = (kind === "warn" || kind === "bad");
      const lens = segs.map(function (s) { return Math.hypot(s[2] - s[0], s[3] - s[1]); });
      const tot = lens.reduce(function (a, b) { return a + b; }, 0) + (dot ? 0.25 : 0);
      for (let k = 0; k < nGlyph; k++) {
        let u = R() * tot, q = 0;
        const c = sc(mix(col, K.white, 0.3), 0.75 + R() * 0.25);
        if (dot && u > tot - 0.25) { const d = sph(Math.sqrt(R()) * 0.06); put(f, i++, d[0], -0.27 + d[1], d[2] * 0.4, c); continue; }
        while (q < segs.length - 1 && u > lens[q]) { u -= lens[q]; q++; }
        const s = segs[q], t = u / lens[q], nx = -(s[3] - s[1]) / lens[q], ny = (s[2] - s[0]) / lens[q], w = (R() - 0.5) * 0.075;
        put(f, i++, s[0] + (s[2] - s[0]) * t + nx * w, s[1] + (s[3] - s[1]) * t + ny * w, (R() - 0.5) * 0.04, c);
      }
      for (let k = 0; k < nDisc; k++) { const a = R() * TAU, r = Math.sqrt(R()) * 0.8; put(f, i++, Math.cos(a) * r, Math.sin(a) * r, 0.05, sc(col, 0.07)); }
      while (i < N) dust(f, i++);
      f.m = rot(0, 0, 0); f.k = 1.0; f.hw = 1.12; f.hh = 1.12;
      return f;
    };
  }

  /* ---------- more vehicles: plane, helicopter, robot dog, bulldozer, and the whole fleet ----------
     Each part gives a point on a surface and its normal, so every vehicle is lit from the same side. */
  const LT = [-0.35, 0.8, 0.48].map(function (v, _, a) { return v / Math.hypot(a[0], a[1], a[2]); });
  const shade = function (n) { return 0.4 + 0.5 * Math.max(0, n[0] * LT[0] + n[1] * LT[1] + n[2] * LT[2]) + 0.12 * R(); };
  const nrm = function (v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const ell = function (c, r) { const d = sph(1); return [[c[0] + d[0] * r[0], c[1] + d[1] * r[1], c[2] + d[2] * r[2]], nrm([d[0] / r[0], d[1] / r[1], d[2] / r[2]])]; };
  const tube = function (a, b, ra, rb) {                 // a tapered tube from a to b
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], d = nrm(u), h = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const e1 = nrm([d[1] * h[2] - d[2] * h[1], d[2] * h[0] - d[0] * h[2], d[0] * h[1] - d[1] * h[0]]);
    const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
    const t = R(), q = R() * TAU, r = ra + (rb - ra) * t, cq = Math.cos(q), sq = Math.sin(q);
    const n = [e1[0] * cq + e2[0] * sq, e1[1] * cq + e2[1] * sq, e1[2] * cq + e2[2] * sq];
    return [[a[0] + u[0] * t + n[0] * r, a[1] + u[1] * t + n[1] * r, a[2] + u[2] * t + n[2] * r], n];
  };
  const box = function (c, h) {                          // the surface of a box, faces weighted by area
    const ax = h[1] * h[2], ay = h[0] * h[2], az = h[0] * h[1], s = R() < 0.5 ? -1 : 1;
    const u = R() * (ax + ay + az), n = [0, 0, 0];
    const p = [c[0] + (R() * 2 - 1) * h[0], c[1] + (R() * 2 - 1) * h[1], c[2] + (R() * 2 - 1) * h[2]];
    if (u < ax) { p[0] = c[0] + s * h[0]; n[0] = s; } else if (u < ax + ay) { p[1] = c[1] + s * h[1]; n[1] = s; } else { p[2] = c[2] + s * h[2]; n[2] = s; }
    return [p, n];
  };
  // shared set-up: n() turns a share of the points into a count; E() writes one lit point (dy recentres the shape)
  const kit = function (dy) {
    const f = F(), st = { i: 0 };
    st.f = f;
    st.n = function (fr) { return Math.max(8, N * fr | 0); };
    st.E = function (pn, col, k, g, md, ph) { put(f, st.i++, pn[0][0], pn[0][1] + dy, pn[0][2], sc(col, shade(pn[1]) * (k || 1)), g, md, ph); };
    st.P = function (x, y, z, col, g, md, ph) { put(f, st.i++, x, y + dy, z, col, g, md, ph); };
    st.end = function () { while (st.i < N) dust(f, st.i++); return f; };
    return st;
  };

  /* 6. a fixed-wing plane: high wing with orange tips, conventional tail, a pusher prop that turns */
  function plane() {
    const s = kit(0), n = s.n, E = s.E, P = s.P, f = s.f;
    for (let k = 0, K1 = n(0.24); k < K1; k++) {         // fuselage: round nose at +z, thin tail at -z
      const t = R(), z = -0.72 + 1.42 * t, r = 0.092 * Math.pow(Math.sin(Math.PI * (0.04 + 0.92 * t)), 0.45) * (0.5 + 0.5 * t);
      const a = R() * TAU, nn = [Math.cos(a), Math.sin(a), 0], stripe = Math.abs(nn[1]) < 0.16 && t > 0.15 && t < 0.8;
      E([[nn[0] * r, nn[1] * r * 1.05, z], nn], stripe ? mix(K.orange, K.red, 1 - t) : mix(K.white, K.sky, 0.25 + 0.3 * (1 - t)), stripe ? 1.1 : 0.85);
    }
    for (let k = 0, K1 = n(0.26); k < K1; k++) {         // main wing: tapered, a little sweep and dihedral
      const u = R() * 2 - 1, a = Math.abs(u), ch = 0.27 - 0.13 * a, v = Math.pow(R(), 0.8), top = R() < 0.65;
      const th = 0.032 * Math.sin(Math.PI * Math.sqrt(v)) * (1 - 0.4 * a);
      const col = a > 0.9 ? mix(K.orange, K.red, (a - 0.9) * 10) : mix(K.white, K.sky, 0.2 + 0.25 * v);
      E([[u * 0.98, 0.075 + 0.05 * a + (top ? th : -th * 0.4), 0.25 - 0.06 * a - v * ch], [0, top ? 1 : -1, 0]], col, top ? 0.95 : 0.55);
    }
    for (let k = 0, K1 = n(0.07); k < K1; k++) {         // tailplane
      const u = R() * 2 - 1, a = Math.abs(u), top = R() < 0.6;
      E([[u * 0.34, 0.03 + (top ? 0.008 : -0.004), -0.5 - 0.05 * a - R() * (0.15 - 0.06 * a)], [0, top ? 1 : -1, 0]], mix(K.white, K.sky, 0.3), top ? 0.9 : 0.5);
    }
    for (let k = 0, K1 = n(0.06); k < K1; k++) {         // fin, orange at the top
      const h = R(), sd = R() < 0.5 ? -1 : 1;
      E([[sd * 0.008, 0.04 + h * 0.25, -0.48 - 0.13 * h - R() * (0.24 - 0.12 * h)], [sd, 0, 0]], h > 0.8 ? K.orange : mix(K.white, K.sky, 0.3), 0.85);
    }
    // pusher prop behind the tail: built flat around y, then turned to face forward (local y becomes -z)
    const gp = group(f, 9, 0, 0, rot(-Math.PI / 2, 0, 0));
    for (let k = 0, K1 = n(0.05); k < K1; k++) {
      const b = R() < 0.5 ? 0 : Math.PI, u = 0.025 + R() * 0.16, w = (R() - 0.5) * 0.032 * (1 - u / 0.2);
      P(Math.cos(b) * u - Math.sin(b) * w, 0.775, Math.sin(b) * u + Math.cos(b) * w, sc(mix(K.white, K.orange, 0.3), 0.8), gp);
    }
    for (let k = 0, K1 = n(0.02); k < K1; k++) { const a = R() * TAU, r = 0.18 + (R() - 0.5) * 0.006; P(Math.cos(a) * r, 0.775, Math.sin(a) * r, sc(K.sky, 0.2), gp); }
    for (let k = 0, K1 = n(0.012); k < K1; k++) {        // camera under the nose
      const v = sph(0.035);
      P(v[0], -0.085 + v[1], 0.45 + v[2], v[2] > 0.022 ? sc(K.orange, 0.95) : sc(mix(K.deep, K.slate, 0.5), 0.7));
    }
    for (let k = 0, K1 = n(0.008); k < K1; k++) {        // wingtip lights: red left, green right, slow blink
      const sd = k % 2 ? 1 : -1, v = sph(0.016);
      P(sd * 0.99 + v[0], 0.125 + v[1], 0.18 + v[2], sd < 0 ? K.red : K.green, 0, 4, sd < 0 ? 0 : 1.6);
    }
    f.m = rot(-0.6, 2.5, 0); f.k = 1.05; f.hw = 1.3; f.hh = 0.85; f.bob = 1;
    return s.end();
  }

  /* 7. a helicopter: rounded cabin with glass at the front, tail boom, skids, two main blades and a tail rotor */
  function heli() {
    const s = kit(-0.02), n = s.n, E = s.E, P = s.P, f = s.f;
    for (let k = 0, K1 = n(0.2); k < K1; k++) {
      const pn = ell([0, 0, 0.12], [0.16, 0.16, 0.34]), p = pn[0], glass = p[2] > 0.22 && p[1] > -0.04;
      const stripe = !glass && Math.abs(p[1] + 0.02) < 0.018;
      E(pn, glass ? mix(K.sky, K.white, 0.3) : stripe ? K.orange : mix(K.deep, K.steel, 0.55), glass ? 0.8 : stripe ? 1.1 : 0.9);
    }
    for (let k = 0, K1 = n(0.04); k < K1; k++) E(ell([0, 0.15, 0.0], [0.09, 0.06, 0.18]), mix(K.slate, K.steel, 0.4), 0.85);   // engine cover
    for (let k = 0, K1 = n(0.08); k < K1; k++) E(tube([0, 0.05, -0.18], [0, 0.08, -0.98], 0.055, 0.022), mix(K.deep, K.steel, 0.6), 0.9);
    for (let k = 0, K1 = n(0.03); k < K1; k++) {         // fin
      const h = R(), sd = R() < 0.5 ? -1 : 1;
      E([[sd * 0.006, 0.07 + h * 0.2, -0.93 - 0.05 * h - R() * (0.12 - 0.04 * h)], [sd, 0, 0]], h > 0.75 ? K.orange : mix(K.deep, K.steel, 0.6), 0.85);
    }
    for (let k = 0, K1 = n(0.02); k < K1; k++) { const top = R() < 0.6; E([[(R() * 2 - 1) * 0.14, 0.07 + (top ? 0.005 : -0.003), -0.78 - R() * 0.07], [0, top ? 1 : -1, 0]], mix(K.deep, K.steel, 0.6), 0.8); }
    for (let k = 0, K1 = n(0.06); k < K1; k++) {         // skids: two rails and four struts
      const sd = k % 2 ? 1 : -1, m5 = k / 5 | 0;
      if (k % 5 === 0) { const ss = m5 % 2 ? 1 : -1, zz = ((m5 >> 1) % 2 ? 1 : -1) * 0.15; E(tube([ss * 0.1, -0.12, zz], [ss * 0.17, -0.22, zz], 0.012, 0.012), K.slate, 0.8); }
      else E(tube([sd * 0.17, -0.22, -0.25], [sd * 0.17, -0.22, 0.36], 0.014, 0.014), mix(K.slate, K.white, 0.2), 0.85);
    }
    for (let k = 0, K1 = n(0.01); k < K1; k++) E(tube([0, 0.2, 0.05], [0, 0.29, 0.05], 0.018, 0.018), K.slate, 0.9);   // mast
    const gm = group(f, 5.5, 0, 0.05);
    for (let k = 0, K1 = n(0.16); k < K1; k++) {         // main rotor: two long blades, orange tips
      const b = R() < 0.5 ? 0 : Math.PI, u = 0.04 + R() * 0.94, w = (R() - 0.5) * 0.05, cb = Math.cos(b), sb = Math.sin(b);
      P(cb * u - sb * w, 0.29, 0.05 + sb * u + cb * w, sc(u > 0.9 ? K.orange : mix(K.white, K.sky, 0.3), 0.7 + 0.25 * R()), gm);
    }
    for (let k = 0, K1 = n(0.05); k < K1; k++) { const a = R() * TAU, r = 0.98 + (R() - 0.5) * 0.01; P(Math.cos(a) * r, 0.29, 0.05 + Math.sin(a) * r, sc(K.sky, 0.18 + R() * 0.1), gm); }
    // tail rotor: built flat around y at pivot (0.12, -1.0), then turned so it spins about x on the right of the fin
    const gt = group(f, 14, 0.12, -1.0, rot(0, 0, Math.PI / 2));
    for (let k = 0, K1 = n(0.03); k < K1; k++) {
      const rim = R() < 0.35, a = R() * TAU, u = rim ? 0.13 : R() * 0.13, b = R() < 0.5 ? 0 : Math.PI;
      if (rim) P(0.12 + Math.cos(a) * u, -0.06, -1.0 + Math.sin(a) * u, sc(K.sky, 0.25), gt);
      else P(0.12 + Math.cos(b) * u, -0.06, -1.0 + Math.sin(b) * u + (R() - 0.5) * 0.02, sc(mix(K.white, K.orange, 0.3), 0.8), gt);
    }
    f.m = rot(0.4, 0.75, 0); f.k = 0.95; f.hw = 1.3; f.hh = 0.85; f.bob = 1;
    return s.end();
  }

  /* 8. a robot dog: a long body, a sensor head, four legs with orange knee joints */
  function dog() {
    const s = kit(-0.2), n = s.n, E = s.E;
    const f = s.f;
    for (let k = 0, K1 = n(0.22); k < K1; k++) {
      const pn = box([0, 0.36, 0], [0.12, 0.085, 0.26]), side = pn[1][0] !== 0 && Math.abs(pn[0][1] - 0.36) < 0.018;
      E(pn, side ? K.orange : mix(K.deep, K.steel, 0.6), side ? 1.1 : 0.9);
    }
    for (let k = 0, K1 = n(0.05); k < K1; k++) {         // head: the front face glows like its sensors
      const pn = box([0, 0.43, 0.31], [0.085, 0.06, 0.07]), front = pn[1][2] > 0.5;
      E(pn, front ? mix(K.sky, K.white, 0.3) : mix(K.deep, K.steel, 0.6), front ? 1.05 : 0.9);
    }
    const legs = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(function (q) {
      const hip = [q[0] * 0.15, 0.33, q[1] * 0.2], knee = [q[0] * 0.17, 0.17, q[1] * 0.2 - 0.11], foot = [q[0] * 0.16, 0.0, q[1] * 0.2 - 0.01];
      return [hip, knee, foot];
    });
    for (let k = 0, K1 = n(0.16); k < K1; k++) { const L = legs[k % 4]; E(tube(L[0], L[1], 0.04, 0.03), mix(K.steel, K.sky, 0.25), 0.9); }
    for (let k = 0, K1 = n(0.12); k < K1; k++) { const L = legs[k % 4]; E(tube(L[1], L[2], 0.028, 0.02), mix(K.slate, K.steel, 0.3), 0.85); }
    for (let k = 0, K1 = n(0.03); k < K1; k++) { const L = legs[k % 4]; E(ell(L[1], [0.036, 0.036, 0.036]), mix(K.orange, K.red, 0.3), 1.1); }
    for (let k = 0, K1 = n(0.03); k < K1; k++) { const L = legs[k % 4]; E(ell(L[2], [0.034, 0.024, 0.034]), K.deep, 0.9); }
    for (let k = 0, K1 = n(0.02); k < K1; k++) E(ell(legs[k % 4][0], [0.05, 0.05, 0.05]), mix(K.deep, K.slate, 0.5), 0.9);   // hips
    f.m = rot(-0.25, 0.7, 0); f.k = 1.35; f.hw = 0.95; f.hh = 0.75;
    return s.end();
  }

  /* 9. a bulldozer: two tracks, the engine body and cab in amber, a curved blade in front */
  function dozer() {
    const s = kit(-0.24), n = s.n, E = s.E;
    const f = s.f;
    const PER = 2 * 0.6 + 2 * Math.PI * 0.1;
    for (let k = 0, K1 = n(0.22); k < K1; k++) {         // tracks: a stadium loop with tread ribs, plus the flat side
      const sd = k % 2 ? 1 : -1, xc = sd * 0.3;
      if (R() < 0.7) {
        const t = R() * PER, rib = (t / 0.05 | 0) % 2 === 0;
        let y, z, ny, nz;
        if (t < 0.6) { z = -0.3 + t; y = 0.2; ny = 1; nz = 0; }
        else if (t < 0.6 + Math.PI * 0.1) { const a = (t - 0.6) / 0.1 - Math.PI / 2; z = 0.3 + Math.cos(a) * 0.1; y = 0.1 - Math.sin(a) * 0.1; ny = -Math.sin(a); nz = Math.cos(a); }
        else if (t < 1.2 + Math.PI * 0.1) { z = 0.3 - (t - 0.6 - Math.PI * 0.1); y = 0; ny = -1; nz = 0; }
        else { const a = (t - 1.2 - Math.PI * 0.1) / 0.1 + Math.PI / 2; z = -0.3 + Math.cos(a) * 0.1; y = 0.1 - Math.sin(a) * 0.1; ny = -Math.sin(a); nz = Math.cos(a); }
        E([[xc + (R() * 2 - 1) * 0.075, y, z], [0, ny, nz]], rib ? mix(K.slate, K.white, 0.25) : K.deep, rib ? 0.95 : 0.7);
      } else {
        const z = (R() * 2 - 1) * 0.4, y = R() * 0.2;
        if (Math.abs(z) > 0.3 && Math.hypot(Math.abs(z) - 0.3, y - 0.1) > 0.1) { k--; continue; }
        const wheel = [-0.3, -0.1, 0.1, 0.3].some(function (wz) { return Math.abs(Math.hypot(z - wz, y - 0.1) - 0.06) < 0.012; });
        E([[xc + sd * 0.075, y, z], [sd, 0, 0]], wheel ? mix(K.steel, K.sky, 0.3) : mix(K.deep, K.slate, 0.4), wheel ? 1 : 0.7);
      }
    }
    const AMB = mix(K.amber, K.orange, 0.35);
    for (let k = 0, K1 = n(0.17); k < K1; k++) E(box([0, 0.3, -0.06], [0.22, 0.1, 0.28]), AMB, 0.9);   // engine body
    for (let k = 0, K1 = n(0.12); k < K1; k++) {         // cab: glass in an amber frame
      const pn = box([0, 0.52, -0.2], [0.17, 0.12, 0.13]), p = pn[0], nn = pn[1];
      const glass = nn[1] === 0 && Math.abs(p[1] - 0.53) < 0.08 && (nn[0] !== 0 ? Math.abs(p[2] + 0.2) < 0.1 : Math.abs(p[0]) < 0.14);
      E(pn, glass ? mix(K.sky, K.white, 0.25) : AMB, glass ? 0.85 : 0.9);
    }
    for (let k = 0, K1 = n(0.14); k < K1; k++) {         // blade: curved, with a dark cutting edge
      const v = R(), x = (R() * 2 - 1) * 0.42, z = 0.47 + 0.06 * (2 * v - 1) * (2 * v - 1);
      E([[x, -0.02 + v * 0.34, z], nrm([0, 0.24 * (2 * v - 1), 1])], v < 0.07 ? K.slate : mix(AMB, K.orange, 0.3), 0.9);
    }
    for (let k = 0, K1 = n(0.04); k < K1; k++) { const sd = k % 2 ? 1 : -1; E(tube([sd * 0.3, 0.13, 0.1], [sd * 0.33, 0.12, 0.46], 0.022, 0.022), mix(AMB, K.ember, 0.4), 0.85); }
    for (let k = 0, K1 = n(0.012); k < K1; k++) E(tube([0.12, 0.4, 0.12], [0.12, 0.62, 0.12], 0.018, 0.018), K.slate, 0.9);   // exhaust
    for (let k = 0, K1 = n(0.02); k < K1; k++) E(tube([0, 0.2, -0.36], [0, -0.03, -0.5], 0.02, 0.014), K.slate, 0.85);           // ripper
    f.m = rot(0.35, 0.75, 0); f.k = 1.15; f.hw = 1.0; f.hh = 0.75;
    return s.end();
  }

  /* 10. the whole fleet in one picture: the vehicle that needs care is big and its motor pulses red;
         the rest are small, by type, in the colour of their state. Grey = not supported yet. */
  function fleet() {
    const f = F(); let i = 0;
    const V = rot(0.5, 0.25, 0);                          // the big aircraft seen from behind-above: its X stays open while the view sways
    const T = function (v) {                              // undo V (its transpose), so every icon keeps its own angle
      return [V[0] * v[0] + V[3] * v[1] + V[6] * v[2], V[1] * v[0] + V[4] * v[1] + V[7] * v[2], V[2] * v[0] + V[5] * v[1] + V[8] * v[2]];
    };
    const lum = function (c) { return Math.max(c[0], c[1], c[2]); };
    const pts = function (b) { const idx = []; for (let j = 0; j < N; j++) if (b.md[j] !== 5) idx.push(j); return idx; };
    // the big one: the aircraft itself, props still turning; motor 1 and its disc pulse red
    const A = get("aircraft"), S0 = 0.68, o0 = T([-0.8, 0.0, 0]), hot = MOT[0], gmap = [0], idxA = pts(A);
    for (let g = 1; g < A.G.length; g++) { const G = A.G[g]; gmap.push(group(f, G.spin, o0[0] + G.px * S0, o0[2] + G.pz * S0, G.m)); }
    for (let k = 0, K1 = N * 0.4 | 0; k < K1; k++) {
      const j = idxA[(R() * idxA.length) | 0], q = j * 3, x = A.p[q], y = A.p[q + 1], z = A.p[q + 2];
      const d = Math.hypot(x - hot[0], z - hot[1]), isHot = d < 0.085 || (y > 0.15 && d < 0.36);
      const c = [A.c[q], A.c[q + 1], A.c[q + 2]];
      put(f, i++, o0[0] + x * S0, o0[1] + y * S0, o0[2] + z * S0, isHot ? sc(mix(K.red, K.orange, d / 0.72), 0.5 + 0.9 * lum(c)) : c,
          gmap[A.g[j]], isHot || A.md[j] === 4 ? 4 : 0, A.ph[j]);
    }
    // the rest: small and still, by type, in the colour of their state
    const stamp = function (b, cnt, s, ox, oy, col, kk) {
      const idx = pts(b), m = b.m;
      for (let k = 0; k < cnt && i < N; k++) {
        const j = idx[(R() * idx.length) | 0], q = j * 3, g = b.g[j];
        let x = b.p[q], y = b.p[q + 1], z = b.p[q + 2], dim = 1;
        if (g) {                                         // a turning part is drawn as its disc, the way a spinning prop looks
          const G = b.G[g], rr = Math.hypot(x - G.px, z - G.pz), a = R() * TAU;
          x = G.px + Math.cos(a) * rr; z = G.pz + Math.sin(a) * rr; dim = 0.45;
          if (G.m) { const M = G.m, X0 = M[0] * x + M[1] * y + M[2] * z, Y0 = M[3] * x + M[4] * y + M[5] * z, Z0 = M[6] * x + M[7] * y + M[8] * z; x = X0; y = Y0; z = Z0; }
        }
        const X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z;
        const P = T([ox + X * s, oy + Y * s, Z * s]), L = lum([b.c[q], b.c[q + 1], b.c[q + 2]]) * dim;
        put(f, i++, P[0], P[1], P[2], sc(mix(col, K.white, 0.15), (0.3 + 0.8 * L) * kk));
      }
    };
    const per = N * 0.03 | 0, ROWS = [0.44, 0.0, -0.44];
    [["aircraft", 0.12, 0, 0, K.green, 1], ["aircraft", 0.12, 1, 0, K.green, 1], ["aircraft", 0.12, 2, 0, K.amber, 1],
     ["aircraft", 0.12, 3, 0, K.green, 1], ["aircraft", 0.12, 4, 0, K.green, 1],
     ["plane", 0.12, 0, 1, K.grey, 0.5], ["plane", 0.12, 1, 1, K.grey, 0.5], ["plane", 0.12, 2, 1, K.grey, 0.5],
     ["heli", 0.14, 3, 1, K.grey, 0.5], ["heli", 0.14, 4, 1, K.grey, 0.5],
     ["dog", 0.3, 0.5, 2, K.grey, 0.45], ["dog", 0.3, 1.5, 2, K.grey, 0.45], ["dozer", 0.26, 2.5, 2, K.grey, 0.45], ["dozer", 0.26, 3.5, 2, K.grey, 0.45]
    ].forEach(function (c) { const b = get(c[0]); stamp(b, per, c[1] * (b.k || 1), 0.1 + c[2] * 0.32, ROWS[c[3]], c[4], c[5]); });
    while (i < N) dust(f, i++);
    f.m = V; f.k = 1.0; f.hw = 1.66; f.hh = 0.8;
    return f;
  }

  const BUILD = { aircraft: aircraft, log: log, cloud: cloud, atom: atom,
                  "report-ok": report("ok"), "report-settings": report("settings"), "report-warn": report("warn"),
                  "report-bad": report("bad"), "report-none": report("none"),
                  plane: plane, heli: heli, dog: dog, dozer: dozer, fleet: fleet };
  const STORY = ["aircraft", "log", "cloud", "atom", "report-ok", "fleet"];
  const RAIL = ["aircraft", "log", "cloud", "atom", "report", "fleet"];
  const CAP = { fleet: "Your whole fleet in one view. Grey: not supported yet." };   // shown when the page itself says nothing
  const GLOW = { aircraft: "244,123,42", log: "226,59,43", cloud: "143,193,227", atom: "244,123,42",
                 report: "52,211,153", "report-settings": "242,179,61", "report-warn": "242,179,61", "report-bad": "226,59,43", "report-none": "154,166,178",
                 plane: "143,193,227", heli: "143,193,227", dog: "143,193,227", dozer: "242,179,61", fleet: "244,123,42" };
  const capEl = document.querySelector("[data-fx-cap]"), railEl = document.querySelector("[data-fx-rail]");
  const FM = {};
  const get = function (n) { return FM[n] || (FM[n] = BUILD[n]()); };

  /* ---------------- GL ---------------- */
  const VS = "attribute vec3 p;attribute vec3 c;attribute float s;uniform mat3 M;uniform vec4 U;uniform vec3 V;varying vec3 vc;" +
    "void main(){vec3 q=M*p;float z=q.z+3.4;vc=c*V.z;if(z<1.2){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=0.;return;}" +
    "vec2 xy=q.xy*U.y/z;gl_Position=vec4(xy.x/U.x,xy.y,0.,1.);gl_PointSize=min(s*U.z/z,64.);}";
  // premultiplied output: the page behind shows through wherever there is no light
  const FS = "precision mediump float;varying vec3 vc;" +
    "void main(){vec2 d=gl_PointCoord-.5;float r=dot(d,d)*4.;if(r>1.)discard;float a=1.-r;vec3 c=vc*a*a;" +
    "gl_FragColor=vec4(c,max(c.r,max(c.g,c.b)));}";
  const shader = function (type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  let pr;
  try {
    pr = gl.createProgram();
    gl.attachShader(pr, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link");
  } catch (e) { fail(); return; }
  gl.useProgram(pr);
  const aP = gl.getAttribLocation(pr, "p"), aC = gl.getAttribLocation(pr, "c"), aS = gl.getAttribLocation(pr, "s");
  const uM = gl.getUniformLocation(pr, "M"), uU = gl.getUniformLocation(pr, "U"), uV = gl.getUniformLocation(pr, "V");
  const buf = function (data, usage) { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return b; };
  const bind = function (b, loc, n) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0); };

  const Pp = new Float32Array(N * 3), Cc = new Float32Array(N * 3), S = new Float32Array(N), RD = new Float32Array(N * 3);
  const Snap = new Float32Array(N * 3), SnapC = new Float32Array(N * 3), DL = new Float32Array(N);
  for (let i = 0; i < N; i++) { S[i] = 0.55 + R() * 1.1; const q = sph(1); RD[i * 3] = q[0]; RD[i * 3 + 1] = q[1]; RD[i * 3 + 2] = q[2]; DL[i] = R() * 0.22; }
  // first frame: the points arrive from a wide, dark cloud and settle into the first shape
  for (let i = 0; i < N * 3; i++) Snap[i] = RD[i] * 2.6;
  Pp.set(Snap);
  const bP = buf(Pp, gl.DYNAMIC_DRAW), bC = buf(Cc, gl.DYNAMIC_DRAW), bS = buf(S, gl.STATIC_DRAW);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);

  /* the canvas covers the host plus a margin, so glow and bloom are not cut at the host's edge */
  const BLEED = 0.12;
  let dpr = 1, W = 1, H = 1, HW = 1, HH = 1;
  const size = function () {
    const r = host.getBoundingClientRect();
    HW = Math.max(1, r.width); HH = Math.max(1, r.height);
    W = HW * (1 + 2 * BLEED); H = HH * (1 + 2 * BLEED);
    dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); gl.viewport(0, 0, cv.width, cv.height);
  };
  size();
  const m3 = function (r) { return new Float32Array([r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]); };

  const prep = function (f, t) {
    for (let g = 1; g < f.G.length; g++) { const a = f.G[g].spin * t; f.G[g].c = Math.cos(a); f.G[g].s = Math.sin(a); }
  };
  const o = new Float32Array(3);
  let fade = 1;
  const at = function (f, i, t) {
    const j = i * 3; let x = f.p[j], y = f.p[j + 1], z = f.p[j + 2];
    const md = f.md[i]; fade = 1;
    if (md === 2) y *= 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 2.4 + f.ph[i]));
    else if (md === 3) { const u = (f.ph[i] + t * 0.3) % 1; y += u * 0.8; x *= 1 - 0.42 * u; fade = u < 0.12 ? u / 0.12 : 1 - (u - 0.12) * 0.85; }
    else if (md === 1) y += Math.sin(x * 3.1 + t * 1.2) * 0.02;
    else if (md === 4) fade = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 2.6 + f.ph[i]), 8);   // nav-light blink
    if (f.bob) y += Math.sin(t * 1.15) * 0.022;                                                       // hovering
    const g = f.g[i];
    if (g) {
      const G = f.G[g], dx = x - G.px, dz = z - G.pz;
      x = G.px + dx * G.c - dz * G.s; z = G.pz + dx * G.s + dz * G.c;
      if (G.m) { const m = G.m, X = m[0] * x + m[1] * y + m[2] * z, Y = m[3] * x + m[4] * y + m[5] * z, Z = m[6] * x + m[7] * y + m[8] * z; x = X; y = Y; z = Z; }
    }
    const m = f.m, k = f.k;
    o[0] = (m[0] * x + m[1] * y + m[2] * z) * k; o[1] = (m[3] * x + m[4] * y + m[5] * z) * k + (f.oy || 0); o[2] = (m[6] * x + m[7] * y + m[8] * z) * k;
  };

  /* ---------------- state ---------------- */
  const HOLD = 4200, TR = 850;
  const easeIO = function (u) { return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; };
  let said = "";
  let cur = STORY[0], trStart = RM ? -1 : performance.now(), trDur = 1100, t0 = performance.now(), auto = !RM, pauseUntil = 0;
  let fitFrom = null;
  for (let i = 0; i < N * 3; i++) SnapC[i] = 0;
  const chips = function () {
    const base = cur.split("-")[0], k0 = RAIL.indexOf(base);
    document.querySelectorAll("[data-fx-go]").forEach(function (b) {
      const k = RAIL.indexOf(b.getAttribute("data-fx-go").split("-")[0]);
      b.classList.toggle("on", k === k0); b.classList.toggle("done", k0 >= 0 && k < k0); b.setAttribute("aria-pressed", String(k === k0));
    });
    if (railEl) railEl.style.setProperty("--p", String(Math.max(0, k0) / (RAIL.length - 1)));
    const cap = said || CAP[cur] || "";
    if (capEl) { capEl.textContent = cap; capEl.classList.toggle("on", !!cap); }
    host.style.setProperty("--fxg", GLOW[cur] || GLOW[base]);
  };
  const pulse = function () {
    if (RM) return;
    host.classList.remove("pulse"); void host.offsetWidth; host.classList.add("pulse");
  };
  const show = function (name, byUser) {
    if (!BUILD[name]) return;
    if (byUser) pauseUntil = performance.now() + 15000;
    if (name === cur) { chips(); return; }
    Snap.set(Pp); SnapC.set(Cc); fitFrom = [get(cur).hw, get(cur).hh];
    trDur = TR;
    cur = name; t0 = performance.now(); trStart = RM ? -1 : t0;
    chips();
    if (name.indexOf("report") === 0) pulse();
    if (RM) draw(performance.now());
  };
  document.querySelectorAll("[data-fx-go]").forEach(function (b) {
    b.addEventListener("click", function () { show(b.getAttribute("data-fx-go"), true); });
  });

  let mx = 0, my = 0, tx = 0, ty = 0, px = 9, py = 9, pIn = 0, pOn = 0, boost = 1, boostTo = 1, spinT = 0, last = performance.now();
  const FINE = matchMedia("(pointer: fine)").matches && !RM;
  addEventListener("pointermove", function (ev) {
    tx = ev.clientX / innerWidth - 0.5; ty = ev.clientY / innerHeight - 0.5;
    if (!FINE) return;
    const r = cv.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    pIn = ev.clientX > hr.left && ev.clientX < hr.right && ev.clientY > hr.top && ev.clientY < hr.bottom ? 1 : 0;
    px = (ev.clientX - r.left) / r.width * 2 - 1; py = 1 - (ev.clientY - r.top) / r.height * 2;
  }, { passive: true });
  document.addEventListener("pointerleave", function () { pIn = 0; });

  let visible = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (es) { visible = es[es.length - 1].isIntersecting; }, { rootMargin: "80px" }).observe(host);
  }
  if ("ResizeObserver" in window) new ResizeObserver(function () { size(); if (RM) draw(performance.now()); }).observe(host);
  else addEventListener("resize", function () { size(); if (RM) draw(performance.now()); });

  function draw(now) {
    const t = RM ? 0 : now / 1000;
    if (auto && !RM && trStart < 0 && now > pauseUntil && now - t0 > HOLD) {
      const k = STORY.indexOf(cur);
      show(STORY[(k < 0 ? 0 : k + 1) % STORY.length], false);
    }
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    boost += (boostTo - boost) * Math.min(1, dt * 2.5); spinT += dt * boost;
    pOn += (pIn - pOn) * Math.min(1, dt * 4);
    const asp = W / H;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (HW < 2) return;
    const B = get(cur); prep(B, RM ? 0 : spinT);
    let e = 1;
    if (trStart >= 0) { e = (now - trStart) / trDur; if (e >= 1) { e = 1; trStart = -1; } }
    const ee = easeIO(e), amp = 0.16;
    // fit the shape into the host box (each shape carries its own half-width / half-height)
    const hw = e < 1 && fitFrom ? fitFrom[0] + (B.hw - fitFrom[0]) * ee : B.hw, hh = e < 1 && fitFrom ? fitFrom[1] + (B.hh - fitFrom[1]) * ee : B.hh;
    const foc = Math.min((HH / H) / hh, (HW / H) / hw) * 3.4;
    mx += (tx - mx) * 0.05; my += (ty - my) * 0.05;
    const rm = rot(my * 0.2, (RM ? 0 : Math.sin(t * 0.21) * 0.28) + mx * 0.4, 0), Mt = m3(rm);
    const near = FINE && pOn > 0.01, PR = 0.2;
    for (let i = 0; i < N; i++) {
      const j = i * 3; at(B, i, t);
      const tw = RM ? 1 : 0.86 + 0.14 * Math.sin(t * 2.3 + i * 0.7);
      let c0 = B.c[j] * fade * tw, c1 = B.c[j + 1] * fade * tw, c2 = B.c[j + 2] * fade * tw;
      if (near) {                                         // a soft push and a little light around the cursor
        const qx = rm[0] * o[0] + rm[1] * o[1] + rm[2] * o[2], qy = rm[3] * o[0] + rm[4] * o[1] + rm[5] * o[2], qz = rm[6] * o[0] + rm[7] * o[1] + rm[8] * o[2] + 3.4;
        if (qz > 1.2) {
          const dx = (qx * foc / qz / asp - px) * asp, dy = qy * foc / qz - py, d = Math.sqrt(dx * dx + dy * dy);
          if (d < PR && d > 1e-4) {
            const f = (1 - d / PR) * (1 - d / PR) * pOn, push = f * 0.16 * qz / foc * 3.4;
            o[0] += dx / d * push; o[1] += dy / d * push;
            const lift = 1 + f * 1.6; c0 *= lift; c1 *= lift; c2 *= lift;
          }
        }
      }
      if (e < 1) {
        const ei = easeIO(clamp01((e - DL[i]) / (1 - 0.22)));
        const burst = Math.sin(Math.PI * ei) * amp;
        Pp[j] = Snap[j] + (o[0] - Snap[j]) * ei + RD[j] * burst;
        Pp[j + 1] = Snap[j + 1] + (o[1] - Snap[j + 1]) * ei + RD[j + 1] * burst;
        Pp[j + 2] = Snap[j + 2] + (o[2] - Snap[j + 2]) * ei + RD[j + 2] * burst;
        Cc[j] = SnapC[j] + (c0 - SnapC[j]) * ei; Cc[j + 1] = SnapC[j + 1] + (c1 - SnapC[j + 1]) * ei; Cc[j + 2] = SnapC[j + 2] + (c2 - SnapC[j + 2]) * ei;
      } else {
        Pp[j] = o[0]; Pp[j + 1] = o[1]; Pp[j + 2] = o[2]; Cc[j] = c0; Cc[j + 1] = c1; Cc[j + 2] = c2;
      }
    }
    const ps = (small ? 2.2 : 2.5) * dpr * 3.4 * Math.min(1.25, Math.max(0.6, HH / 470));
    gl.bindBuffer(gl.ARRAY_BUFFER, bP); gl.bufferSubData(gl.ARRAY_BUFFER, 0, Pp);
    gl.bindBuffer(gl.ARRAY_BUFFER, bC); gl.bufferSubData(gl.ARRAY_BUFFER, 0, Cc);
    gl.uniformMatrix3fv(uM, false, Mt); bind(bP, aP, 3); bind(bC, aC, 3); bind(bS, aS, 1);
    if (!small) { gl.uniform4f(uU, asp, foc, ps * 3.4, 0); gl.uniform3f(uV, 0, 0, 0.07); gl.drawArrays(gl.POINTS, 0, N); }   // bloom
    gl.uniform4f(uU, asp, foc, ps, 0); gl.uniform3f(uV, 0, 0, 1); gl.drawArrays(gl.POINTS, 0, N);
  }

  cv.addEventListener("webglcontextlost", function (ev) { ev.preventDefault(); fail(); });
  api.show = function (name) { show(name, false); };
  api.auto = function (on) { auto = !!on && !RM; t0 = performance.now(); };
  api.busy = function (on) { boostTo = on ? 2.6 : 1; };
  api.say = function (text) { said = text || ""; const cap = said || CAP[cur] || ""; if (capEl) { capEl.textContent = cap; capEl.classList.toggle("on", !!cap); } };
  api.ready = true;
  chips();
  if (RM) {
    draw(performance.now());
  } else {
    const loop = function (now) { if (!document.hidden && visible) draw(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
})();
