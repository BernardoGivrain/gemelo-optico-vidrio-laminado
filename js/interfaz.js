// ============================================================================
// 8. GRÁFICA DE TRAYECTORIA r(s) Y CAMINO ÓPTICO S(s)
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

  function plotSeries(getVal, color, scaleY, offsetY, lineWidth = 1.5) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const px = (i / (len - 1)) * (w - 16) + 8;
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
// 9. SINCRONIZACIÓN DE UI Y CONTROLES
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
    b.textContent = `C${i + 1}`;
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
  document.getElementById('layerNVal').textContent = curr.n0.toFixed(2);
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

// Eventos Toolbar
document.getElementById('presetSelect').addEventListener('change', (e) => {
  STATE.preset = e.target.value;
  STATE.cadParts = [];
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

// Eventos Emisor & Rayos
document.getElementById('emitterPolSelect').addEventListener('change', (e) => {
  STATE.emitter.pol = e.target.value;
  drawPolarizationEllipse();
  computeAndRenderDiffraction();
});

document.getElementById('rayGridSlider').addEventListener('input', (e) => {
  STATE.emitter.gridN = parseInt(e.target.value);
  document.getElementById('rayGridVal').textContent = `${STATE.emitter.gridN}×${STATE.emitter.gridN} (${STATE.emitter.gridN ** 2} rayos)`;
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

// Eventos Inspector de Capa
document.getElementById('explodeBtn').addEventListener('click', (e) => {
  STATE.explode = !STATE.explode;
  e.target.textContent = `Separar Capas: ${STATE.explode ? 'ON' : 'OFF'}`;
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

// Exportar Arcos Calculados en JSON
document.getElementById('exportArcsBtn').addEventListener('click', () => {
  const payload = STATE.extractedArcs.map(layer => ({
    capa: layer.layer,
    eje: layer.axis,
    coordenada_corte: +layer.coord.toFixed(4),
    total_arcos: layer.arcs.length,
    arcos: layer.arcs.map(a => ({
      centro_2D: a.center2D.map(v => +v.toFixed(4)),
      radio: a.radius,
      num_puntos: a.points3D.length
    }))
  }));
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `arcos_seccionados_${STATE.sliceAxis.toUpperCase()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

