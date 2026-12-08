// ============================================================================
// 3b. Split an imported thin solid into glass, PVB and glass
// ============================================================================
// A windshield exported as one solid arrives as one closed mesh.
// Identify its broad outer and inner faces, estimate thickness and
// offset the outer face to build the three conformal layers.
const LAMINATE_LAYER_DEFAULTS = [
  { name: 'Outer glass', n0: 1.52, color: '#38bdf8' },
  { name: 'PVB (interlayer)', n0: 1.48, color: '#fbbf24' },
  { name: 'Inner glass', n0: 1.52, color: '#34d399' }
];

function makeLaminateLayerConfig(i) {
  const d = LAMINATE_LAYER_DEFAULTS[i];
  return {
    id: i, name: d.name, color: d.color, opacity: 0.55,
    n0: d.n0, grinType: 'uniform', alpha: 0,
    polType: 'retarder', polAngle: 0, polPhase: 0, polRatio: 1.0
  };
}

// Weld duplicate vertices along B-rep seams.
function weldTriangles(geom) {
  const pos = geom.attributes.position;
  const idx = geom.index ? geom.index.array : null;
  const triCount = Math.floor((idx ? idx.length : pos.count) / 3);
  geom.computeBoundingBox();
  const size = new THREE.Vector3();
  geom.boundingBox.getSize(size);
  const q = 1 / ((Math.max(size.x, size.y, size.z) || 1) * 1e-6);
  const map = new Map();
  const P = [];
  const I = new Uint32Array(triCount * 3);
  for (let k = 0; k < triCount * 3; k++) {
    const v = idx ? idx[k] : k;
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    const key = Math.round(x * q) + '_' + Math.round(y * q) + '_' + Math.round(z * q);
    let id = map.get(key);
    if (id === undefined) { id = P.length / 3; map.set(key, id); P.push(x, y, z); }
    I[k] = id;
  }
  return { P, I, triCount };
}

// Identify the two broad, locally parallel faces of a thin sheet.
// Return the outer-face height field, or null for unsuitable geometry.
function analyzeThinShell(geom) {
  const { P, I, triCount } = weldTriangles(geom);
  if (triCount < 8) return null;

  // Normal, area and centroid per triangle.
  const tn = new Float64Array(triCount * 3);
  const ta = new Float64Array(triCount);
  const tc = new Float64Array(triCount * 3);
  let totalArea = 0;
  const C = [0, 0, 0];
  for (let t = 0; t < triCount; t++) {
    const a = I[3 * t] * 3, b = I[3 * t + 1] * 3, c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    const area = len / 2;
    if (len > 0) { nx /= len; ny /= len; nz /= len; }
    tn[3 * t] = nx; tn[3 * t + 1] = ny; tn[3 * t + 2] = nz;
    ta[t] = area;
    tc[3 * t] = (P[a] + P[b] + P[c]) / 3;
    tc[3 * t + 1] = (P[a + 1] + P[b + 1] + P[c + 1]) / 3;
    tc[3 * t + 2] = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    totalArea += area;
    C[0] += tc[3 * t] * area; C[1] += tc[3 * t + 1] * area; C[2] += tc[3 * t + 2] * area;
  }
  if (!(totalArea > 0)) return null;
  C[0] /= totalArea; C[1] /= totalArea; C[2] /= totalArea;

  // The principal eigenvector of the area-weighted normal dyadic gives the thickness axis.
  const M = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let t = 0; t < triCount; t++) {
    const nx = tn[3 * t], ny = tn[3 * t + 1], nz = tn[3 * t + 2], a = ta[t];
    M[0] += a * nx * nx; M[1] += a * nx * ny; M[2] += a * nx * nz;
    M[4] += a * ny * ny; M[5] += a * ny * nz; M[8] += a * nz * nz;
  }
  M[3] = M[1]; M[6] = M[2]; M[7] = M[5];
  let m = [0.3, 0.5, 0.81];
  for (let it = 0; it < 60; it++) {
    const x = M[0] * m[0] + M[1] * m[1] + M[2] * m[2];
    const y = M[3] * m[0] + M[4] * m[1] + M[5] * m[2];
    const z = M[6] * m[0] + M[7] * m[1] + M[8] * m[2];
    const l = Math.hypot(x, y, z) || 1;
    m = [x / l, y / l, z / l];
  }

  // Connected components bounded by sharp edges separate the two faces from the rim.
  const edgeMap = new Map();
  for (let t = 0; t < triCount; t++) {
    for (let e = 0; e < 3; e++) {
      const a = I[3 * t + e], b = I[3 * t + (e + 1) % 3];
      const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
      const list = edgeMap.get(key);
      if (list) list.push(t); else edgeMap.set(key, [t]);
    }
  }
  const comp = new Int32Array(triCount).fill(-1);
  const compArea = [], compDot = [];
  for (let s = 0; s < triCount; s++) {
    if (comp[s] !== -1) continue;
    const id = compArea.length;
    let area = 0, dot = 0;
    const stack = [s];
    comp[s] = id;
    while (stack.length) {
      const t = stack.pop();
      area += ta[t];
      dot += ta[t] * (tn[3 * t] * m[0] + tn[3 * t + 1] * m[1] + tn[3 * t + 2] * m[2]);
      for (let e = 0; e < 3; e++) {
        const a = I[3 * t + e], b = I[3 * t + (e + 1) % 3];
        const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
        const list = edgeMap.get(key);
        if (!list || list.length !== 2) continue;
        const o = list[0] === t ? list[1] : list[0];
        if (comp[o] !== -1) continue;
        const cs = tn[3 * t] * tn[3 * o] + tn[3 * t + 1] * tn[3 * o + 1] + tn[3 * t + 2] * tn[3 * o + 2];
        if (cs < 0.8) continue;                       // A fold exceeding about 37 degrees starts another face.
        comp[o] = id;
        stack.push(o);
      }
    }
    compArea.push(area);
    compDot.push(area > 0 ? dot / area : 0);
  }

  // Classify each triangle as positive face, negative face or rim.
  const side = new Int8Array(triCount);
  let areaPlus = 0, areaMinus = 0;
  const classify = (useComponents) => {
    areaPlus = 0; areaMinus = 0;
    for (let t = 0; t < triCount; t++) {
      const d = tn[3 * t] * m[0] + tn[3 * t + 1] * m[1] + tn[3 * t + 2] * m[2];
      let s = 0;
      if (useComponents) {
        const c = comp[t];
        if (compArea[c] >= 0.01 * totalArea && Math.abs(compDot[c]) > 0.5 && Math.abs(d) > 0.15) s = compDot[c] > 0 ? 1 : -1;
      } else if (Math.abs(d) > 0.5) {
        s = d > 0 ? 1 : -1;
      }
      side[t] = s;
      if (s > 0) areaPlus += ta[t]; else if (s < 0) areaMinus += ta[t];
    }
  };
  classify(true);
  const balanced = () => areaPlus > 0.3 * totalArea && areaMinus > 0.3 * totalArea;
  if (!balanced()) classify(false);                   // Use normals for rounded edges.
  if (!balanced()) return null;                       // Open surface or unsuitable solid.

  // Identify the convex side from radial changes in surface height.
  let corr = 0, wMean = 0, r2Mean = 0, aSum = 0;
  const wOf = (t) => (tc[3 * t] - C[0]) * m[0] + (tc[3 * t + 1] - C[1]) * m[1] + (tc[3 * t + 2] - C[2]) * m[2];
  const r2Of = (t, w) => {
    const dx = tc[3 * t] - C[0], dy = tc[3 * t + 1] - C[1], dz = tc[3 * t + 2] - C[2];
    return dx * dx + dy * dy + dz * dz - w * w;
  };
  for (let t = 0; t < triCount; t++) {
    if (side[t] !== 1) continue;
    const w = wOf(t);
    wMean += ta[t] * w; r2Mean += ta[t] * r2Of(t, w); aSum += ta[t];
  }
  wMean /= aSum; r2Mean /= aSum;
  for (let t = 0; t < triCount; t++) {
    if (side[t] !== 1) continue;
    const w = wOf(t);
    corr += ta[t] * (w - wMean) * (r2Of(t, w) - r2Mean);
  }
  let flip = corr > 0;                                // The concave side faces the estimated positive axis.
  if (flip) m = [-m[0], -m[1], -m[2]];

  // Orthonormal frame and height-field grid.
  const mV = new THREE.Vector3(m[0], m[1], m[2]);
  const helper = Math.abs(mV.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const eu = helper.clone().sub(mV.clone().multiplyScalar(helper.dot(mV))).normalize();
  const ev = new THREE.Vector3().crossVectors(mV, eu).normalize();
  const o = new THREE.Vector3(C[0], C[1], C[2]);

  const nV = P.length / 3;
  const U = new Float64Array(nV), Vv = new Float64Array(nV), W = new Float64Array(nV);
  let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
  for (let i = 0; i < nV; i++) {
    const dx = P[3 * i] - o.x, dy = P[3 * i + 1] - o.y, dz = P[3 * i + 2] - o.z;
    U[i] = dx * eu.x + dy * eu.y + dz * eu.z;
    Vv[i] = dx * ev.x + dy * ev.y + dz * ev.z;
    W[i] = dx * mV.x + dy * mV.y + dz * mV.z;
    if (U[i] < uMin) uMin = U[i]; if (U[i] > uMax) uMax = U[i];
    if (Vv[i] < vMin) vMin = Vv[i]; if (Vv[i] > vMax) vMax = Vv[i];
  }
  const cell = Math.max(uMax - uMin, vMax - vMin) / 320;
  const gu = Math.ceil((uMax - uMin) / cell) + 2;
  const gv = Math.ceil((vMax - vMin) / cell) + 2;

  // Rasterize a face; keepMax selects the upper envelope.
  const rasterize = (wantSide, keepMax) => {
    const h = new Float32Array(gu * gv).fill(NaN);
    for (let t = 0; t < triCount; t++) {
      if (side[t] !== wantSide) continue;
      const a = I[3 * t], b = I[3 * t + 1], c = I[3 * t + 2];
      const ax = U[a], ay = Vv[a], bx = U[b], by = Vv[b], cx = U[c], cy = Vv[c];
      const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(det) < 1e-18) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - uMin) / cell));
      const i1 = Math.min(gu - 1, Math.floor((Math.max(ax, bx, cx) - uMin) / cell));
      const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - vMin) / cell));
      const j1 = Math.min(gv - 1, Math.floor((Math.max(ay, by, cy) - vMin) / cell));
      for (let j = j0; j <= j1; j++) {
        const py = vMin + j * cell;
        for (let i = i0; i <= i1; i++) {
          const px = uMin + i * cell;
          const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
          const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
          const w = l1 * W[a] + l2 * W[b] + l3 * W[c];
          const k = j * gu + i;
          if (Number.isNaN(h[k]) || (keepMax ? w > h[k] : w < h[k])) h[k] = w;
        }
      }
    }
    return h;
  };
  const plusSide = flip ? -1 : 1;                     // Triangles whose original normal points along the final positive axis.
  let hA = rasterize(plusSide, true), hB = rasterize(-plusSide, false);

  // Order the faces by height, independently of triangle winding.
  const diffs = [];
  for (let k = 0; k < hA.length; k++) if (!Number.isNaN(hA[k]) && !Number.isNaN(hB[k])) diffs.push(hA[k] - hB[k]);
  if (diffs.length < 50) return null;
  diffs.sort((x, y) => x - y);
  let topSide = plusSide;
  if (diffs[diffs.length >> 1] < 0) {
    topSide = -plusSide;
    hA = rasterize(topSide, true);
    hB = rasterize(-topSide, false);
  }

  // CAD thickness is the median normal separation between the faces.
  const thick = [];
  let nTop = 0, hMin = Infinity, hMax = -Infinity, cosMin = 1;
  for (let j = 1; j < gv - 1; j++) {
    for (let i = 1; i < gu - 1; i++) {
      const k = j * gu + i;
      if (Number.isNaN(hA[k])) continue;
      nTop++;
      if (hA[k] < hMin) hMin = hA[k]; if (hA[k] > hMax) hMax = hA[k];
      const l = hA[k - 1], r = hA[k + 1], d = hA[k - gu], u2 = hA[k + gu];
      if (Number.isNaN(l) || Number.isNaN(r) || Number.isNaN(d) || Number.isNaN(u2)) continue;
      const hx = (r - l) / (2 * cell), hy = (u2 - d) / (2 * cell);
      const cs = 1 / Math.sqrt(1 + hx * hx + hy * hy);
      if (cs < cosMin) cosMin = cs;
      if (!Number.isNaN(hB[k])) thick.push((hA[k] - hB[k]) * cs);
    }
  }
  if (thick.length < 50 || thick.length < 0.5 * nTop) return null;
  thick.sort((x, y) => x - y);
  const thickness = thick[thick.length >> 1];
  const extent = Math.max(uMax - uMin, vMax - vMin);
  if (!(thickness > 0) || thickness > 0.1 * extent || cosMin < 0.15) return null;   // Unsuited to the thin-sheet approximation.

  // Estimate nodal slopes using centred differences spanning up to three cells each way.
  // A wider stencil smooths normal jumps between facets
  // that would otherwise introduce spurious angular deviations.
  const gradX = new Float32Array(gu * gv).fill(NaN);
  const gradY = new Float32Array(gu * gv).fill(NaN);
  for (let j = 0; j < gv; j++) {
    for (let i = 0; i < gu; i++) {
      const k = j * gu + i;
      if (Number.isNaN(hA[k])) continue;
      for (let span = 3; span >= 1; span--) {
        if (i - span < 0 || i + span >= gu) continue;
        const a = hA[k - span], b = hA[k + span];
        if (Number.isNaN(a) || Number.isNaN(b)) continue;
        gradX[k] = (b - a) / (2 * span * cell);
        break;
      }
      for (let span = 3; span >= 1; span--) {
        if (j - span < 0 || j + span >= gv) continue;
        const a = hA[k - span * gu], b = hA[k + span * gu];
        if (Number.isNaN(a) || Number.isNaN(b)) continue;
        gradY[k] = (b - a) / (2 * span * cell);
        break;
      }
    }
  }

  // Welded outer-face mesh with outward-facing smooth normals.
  const remap = new Int32Array(nV).fill(-1);
  const topPos = [], topIdx = [];
  const use = (v) => {
    if (remap[v] === -1) { remap[v] = topPos.length / 3; topPos.push(P[3 * v], P[3 * v + 1], P[3 * v + 2]); }
    return remap[v];
  };
  for (let t = 0; t < triCount; t++) {
    if (side[t] !== topSide) continue;
    const d = tn[3 * t] * mV.x + tn[3 * t + 1] * mV.y + tn[3 * t + 2] * mV.z;
    const a = use(I[3 * t]), b = use(I[3 * t + 1]), c = use(I[3 * t + 2]);
    if (d >= 0) topIdx.push(a, b, c); else topIdx.push(a, c, b);
  }
  const topGeometry = new THREE.BufferGeometry();
  topGeometry.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
  topGeometry.setIndex(topIdx);
  topGeometry.computeVertexNormals();
  topGeometry.computeBoundingBox();

  return {
    o, eu, ev, m: mV, u0: uMin, v0: vMin, cell, gu, gv, h: hA, gradX, gradY,
    wMin: hMin, wMax: hMax, cosMin, thickness, topGeometry,
    triangles: triCount, thicknessSpread: [thick[Math.floor(thick.length * 0.05)], thick[Math.floor(thick.length * 0.95)]]
  };
}

// Depth below the outer face. Return NaN outside the footprint.
// If requested, write the local surface normal to nOut.
function laminateDepthAt(pos, nOut) {
  const L = STATE.laminate;
  const dx = pos.x - L.o.x, dy = pos.y - L.o.y, dz = pos.z - L.o.z;
  const fu = (dx * L.eu.x + dy * L.eu.y + dz * L.eu.z - L.u0) / L.cell;
  const fv = (dx * L.ev.x + dy * L.ev.y + dz * L.ev.z - L.v0) / L.cell;
  if (!(fu >= 0) || !(fv >= 0) || fu >= L.gu - 1 || fv >= L.gv - 1) return NaN;
  const i = Math.floor(fu), j = Math.floor(fv);
  const a = fu - i, b = fv - j;
  const k = j * L.gu + i;
  const h00 = L.h[k], h10 = L.h[k + 1], h01 = L.h[k + L.gu], h11 = L.h[k + L.gu + 1];
  const h = (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
  if (Number.isNaN(h)) return NaN;
  // Interpolate nodal slopes to obtain a continuous normal.
  // Near the edge, fall back to differences within the cell.
  let hx = (L.gradX[k] * (1 - a) + L.gradX[k + 1] * a) * (1 - b) + (L.gradX[k + L.gu] * (1 - a) + L.gradX[k + L.gu + 1] * a) * b;
  let hy = (L.gradY[k] * (1 - a) + L.gradY[k + 1] * a) * (1 - b) + (L.gradY[k + L.gu] * (1 - a) + L.gradY[k + L.gu + 1] * a) * b;
  if (Number.isNaN(hx) || Number.isNaN(hy)) {
    hx = ((h10 - h00) * (1 - b) + (h11 - h01) * b) / L.cell;
    hy = ((h01 - h00) * (1 - a) + (h11 - h10) * a) / L.cell;
  }
  const cs = 1 / Math.sqrt(1 + hx * hx + hy * hy);
  if (nOut) {
    nOut.set(
      (L.m.x - hx * L.eu.x - hy * L.ev.x) * cs,
      (L.m.y - hx * L.eu.y - hy * L.ev.y) * cs,
      (L.m.z - hx * L.eu.z - hy * L.ev.z) * cs
    );
  }
  const w = dx * L.m.x + dy * L.m.y + dz * L.m.z;
  return (h - w) * cs;
}

function laminateLayerIndexAt(depth) {
  const L = STATE.laminate;
  if (!(depth >= 0) || depth > L.total) return -1;
  for (let i = 0; i < L.thicknesses.length; i++) {
    if (depth <= L.bounds[i + 1]) return i;
  }
  return L.thicknesses.length - 1;
}

// Shorten the integration step near an imported laminate
// to resolve layers thinner than the nominal step of 0.035.
function laminateStepSize(pos, dsMax) {
  const L = STATE.laminate;
  const d = laminateDepthAt(pos);
  let gap;
  if (Number.isNaN(d)) {
    const w = (pos.x - L.o.x) * L.m.x + (pos.y - L.o.y) * L.m.y + (pos.z - L.o.z) * L.m.z;
    gap = Math.max(0, w - L.wMax, (L.wMin - L.total / L.cosMin) - w);
    if (gap === 0) gap = L.cell;                      // Outside the footprint but within the height range.
  } else {
    gap = d < 0 ? -d : (d > L.total ? d - L.total : 0);
  }
  return Math.min(dsMax, Math.max(L.minStep, 0.7 * gap));
}

// Vector Snell refraction at air, glass, PVB and glass interfaces.
// Move a crossing step to the interface, update the direction and return the event.
// Return null for steps without a crossing. Reflect on total internal reflection.
function refractAtLaminateInterface(rPrev, r, T) {
  const L = STATE.laminate;
  const d0 = laminateDepthAt(rPrev), d1 = laminateDepthAt(r);
  if (Number.isNaN(d0) || Number.isNaN(d1)) return null;       // Ray entered or exited through the rim.
  if (laminateLayerIndexAt(d0) === laminateLayerIndexAt(d1)) return null;

  // Find the first interface crossed in the travel direction; -1 denotes air.
  const inward = d1 > d0;
  const nB = L.bounds.length;
  let k = -1;
  if (inward) { for (let i = 0; i < nB; i++) if (L.bounds[i] > d0 || (i === 0 && d0 < 0)) { k = i; break; } }
  else { for (let i = nB - 1; i >= 0; i--) if (L.bounds[i] < d0 || (i === nB - 1 && d0 > L.total)) { k = i; break; } }
  if (k < 0) return null;
  const B = L.bounds[k];
  const outer = k - 1, inner = k < nB - 1 ? k : -1;            // Layer on the outer or inner side of this interface.
  const from = inward ? outer : inner;
  const to = inward ? inner : outer;

  // Locate the intersection by bisection.
  const pHit = new THREE.Vector3();
  let fa = 0, fb = 1;
  const ga = d0 - B;
  for (let it = 0; it < 30; it++) {
    const fm = 0.5 * (fa + fb);
    const dm = laminateDepthAt(pHit.copy(rPrev).lerp(r, fm));
    if (Number.isNaN(dm)) return null;
    if ((dm - B) * ga > 0) fa = fm; else fb = fm;
  }
  pHit.copy(rPrev).lerp(r, fb);
  const normal = new THREE.Vector3();
  if (Number.isNaN(laminateDepthAt(pHit, normal))) return null;

  const n1 = from < 0 ? 1.0 : evalIndexInLayer(STATE.layers[from], pHit).n;
  const n2 = to < 0 ? 1.0 : evalIndexInLayer(STATE.layers[to], pHit).n;
  const dirIn = T.clone().normalize();
  const N = normal.clone();
  let cosI = -N.dot(dirIn);
  if (cosI < 0) { N.negate(); cosI = -cosI; }                  // Orient N against the incoming ray.
  const eta = n1 / n2;
  const kk = 1 - eta * eta * (1 - cosI * cosI);
  const tir = kk < 0;
  const dirOut = tir
    ? dirIn.clone().addScaledVector(N, 2 * cosI)                               // Total internal reflection.
    : dirIn.clone().multiplyScalar(eta).addScaledVector(N, eta * cosI - Math.sqrt(kk));
  dirOut.normalize();

  const seg = pHit.distanceTo(rPrev);
  const nudge = L.minStep * 1e-3;
  r.copy(pHit).addScaledVector(dirOut, nudge);                  // Start just inside the outgoing medium.
  T.copy(dirOut).multiplyScalar(tir ? n1 : n2);
  return {
    seg, nudge, nOut: tir ? n1 : n2, n1, n2, tir, from, to: tir ? from : to, depth: B,
    thetaI: Math.acos(Math.min(1, cosI)),
    thetaT: tir ? null : Math.acos(Math.min(1, Math.sqrt(kk))),
    point: pHit.clone(), normal, dirIn, dirOut
  };
}

// Build three layers for a recognized thin sheet when enabled.
// Otherwise use one optical layer per imported mesh.
function setupCadLayers(resetLayerConfig) {
  const raw = STATE.cadRawParts;
  if (!raw.length) return;
  const cfg = STATE.laminateCfg;
  const wasLaminate = !!STATE.laminate;

  if (STATE.laminateBase === undefined) {
    // Select the qualifying mesh with the most reconstructed outer-face vertices.
    let best = null;
    raw.forEach((part, i) => {
      const base = analyzeThinShell(part.geometry);
      if (base && (!best || base.topGeometry.attributes.position.count > best.topGeometry.attributes.position.count)) {
        best = base;
        best.partIndex = i;
        best.partName = part.name;
      }
    });
    STATE.laminateBase = best;
  }
  const base = STATE.laminateBase;

  if (base && cfg.enabled) {
    const sum = cfg.mm[0] + cfg.mm[1] + cfg.mm[2];
    const k = cfg.mode === 'real' ? STATE.cadScale : base.thickness / sum;   // Convert file units or thickness fractions to scene units.
    const thicknesses = cfg.mm.map(t => t * k);
    const bounds = [0];
    thicknesses.forEach(t => bounds.push(bounds[bounds.length - 1] + t));
    const total = bounds[bounds.length - 1];
    STATE.laminate = Object.assign({}, base, {
      thicknesses, bounds, total,
      minStep: Math.min(...thicknesses) / 8
    });
    const srcPos = base.topGeometry.attributes.position;
    const srcNor = base.topGeometry.attributes.normal;
    STATE.cadParts = thicknesses.map((t, i) => {
      const geometry = createNormalOffsetShell(base.topGeometry, -bounds[i + 1], -bounds[i]);
      const mid = (bounds[i] + bounds[i + 1]) / 2;
      const midPos = new Float32Array(srcPos.count * 3);
      for (let v = 0; v < srcPos.count; v++) {
        midPos[3 * v] = srcPos.getX(v) - srcNor.getX(v) * mid;
        midPos[3 * v + 1] = srcPos.getY(v) - srcNor.getY(v) * mid;
        midPos[3 * v + 2] = srcPos.getZ(v) - srcNor.getZ(v) * mid;
      }
      const midGeometry = new THREE.BufferGeometry();
      midGeometry.setAttribute('position', new THREE.BufferAttribute(midPos, 3));
      midGeometry.setIndex(base.topGeometry.index);
      midGeometry.computeBoundingBox();
      return {
        id: i, name: LAMINATE_LAYER_DEFAULTS[i].name, geometry, midGeometry,
        thickness: t, thicknessCad: t / STATE.cadScale, depthMid: mid
      };
    });
    if (resetLayerConfig || !wasLaminate) STATE.layers = [0, 1, 2].map(makeLaminateLayerConfig);
  } else {
    STATE.laminate = null;
    STATE.cadParts = raw;
    if (resetLayerConfig || wasLaminate) STATE.layers = [];
  }

  STATE.baseGeometry = mergeGeometriesForBounds(raw.map(p => p.geometry));
  STATE.solidVolumeGeometry = STATE.baseGeometry;
  STATE.preset = 'imported';
  STATE.windshieldTransform = null;
  STATE.numLayers = STATE.cadParts.length;
  if (resetLayerConfig) STATE.activeLayerIdx = 0;
  document.getElementById('numLayersInput').value = STATE.cadParts.length;
  document.getElementById('numLayersInput').disabled = true;
  document.getElementById('sliceModeSelect').disabled = true;
  document.getElementById('presetSelect').value = 'windshield';
  document.getElementById('equationBar').classList.add('hidden');
  updateLaminateBar();
  rebuildAll();
}

function updateLaminateBar() {
  const bar = document.getElementById('laminateBar');
  const base = STATE.laminateBase;
  const show = STATE.preset === 'imported' && !!base;
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  const cfg = STATE.laminateCfg;
  const unit = STATE.cadUnit;
  const f = (v) => (v / STATE.cadScale).toFixed(2);
  const ignored = STATE.cadRawParts.length - 1;
  let text = `CAD thickness: ${f(base.thickness)} ${unit}`;
  if (STATE.laminate) {
    const L = STATE.laminate;
    text += ` → layers ${L.thicknesses.map(f).join(' / ')} ${unit} (total ${f(L.total)})`;
  } else {
    text += ' · layer separation off: one layer per mesh';
  }
  if (ignored > 0) text += ` · ${ignored} unused auxiliary mesh(es)`;
  document.getElementById('lamInfo').textContent = text;
  document.getElementById('lamEnable').checked = cfg.enabled;
  document.getElementById('lamMode').value = cfg.mode;
  ['lamT0', 'lamT1', 'lamT2'].forEach((id, i) => {
    document.getElementById(id).value = cfg.mm[i];
    document.getElementById(id).disabled = !cfg.enabled;
  });
  document.getElementById('lamMode').disabled = !cfg.enabled;
  document.getElementById('lamSnell').checked = cfg.snell;
  document.getElementById('lamSnell').disabled = !cfg.enabled;
}

// Render laminate layers and extract arcs from their mid-surfaces.
function sliceLaminateLayers() {
  const L = STATE.laminate;
  const axis = STATE.sliceAxis;
  const n = STATE.cadParts.length;
  initLayersConfig(n);
  STATE.extractedArcs = [];

  STATE.cadParts.forEach((part, i) => {
    const layerCfg = STATE.layers[i];
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(layerCfg.color),
      transparent: true,
      opacity: layerCfg.opacity,
      roughness: 0.16,
      metalness: 0.02,
      transmission: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.userData.cadPartIndex = i;
    // Separate layers along the thickness direction for inspection.
    const shift = STATE.explode ? ((n - 1) / 2 - i) * 0.10 : 0;
    mesh.position.addScaledVector(L.m, shift);
    layersGroup.add(mesh);

    const bb = part.midGeometry.boundingBox;
    const midCoord = (bb.min[axis] + bb.max[axis]) * 0.5;
    const segments = intersectMeshWithPlane(part.midGeometry, axis, midCoord);
    const curves = chainSegmentsIntoPolylines(segments);
    const layerArcs = [];
    for (const curve of curves) {
      const arcs = fitCircularArcs(curve, axis, midCoord, 0.012);
      layerArcs.push(...arcs);
      for (const arc of arcs) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(arc.points3D),
          new THREE.LineBasicMaterial({ color: i === STATE.activeLayerIdx ? 0xffffff : 0x34d399 })
        );
        line.position.addScaledVector(L.m, shift);
        arcsGroup.add(line);
      }
    }
    STATE.extractedArcs.push({
      layer: i + 1, name: layerCfg.name, axis, coord: midCoord, arcs: layerArcs,
      thicknessCad: part.thicknessCad, unit: STATE.cadUnit
    });
  });

  const activeArcs = STATE.extractedArcs[STATE.activeLayerIdx]?.arcs.length || 0;
  document.getElementById('hudArcCount').textContent =
    `${activeArcs} arcs (total: ${STATE.extractedArcs.reduce((a, b) => a + b.arcs.length, 0)})`;
}

// Join segments at either end to form open or closed polylines.
// Use a tight tolerance so adjacent thin layers stay distinct.
function chainSegmentsIntoPolylines(segments, tol = 1e-6) {
  const tol2 = tol * tol;
  const used = new Array(segments.length).fill(false);
  const curves = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const line = [segments[i][0], segments[i][1]];
    let grew = true;
    while (grew) {
      grew = false;
      const head = line[0], tail = line[line.length - 1];
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        const a = segments[j][0], b = segments[j][1];
        if (tail.distanceToSquared(a) < tol2) { line.push(b); }
        else if (tail.distanceToSquared(b) < tol2) { line.push(a); }
        else if (head.distanceToSquared(b) < tol2) { line.unshift(a); }
        else if (head.distanceToSquared(a) < tol2) { line.unshift(b); }
        else continue;
        used[j] = true;
        grew = true;
        break;
      }
    }
    if (line.length >= 3) curves.push(line);
  }
  return curves;
}

// Optical path along a diffraction grid column through the laminate.
// Locate the outer-face crossing explicitly when a coarse grid
// would skip a layer. Estimate each chord from local incidence.
function sampleLaminateOpticalPath(u, v, scope) {
  const L = STATE.laminate;
  const axis = STATE.sliceAxis;
  const pos = new THREE.Vector3();
  const at = (w) => {
    if (axis === 'x') pos.set(w, u, v);
    else if (axis === 'y') pos.set(u, w, v);
    else pos.set(u, v, w);
    return pos;
  };
  const samples = 64, wMin = -1.05, wMax = 1.05, dw = (wMax - wMin) / samples;
  let w0 = 0, w1 = 0, d0 = NaN, found = false;
  for (let s = 0; s <= samples; s++) {
    const w = wMin + s * dw;
    const d = laminateDepthAt(at(w));
    if (!Number.isNaN(d) && !Number.isNaN(d0) && d * d0 <= 0) { w1 = w; found = true; break; }
    w0 = w; d0 = d;
  }
  if (!found) return { hit: false, opticalPath: 0, density: 0 };
  for (let it = 0; it < 30; it++) {
    const wm = 0.5 * (w0 + w1);
    const dm = laminateDepthAt(at(wm));
    if (Number.isNaN(dm)) break;
    if (dm * d0 <= 0) w1 = wm; else { w0 = wm; d0 = dm; }
  }
  const normal = new THREE.Vector3();
  const hitPos = at(0.5 * (w0 + w1)).clone();
  if (Number.isNaN(laminateDepthAt(hitPos, normal))) return { hit: false, opticalPath: 0, density: 0 };
  const cosInc = Math.max(0.05, Math.abs(normal[axis]));          // Column incidence relative to the surface.
  const entryIdx = normal[axis] > 0 ? L.thicknesses.length - 1 : 0;   // First layer crossed by a column travelling along the positive axis.

  let opticalPath = 0, crossed = 0;
  const p = new THREE.Vector3();
  for (let i = 0; i < L.thicknesses.length; i++) {
    if (scope === 'layer' && i !== STATE.activeLayerIdx) continue;
    if (scope === 'entry' && i !== entryIdx) continue;
    const layer = STATE.layers[i];
    if (!layer) continue;
    p.copy(hitPos).addScaledVector(normal, -(L.bounds[i] + L.bounds[i + 1]) / 2);
    const field = evalIndexInLayer(layer, p);
    opticalPath += (field.n - 1.0) * (L.thicknesses[i] / cosInc) * 3.2;
    crossed++;
  }
  return { hit: crossed > 0, opticalPath, density: crossed > 0 ? 1.0 : 0 };
}

// Project the central ray onto its plane of incidence.
// Use equal scales to preserve angles in the thickness view.
function drawRefractionZoom() {
  const L = STATE.preset === 'imported' ? STATE.laminate : null;
  document.getElementById('snellCard').classList.toggle('hidden', !L);
  document.getElementById('hudSnellRow').classList.toggle('hidden', !L);
  if (!L) return;

  const canvas = document.getElementById('snellCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const hud = document.getElementById('hudSnell');
  const txt = document.getElementById('snellText');

  if (!STATE.laminateCfg.snell) {
    hud.textContent = 'off · GRIN propagation within layers';
    txt.textContent = 'Interface refraction is off. Rays bend where the refractive index varies within a layer.';
    return;
  }
  const central = centralRayRefraction();
  if (!central) {
    hud.textContent = 'the central ray misses the part';
    txt.textContent = 'The central ray misses the part. Reposition the emitter.';
    return;
  }

  const deg = (a) => (a * 180 / Math.PI).toFixed(1) + '°';
  const { ev, first, last, lateral, dev, opl } = central;
  const unit = STATE.cadUnit;
  const chain = [deg(first.thetaI)].concat(ev.map(e => e.tir ? 'TIR' : deg(e.thetaT)));
  hud.textContent = `${chain.join(' → ')} · shift ${lateral.toFixed(3)} ${unit} · deviation ${dev.toFixed(3)}°`;
  const media = ['air'].concat(ev.map(e => e.to < 0 ? 'air' : `${STATE.layers[e.to].name} (n=${formatIndex(e.tir ? e.n1 : e.n2)})`));
  txt.innerHTML = media.map((m, i) => `${m}: ${chain[i]}`).join(' → ') +
    `<br>Lateral displacement ${lateral.toFixed(3)} ${unit} · exit angular deviation ${dev.toFixed(3)}°` +
    ` · laminate optical path ${opl.toFixed(3)} ${unit}`;

  // Plot tangential distance horizontally and depth vertically.
  const N0 = first.normal;
  const tHat = first.dirIn.clone().addScaledVector(N0, -first.dirIn.dot(N0));
  if (tHat.lengthSq() < 1e-12) tHat.copy(L.eu); else tHat.normalize();
  const P = ev.map(e => ({ x: e.point.clone().sub(first.point).dot(tHat), y: e.depth }));
  const ext = 0.7 * L.total;
  const comp = (d) => ({ a: d.dot(tHat), b: -d.dot(N0) });
  const cin = comp(first.dirIn), cout = comp(last.dirOut);
  const pIn = { x: P[0].x - ext * cin.a, y: P[0].y - ext * cin.b };
  const pOut = { x: P[P.length - 1].x + ext * cout.a, y: P[P.length - 1].y + ext * cout.b };
  const path = [pIn].concat(P, [pOut]);
  // Extend the incident ray to display the lateral offset.
  const tauEnd = Math.abs(cin.b) > 1e-9 ? (pOut.y - P[0].y) / cin.b : 0;
  const pStraight = { x: P[0].x + cin.a * tauEnd, y: pOut.y };

  const xs = path.map(q => q.x).concat([pStraight.x]);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(-0.35 * L.total, pIn.y, pOut.y), yMax = Math.max(1.35 * L.total, pIn.y, pOut.y);
  const pad = 10;
  const sc = Math.min((W - 2 * pad) / Math.max(xMax - xMin, 1e-12), (H - 2 * pad) / (yMax - yMin));
  const X = (x) => W / 2 + (x - (xMin + xMax) / 2) * sc;
  const Y = (y) => pad + (y - yMin) * sc + ((H - 2 * pad) - (yMax - yMin) * sc) / 2;

  ctx.font = '10px ui-monospace, monospace';
  for (let i = 0; i < L.thicknesses.length; i++) {
    const layer = STATE.layers[i];
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = layer.color;
    ctx.fillRect(0, Y(L.bounds[i]), W, Y(L.bounds[i + 1]) - Y(L.bounds[i]));
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#e5e7eb';
    ctx.fillText(`${layer.name}  n=${formatIndex(layer.n0)}`, 4, (Y(L.bounds[i]) + Y(L.bounds[i + 1])) / 2 + 3);
  }
  ctx.fillStyle = '#9ca3af';
  ctx.fillText('air (outside)', 4, Math.max(10, Y(0) - 4));
  ctx.fillText('air (inside)', 4, Math.min(H - 3, Y(L.total) + 11));
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1;
  for (const b of L.bounds) { ctx.beginPath(); ctx.moveTo(0, Y(b)); ctx.lineTo(W, Y(b)); ctx.stroke(); }

  ctx.setLineDash([4, 3]);
  ctx.strokeStyle = '#94a3b8';
  ctx.beginPath(); ctx.moveTo(X(P[0].x), Y(P[0].y)); ctx.lineTo(X(pStraight.x), Y(pStraight.y)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.beginPath();
  path.forEach((q, i) => { if (i === 0) ctx.moveTo(X(q.x), Y(q.y)); else ctx.lineTo(X(q.x), Y(q.y)); });
  ctx.stroke();
  ctx.fillStyle = '#fbbf24';
  for (const q of P) { ctx.beginPath(); ctx.arc(X(q.x), Y(q.y), 2.5, 0, 2 * Math.PI); ctx.fill(); }
}
