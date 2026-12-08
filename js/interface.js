// ============================================================================
// 8. Ray trajectory and optical path chart
// ============================================================================
function drawRayChart() {
  const canvas = document.getElementById('rayChartCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!STATE.rayTrajectories.length) return;
  const centralIdx = Math.floor(STATE.rayTrajectories.length / 2);
  const traj = STATE.rayTrajectories[centralIdx];
  const pts = traj.pts;
  const sArr = traj.sArr;
  const len = pts.length;
  if (len < 2) return;

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
  ctx.stroke();

  const maxS = sArr[len - 1] || 1;
  const lArr = traj.lArr;
  const maxL = lArr ? lArr[len - 1] : 0;

  function plotSeries(getVal, color, scaleY, offsetY, lineWidth = 1.5) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const px = (maxL > 0 ? lArr[i] / maxL : i / (len - 1)) * (w - 16) + 8;
      const py = offsetY - getVal(i) * scaleY;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  plotSeries(i => pts[i].x, '#fb7185', h * 0.25, h * 0.5);
  plotSeries(i => pts[i].y, '#34d399', h * 0.25, h * 0.5);
  plotSeries(i => pts[i].z, '#38bdf8', h * 0.25, h * 0.5);
  plotSeries(i => sArr[i] / maxS, '#fcd34d', h * 0.82, h * 0.92, 2.2);
}

// ============================================================================
// 9. UI controls and state synchronization
// ============================================================================
function syncLayerInspectorUI() {
  const sel = document.getElementById('activeLayerSelect');
  sel.innerHTML = '';
  const badges = document.getElementById('layersListBadges');
  badges.innerHTML = '';

  STATE.layers.forEach((l, i) => {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = `${l.name} | n₀=${l.n0} | ${l.polType}`;
    if (i === STATE.activeLayerIdx) opt.selected = true;
    sel.appendChild(opt);

    const b = document.createElement('button');
    b.className = `px-2 py-0.5 rounded text-[10px] font-mono border ${i === STATE.activeLayerIdx ? 'border-white font-bold' : 'border-gray-700 opacity-80'}`;
    b.style.backgroundColor = l.color + '44';
    b.style.color = '#fff';
    b.textContent = `L${i + 1}`;
    b.onclick = () => {
      STATE.activeLayerIdx = i;
      syncLayerInspectorUI();
      sliceGeometryAndFitArcs();
      drawPolarizationEllipse();
      computeAndRenderDiffraction();
    };
    badges.appendChild(b);
  });

  const curr = STATE.layers[STATE.activeLayerIdx];
  if (!curr) return;
  document.getElementById('layerColorInput').value = curr.color;
  document.getElementById('layerOpacityInput').value = curr.opacity;
  document.getElementById('layerNInput').value = curr.n0;
  document.getElementById('layerNVal').textContent = formatIndex(curr.n0);
  document.getElementById('layerGrinType').value = curr.grinType;
  document.getElementById('layerAlphaInput').value = curr.alpha;
  document.getElementById('layerAlphaVal').textContent = curr.alpha.toFixed(2);
  document.getElementById('layerPolType').value = curr.polType;
  document.getElementById('polAngleInput').value = curr.polAngle;
  document.getElementById('polAngleVal').textContent = `${curr.polAngle}°`;
  document.getElementById('polPhaseInput').value = curr.polPhase;
  document.getElementById('polPhaseVal').textContent = `${curr.polPhase}°`;
  document.getElementById('polRatioInput').value = curr.polRatio;
  document.getElementById('polRatioVal').textContent = curr.polRatio.toFixed(2);

  const isCirc = curr.polType === 'circularR' || curr.polType === 'circularL';
  const isLin = curr.polType === 'linear';
  document.getElementById('polAngleRow').classList.toggle('opacity-40', isCirc);
  document.getElementById('polPhaseRow').classList.toggle('opacity-40', isCirc || isLin);
  document.getElementById('polRatioRow').classList.toggle('opacity-40', isCirc || isLin);
}

function updateWavelengthIndicator() {
  const t = (STATE.lambdaNorm - 0.06) / (0.60 - 0.06);
  const hue = Math.round(270 * (1 - t));
  document.getElementById('wavelengthColorDot').style.backgroundColor = `hsl(${hue}, 90%, 55%)`;
}

function rebuildAll() {
  initLayersConfig(STATE.numLayers);
  syncLayerInspectorUI();
  sliceGeometryAndFitArcs();
  traceAllRays();
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
}

// Toolbar events
document.getElementById('presetSelect').addEventListener('change', (e) => {
  STATE.preset = e.target.value;
  STATE.cadParts = [];
  if (STATE.laminate) setTwinStatus(null);
  STATE.layers = STATE.laminate ? [] : STATE.layers;   // Restore default layers when leaving laminate mode.
  STATE.numLayers = 6;
  document.getElementById('numLayersInput').value = 6;
  document.getElementById('numLayersInput').disabled = false;
  document.getElementById('sliceModeSelect').disabled = false;
  document.getElementById('equationBar').classList.toggle('hidden', STATE.preset !== 'equation');
  loadPresetGeometry(STATE.preset);
});

document.getElementById('applyEqBtn').addEventListener('click', () => loadPresetGeometry('equation'));

document.getElementById('sliceModeSelect').addEventListener('change', (e) => {
  STATE.sliceMode = e.target.value;
  rebuildAll();
});

document.querySelectorAll('.axis-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.axis-btn').forEach(b => {
      b.className = 'axis-btn px-2 py-0.5 bg-gray-900 text-gray-400 hover:text-white';
    });
    btn.className = 'axis-btn px-2 py-0.5 bg-sky-600 text-white font-bold';
    STATE.sliceAxis = btn.dataset.axis;
    rebuildAll();
  });
});

document.getElementById('numLayersInput').addEventListener('change', (e) => {
  STATE.numLayers = Math.max(2, Math.min(24, parseInt(e.target.value) || 6));
  rebuildAll();
});

document.getElementById('lambdaSlider').addEventListener('input', (e) => {
  STATE.lambdaNorm = parseFloat(e.target.value);
  document.getElementById('lambdaVal').textContent = STATE.lambdaNorm.toFixed(2);
  updateWavelengthIndicator();
  computeAndRenderDiffraction();
});

document.getElementById('timeSlider').addEventListener('input', (e) => {
  STATE.time = parseFloat(e.target.value);
  document.getElementById('timeVal').textContent = STATE.time.toFixed(2);
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
});

document.getElementById('playTimeBtn').addEventListener('click', (e) => {
  STATE.isPlaying = !STATE.isPlaying;
  e.target.textContent = STATE.isPlaying ? '⏸ t' : '▶ t';
});

// Emitter and ray controls
document.getElementById('emitterPolSelect').addEventListener('change', (e) => {
  STATE.emitter.pol = e.target.value;
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
  evaluateRayGhostMetrics();
});

document.getElementById('rayGridSlider').addEventListener('input', (e) => {
  STATE.emitter.gridN = parseInt(e.target.value);
  document.getElementById('rayGridVal').textContent = `${STATE.emitter.gridN}×${STATE.emitter.gridN} (${STATE.emitter.gridN ** 2} rays)`;
  traceAllRays();
});

document.getElementById('emitterSizeSlider').addEventListener('input', (e) => {
  STATE.emitter.size = parseFloat(e.target.value);
  document.getElementById('emitterSizeVal').textContent = STATE.emitter.size.toFixed(2);
  traceAllRays();
});

document.getElementById('rotXSlider').addEventListener('input', (e) => {
  STATE.emitter.rotX = parseFloat(e.target.value);
  document.getElementById('rotXVal').textContent = `${STATE.emitter.rotX}°`;
  traceAllRays();
});

document.getElementById('rotYSlider').addEventListener('input', (e) => {
  STATE.emitter.rotY = parseFloat(e.target.value);
  document.getElementById('rotYVal').textContent = `${STATE.emitter.rotY}°`;
  traceAllRays();
});

document.getElementById('emitterDistSlider').addEventListener('input', (e) => {
  STATE.emitter.dist = parseFloat(e.target.value);
  document.getElementById('emitterDistVal').textContent = STATE.emitter.dist.toFixed(2);
  traceAllRays();
});

// Layer inspector events
document.getElementById('explodeBtn').addEventListener('click', (e) => {
  STATE.explode = !STATE.explode;
  e.target.textContent = `Separate layers: ${STATE.explode ? 'ON' : 'OFF'}`;
  sliceGeometryAndFitArcs();
});

document.getElementById('activeLayerSelect').addEventListener('change', (e) => {
  STATE.activeLayerIdx = parseInt(e.target.value);
  syncLayerInspectorUI();
  sliceGeometryAndFitArcs();
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
});

document.getElementById('layerColorInput').addEventListener('input', (e) => {
  STATE.layers[STATE.activeLayerIdx].color = e.target.value;
  syncLayerInspectorUI();
  sliceGeometryAndFitArcs();
});

document.getElementById('layerOpacityInput').addEventListener('input', (e) => {
  STATE.layers[STATE.activeLayerIdx].opacity = parseFloat(e.target.value);
  sliceGeometryAndFitArcs();
});

document.getElementById('layerNInput').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  STATE.layers[STATE.activeLayerIdx].n0 = val;
  document.getElementById('layerNVal').textContent = val.toFixed(2);
  traceAllRays();
  computeAndRenderDiffraction();
});

document.getElementById('layerGrinType').addEventListener('change', (e) => {
  STATE.layers[STATE.activeLayerIdx].grinType = e.target.value;
  traceAllRays();
  computeAndRenderDiffraction();
});

document.getElementById('layerAlphaInput').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  STATE.layers[STATE.activeLayerIdx].alpha = val;
  document.getElementById('layerAlphaVal').textContent = val.toFixed(2);
  traceAllRays();
  computeAndRenderDiffraction();
});

document.getElementById('layerPolType').addEventListener('change', (e) => {
  STATE.layers[STATE.activeLayerIdx].polType = e.target.value;
  syncLayerInspectorUI();
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
});

['polAngleInput', 'polPhaseInput', 'polRatioInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', (e) => {
    const curr = STATE.layers[STATE.activeLayerIdx];
    const val = parseFloat(e.target.value);
    if (id === 'polAngleInput') curr.polAngle = val;
    if (id === 'polPhaseInput') curr.polPhase = val;
    if (id === 'polRatioInput') curr.polRatio = val;
    syncLayerInspectorUI();
    drawPolarizationEllipse();
    computeAndRenderDiffraction();
  });
});

document.getElementById('diffractionScope').addEventListener('change', (e) => {
  STATE.diffractionScope = e.target.value;
  computeAndRenderDiffraction();
});

// Reflection thresholds, index matching and wedge compensation
document.getElementById('ghostGprLimitInput').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  if (val > 0) {
    STATE.ghostConfig.gprLimitPct = val;
    evaluateRayGhostMetrics();
  }
});

document.getElementById('ghostArcminLimitInput').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  if (val > 0) {
    STATE.ghostConfig.arcminLimit = val;
    evaluateRayGhostMetrics();
  }
});

document.getElementById('matchIndexBtn').addEventListener('click', () => {
  const n = STATE.layers.length;
  if (!n) return;
  const beforeGpr = STATE.ghostMetrics ? STATE.ghostMetrics.avgGprPct : 0;

  // Smooth symmetric profile from 1.46 at the surfaces to 1.52 at the centre.
  STATE.layers.forEach((layer, i) => {
    const t = n > 1 ? Math.sin((i / (n - 1)) * Math.PI) : 0.5;
    layer.n0 = +(1.46 + 0.06 * t).toFixed(3);
    if (layer.grinType !== 'uniform') {
      layer.alpha = 0.03;
    }
  });

  syncLayerInspectorUI();
  traceAllRays();
  computeAndRenderDiffraction();

  const afterGpr = STATE.ghostMetrics ? STATE.ghostMetrics.avgGprPct : 0;
  document.getElementById('ghostActionFeedback').textContent =
    `Matched indices (reduced index differences): GPR ${beforeGpr.toFixed(2)}% → ${afterGpr.toFixed(2)}%`;
});

document.getElementById('compensateWedgeBtn').addEventListener('click', () => {
  const n = STATE.layers.length;
  if (!n) return;
  const beforeArc = STATE.ghostMetrics ? STATE.ghostMetrics.maxArcmin : 0;
  const targetWedgeMrad = STATE.ghostMetrics ? STATE.ghostMetrics.avgWedgeMrad : 0.4;

  // Distribute the compensating vertical gradient across the layers.
  const alphaPerLayer = THREE.MathUtils.clamp((targetWedgeMrad * 0.085) / n, 0.02, 0.35);
  STATE.layers.forEach(layer => {
    layer.grinType = 'linearY';
    layer.alpha = +alphaPerLayer.toFixed(3);
    layer.polType = 'retarder';
    layer.polAngle = 0;
    layer.polPhase = 0;
  });

  // Set horizontal polarization to favour the model's p component.
  STATE.emitter.pol = 'horiz';
  document.getElementById('emitterPolSelect').value = 'horiz';

  syncLayerInspectorUI();
  traceAllRays();
  drawPolarizationEllipse();
  computeAndRenderDiffraction();

  const afterArc = STATE.ghostMetrics ? STATE.ghostMetrics.maxArcmin : 0;
  document.getElementById('ghostActionFeedback').textContent =
    `Wedge δ (${targetWedgeMrad.toFixed(2)} mrad) + horizontal polarization: Δθ ${beforeArc.toFixed(1)}' → ${afterArc.toFixed(1)}'`;
});

// Imported laminate controls
function applyLaminateInputs() {
  const cfg = STATE.laminateCfg;
  cfg.enabled = document.getElementById('lamEnable').checked;
  cfg.mode = document.getElementById('lamMode').value;
  cfg.snell = document.getElementById('lamSnell').checked;
  ['lamT0', 'lamT1', 'lamT2'].forEach((id, i) => {
    const val = parseFloat(document.getElementById(id).value);
    if (val > 0) cfg.mm[i] = val;
  });
  if (STATE.preset === 'imported' && STATE.cadRawParts.length) setupCadLayers(false);
}
['lamEnable', 'lamMode', 'lamSnell', 'lamT0', 'lamT1', 'lamT2'].forEach(id => {
  document.getElementById(id).addEventListener('change', applyLaminateInputs);
});

