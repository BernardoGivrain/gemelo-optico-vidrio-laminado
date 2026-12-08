// ============================================================================
// 3. Normalized geometry and CAD import
// ============================================================================
function normalizeGeometry(geom) {
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const center = new THREE.Vector3();
  bb.getCenter(center);
  const size = new THREE.Vector3();
  bb.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 1.8 / maxDim;

  geom.translate(-center.x, -center.y, -center.z);
  geom.scale(scale, scale, scale);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  return geom;
}

const WINDSHIELD_THICKNESS = 0.14;

function evalWindshieldSurface(u, v, offset) {
  const widthFactor = 1.0 - 0.18 * v;
  const x = u * 1.15 * widthFactor;
  const curveZ = -0.38 * (u * u) - 0.12 * Math.sin(v * Math.PI);
  const tiltZ = -0.55 * (v - 0.5);
  const y = (v - 0.5) * 1.1;
  return new THREE.Vector3(x, y, curveZ + tiltZ + offset);
}

function buildWindshieldSolid(offsetLow, offsetHigh, transform = null) {
  const uSegs = 36, vSegs = 20;
  const vertices = [];
  const indices = [];
  const stride = uSegs + 1;
  const surfaceCount = stride * (vSegs + 1);

  for (const offset of [offsetHigh, offsetLow]) {
    for (let iv = 0; iv <= vSegs; iv++) {
      const v = iv / vSegs;
      for (let iu = 0; iu <= uSegs; iu++) {
        const u = (iu / uSegs) * 2 - 1;
        const point = evalWindshieldSurface(u, v, offset);
        if (transform) point.sub(transform.center).multiplyScalar(transform.scale);
        vertices.push(point.x, point.y, point.z);
      }
    }
  }

  const back = surfaceCount;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
      indices.push(back + a, back + d, back + b, back + a, back + c, back + d);
    }
  }

  for (let iu = 0; iu < uSegs; iu++) {
    const bottom = iu;
    indices.push(bottom, back + bottom, back + bottom + 1, bottom, back + bottom + 1, bottom + 1);
    const top = vSegs * stride + iu;
    indices.push(top, top + 1, back + top + 1, top, back + top + 1, back + top);
  }
  for (let iv = 0; iv < vSegs; iv++) {
    const left = iv * stride;
    const leftNext = (iv + 1) * stride;
    indices.push(left, leftNext, back + leftNext, left, back + leftNext, back + left);
    const right = iv * stride + uSegs;
    const rightNext = (iv + 1) * stride + uSegs;
    indices.push(right, back + rightNext, rightNext, right, back + right, back + rightNext);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  return geom;
}

function createWindshieldGeometry() {
  const raw = buildWindshieldSolid(-WINDSHIELD_THICKNESS / 2, WINDSHIELD_THICKNESS / 2);
  raw.computeBoundingBox();
  const center = new THREE.Vector3();
  raw.boundingBox.getCenter(center);
  const size = new THREE.Vector3();
  raw.boundingBox.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const transform = { center, scale: 1.8 / maxDim };
  STATE.windshieldTransform = transform;
  return buildWindshieldSolid(-WINDSHIELD_THICKNESS / 2, WINDSHIELD_THICKNESS / 2, transform);
}

function createWindshieldLayerGeometry(offsetLow, offsetHigh) {
  if (!STATE.windshieldTransform) return null;
  return buildWindshieldSolid(offsetLow, offsetHigh, STATE.windshieldTransform);
}

function getWindshieldContour(offset) {
  const points = [];
  const uSegs = 36, vSegs = 20;
  const push = (u, v) => {
    const p = evalWindshieldSurface(u, v, offset);
    p.sub(STATE.windshieldTransform.center).multiplyScalar(STATE.windshieldTransform.scale);
    points.push(p);
  };
  for (let i = 0; i <= uSegs; i++) push(-1 + 2 * i / uSegs, 0);
  for (let i = 1; i <= vSegs; i++) push(1, i / vSegs);
  for (let i = uSegs - 1; i >= 0; i--) push(-1 + 2 * i / uSegs, 1);
  for (let i = vSegs - 1; i > 0; i--) push(-1, i / vSegs);
  push(-1, 0);
  return points;
}

const PRESET_SHELL_THICKNESS = 0.16;

function createNormalOffsetShell(sourceGeometry, offsetLow, offsetHigh) {
  const source = sourceGeometry.clone();
  if (!source.getAttribute('normal')) source.computeVertexNormals();
  const pos = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const index = source.index ? Array.from(source.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const vertices = new Float32Array(pos.count * 2 * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    const hi = i * 3, lo = (pos.count + i) * 3;
    vertices[hi] = x + nx * offsetHigh;
    vertices[hi + 1] = y + ny * offsetHigh;
    vertices[hi + 2] = z + nz * offsetHigh;
    vertices[lo] = x + nx * offsetLow;
    vertices[lo + 1] = y + ny * offsetLow;
    vertices[lo + 2] = z + nz * offsetLow;
  }
  const indices = [];
  const edgeCounts = new Map();
  const addBoundaryEdge = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const entry = edgeCounts.get(key);
    if (entry) entry.count++;
    else edgeCounts.set(key, { a, b, count: 1 });
  };
  for (let i = 0; i + 2 < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    indices.push(a, b, c, pos.count + a, pos.count + c, pos.count + b);
    addBoundaryEdge(a, b);
    addBoundaryEdge(b, c);
    addBoundaryEdge(c, a);
  }
  for (const edge of edgeCounts.values()) {
    if (edge.count !== 1) continue;
    const a = edge.a, b = edge.b;
    const al = pos.count + a, bl = pos.count + b;
    indices.push(a, al, bl, a, bl, b);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  result.computeBoundingBox();
  return result;
}

function createPresetLayerGeometry(index, total) {
  const low = -PRESET_SHELL_THICKNESS / 2 + index * PRESET_SHELL_THICKNESS / total;
  const high = low + PRESET_SHELL_THICKNESS / total;
  return createNormalOffsetShell(STATE.baseGeometry, low, high);
}

function createCupGeometry() {
  const points = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const r = 0.35 + 0.25 * Math.sin(t * Math.PI * 0.7);
    const y = (t - 0.5) * 1.2;
    points.push(new THREE.Vector2(r, y));
  }
  for (let i = 20; i >= 0; i--) {
    const t = i / 20;
    const r = (0.35 + 0.25 * Math.sin(t * Math.PI * 0.7)) - 0.08;
    const y = (t - 0.5) * 1.2 + 0.06;
    if (y > -0.52) points.push(new THREE.Vector2(Math.max(0.01, r), y));
  }
  points.push(new THREE.Vector2(0.01, -0.52));
  const geom = new THREE.LatheGeometry(points, 40);
  return normalizeGeometry(geom);
}

function createEquationGeometry(exprStr) {
  const compiled = math.compile(exprStr);
  const segs = 48;
  const vertices = [];
  const indices = [];

  for (let iy = 0; iy <= segs; iy++) {
    const y = (iy / segs) * 2 - 1;
    for (let ix = 0; ix <= segs; ix++) {
      const x = (ix / segs) * 2 - 1;
      let z = 0;
      try { z = compiled.evaluate({ x, y }); } catch (e) { z = 0; }
      if (!Number.isFinite(z)) z = 0;
      vertices.push(x, y, z);
    }
  }

  const stride = segs + 1;
  for (let iy = 0; iy < segs; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  const center = new THREE.Vector3();
  geom.boundingBox.getCenter(center);
  const size = new THREE.Vector3();
  geom.boundingBox.getSize(size);
  const scale = 1.8 / (Math.max(size.x, size.y, size.z) || 1);
  STATE.equationTransform = { center, scale, compiled };
  return normalizeGeometry(geom);
}

async function loadPresetGeometry(type) {
  STATE.preset = type;
  STATE.laminate = null;
  STATE.laminateBase = undefined;
  STATE.cadRawParts = [];
  updateLaminateBar();
  STATE.windshieldTransform = null;
  STATE.equationTransform = null;
  document.getElementById('sliceModeSelect').disabled = false;
  document.getElementById('numLayersInput').disabled = false;

  let geom;
  if (type === 'windshield') {
    geom = createWindshieldGeometry();
    STATE.solidVolumeGeometry = geom;
  } else if (type === 'sphere') {
    geom = normalizeGeometry(new THREE.SphereGeometry(1, 42, 32));
    STATE.solidVolumeGeometry = geom;
  } else if (type === 'torus') {
    geom = normalizeGeometry(new THREE.TorusGeometry(0.75, 0.32, 28, 48));
    STATE.solidVolumeGeometry = geom;
  } else if (type === 'cup') {
    geom = createCupGeometry();
    STATE.solidVolumeGeometry = geom;
  } else if (type === 'equation') {
    const eq = document.getElementById('eqInput').value;
    const thick = parseFloat(document.getElementById('eqThick')?.value) || PRESET_SHELL_THICKNESS;
    geom = createEquationGeometry(eq);
    STATE.solidVolumeGeometry = createNormalOffsetShell(geom, -thick / 2, thick / 2);
  }
  STATE.baseGeometry = geom;
  rebuildAll();
}

// CAD import (STEP, IGES and binary STL).
// Each STEP/IGES mesh can define an optical layer.
document.getElementById('cadFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const overlay = document.getElementById('loadingOverlay');
  overlay.classList.remove('hidden');
  document.getElementById('loadingText').textContent = 'Importing CAD parts...';

  try {
    const buffer = await file.arrayBuffer();
    const ext = file.name.split('.').pop().toLowerCase();
    let rawParts = [];

    if (ext === 'stl') {
      rawParts = [{ name: file.name.replace(/\.[^.]+$/, ''), geometry: parseBinaryOrAsciiSTL(buffer) }];
    } else {
      const occt = await occtimportjs();
      const fileBuffer = new Uint8Array(buffer);
      // Use a fine tessellation for millimetre-scale sheets.
      const tessellation = { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0001, angularDeflection: 0.1 };
      const result = ext === 'igs' || ext === 'iges'
        ? occt.ReadIgesFile(fileBuffer, tessellation)
        : occt.ReadStepFile(fileBuffer, tessellation);

      if (!result || result.success === false || !Array.isArray(result.meshes)) {
        throw new Error(result?.error || 'OpenCascade could not read this file.');
      }

      const nodeNames = new Map();
      const visited = new Set();
      function walkCadTree(node, parentName = '') {
        if (!node) return;
        const currentName = node.name || parentName || 'CAD part';
        for (const meshIndex of (node.meshes || [])) {
          if (!visited.has(meshIndex)) {
            visited.add(meshIndex);
            nodeNames.set(meshIndex, currentName);
          }
        }
        for (const child of (node.children || [])) walkCadTree(child, currentName);
      }
      walkCadTree(result.root);

      result.meshes.forEach((mesh, index) => {
        const positions = mesh.attributes?.position?.array;
        if (!positions || positions.length < 9) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        if (mesh.index?.array?.length) geometry.setIndex(mesh.index.array);
        else geometry.setIndex(null);
        if (mesh.attributes?.normal?.array) {
          geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.attributes.normal.array, 3));
        } else {
          geometry.computeVertexNormals();
        }
        geometry.computeBoundingBox();
        const treeName = nodeNames.get(index);
        const featureName = mesh.name || '';
        const partName = treeName && featureName && treeName !== featureName
          ? `${treeName} / ${featureName}`
          : (treeName || featureName || `Part ${rawParts.length + 1}`);
        rawParts.push({
          name: `${partName} [${rawParts.length + 1}]`,
          geometry,
          color: Array.isArray(mesh.color) ? new THREE.Color(mesh.color[0], mesh.color[1], mesh.color[2]) : null,
          sourceMeshIndex: index
        });
      });
    }

    if (!rawParts.length) throw new Error('The file contains no usable solids or meshes.');

    const globalBox = new THREE.Box3();
    rawParts.forEach(part => {
      part.geometry.computeBoundingBox();
      globalBox.union(part.geometry.boundingBox);
    });
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    globalBox.getCenter(center);
    globalBox.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = 1.8 / maxDim;

    rawParts.forEach((part, i) => {
      part.geometry.translate(-center.x, -center.y, -center.z);
      part.geometry.scale(scale, scale, scale);
      part.geometry.computeVertexNormals();
      part.geometry.computeBoundingBox();
      part.id = i;
      part.rayMesh = new THREE.Mesh(
        part.geometry,
        new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
      );
      part.rayMesh.updateMatrixWorld(true);
    });

    STATE.cadRawParts = rawParts;
    STATE.cadFileName = file.name;
    STATE.cadScale = scale;
    STATE.cadUnit = ext === 'stl' ? 'u' : 'mm';     // OpenCascade returns mm. STL does not encode a length unit.
    STATE.laminateBase = undefined;                  // Repeat the analysis for this file.
    STATE.laminate = null;
    document.getElementById('loadingText').textContent = 'Separating optical layers...';
    setupCadLayers(true);
    if (STATE.pendingTwin) {
      // A saved twin was waiting for its CAD geometry.
      const pending = STATE.pendingTwin;
      STATE.pendingTwin = null;
      try {
        applyTwinConfig(pending.twin, pending.fileName);
      } catch (twinErr) {
        console.error(twinErr);
        setTwinStatus(`${pending.fileName}: ${twinErr.message}`, true);
        alert('Could not apply the twin: ' + twinErr.message);
      }
    } else {
      setTwinStatus(null);                        // Default layers are active.
    }
  } catch (err) {
    console.error(err);
    alert('Could not read the CAD file: ' + (err.message || err));
  } finally {
    overlay.classList.add('hidden');
    e.target.value = '';
  }
});

function mergeGeometriesForBounds(geometries) {
  const positions = [];
  const indices = [];
  let offset = 0;
  geometries.forEach(geom => {
    const pos = geom.attributes.position.array;
    for (let i = 0; i < pos.length; i++) positions.push(pos[i]);
    const idx = geom.index ? geom.index.array : null;
    if (idx) {
      for (let i = 0; i < idx.length; i++) indices.push(idx[i] + offset);
    } else {
      for (let i = 0; i < pos.length / 3; i++) indices.push(offset + i);
    }
    offset += pos.length / 3;
  });
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setIndex(indices);
  merged.computeBoundingBox();
  merged.computeVertexNormals();
  return merged;
}

function parseBinaryOrAsciiSTL(buffer) {
  const dv = new DataView(buffer);
  const triCount = dv.getUint32(80, true);
  const positions = new Float32Array(triCount * 9);
  let offset = 84;
  for (let i = 0; i < triCount; i++) {
    offset += 12;
    for (let v = 0; v < 9; v++) {
      positions[i * 9 + v] = dv.getFloat32(offset, true);
      offset += 4;
    }
    offset += 2;
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geom;
}

// ============================================================================
// 4. Layer slicing and circular arc fitting
// ============================================================================
function sliceGeometryAndFitArcs() {
  layersGroup.clear();
  arcsGroup.clear();
  STATE.extractedArcs = [];

  if (STATE.preset === 'imported' && STATE.cadParts.length) {
    sliceCadPartitions();
    return;
  }

  const geom = STATE.solidVolumeGeometry || STATE.baseGeometry;
  if (!geom) return;

  const n = STATE.numLayers;
  const isConformal = STATE.sliceMode === 'conformal';

  if (isConformal && STATE.preset === 'windshield' && STATE.windshieldTransform) {
    const offsetMin = -WINDSHIELD_THICKNESS / 2;
    const offsetStep = WINDSHIELD_THICKNESS / n;

    for (let i = 0; i < n; i++) {
      const offsetLow = offsetMin + i * offsetStep;
      const offsetHigh = offsetLow + offsetStep;
      const offsetMid = (offsetLow + offsetHigh) * 0.5;
      const layerCfg = STATE.layers[i];
      const layerGeom = createWindshieldLayerGeometry(offsetLow, offsetHigh);
      if (!layerGeom) continue;

      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(layerCfg.color),
        transparent: true,
        opacity: layerCfg.opacity,
        roughness: 0.15,
        metalness: 0.05,
        transmission: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(layerGeom, mat);
      const shift = STATE.explode ? (i - (n - 1) / 2) * 0.10 : 0;
      mesh.position.z += shift;
      layersGroup.add(mesh);

      const contour = getWindshieldContour(offsetMid);
      const arcs = fitCircularArcs(contour, 'z', 0, 0.012);
      for (const arc of arcs) {
        if (arc.points3D.length < 2) continue;
        const arcGeom = new THREE.BufferGeometry().setFromPoints(arc.points3D);
        const arcMat = new THREE.LineBasicMaterial({
          color: i === STATE.activeLayerIdx ? 0xffffff : 0x34d399,
          linewidth: 2
        });
        const line = new THREE.Line(arcGeom, arcMat);
        line.position.z += shift;
        arcsGroup.add(line);
      }

      STATE.extractedArcs.push({
        layer: i + 1,
        axis: 'surface-normal',
        coord: offsetMid,
        arcs
      });
    }
  } else if (isConformal && ['sphere', 'torus', 'cup', 'equation'].includes(STATE.preset)) {
    // Build conformal shells by offsetting the surface along its normal.
    const axis = STATE.sliceAxis;
    const bb = geom.boundingBox;
    const minVal = bb.min[axis];
    const maxVal = bb.max[axis];
    const step = (maxVal - minVal) / n;

    for (let i = 0; i < n; i++) {
      const layerCfg = STATE.layers[i];
      const layerGeom = createPresetLayerGeometry(i, n);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(layerCfg.color),
        transparent: true,
        opacity: layerCfg.opacity,
        roughness: 0.15,
        metalness: 0.05,
        transmission: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(layerGeom, mat);
      if (STATE.explode) {
        const center = new THREE.Vector3();
        geom.boundingBox.getCenter(center);
        const direction = mesh.position.clone().sub(center);
        if (direction.lengthSq() < 1e-8) direction.set(0, 1, 0);
        direction.normalize();
        mesh.position.addScaledVector(direction, (i - (n - 1) / 2) * 0.10);
      }
      layersGroup.add(mesh);

      // Extract arcs on the selected axis.
      const midCoord = minVal + (i + 0.5) * step;
      const segments = intersectMeshWithPlane(layerGeom, axis, midCoord);
      const loops = chainSegmentsIntoLoops(segments);
      const layerArcs = [];
      for (const loop of loops) {
        const arcs = fitCircularArcs(loop, axis, midCoord, 0.012);
        layerArcs.push(...arcs);
        for (const arc of arcs) {
          arcsGroup.add(new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(arc.points3D),
            new THREE.LineBasicMaterial({ color: i === STATE.activeLayerIdx ? 0xffffff : 0x34d399 })
          ));
        }
      }
      STATE.extractedArcs.push({ layer: i + 1, axis, coord: midCoord, arcs: layerArcs });
    }
  } else {
    // Planar slicing along the selected axis.
    const bb = geom.boundingBox;
    const axis = STATE.sliceAxis;
    const minVal = bb.min[axis];
    const maxVal = bb.max[axis];
    const step = (maxVal - minVal) / n;
    const normalVec = new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0
    );

    for (let i = 0; i < n; i++) {
      const cMin = minVal + i * step;
      const cMax = cMin + step;
      const layerCfg = STATE.layers[i];
      const shift = STATE.explode ? (i - (n - 1) / 2) * 0.16 : 0;
      const planeLow = new THREE.Plane(normalVec.clone(), -(cMin + shift));
      const planeHigh = new THREE.Plane(normalVec.clone().negate(), cMax + shift);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(layerCfg.color),
        transparent: true,
        opacity: layerCfg.opacity,
        roughness: 0.15,
        metalness: 0.05,
        transmission: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
        clippingPlanes: [planeLow, planeHigh],
        clipShadows: true
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.position[axis] += shift;
      layersGroup.add(mesh);

      const midCoord = (cMin + cMax) * 0.5;
      const segments = intersectMeshWithPlane(geom, axis, midCoord);
      const loops = chainSegmentsIntoLoops(segments);
      const layerArcs = [];
      for (const loop of loops) {
        const arcs = fitCircularArcs(loop, axis, midCoord, 0.012);
        layerArcs.push(...arcs);
        for (const arc of arcs) {
          const arcGeom = new THREE.BufferGeometry().setFromPoints(arc.points3D);
          const arcMat = new THREE.LineBasicMaterial({
            color: i === STATE.activeLayerIdx ? 0xffffff : 0x34d399,
            linewidth: 2
          });
          const line = new THREE.Line(arcGeom, arcMat);
          line.position[axis] += shift;
          arcsGroup.add(line);
        }
      }
      STATE.extractedArcs.push({ layer: i + 1, axis, coord: midCoord, arcs: layerArcs });
    }
  }

  const activeArcs = STATE.extractedArcs[STATE.activeLayerIdx]?.arcs.length || 0;
  document.getElementById('hudArcCount').textContent = `${activeArcs} arcs (total: ${STATE.extractedArcs.reduce((a, b) => a + b.arcs.length, 0)})`;
}

// Treat each imported partition as an optical layer.
function sliceCadPartitions() {
  if (STATE.laminate) { sliceLaminateLayers(); return; }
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
    let shift = 0;
    if (STATE.explode) {
      const bb = part.geometry.boundingBox;
      const extent = bb.max[axis] - bb.min[axis];
      shift = (i - (n - 1) / 2) * Math.max(0.04, extent * 0.08);
      mesh.position[axis] += shift;
    }
    layersGroup.add(mesh);

    const bb = part.geometry.boundingBox;
    const midCoord = (bb.min[axis] + bb.max[axis]) * 0.5;
    const segments = intersectMeshWithPlane(part.geometry, axis, midCoord);
    const loops = chainSegmentsIntoLoops(segments);
    const layerArcs = [];
    for (const loop of loops) {
      const arcs = fitCircularArcs(loop, axis, midCoord, 0.012);
      layerArcs.push(...arcs);
      for (const arc of arcs) {
        const arcGeom = new THREE.BufferGeometry().setFromPoints(arc.points3D);
        const line = new THREE.Line(
          arcGeom,
          new THREE.LineBasicMaterial({ color: i === STATE.activeLayerIdx ? 0xffffff : 0x34d399 })
        );
        line.position[axis] += shift;
        arcsGroup.add(line);
      }
    }
    STATE.extractedArcs.push({ layer: i + 1, name: layerCfg.name, axis, coord: midCoord, arcs: layerArcs });
  });

  const activeArcs = STATE.extractedArcs[STATE.activeLayerIdx]?.arcs.length || 0;
  document.getElementById('hudArcCount').textContent =
    `${activeArcs} arcs (total: ${STATE.extractedArcs.reduce((a, b) => a + b.arcs.length, 0)})`;
}

function intersectMeshWithPlane(geom, axis, coord) {
  const pos = geom.attributes.position;
  const idx = geom.index;
  const triCount = idx ? idx.count / 3 : pos.count / 3;
  const segments = [];
  const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(pos, i0);
    vB.fromBufferAttribute(pos, i1);
    vC.fromBufferAttribute(pos, i2);

    const dA = vA[axis] - coord;
    const dB = vB[axis] - coord;
    const dC = vC[axis] - coord;

    const pts = [];
    if (dA * dB < 0) pts.push(vA.clone().lerp(vB, dA / (dA - dB)));
    if (dB * dC < 0) pts.push(vB.clone().lerp(vC, dB / (dB - dC)));
    if (dC * dA < 0) pts.push(vC.clone().lerp(vA, dC / (dC - dA)));

    if (pts.length === 2) segments.push([pts[0], pts[1]]);
  }
  return segments;
}

function chainSegmentsIntoLoops(segments) {
  const loops = [];
  const used = new Array(segments.length).fill(false);
  const eps = 1e-4;

  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const loop = [segments[i][0], segments[i][1]];
    let extended = true;

    while (extended) {
      extended = false;
      const tail = loop[loop.length - 1];
      for (let j = 0; j < segments.length; j++) {
        if (used[j]) continue;
        if (tail.distanceToSquared(segments[j][0]) < eps) {
          used[j] = true;
          loop.push(segments[j][1]);
          extended = true;
          break;
        } else if (tail.distanceToSquared(segments[j][1]) < eps) {
          used[j] = true;
          loop.push(segments[j][0]);
          extended = true;
          break;
        }
      }
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

function fitCircularArcs(loop3D, axis, planeCoord, tolerance) {
  const axes2D = axis === 'x' ? ['y', 'z'] : axis === 'y' ? ['x', 'z'] : ['x', 'y'];
  const pts2D = loop3D.map(p => ({ x: p[axes2D[0]], y: p[axes2D[1]], p3: p }));
  const arcs = [];
  let i = 0;

  while (i < pts2D.length - 2) {
    let endIdx = i + 2;
    let bestCircle = circumcircle(pts2D[i], pts2D[i + 1], pts2D[i + 2]);

    while (endIdx + 1 < pts2D.length) {
      const midIdx = Math.floor((i + endIdx + 1) / 2);
      const testCircle = circumcircle(pts2D[i], pts2D[midIdx], pts2D[endIdx + 1]);
      if (!testCircle || testCircle.r > 25) break;

      let maxErr = 0;
      for (let k = i + 1; k <= endIdx; k++) {
        const d = Math.hypot(pts2D[k].x - testCircle.cx, pts2D[k].y - testCircle.cy);
        maxErr = Math.max(maxErr, Math.abs(d - testCircle.r));
      }
      if (maxErr <= tolerance) {
        endIdx++;
        bestCircle = testCircle;
      } else {
        break;
      }
    }

    const slicePts = pts2D.slice(i, endIdx + 1).map(p => p.p3);
    arcs.push({
      center2D: bestCircle ? [bestCircle.cx, bestCircle.cy] : [0, 0],
      radius: bestCircle ? +bestCircle.r.toFixed(4) : Infinity,
      points3D: slicePts
    });
    i = endIdx;
  }
  return arcs;
}

function circumcircle(A, B, C) {
  const D = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
  if (Math.abs(D) < 1e-7) return null;
  const a2 = A.x * A.x + A.y * A.y;
  const b2 = B.x * B.x + B.y * B.y;
  const c2 = C.x * C.x + C.y * C.y;
  const cx = (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / D;
  const cy = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / D;
  return { cx, cy, r: Math.hypot(A.x - cx, A.y - cy) };
}

