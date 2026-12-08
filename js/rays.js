// ============================================================================
// 5. Numerical GRIN rays: D_s(n(r)D_s r) = ∇n(r)
// ============================================================================
function isPointInsideShape(pos) {
  if (STATE.preset === 'sphere') {
    return pos.lengthSq() <= 0.81;
  }
  if (STATE.preset === 'torus') {
    const major = 0.631;
    const d = Math.hypot(Math.hypot(pos.x, pos.y) - major, pos.z);
    return d <= 0.275;
  }
  if (STATE.preset === 'cup') {
    const r = Math.hypot(pos.x, pos.z);
    if (pos.y < -0.55 || pos.y > 0.55) return false;
    if (pos.y < -0.44) return r <= 0.42;
    const t = (pos.y + 0.55) / 1.1;
    const rOuter = 0.35 + 0.24 * Math.sin(t * Math.PI * 0.7);
    return r <= rOuter && r >= (rOuter - 0.12);
  }
  const geom = STATE.solidVolumeGeometry || STATE.baseGeometry;
  if (!geom) return false;
  const bb = geom.boundingBox;
  return pos.x >= bb.min.x && pos.x <= bb.max.x &&
         pos.y >= bb.min.y && pos.y <= bb.max.y &&
         pos.z >= bb.min.z && pos.z <= bb.max.z;
}

function getLayerAtPosition(pos) {
  if (!STATE.baseGeometry) return null;

  if (STATE.preset === 'imported' && STATE.laminate) {
    const idx = laminateLayerIndexAt(laminateDepthAt(pos));
    return idx < 0 ? null : (STATE.layers[idx] || null);
  }

  if (STATE.preset === 'imported' && STATE.cadParts.length) {
    for (let i = 0; i < STATE.cadParts.length; i++) {
      const bb = STATE.cadParts[i].geometry.boundingBox;
      if (pos.x >= bb.min.x && pos.x <= bb.max.x &&
          pos.y >= bb.min.y && pos.y <= bb.max.y &&
          pos.z >= bb.min.z && pos.z <= bb.max.z) {
        return STATE.layers[i] || null;
      }
    }
    return null;
  }

  const isConformal = STATE.sliceMode === 'conformal';

  if (isConformal && STATE.preset === 'windshield' && STATE.windshieldTransform) {
    const tr = STATE.windshieldTransform;
    const rawX = pos.x / tr.scale + tr.center.x;
    const rawY = pos.y / tr.scale + tr.center.y;
    const rawZ = pos.z / tr.scale + tr.center.z;
    const v = rawY / 1.1 + 0.5;
    if (v < 0 || v > 1) return null;
    const widthFactor = 1.0 - 0.18 * v;
    const u = rawX / (1.15 * widthFactor);
    if (u < -1 || u > 1) return null;
    const baseZ = -0.38 * (u * u) - 0.12 * Math.sin(v * Math.PI) - 0.55 * (v - 0.5);
    const localOffset = rawZ - baseZ;
    const minOffset = -WINDSHIELD_THICKNESS / 2;
    const maxOffset = WINDSHIELD_THICKNESS / 2;
    if (localOffset < minOffset - 1e-4 || localOffset > maxOffset + 1e-4) return null;
    const ratio = (localOffset - minOffset) / WINDSHIELD_THICKNESS;
    const idx = Math.min(STATE.numLayers - 1, Math.max(0, Math.floor(ratio * STATE.numLayers)));
    return STATE.layers[idx] || null;
  }

  if (isConformal && ['sphere', 'torus', 'cup', 'equation'].includes(STATE.preset)) {
    let depth;
    if (STATE.preset === 'sphere') {
      depth = pos.length() - 0.9;
    } else if (STATE.preset === 'torus') {
      const major = 0.631;
      depth = Math.hypot(Math.hypot(pos.x, pos.y) - major, pos.z) - 0.269;
    } else if (STATE.preset === 'equation' && STATE.equationTransform) {
      const tr = STATE.equationTransform;
      const x = pos.x / tr.scale + tr.center.x;
      const y = pos.y / tr.scale + tr.center.y;
      const z = pos.z / tr.scale + tr.center.z;
      const h = 1e-4;
      const f = (xx, yy) => {
        try {
          const value = tr.compiled.evaluate({ x: xx, y: yy });
          return Number.isFinite(value) ? value : NaN;
        } catch (e) { return NaN; }
      };
      const f0 = f(x, y);
      if (!Number.isFinite(f0)) return null;
      const fx = (f(x + h, y) - f(x - h, y)) / (2 * h);
      const fy = (f(x, y + h) - f(x, y - h)) / (2 * h);
      if (!Number.isFinite(fx) || !Number.isFinite(fy)) return null;
      depth = ((z - f0) / Math.sqrt(1 + fx * fx + fy * fy)) * tr.scale;
    } else {
      depth = pos.z;
    }
    const minDepth = -PRESET_SHELL_THICKNESS / 2;
    const ratio = (depth - minDepth) / PRESET_SHELL_THICKNESS;
    if (ratio < 0 || ratio > 1) return null;
    const idx = Math.min(STATE.numLayers - 1, Math.max(0, Math.floor(ratio * STATE.numLayers)));
    return STATE.layers[idx] || null;
  }

  // Planar slicing along X, Y or Z.
  if (!isPointInsideShape(pos)) return null;
  const bb = (STATE.solidVolumeGeometry || STATE.baseGeometry).boundingBox;
  const axis = STATE.sliceAxis;
  const ratio = (pos[axis] - bb.min[axis]) / (bb.max[axis] - bb.min[axis]);
  const idx = Math.min(STATE.numLayers - 1, Math.max(0, Math.floor(ratio * STATE.numLayers)));
  return STATE.layers[idx] || null;
}

function evalRefractiveIndexAndGrad(pos) {
  const layer = getLayerAtPosition(pos);
  if (!layer) {
    return { n: 1.0, grad: new THREE.Vector3(0, 0, 0), inGlass: false };
  }
  return evalIndexInLayer(layer, pos);
}

// Evaluate the same layer index and gradient for ray tracing and diffraction.
function evalIndexInLayer(layer, pos) {
  const n0 = layer.n0;
  const a = layer.alpha;
  let n = n0;
  const grad = new THREE.Vector3(0, 0, 0);

  if (layer.grinType === 'radial') {
    const r2 = pos.x * pos.x + pos.y * pos.y + pos.z * pos.z;
    n = Math.max(1.01, n0 * (1 - a * r2));
    grad.set(-2 * n0 * a * pos.x, -2 * n0 * a * pos.y, -2 * n0 * a * pos.z);
  } else if (layer.grinType === 'linearX') {
    n = Math.max(1.01, n0 + a * pos.x);
    grad.set(a, 0, 0);
  } else if (layer.grinType === 'linearY') {
    n = Math.max(1.01, n0 + a * pos.y);
    grad.set(0, a, 0);
  } else if (layer.grinType === 'linearZ') {
    n = Math.max(1.01, n0 + a * pos.z);
    grad.set(0, 0, a);
  }

  return { n, grad, inGlass: true };
}

function traceAllRays() {
  emitterGroup.clear();
  raysGroup.clear();
  STATE.rayTrajectories = [];

  const { gridN, size, rotX, rotY, dist } = STATE.emitter;
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(rotX),
    THREE.MathUtils.degToRad(rotY),
    0,
    'YXZ'
  );

  const basePos = new THREE.Vector3(0, 0, dist).applyEuler(euler);
  const dir = basePos.clone().negate().normalize();

  const planeGeom = new THREE.PlaneGeometry(size, size);
  const planeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide
  });
  const planeMesh = new THREE.Mesh(planeGeom, planeMat);
  planeMesh.position.copy(basePos);
  planeMesh.lookAt(0, 0, 0);
  emitterGroup.add(planeMesh);

  const wireEdges = new THREE.EdgesGeometry(planeGeom);
  const wireLine = new THREE.LineSegments(wireEdges, new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
  wireLine.position.copy(basePos);
  wireLine.lookAt(0, 0, 0);
  emitterGroup.add(wireLine);

  const right = new THREE.Vector3(1, 0, 0).applyEuler(euler);
  const up = new THREE.Vector3(0, 1, 0).applyEuler(euler);

  const ds = 0.035;
  const maxSteps = 120;
  // Reduce the step near an imported laminate.
  // Use the nominal step size in other geometries.
  const lam = STATE.preset === 'imported' ? STATE.laminate : null;
  const stepCap = lam ? 1500 : maxSteps;
  const maxLen = ds * maxSteps;
  let totalOpticalPath = 0;

  for (let iy = 0; iy < gridN; iy++) {
    for (let ix = 0; ix < gridN; ix++) {
      const u = gridN === 1 ? 0 : ((ix / (gridN - 1)) - 0.5) * size;
      const v = gridN === 1 ? 0 : ((iy / (gridN - 1)) - 0.5) * size;

      const r = basePos.clone().addScaledVector(right, u).addScaledVector(up, v);
      const { n: nInit } = evalRefractiveIndexAndGrad(r);
      const T = dir.clone().multiplyScalar(nInit);

      const pts = [r.clone()];
      const sArr = [0];
      const lArr = [0];
      const events = [];
      let S = 0;
      let len = 0;

      for (let step = 0; step < stepCap; step++) {
        const h = lam ? Math.min(laminateStepSize(r, ds), maxLen - len) : ds;
        const rPrev = lam ? r.clone() : null;
        const k1_r = T.clone().multiplyScalar(1 / evalRefractiveIndexAndGrad(r).n);
        const k1_T = evalRefractiveIndexAndGrad(r).grad;

        const r2 = r.clone().addScaledVector(k1_r, h * 0.5);
        const T2 = T.clone().addScaledVector(k1_T, h * 0.5);
        const k2_r = T2.clone().multiplyScalar(1 / evalRefractiveIndexAndGrad(r2).n);
        const k2_T = evalRefractiveIndexAndGrad(r2).grad;

        const r3 = r.clone().addScaledVector(k2_r, h * 0.5);
        const T3 = T.clone().addScaledVector(k2_T, h * 0.5);
        const k3_r = T3.clone().multiplyScalar(1 / evalRefractiveIndexAndGrad(r3).n);
        const k3_T = evalRefractiveIndexAndGrad(r3).grad;

        const r4 = r.clone().addScaledVector(k3_r, h);
        const T4 = T.clone().addScaledVector(k3_T, h);
        const k4_r = T4.clone().multiplyScalar(1 / evalRefractiveIndexAndGrad(r4).n);
        const k4_T = evalRefractiveIndexAndGrad(r4).grad;

        r.addScaledVector(k1_r, h / 6)
         .addScaledVector(k2_r, h / 3)
         .addScaledVector(k3_r, h / 3)
         .addScaledVector(k4_r, h / 6);

        T.addScaledVector(k1_T, h / 6)
         .addScaledVector(k2_T, h / 3)
         .addScaledVector(k3_T, h / 3)
         .addScaledVector(k4_T, h / 6);

        // Apply interface refraction to the laminate crossing.
        let seg = h;
        let nSeg = 0;
        let hit = null;
        if (lam && STATE.laminateCfg.snell) {
          hit = refractAtLaminateInterface(rPrev, r, T);
          if (hit) { seg = hit.seg; nSeg = hit.n1; events.push(hit); }
        }

        const field = evalRefractiveIndexAndGrad(r);
        T.normalize().multiplyScalar(field.n);

        S += (nSeg > 0 ? nSeg : field.n) * seg;
        len += seg;
        if (hit) {
          hit.S = S; hit.len = len;                 // Accumulated optical path and geometric length at the crossing.
          S += hit.nOut * hit.nudge;                // Account for the small step into the outgoing medium.
          len += hit.nudge;
        }
        pts.push(r.clone());
        sArr.push(S);
        lArr.push(len);

        if (r.length() > 3.2) break;
        if (lam && len >= maxLen - 1e-12) break;
      }

      totalOpticalPath += S;
      STATE.rayTrajectories.push({ pts, sArr, ds, lArr, events });

      const rayGeom = new THREE.BufferGeometry().setFromPoints(pts);
      const isCentral = (ix === Math.floor(gridN / 2) && iy === Math.floor(gridN / 2));
      const rayMat = new THREE.LineBasicMaterial({
        color: isCentral ? 0xfbbf24 : 0x38bdf8,
        transparent: true,
        opacity: isCentral ? 0.95 : 0.45
      });
      raysGroup.add(new THREE.Line(rayGeom, rayMat));

      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.022, 8, 8),
        new THREE.MeshBasicMaterial({ color: isCentral ? 0xfbbf24 : 0x38bdf8 })
      );
      dot.position.copy(pts[0]);
      emitterGroup.add(dot);
    }
  }

  const avgS = STATE.rayTrajectories.length ? (totalOpticalPath / STATE.rayTrajectories.length) : 0;
  document.getElementById('hudOpticalPath').textContent = avgS.toFixed(3);
  drawRayChart();
  drawRefractionZoom();
  evaluateRayGhostMetrics();
}

