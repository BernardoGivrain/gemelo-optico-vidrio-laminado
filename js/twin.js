// ============================================================================
// 9b. Layer data and digital twin configuration
// ============================================================================
// Two input formats are supported.
// Layer table: refractive index and optional thickness, ordered from the outer to the inner face.
// Saved twin: versioned JSON with a geometry reference, laminate, layer settings,
// emitter, wavelength and reference outputs.
const TWIN_FORMAT = 'gemelo-optico-vidrio-laminado';
const TWIN_PRESETS = ['windshield', 'sphere', 'torus', 'cup', 'equation'];
const GRIN_TYPES = ['radial', 'linearX', 'linearY', 'linearZ', 'uniform'];
const POL_TYPES = ['retarder', 'linear', 'circularR', 'circularL', 'elliptical', 'arbitrary'];

// Keep the precision of imported indices when displaying them.
function formatIndex(v) {
  return Math.abs(v * 100 - Math.round(v * 100)) < 1e-9 ? v.toFixed(2) : String(+v.toFixed(5));
}

function meanOpticalPath() {
  const t = STATE.rayTrajectories;
  if (!t.length) return 0;
  return t.reduce((s, ray) => s + ray.sArr[ray.sArr.length - 1], 0) / t.length;
}

// Central-ray interfaces, lateral offset (CAD units),
// exit deviation (degrees) and optical path within the laminate (CAD units).
function centralRayRefraction() {
  const g = STATE.emitter.gridN, c = Math.floor(g / 2);
  const traj = STATE.rayTrajectories[c * g + c];
  const ev = traj && traj.events ? traj.events : [];
  if (!ev.length) return null;
  const first = ev[0], last = ev[ev.length - 1];
  const delta = last.point.clone().sub(first.point);
  const lateral = delta.clone().addScaledVector(first.dirIn, -delta.dot(first.dirIn)).length() / STATE.cadScale;
  const dev = Math.asin(Math.min(1, first.dirIn.clone().cross(last.dirOut).length())) * 180 / Math.PI;
  const opl = (last.S - first.S) / STATE.cadScale;
  return { ev, first, last, lateral, dev, opl };
}

function setTwinStatus(message, isError) {
  const row = document.getElementById('hudTwinRow');
  const span = document.getElementById('hudTwin');
  row.classList.toggle('hidden', !message);
  span.textContent = message || '';
  span.className = 'font-mono ' + (isError ? 'text-rose-400' : 'text-emerald-300');
  STATE.twinStatus = message ? { message, error: !!isError } : null;
}

// Layer table reader
// Accept commas, semicolons and tabs as delimiters. Skip comment lines starting with #.
// A header requires an index column and can specify optional named fields in any order.
// Headerless layouts: index; index/thickness; name/index/thickness; layer/name/index/thickness.
const LAYER_COLUMN_ALIASES = {
  capa: ['capa', 'layer', 'id', 'no', 'num', 'numero'],
  nombre: ['nombre', 'name', 'material'],
  n: ['n', 'n0', 'indice', 'indice_de_refraccion', 'indice_refraccion', 'index'],
  espesor: ['espesor', 'espesor_mm', 't', 't_mm', 'thickness', 'thickness_mm', 'grosor'],
  perfil: ['perfil', 'grin', 'profile'],
  alpha: ['alpha', 'alfa']
};

function normalizeColumnName(c) {
  return String(c).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function parseLayerTable(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  if (!lines.length) throw new Error('The file contains no data rows.');
  const sep = [';', '\t', ','].find(s => lines[0].includes(s)) || ',';
  const split = (l) => l.split(sep).map(c => c.trim().replace(/^"(.*)"$/, '$1'));
  // Semicolon- and tab-separated tables may use a decimal comma.
  const num = (c) => (c === undefined || c === '') ? undefined : Number(sep === ',' ? c : c.replace(',', '.'));

  const header = split(lines[0]).map(normalizeColumnName);
  const known = (h) => Object.values(LAYER_COLUMN_ALIASES).some(a => a.includes(h));
  let cols = {};
  if (header.some(known)) {
    for (const key of Object.keys(LAYER_COLUMN_ALIASES)) {
      cols[key] = header.findIndex(h => LAYER_COLUMN_ALIASES[key].includes(h));
    }
    if (cols.n < 0) throw new Error('The header must include a refractive index column (n).');
    lines.shift();
    if (!lines.length) throw new Error('The file contains only the header.');
  } else {
    const w = header.length;
    cols = w === 1 ? { n: 0 } : w === 2 ? { n: 0, espesor: 1 } : w === 3 ? { nombre: 0, n: 1, espesor: 2 } : { capa: 0, nombre: 1, n: 2, espesor: 3 };
  }
  const at = (cells, key) => (cols[key] === undefined || cols[key] < 0) ? undefined : cells[cols[key]];
  return lines.map(l => {
    const c = split(l);
    return {
      capa: num(at(c, 'capa')), nombre: at(c, 'nombre'), n: num(at(c, 'n')),
      espesor: num(at(c, 'espesor')), perfil: at(c, 'perfil'), alpha: num(at(c, 'alpha'))
    };
  });
}

// Validate and order rows from a table or a saved twin.
function normalizeLayerRows(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new Error('The file contains no layers.');
  const pick = (obj, keys) => { for (const k of keys) if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k]; return undefined; };
  const rows = raw.map((src, i) => {
    if (src === null || typeof src !== 'object') throw new Error(`row ${i + 1}: expected one record per layer.`);
    const o = {};
    for (const k of Object.keys(src)) o[normalizeColumnName(k)] = src[k];
    const row = {};
    const n = Number(pick(o, LAYER_COLUMN_ALIASES.n));
    if (!Number.isFinite(n) || n < 1 || n > 4) {
      throw new Error(`row ${i + 1}: invalid refractive index (${pick(o, LAYER_COLUMN_ALIASES.n)}); expected a number between 1 and 4.`);
    }
    row.n = n;
    const t = pick(o, LAYER_COLUMN_ALIASES.espesor);
    if (t !== undefined) {
      if (!(Number(t) > 0)) throw new Error(`row ${i + 1}: invalid thickness (${t}); expected a positive value.`);
      row.espesor = Number(t);
    }
    const capa = pick(o, LAYER_COLUMN_ALIASES.capa);
    if (capa !== undefined) row.capa = Number(capa);
    const nombre = pick(o, LAYER_COLUMN_ALIASES.nombre);
    if (nombre !== undefined) row.nombre = String(nombre).slice(0, 60);
    let perfil = pick(o, LAYER_COLUMN_ALIASES.perfil);
    if (perfil !== undefined) {
      perfil = String(perfil).trim();
      if (/^(homog[eé]neo|uniforme)$/i.test(perfil)) perfil = 'uniform';
      const match = GRIN_TYPES.find(g => g.toLowerCase() === perfil.toLowerCase());
      if (!match) throw new Error(`row ${i + 1}: unknown profile "${perfil}" (available: ${GRIN_TYPES.join(', ')}).`);
      row.perfil = match;
      const alpha = Number(pick(o, LAYER_COLUMN_ALIASES.alpha));
      if (Number.isFinite(alpha)) row.alpha = alpha;
    }
    const pol = o.polarizacion;
    if (pol && typeof pol === 'object') {
      if (!POL_TYPES.includes(pol.tipo)) throw new Error(`row ${i + 1}: unknown polarization type "${pol.tipo}".`);
      row.pol = { tipo: pol.tipo, angulo: Number(pol.angulo) || 0, fase: Number(pol.fase) || 0,
                  atenuacion: Number.isFinite(Number(pol.atenuacion)) ? Number(pol.atenuacion) : 1 };
    }
    if (typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color)) row.color = o.color;
    if (Number.isFinite(Number(o.opacidad)) && o.opacidad !== null && o.opacidad !== '') row.opacidad = Math.min(1, Math.max(0, Number(o.opacidad)));
    return row;
  });
  if (rows.every(r => r.capa !== undefined)) {
    const ids = rows.map(r => r.capa);
    const ok = ids.every(v => Number.isInteger(v) && v >= 1 && v <= rows.length) && new Set(ids).size === rows.length;
    if (!ok) throw new Error(`Layer numbers must run from 1 through ${rows.length} without duplicates.`);
    rows.sort((a, b) => a.capa - b.capa);
  }
  return rows;
}

function applyRowToLayer(layer, row) {
  layer.n0 = row.n;
  if (row.nombre) { layer.customName = row.nombre; layer.name = row.nombre; }
  // A supplied index with no explicit profile defines a uniform layer.
  if (row.perfil) {
    layer.grinType = row.perfil;
    if (row.alpha !== undefined) layer.alpha = row.alpha;
  } else {
    layer.grinType = 'uniform';
  }
  if (row.pol) {
    layer.polType = row.pol.tipo;
    layer.polAngle = row.pol.angulo;
    layer.polPhase = row.pol.fase;
    layer.polRatio = row.pol.atenuacion;
  }
  if (row.color) layer.color = row.color;
  if (row.opacidad !== undefined) layer.opacity = row.opacidad;
}

function describeLayers(rows) {
  return `${rows.length} layers · n = ${rows.map(r => formatIndex(r.n)).join(' / ')}`;
}

// Apply layer data to the loaded geometry.
function applyLayerTable(rows, fileName) {
  const notes = [];
  const cfg = STATE.laminateCfg;
  const imported = STATE.preset === 'imported' && STATE.cadRawParts.length > 0;
  let text = describeLayers(rows);

  if (imported && STATE.laminate) {
    if (rows.length !== 3) {
      throw new Error(`The laminate requires three layers (outer glass, PVB, inner glass). Rows supplied: ${rows.length}.`);
    }
    rows.forEach((row, i) => {
      applyRowToLayer(STATE.layers[i], row);
      if (row.espesor !== undefined) cfg.mm[i] = row.espesor;
    });
    if (rows.every(r => r.espesor === undefined)) notes.push('no thickness values supplied: current values retained');
    else text += ` · thicknesses ${cfg.mm.join(' / ')}`;
    setupCadLayers(false);
  } else if (imported) {
    if (rows.length !== STATE.layers.length) {
      throw new Error(`The loaded CAD has ${STATE.layers.length} layer(s). Rows supplied: ${rows.length}.`);
    }
    rows.forEach((row, i) => applyRowToLayer(STATE.layers[i], row));
    if (rows.some(r => r.espesor !== undefined)) notes.push('thickness ignored: each CAD mesh is a layer');
    rebuildAll();
  } else {
    if (rows.length < 2 || rows.length > 24) {
      throw new Error(`Presets accept 2 to 24 layers. Rows supplied: ${rows.length}.`);
    }
    STATE.numLayers = rows.length;
    document.getElementById('numLayersInput').value = rows.length;
    initLayersConfig(rows.length);
    rows.forEach((row, i) => applyRowToLayer(STATE.layers[i], row));
    if (rows.some(r => r.espesor !== undefined)) notes.push('thickness ignored: preset layers have equal thickness');
    rebuildAll();
  }
  const message = `${fileName}: ${text}` + (notes.length ? ` · ${notes.join(' · ')}` : '');
  setTwinStatus(message, false);
  return { ok: true, kind: 'tabla', layers: rows.length, message };
}

// Full twin configuration
function buildTwinConfig() {
  const imported = STATE.preset === 'imported';
  const L = imported ? STATE.laminate : null;
  const cfg = STATE.laminateCfg;
  const r6 = (v) => +v.toFixed(6);
  const deg = (a) => r6(a * 180 / Math.PI);
  const e = STATE.emitter;

  const geometria = imported
    ? Object.assign({ tipo: 'cad', archivo: STATE.cadFileName, unidad: STATE.cadUnit },
        STATE.laminateBase ? { espesor_cad: r6(STATE.laminateBase.thickness / STATE.cadScale) } : {})
    : Object.assign({ tipo: 'preset', preset: STATE.preset },
        STATE.preset === 'equation'
          ? { ecuacion: document.getElementById('eqInput').value, espesor: parseFloat(document.getElementById('eqThick').value) }
          : {});

  const twin = {
    formato: TWIN_FORMAT,
    version: 1,
    geometria,
    seccionado: { modo: STATE.sliceMode, eje: STATE.sliceAxis, num_capas: STATE.layers.length }
  };
  if (imported && STATE.laminateBase) {
    twin.laminado = { activo: cfg.enabled, modo: cfg.mode, espesores: cfg.mm.slice(), snell: cfg.snell };
  }
  twin.capas = STATE.layers.map((l, i) => Object.assign(
    { capa: i + 1, nombre: l.name, n: l.n0 },
    L ? { espesor: cfg.mm[i], espesor_modelo: r6(L.thicknesses[i] / STATE.cadScale), unidad_espesor: STATE.cadUnit } : {},
    {
      perfil: l.grinType, alpha: l.alpha,
      polarizacion: { tipo: l.polType, angulo: l.polAngle, fase: l.polPhase, atenuacion: l.polRatio },
      color: l.color, opacidad: l.opacity
    }
  ));
  twin.emisor = { rejilla: e.gridN, apertura: e.size, pitch: e.rotX, yaw: e.rotY, distancia: e.dist, polarizacion: e.pol };
  twin.onda = { lambda: STATE.lambdaNorm, ambito_difraccion: STATE.diffractionScope };

  const res = { camino_optico_medio: r6(meanOpticalPath()), rayos: STATE.rayTrajectories.length };
  const c = centralRayRefraction();
  if (c) {
    const medium = (idx) => idx < 0 ? 'air' : STATE.layers[idx].name;
    res.rayo_central = {
      interfaces: c.ev.map(ev => ({
        de: medium(ev.from), a: medium(ev.to), n1: r6(ev.n1), n2: r6(ev.n2),
        incidencia_deg: deg(ev.thetaI), refraccion_deg: ev.tir ? null : deg(ev.thetaT), reflexion_total: ev.tir
      })),
      desplazamiento_lateral: r6(c.lateral),
      camino_optico_laminado: r6(c.opl),
      unidad: STATE.cadUnit,
      desviacion_salida_deg: r6(c.dev)
    };
  }
  twin.resultados = res;
  return twin;
}

// Reflect the restored state in the UI controls.
function syncControlsFromState() {
  const e = STATE.emitter;
  const set = (id, v) => { document.getElementById(id).value = v; };
  set('rayGridSlider', e.gridN);
  document.getElementById('rayGridVal').textContent = `${e.gridN}×${e.gridN} (${e.gridN ** 2} rays)`;
  set('emitterSizeSlider', e.size);
  document.getElementById('emitterSizeVal').textContent = e.size.toFixed(2);
  set('rotXSlider', e.rotX);
  document.getElementById('rotXVal').textContent = `${e.rotX}°`;
  set('rotYSlider', e.rotY);
  document.getElementById('rotYVal').textContent = `${e.rotY}°`;
  set('emitterDistSlider', e.dist);
  document.getElementById('emitterDistVal').textContent = e.dist.toFixed(2);
  set('emitterPolSelect', e.pol);
  set('lambdaSlider', STATE.lambdaNorm);
  document.getElementById('lambdaVal').textContent = STATE.lambdaNorm.toFixed(2);
  updateWavelengthIndicator();
  set('diffractionScope', STATE.diffractionScope);
  set('sliceModeSelect', STATE.sliceMode);
  document.querySelectorAll('.axis-btn').forEach(b => {
    b.className = b.dataset.axis === STATE.sliceAxis
      ? 'axis-btn px-2 py-0.5 bg-sky-600 text-white font-bold'
      : 'axis-btn px-2 py-0.5 bg-gray-900 text-gray-400 hover:text-white';
  });
}

function applyTwinConfig(twin, fileName) {
  if (twin.version !== 1) throw new Error(`unsupported twin version (${twin.version}).`);
  const geo = twin.geometria || {};
  const rows = normalizeLayerRows(twin.capas);
  const notes = [];
  const cfg = STATE.laminateCfg;
  const lam = twin.laminado && typeof twin.laminado === 'object' ? twin.laminado : null;

  // Validate before modifying the current state.
  if (geo.tipo === 'cad') {
    if (STATE.preset !== 'imported' || !STATE.cadRawParts.length) {
      STATE.pendingTwin = { twin, fileName };
      const message = `${fileName}: twin ready. Use Import CAD to open "${geo.archivo || 'original'}" and restore this case.`;
      setTwinStatus(message, false);
      return { ok: true, kind: 'gemelo', pending: true, message };
    }
    const willLaminate = !!STATE.laminateBase && (lam ? lam.activo !== false : cfg.enabled);
    const expected = willLaminate ? 3 : STATE.cadRawParts.length;
    if (rows.length !== expected) {
      throw new Error(`The twin contains ${rows.length} layer(s). Layers in loaded CAD: ${expected}.`);
    }
    if (geo.archivo && STATE.cadFileName && geo.archivo !== STATE.cadFileName) {
      notes.push(`saved geometry: ${geo.archivo}; loaded geometry: ${STATE.cadFileName}`);
    }
  } else if (geo.tipo === 'preset') {
    if (!TWIN_PRESETS.includes(geo.preset)) throw new Error(`unknown preset (${geo.preset}).`);
    if (rows.length < 2 || rows.length > 24) throw new Error(`Presets accept 2 to 24 layers. Layers in twin: ${rows.length}.`);
  } else {
    throw new Error('geometria.tipo must be "cad" or "preset".');
  }

  // Restore slicing, emitter and wave settings.
  const sec = twin.seccionado || {};
  if (['conformal', 'planar'].includes(sec.modo)) STATE.sliceMode = sec.modo;
  if (['x', 'y', 'z'].includes(sec.eje)) STATE.sliceAxis = sec.eje;
  const em = twin.emisor || {};
  const e = STATE.emitter;
  const take = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) ? v : undefined;
  const grid = take(em.rejilla, 1, 15);
  if (grid !== undefined && Number.isInteger(grid)) e.gridN = grid;
  e.size = take(em.apertura, 0.01, 5) ?? e.size;
  e.rotX = take(em.pitch, -89, 89) ?? e.rotX;
  e.rotY = take(em.yaw, -180, 180) ?? e.rotY;
  e.dist = take(em.distancia, 0.1, 10) ?? e.dist;
  const hasOption = (id, v) => Array.from(document.getElementById(id).options).some(o => o.value === v);
  if (hasOption('emitterPolSelect', em.polarizacion)) e.pol = em.polarizacion;
  const onda = twin.onda || {};
  STATE.lambdaNorm = take(onda.lambda, 0.001, 10) ?? STATE.lambdaNorm;
  if (hasOption('diffractionScope', onda.ambito_difraccion)) STATE.diffractionScope = onda.ambito_difraccion;

  // Restore geometry and layers.
  if (geo.tipo === 'cad') {
    if (lam) {
      cfg.enabled = lam.activo !== false;
      if (lam.modo === 'fit' || lam.modo === 'real') cfg.mode = lam.modo;
      if (Array.isArray(lam.espesores) && lam.espesores.length === 3 && lam.espesores.every(t => Number(t) > 0)) {
        cfg.mm = lam.espesores.map(Number);
      }
      cfg.snell = lam.snell !== false;
    }
    setupCadLayers(true);                       // Initialize the laminate and default layer settings.
    rows.forEach((row, i) => applyRowToLayer(STATE.layers[i], row));
    syncControlsFromState();
    rebuildAll();
  } else {
    STATE.preset = geo.preset;
    document.getElementById('presetSelect').value = geo.preset;
    if (geo.preset === 'equation') {
      if (typeof geo.ecuacion === 'string') document.getElementById('eqInput').value = geo.ecuacion;
      if (Number(geo.espesor) > 0) document.getElementById('eqThick').value = Number(geo.espesor);
    }
    STATE.cadParts = [];
    STATE.layers = [];
    STATE.numLayers = rows.length;
    document.getElementById('numLayersInput').value = rows.length;
    document.getElementById('equationBar').classList.toggle('hidden', geo.preset !== 'equation');
    initLayersConfig(rows.length);
    rows.forEach((row, i) => applyRowToLayer(STATE.layers[i], row));
    syncControlsFromState();
    loadPresetGeometry(geo.preset);             // Rebuild with the restored layer properties.
  }

  // Compare the recalculated mean optical path with the saved value.
  const saved = twin.resultados ? twin.resultados.camino_optico_medio : undefined;
  let delta = null;
  if (typeof saved === 'number' && Number.isFinite(saved)) {
    const now = +meanOpticalPath().toFixed(6);
    delta = now - saved;
    notes.push(`S̄ recalculated ${now.toFixed(6)} vs saved ${saved.toFixed(6)} (Δ = ${delta === 0 ? '0' : delta.toExponential(1)})`);
  }
  const message = `${fileName}: twin restored · ${describeLayers(rows)}` + (notes.length ? ` · ${notes.join(' · ')}` : '');
  setTwinStatus(message, false);
  return { ok: true, kind: 'gemelo', layers: rows.length, delta, message };
}

// Select the layer-table or full-twin loader.
function loadTwinText(text, fileName) {
  STATE.pendingTwin = null;
  const body = text.replace(/^﻿/, '').trim();
  if (!body) throw new Error('The file is empty.');
  if (body[0] === '{' || body[0] === '[') {
    let data;
    try { data = JSON.parse(body); } catch (err) { throw new Error('Invalid JSON: ' + err.message); }
    if (!Array.isArray(data) && data.formato === TWIN_FORMAT) return applyTwinConfig(data, fileName);
    const list = Array.isArray(data) ? data : (data.layers || data.capas);
    if (!Array.isArray(list)) throw new Error('Expected a layer list, an object with a layers array, or a saved twin.');
    return applyLayerTable(normalizeLayerRows(list), fileName);
  }
  return applyLayerTable(normalizeLayerRows(parseLayerTable(body)), fileName);
}

document.getElementById('twinFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    loadTwinText(await file.text(), file.name);
  } catch (err) {
    console.error(err);
    setTwinStatus(`${file.name}: ${err.message}`, true);
    alert('Could not load the data file: ' + (err.message || err));
  } finally {
    e.target.value = '';
  }
});

document.getElementById('saveTwinBtn').addEventListener('click', () => {
  const twin = buildTwinConfig();
  const base = STATE.preset === 'imported'
    ? (STATE.cadFileName || 'cad').replace(/\.[^.]+$/, '')
    : STATE.preset;
  const blob = new Blob([JSON.stringify(twin, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `twin_${base}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

// Export fitted arcs to JSON.
document.getElementById('exportArcsBtn').addEventListener('click', () => {
  const payload = STATE.extractedArcs.map(layer => ({
    capa: layer.layer,
    ...(layer.thicknessCad ? { nombre: layer.name, espesor: +layer.thicknessCad.toFixed(4), unidad_espesor: layer.unit } : {}),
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
  a.download = `section_arcs_${STATE.sliceAxis.toUpperCase()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});
