// ============================================================================
// 2. ESCENA THREE.JS Y RENDERIZADO 3D
// ============================================================================
const container = document.getElementById('viewportContainer');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);

const camera = new THREE.PerspectiveCamera(45, container.clientWidth / container.clientHeight, 0.05, 50);
camera.position.set(2.6, 2.1, 2.8);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(container.clientWidth, container.clientHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.localClippingEnabled = true;
container.appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;

scene.add(new THREE.AmbientLight(0xffffff, 0.65));
const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.85);
dirLight1.position.set(4, 6, 5);
scene.add(dirLight1);
const dirLight2 = new THREE.DirectionalLight(0x38bdf8, 0.45);
dirLight2.position.set(-4, -3, -4);
scene.add(dirLight2);

const gridHelper = new THREE.GridHelper(4, 16, 0x1e293b, 0x111827);
gridHelper.position.y = -1.2;
scene.add(gridHelper);
const axesHelper = new THREE.AxesHelper(1.3);
scene.add(axesHelper);

const layersGroup = new THREE.Group();
const arcsGroup = new THREE.Group();
const raysGroup = new THREE.Group();
const emitterGroup = new THREE.Group();
scene.add(layersGroup, arcsGroup, raysGroup, emitterGroup);

window.addEventListener('resize', () => {
  camera.aspect = container.clientWidth / container.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(container.clientWidth, container.clientHeight);
});

