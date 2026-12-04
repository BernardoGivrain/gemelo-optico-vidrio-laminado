// ============================================================================
// 1. ESTADO GLOBAL Y VARIABLES NORMALIZADAS
// ============================================================================
const STATE = {
  preset: 'windshield',
  sliceMode: 'conformal', // 'conformal' (parametrización original v1) | 'planar' (cortes X, Y, Z)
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
  windshieldTransform: null,
  equationTransform: null,
  extractedArcs: [],
  rayTrajectories: []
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
        name: STATE.cadParts?.[i]?.name || `Capa ${i + 1}`,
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
      layer.name = STATE.cadParts[i]?.name || `Partición ${i + 1}`;
    });
  } else {
    STATE.layers.forEach((layer, i) => {
      layer.id = i;
      layer.name = `Capa ${i + 1}`;
    });
  }
  if (STATE.activeLayerIdx >= n) STATE.activeLayerIdx = n - 1;
}

