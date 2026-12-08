// ============================================================================
// 7. Rayleigh–Sommerfeld diffraction across the projected aperture
// ============================================================================
function sampleDoubleRegionOpticalPath(u, v, scope) {
  if (STATE.preset === 'imported' && STATE.laminate) return sampleLaminateOpticalPath(u, v, scope);
  const samples = 28;
  const wMin = -1.05, wMax = 1.05;
  const dw = (wMax - wMin) / samples;
  let opticalPath = 0;
  let hitCount = 0;
  let entryHits = 0;

  for (let s = 0; s < samples; s++) {
    const w = wMin + (s + 0.5) * dw;
    const pos = new THREE.Vector3(u, v, w);
    if (STATE.sliceAxis === 'x') pos.set(w, u, v);
    else if (STATE.sliceAxis === 'y') pos.set(u, w, v);

    const layer = getLayerAtPosition(pos);
    if (layer) {
      if (scope === 'layer' && layer.id !== STATE.activeLayerIdx) continue;
      if (scope === 'entry' && entryHits > 6) continue;
      const field = evalRefractiveIndexAndGrad(pos);
      opticalPath += (field.n - 1.0) * dw * 3.2;
      hitCount++;
      entryHits++;
    }
  }

  return { hit: hitCount > 0, opticalPath, density: Math.min(1.0, hitCount / 6) };
}

function computeAndRenderDiffraction() {
  const N = 52;
  const L = 2.2;
  const dx = L / N;
  const k0 = (2 * Math.PI) / STATE.lambdaNorm;
  const scope = STATE.diffractionScope;

  const U0x_re = new Float32Array(N * N);
  const U0x_im = new Float32Array(N * N);
  const U0y_re = new Float32Array(N * N);
  const U0y_im = new Float32Array(N * N);

  const J_vec = scope === 'layer'
    ? getCascadedJonesState(STATE.activeLayerIdx)
    : getCascadedJonesState(STATE.layers.length - 1);

  const hintEl = document.getElementById('regionHintText');
  if (scope === 'dual') {
    hintEl.textContent = 'Full stack: projected optical path through entry and exit';
  } else if (scope === 'entry') {
    hintEl.textContent = 'Entry region: field from the entrance-side material';
  } else {
    hintEl.textContent = `Cross section: diffraction at the contour of layer ${STATE.activeLayerIdx + 1}`;
  }

  const arcData = STATE.extractedArcs[STATE.activeLayerIdx];
  const arcPts = [];
  if (arcData) {
    for (const arc of arcData.arcs) {
      for (let p = 0; p < arc.points3D.length; p++) arcPts.push(arc.points3D[p]);
    }
  }

  for (let iy = 0; iy < N; iy++) {
    const v = (iy / (N - 1) - 0.5) * L;
    for (let ix = 0; ix < N; ix++) {
      const u = (ix / (N - 1) - 0.5) * L;
      const idx = iy * N + ix;

      const sample = sampleDoubleRegionOpticalPath(u, v, scope);
      let amp = sample.hit ? (0.45 + 0.55 * sample.density) : 0.0;
      let phaseS = k0 * sample.opticalPath;

      if (scope === 'layer' && arcPts.length > 0) {
        const axes2D = STATE.sliceAxis === 'x' ? ['y', 'z'] : STATE.sliceAxis === 'y' ? ['x', 'z'] : ['x', 'y'];
        for (let a = 0; a < arcPts.length; a += 2) {
          const ap = arcPts[a];
          const d2 = (u - ap[axes2D[0]]) ** 2 + (v - ap[axes2D[1]]) ** 2;
          if (d2 < 0.035) {
            amp = Math.max(amp, Math.exp(-d2 / 0.01));
          }
        }
      }

      if (amp <= 1e-4) continue;

      const cosS = Math.cos(phaseS);
      const sinS = Math.sin(phaseS);

      U0x_re[idx] = amp * (cosS * J_vec.Ex_re - sinS * J_vec.Ex_im);
      U0x_im[idx] = amp * (cosS * J_vec.Ex_im + sinS * J_vec.Ex_re);
      U0y_re[idx] = amp * (cosS * J_vec.Ey_re - sinS * J_vec.Ey_im);
      U0y_im[idx] = amp * (cosS * J_vec.Ey_im + sinS * J_vec.Ey_re);
    }
  }

  const zProp = (scope === 'dual' ? 0.55 : 0.35) * (0.22 / STATE.lambdaNorm);
  const regEps2 = 0.02;
  const half = Math.floor(N / 2);
  const inv2Pi = 1 / (2 * Math.PI);

  const K_re = new Float32Array(N * N);
  const K_im = new Float32Array(N * N);

  for (let ky = 0; ky < N; ky++) {
    const dy = (ky - half) * dx;
    for (let kx = 0; kx < N; kx++) {
      const dX = (kx - half) * dx;
      const R2 = dX * dX + dy * dy + zProp * zProp + regEps2;
      const R = Math.sqrt(R2);
      const R3 = R2 * R;

      const a = -zProp / R3;
      const b = (k0 * zProp) / R2;
      const c = Math.cos(k0 * R);
      const d = Math.sin(k0 * R);

      const idx = ky * N + kx;
      K_re[idx] = inv2Pi * (a * c - b * d);
      K_im[idx] = inv2Pi * (a * d + b * c);
    }
  }

  const intensity = new Float32Array(N * N);
  const realWave = new Float32Array(N * N);
  const cosT = Math.cos(STATE.time);
  const sinT = Math.sin(STATE.time);
  let maxI = 1e-9, maxR = 1e-9;
  const kernelRadius = 18;

  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      let ux_r = 0, ux_i = 0, uy_r = 0, uy_i = 0;

      for (let ky = -kernelRadius; ky <= kernelRadius; ky++) {
        const sy = iy - ky;
        if (sy < 0 || sy >= N) continue;
        const kIdxY = (ky + half) * N;

        for (let kx = -kernelRadius; kx <= kernelRadius; kx++) {
          const sx = ix - kx;
          if (sx < 0 || sx >= N) continue;
          const sIdx = sy * N + sx;
          const a_x = U0x_re[sIdx], b_x = U0x_im[sIdx];
          const a_y = U0y_re[sIdx], b_y = U0y_im[sIdx];
          if (a_x === 0 && b_x === 0 && a_y === 0 && b_y === 0) continue;

          const kIdx = kIdxY + (kx + half);
          const kr = K_re[kIdx], ki = K_im[kIdx];

          ux_r += a_x * kr - b_x * ki;
          ux_i += a_x * ki + b_x * kr;
          uy_r += a_y * kr - b_y * ki;
          uy_i += a_y * ki + b_y * kr;
        }
      }

      const outIdx = iy * N + ix;
      const I_val = ux_r * ux_r + ux_i * ux_i + uy_r * uy_r + uy_i * uy_i;
      const domR = (Math.hypot(ux_r, ux_i) >= Math.hypot(uy_r, uy_i)) ? ux_r : uy_r;
      const domI = (Math.hypot(ux_r, ux_i) >= Math.hypot(uy_r, uy_i)) ? ux_i : uy_i;
      const re_t = domR * cosT + domI * sinT;

      intensity[outIdx] = I_val;
      realWave[outIdx] = re_t;
      if (I_val > maxI) maxI = I_val;
      if (Math.abs(re_t) > maxR) maxR = Math.abs(re_t);
    }
  }

  document.getElementById('maxIntensityLabel').textContent = `Max: ${maxI.toFixed(2)}`;
  renderHeatmap('heatmapIntensity', intensity, N, 0, maxI, 'inferno');
  renderHeatmap('heatmapReal', realWave, N, -maxR, maxR, 'diverging');
}

function renderHeatmap(canvasId, data, N, minV, maxV, palette) {
  const canvas = document.getElementById(canvasId);
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const img = ctx.createImageData(w, h);
  const range = (maxV - minV) || 1;

  for (let py = 0; py < h; py++) {
    const iy = Math.min(N - 1, Math.floor((py / h) * N));
    for (let px = 0; px < w; px++) {
      const ix = Math.min(N - 1, Math.floor((px / w) * N));
      const val = (data[iy * N + ix] - minV) / range;
      const t = Math.max(0, Math.min(1, val));

      let r = 0, g = 0, b = 0;
      if (palette === 'inferno') {
        r = Math.min(255, Math.floor(255 * Math.pow(t, 0.52) * 1.38));
        g = Math.min(255, Math.floor(255 * Math.pow(t, 1.42)));
        b = Math.min(255, Math.floor(255 * Math.sin(t * Math.PI) * 0.85 + (t > 0.8 ? (t - 0.8) * 5 * 255 : 0)));
      } else {
        if (t < 0.5) {
          const k = (0.5 - t) * 2;
          r = Math.floor(20 * k);
          g = Math.floor(160 * k);
          b = Math.floor(255 * k);
        } else {
          const k = (t - 0.5) * 2;
          r = Math.floor(255 * k);
          g = Math.floor(180 * k);
          b = Math.floor(30 * k);
        }
      }

      const pIdx = (py * w + px) * 4;
      img.data[pIdx] = r;
      img.data[pIdx + 1] = g;
      img.data[pIdx + 2] = b;
      img.data[pIdx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

