// ============================================================================
// 5b. Internal reflections, Fresnel reflectance and image separation
// ============================================================================
function getLocalSurfaceNormal(pos, rayDir) {
  const n = new THREE.Vector3(0, 0, 1);

  if (STATE.preset === 'imported' && STATE.laminate) {
    const outN = new THREE.Vector3();
    if (!Number.isNaN(laminateDepthAt(pos, outN))) {
      n.copy(outN).normalize();
    }
  } else if (STATE.preset === 'windshield' && STATE.windshieldTransform) {
    const tr = STATE.windshieldTransform;
    const rawX = pos.x / tr.scale + tr.center.x;
    const rawY = pos.y / tr.scale + tr.center.y;
    const v = THREE.MathUtils.clamp(rawY / 1.1 + 0.5, 0, 1);
    const widthFactor = 1.0 - 0.18 * v;
    const u = THREE.MathUtils.clamp(rawX / (1.15 * widthFactor), -1, 1);
    // Partial derivatives of evalWindshieldSurface(u, v, offset).
    const dPdu = new THREE.Vector3(1.15 * widthFactor, 0, -0.76 * u);
    const dPdv = new THREE.Vector3(-0.18 * 1.15 * u, 1.1, -0.12 * Math.PI * Math.cos(v * Math.PI) - 0.55);
    n.crossVectors(dPdu, dPdv).normalize();
  } else if (STATE.preset === 'sphere') {
    if (pos.lengthSq() > 1e-8) n.copy(pos).normalize();
  } else if (STATE.preset === 'torus') {
    const major = 0.631;
    const xyLen = Math.hypot(pos.x, pos.y) || 1e-6;
    const cx = (pos.x / xyLen) * major;
    const cy = (pos.y / xyLen) * major;
    n.set(pos.x - cx, pos.y - cy, pos.z).normalize();
  } else if (STATE.preset === 'equation' && STATE.equationTransform) {
    const tr = STATE.equationTransform;
    const x = pos.x / tr.scale + tr.center.x;
    const y = pos.y / tr.scale + tr.center.y;
    const h = 1e-3;
    try {
      const fx = (tr.compiled.evaluate({ x: x + h, y }) - tr.compiled.evaluate({ x: x - h, y })) / (2 * h);
      const fy = (tr.compiled.evaluate({ x, y: y + h }) - tr.compiled.evaluate({ x, y: y - h })) / (2 * h);
      if (Number.isFinite(fx) && Number.isFinite(fy)) {
        n.set(-fx, -fy, 1).normalize();
      }
    } catch (e) {}
  }

  // Orient the normal against the incident ray so cosI is nonnegative.
  if (rayDir && n.dot(rayDir) > 0) {
    n.negate();
  }
  return n;
}

function computeFresnelPowerReflectance(n1, n2, cosI, polRatioP = 0.5) {
  const eta = n1 / n2;
  const sinT2 = eta * eta * Math.max(0, 1 - cosI * cosI);
  if (sinT2 >= 1.0) return 1.0; // Total internal reflection.
  const cosT = Math.sqrt(Math.max(0, 1 - sinT2));

  const denomS = n1 * cosI + n2 * cosT;
  const denomP = n2 * cosI + n1 * cosT;
  const rs = denomS > 1e-9 ? Math.pow((n1 * cosI - n2 * cosT) / denomS, 2) : 0;
  const rp = denomP > 1e-9 ? Math.pow((n2 * cosI - n1 * cosT) / denomP, 2) : 0;

  // Weight p and s with horizontal and vertical field power.
  return polRatioP * rp + (1 - polRatioP) * rs;
}

function getEffectivePComponentWeight() {
  const J = getCascadedJonesState(Math.max(0, STATE.layers.length - 1));
  const Ix = J.Ex_re * J.Ex_re + J.Ex_im * J.Ex_im;
  const Iy = J.Ey_re * J.Ey_re + J.Ey_im * J.Ey_im;
  const tot = Ix + Iy;
  return tot > 1e-9 ? (Ix / tot) : 0.5;
}

function evaluateRayGhostMetrics() {
  const trajs = STATE.rayTrajectories;
  if (!trajs.length) return;

  const pWeight = getEffectivePComponentWeight();
  const gprLimit = STATE.ghostConfig.gprLimitPct / 100;
  const arcminLimit = STATE.ghostConfig.arcminLimit;
  const isLaminate = STATE.preset === 'imported' && !!STATE.laminate;

  // Use the physical thickness-to-radius ratio in the angular estimate.
  // For a 5 mm windshield with a 1200 mm radius, t/R is approximately 0.0042.
  let physicalThicknessOverRadius = 0.0042;
  if (isLaminate && STATE.laminate) {
    const realT_mm = STATE.laminate.total / STATE.cadScale;
    physicalThicknessOverRadius = THREE.MathUtils.clamp(realT_mm / 1200, 0.001, 0.02);
  }

  // Effective wedge compensation from the vertical index gradient.
  let wedgeGradY = 0;
  STATE.layers.forEach(l => {
    if (l.grinType === 'linearY') wedgeGradY += l.alpha;
    else if (l.grinType === 'linearX') wedgeGradY += 0.35 * l.alpha;
  });

  const samples = [];
  let sumGpr = 0;
  let maxArcmin = 0;
  let unsafeCount = 0;
  let sumOptimalWedgeMrad = 0;
  let hitRays = 0;

  for (let idx = 0; idx < trajs.length; idx++) {
    const tr = trajs[idx];
    const pts = tr.pts;
    let entryPt = null, exitPt = null;
    let entryDir = null, exitDir = null;
    let nEntry = 1.5, nExit = 1.5;
    let prevLayer = null;
    const internalInterfaces = [];

    for (let k = 1; k < pts.length; k++) {
      const p = pts[k];
      const layer = getLayerAtPosition(p);
      const segDir = p.clone().sub(pts[k - 1]).normalize();

      if (!prevLayer && layer) {
        entryPt = p.clone();
        entryDir = segDir.clone();
        nEntry = evalIndexInLayer(layer, p).n;
      } else if (prevLayer && layer && prevLayer.id !== layer.id) {
        const nA = evalIndexInLayer(prevLayer, pts[k - 1]).n;
        const nB = evalIndexInLayer(layer, p).n;
        internalInterfaces.push({ pos: p.clone(), dir: segDir.clone(), n1: nA, n2: nB });
      } else if (prevLayer && !layer && entryPt && !exitPt) {
        exitPt = pts[k - 1].clone();
        exitDir = segDir.clone();
        nExit = evalIndexInLayer(prevLayer, pts[k - 1]).n;
      }
      prevLayer = layer;
    }

    if (!entryPt) {
      samples.push({ hit: false, gpr: 0, arcmin: 0, unsafe: false });
      continue;
    }
    hitRays++;

    // 1. Front-face reflectance (air to outer glass).
    const nSurfIn = getLocalSurfaceNormal(entryPt, entryDir);
    const cosI1 = THREE.MathUtils.clamp(-nSurfIn.dot(entryDir), 0.08, 1.0);
    const R_front = computeFresnelPowerReflectance(1.0, nEntry, cosI1, pWeight);

    // 2. Rear-face reflectance (inner glass to air).
    const outP = exitPt || entryPt;
    const outD = exitDir || entryDir;
    const nSurfOut = getLocalSurfaceNormal(outP, outD);
    const cosI2 = THREE.MathUtils.clamp(-nSurfOut.dot(outD), 0.08, 1.0);
    const R_back = computeFresnelPowerReflectance(nExit, 1.0, cosI2, pWeight);

    // 3. Accumulate reflectance at internal interfaces.
    let R_inter = 0;
    for (const iface of internalInterfaces) {
      const nLoc = getLocalSurfaceNormal(iface.pos, iface.dir);
      const cosLoc = THREE.MathUtils.clamp(-nLoc.dot(iface.dir), 0.1, 1.0);
      R_inter += computeFresnelPowerReflectance(iface.n1, iface.n2, cosLoc, pWeight);
    }

    // Estimate the ghost-to-primary power ratio for the transmitted ray.
    const T_front = 1 - R_front;
    const T_back = 1 - R_back;
    const ghostDoubleBounce = (T_front * R_back * R_front * T_back) + (T_front * R_inter * 0.35);
    const primaryTransmitted = Math.max(0.05, T_front * T_back * (1 - R_inter));
    const gpr = ghostDoubleBounce / primaryTransmitted;

    // 4. Ghost angular separation in arcminutes.
    const sinI1 = Math.sqrt(Math.max(0, 1 - cosI1 * cosI1));
    const sinT1 = sinI1 / nEntry;
    const cosT1 = Math.sqrt(Math.max(0.05, 1 - sinT1 * sinT1));
    // Internal optical displacement from two reflections in a curved sheet.
    const geomFactor = (2 * sinT1 * cosT1) / cosI1;
    const indexMismatchFactor = 1 + 2.5 * Math.abs(nExit - nEntry) + 1.5 * R_inter * 100;
    let deltaThetaRad = physicalThicknessOverRadius * geomFactor * indexMismatchFactor;

    // Equivalent wedge angle in radians before compensation.
    // δ_wedge ≈ Δθ / (2 * n_avg)
    const nAvg = 0.5 * (nEntry + nExit);
    const optimalWedgeRad = deltaThetaRad / (2 * nAvg);

    // Apply the gradient-based wedge correction.
    const compensationRad = Math.abs(wedgeGradY) * 0.012;
    deltaThetaRad = Math.max(0, deltaThetaRad - 2 * nAvg * compensationRad);

    const arcmin = (deltaThetaRad * 180 / Math.PI) * 60;
    const unsafe = (gpr > gprLimit) || (arcmin > arcminLimit);

    sumGpr += gpr;
    maxArcmin = Math.max(maxArcmin, arcmin);
    sumOptimalWedgeMrad += optimalWedgeRad * 1000;
    if (unsafe) unsafeCount++;

    samples.push({ hit: true, gpr, arcmin, unsafe });
  }

  const avgGprPct = hitRays > 0 ? (sumGpr / hitRays) * 100 : 0;
  const avgWedgeMrad = hitRays > 0 ? (sumOptimalWedgeMrad / hitRays) : 0;
  const unsafePct = hitRays > 0 ? Math.round((unsafeCount / hitRays) * 100) : 0;

  STATE.ghostMetrics = {
    avgGprPct,
    maxArcmin,
    avgWedgeMrad,
    unsafePct,
    samples
  };

  renderGhostMetricsUI();
}

function renderGhostMetricsUI() {
  const m = STATE.ghostMetrics;
  if (!m) return;

  document.getElementById('ghostGprVal').textContent = `${m.avgGprPct.toFixed(2)}%`;
  document.getElementById('ghostArcminVal').textContent = `${m.maxArcmin.toFixed(1)}'`;
  document.getElementById('ghostWedgeVal').textContent = `${m.avgWedgeMrad.toFixed(2)} mrad`;
  document.getElementById('ghostUnsafePct').textContent = `${m.unsafePct}% above threshold`;

  const badge = document.getElementById('ghostSafetyBadge');
  if (m.unsafePct === 0) {
    badge.textContent = 'WITHIN LIMITS';
    badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold';
  } else if (m.unsafePct < 50) {
    badge.textContent = 'CAUTION';
    badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold';
  } else {
    badge.textContent = 'ABOVE LIMITS';
    badge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 font-bold';
  }

  // Draw the screening map on the emitter grid.
  const canvas = document.getElementById('ghostMapCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const gN = STATE.emitter.gridN;
  const cellW = w / gN;
  const cellH = h / gN;
  const gprLim = STATE.ghostConfig.gprLimitPct;
  const arcLim = STATE.ghostConfig.arcminLimit;

  for (let iy = 0; iy < gN; iy++) {
    for (let ix = 0; ix < gN; ix++) {
      const s = m.samples[iy * gN + ix];
      const px = ix * cellW;
      const py = (gN - 1 - iy) * cellH;

      if (!s || !s.hit) {
        ctx.fillStyle = '#0f172a';
      } else {
        const risk = Math.max((s.gpr * 100) / Math.max(0.1, gprLim), s.arcmin / Math.max(0.5, arcLim));
        if (risk <= 0.75) ctx.fillStyle = 'rgba(16, 185, 129, 0.72)';      // Below threshold
        else if (risk <= 1.0) ctx.fillStyle = 'rgba(245, 158, 11, 0.78)';   // Near threshold
        else ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';                     // Above threshold
      }
      ctx.fillRect(px + 1, py + 1, Math.max(1, cellW - 2), Math.max(1, cellH - 2));

      if (s && s.hit && gN <= 5) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '9px ui-monospace, monospace';
        ctx.fillText(`${s.arcmin.toFixed(1)}'`, px + 4, py + cellH * 0.62);
      }
    }
  }
}
