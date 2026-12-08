// ============================================================================
// 1. Shared state and normalized coordinates
// ============================================================================
const STATE = {
  preset: 'windshield',
  sliceMode: 'conformal', // Conformal shells or planar slices along X, Y or Z.
  sliceAxis: 'z',
  numLayers: 6,
  explode: false,
  activeLayerIdx: 0,
  lambdaNorm: 0.22,
  time: 0,
  isPlaying: false,
  diffractionScope: 'dual', // 'dual' | 'entry' | 'layer'
  emitter: {
    gridN: 4,
    size: 0.85,
    rotX: 18,
    rotY: -12,
    dist: 1.65,
    pol: 'diag'
  },
  layers: [],
  baseGeometry: null,
  solidVolumeGeometry: null,
  cadParts: [],
  cadRawParts: [],          // Normalized source meshes.
  cadScale: 1,              // Scene units per CAD file unit.
  cadUnit: 'mm',
  laminateBase: undefined,  // Thin-shell analysis result, or null for other solids.
  laminate: null,           // Active laminate height field and layer thicknesses.
  laminateCfg: { enabled: true, mm: [2.1, 0.76, 2.1], mode: 'fit', snell: true },
  cadFileName: '',          // Source CAD filename referenced by the twin.
  pendingTwin: null,        // Twin configuration awaiting its CAD geometry.
  twinStatus: null,         // Latest layer-data or twin import status.
  windshieldTransform: null,
  equationTransform: null,
  extractedArcs: [],
  rayTrajectories: [],
  ghostConfig: {
    gprLimitPct: 4.5,
    arcminLimit: 15.0
  },
  ghostMetrics: null
};

function getLayerColor(i, total) {
  const hue = (i * (360 / Math.max(total, 1)) + 195) % 360;
  const color = new THREE.Color().setHSL(hue / 360, 0.78, 0.55);
  return '#' + color.getHexString();
}

function initLayersConfig(n) {
  const old = STATE.layers;
  STATE.layers = [];
  for (let i = 0; i < n; i++) {
    if (old[i]) {
      STATE.layers.push(old[i]);
    } else {
      STATE.layers.push({
        id: i,
        name: STATE.cadParts?.[i]?.name || `Layer ${i + 1}`,
        color: getLayerColor(i, n),
        opacity: 0.42,
        n0: +(1.48 + (i % 3) * 0.14).toFixed(2),
        grinType: 'radial',
        alpha: 0.18,
        polType: 'retarder',
        polAngle: (i * 20) % 180,
        polPhase: 45,
        polRatio: 1.0
      });
    }
  }
  if (STATE.preset === 'imported' && STATE.cadParts.length) {
    STATE.layers.forEach((layer, i) => {
      layer.id = i;
      layer.name = STATE.cadParts[i]?.name || `Part ${i + 1}`;
    });
  } else {
    STATE.layers.forEach((layer, i) => {
      layer.id = i;
      layer.name = `Layer ${i + 1}`;
    });
  }
  // Use the name supplied in the layer data when available.
  STATE.layers.forEach(layer => { if (layer.customName) layer.name = layer.customName; });
  if (STATE.activeLayerIdx >= n) STATE.activeLayerIdx = n - 1;
}

