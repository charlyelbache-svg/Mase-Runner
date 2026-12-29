import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { makeZombieAssetPaths } from './zombie-assets.js';

// Vite copies files from assets/ to the root of dist/ for the Android bundle.
const ASSET = import.meta.env.PROD ? './' : './assets/';
// Rutas preparadas para el enemigo. Estos FBX no se cargan todavía;
// se activarán cuando integremos el zombi y verifiquemos sus clips.
const ZOMBIE_ASSETS = makeZombieAssetPaths(ASSET);
console.info('[Maze Runner] Rutas del zombi preparadas (sin cargar):', ZOMBIE_ASSETS);
const CELL = 9.6;
const HALF = CELL / 2;
const GRID_RADIUS = 12.25;
const WALL_HEIGHT = 9.2;
const WALL_THICKNESS = 0.82;
const PLAZA_RADIUS = 21.8;
const PLAZA_GATE_HALF_ANGLE = 0.215;
const EXIT_CELL = { x: 0, z: -12 };
const MAP_PADDING = 9;
const PLAYER_RADIUS = 0.98;
const PLAYER_SPEED = 6.2;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const container = document.getElementById('game-container');
const loadingPanel = document.getElementById('loading');
const loadingDetail = document.getElementById('loading-detail');
const errorPanel = document.getElementById('error-panel');
const errorMessage = document.getElementById('error-message');
const minimap = document.getElementById('minimap');
const mapCtx = minimap.getContext('2d');
const joystick = document.getElementById('joystick');
const joystickKnob = document.getElementById('joystick-knob');
const resetCameraButton = document.getElementById('reset-camera');

let scene, camera, renderer, clock;
let playerRoot, playerMixer, runningAction, idleAction, activeAction;
let playerVisual;
let idleClip, runningClip;
const exploredCells = new Set();
const exploredWalls = new Set();
const EXPLORE_RADIUS = CELL * 3.0;
let wallColliders = [];
let wallSegments = [];
let worldCells = [];
let mazeExit = null;
let mapWorldBounds = { minX: -120, maxX: 120, minZ: -120, maxZ: 120 };
let cameraYaw = 0;
let cameraPitch = 0.22;
let cameraDragging = false;
let previousPointer = { x: 0, y: 0 };
let joystickPointer = null;
let joystickVector = { x: 0, y: 0 };
let lastMoveDirection = new THREE.Vector3(0, 0, -1);
let elapsed = 0;
let mapTimer = 0;
let loaded = false;

initScene();
createWorld();
setupControls();
loadCharacters().then(() => {
  loadingPanel.classList.add('hidden');
  loaded = true;
  animate();
}).catch((error) => {
  console.error(error);
  loadingPanel.classList.add('hidden');
  errorMessage.textContent = `No se pudo abrir T-Pose.fbx, Running.fbx o Idle.fbx. ${error?.message || 'Comprueba los nombres y la carpeta assets.'}`;
  errorPanel.classList.remove('hidden');
  // Keep the environment view available even if a model fails to load.
  loaded = true;
  animate();
});

function initScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fc8df);
  scene.fog = new THREE.Fog(0xbad5df, 150, 360);

  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 700);
  camera.position.set(0, 6.5, 10);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  container.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xeaf7ff, 0x72815b, 2.05));
  const sun = new THREE.DirectionalLight(0xfff3d8, 3.0);
  sun.position.set(-75, 115, 55);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -155;
  sun.shadow.camera.right = 155;
  sun.shadow.camera.top = 155;
  sun.shadow.camera.bottom = -155;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 300;
  sun.shadow.bias = -0.00025;
  scene.add(sun);

  clock = new THREE.Clock();
  window.addEventListener('resize', onResize);
}

function loadTiledTexture(relativePath, repeatX, repeatY, maxAnisotropy = 8, colorSpace = THREE.SRGBColorSpace) {
  const texture = new THREE.TextureLoader().load(
    `${ASSET}${relativePath}`,
    undefined,
    undefined,
    (error) => console.error(`No se pudo cargar la textura ${relativePath}`, error)
  );
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), maxAnisotropy);
  return texture;
}

function makeInPlaceClip(sourceClip) {
  if (!sourceClip) return null;
  const clip = sourceClip.clone();
  let correctedTracks = 0;

  // Mixamo FBX runs can contain horizontal root/hip translation. The game already
  // moves the character through the maze, so keep the first X/Z values constant
  // and preserve Y bobbing plus all limb rotations.
  for (const track of clip.tracks) {
    const trackName = track.name.toLowerCase();
    if (!trackName.endsWith('.position') || !/(hips|root)/i.test(trackName)) continue;
    const stride = track.getValueSize();
    if (stride < 3) continue;
    const values = track.values;
    const fixedX = values[0];
    const fixedZ = values[2];
    for (let i = 0; i < values.length; i += stride) {
      values[i] = fixedX;
      values[i + 2] = fixedZ;
    }
    correctedTracks++;
  }

  if (correctedTracks) {
    console.info(`Animación In Place: ${correctedTracks} pista(s) de desplazamiento horizontal neutralizada(s).`);
  } else {
    console.info('Animación sin pista horizontal de raíz; se conserva el clip original.');
  }
  return clip;
}

function createWorld() {
  const groundTexture = loadTiledTexture('textures/ground_dirt_grass.png', 22, 22);
  const groundHeight = loadTiledTexture('textures/ground_dirt_grass_height.png', 22, 22, 4, THREE.NoColorSpace);
  const dryTexture = loadTiledTexture('textures/ground_dry.png', 2.8, 2.8);
  const dryHeight = loadTiledTexture('textures/ground_dry_height.png', 2.8, 2.8, 4, THREE.NoColorSpace);
  const clearingTexture = groundTexture.clone();
  clearingTexture.repeat.set(3.2, 3.2);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(139, 128),
    new THREE.MeshStandardMaterial({
      map: groundTexture, bumpMap: groundHeight, bumpScale: 0.075,
      roughness: 1, color: 0xffffff
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  scene.add(ground);

  const outerGround = new THREE.Mesh(
    new THREE.CircleGeometry(260, 128),
    new THREE.MeshStandardMaterial({ color: 0x7e9864, roughness: 1 })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.13;
  outerGround.receiveShadow = true;
  scene.add(outerGround);

  const cells = generateMazeCells();
  worldCells = [...cells.values()];
  mapWorldBounds = getWorldMapBounds(worldCells);

  // Retain the original textures and mix them with the two new wall variants.
  const wallTexture = loadTiledTexture('textures/wall_stone.png', 2, 2);
  const wallHeight = loadTiledTexture('textures/wall_stone_height.png', 2, 2, 4, THREE.NoColorSpace);
  const darkTexture = loadTiledTexture('textures/wall_stone_dark.png', 2, 2);
  const darkHeight = loadTiledTexture('textures/wall_stone_dark_height.png', 2, 2, 4, THREE.NoColorSpace);
  const mossTexture = loadTiledTexture('textures/wall_stone_moss.png', 2, 2);
  const mossHeight = loadTiledTexture('textures/wall_stone_moss_height.png', 2, 2, 4, THREE.NoColorSpace);

  const wallMaterials = [
    new THREE.MeshStandardMaterial({ map: wallTexture, bumpMap: wallHeight, bumpScale: 0.13, roughness: 0.96, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: darkTexture, bumpMap: darkHeight, bumpScale: 0.15, roughness: 0.98, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: mossTexture, bumpMap: mossHeight, bumpScale: 0.16, roughness: 1, metalness: 0 })
  ];

  const wallGeo = new THREE.BoxGeometry(CELL + .16, WALL_HEIGHT, WALL_THICKNESS);
  const wallGeoRotated = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, CELL + .16);
  const batches = wallMaterials.map(() => ({ horizontal: [], vertical: [] }));

  const addWall = (x, z, horizontal) => {
    const pieces = clipWallToPlaza(x, z, horizontal);
    const variant = wallMaterialVariant(x, z);
    for (const piece of pieces) {
      const length = piece.length;
      if (length < 0.18) continue;
      const halfX = horizontal ? length / 2 : WALL_THICKNESS / 2;
      const halfZ = horizontal ? WALL_THICKNESS / 2 : length / 2;
      const item = { x: piece.x, z: piece.z, length };
      (horizontal ? batches[variant].horizontal : batches[variant].vertical).push(item);
      wallColliders.push({
        minX: -halfX, maxX: halfX, minZ: -halfZ, maxZ: halfZ,
        x: piece.x, z: piece.z, angle: 0
      });
      wallSegments.push({
        x: piece.x, z: piece.z, halfX, halfZ,
        angle: 0, axis: horizontal ? 'x' : 'z', circular: false
      });
    }
  };

  for (const cell of cells.values()) {
    const x = cell.x * CELL;
    const z = cell.z * CELL;
    if (cell.walls.N) addWall(x, z - HALF, true);
    if (cell.walls.E) addWall(x + HALF, z, false);
    // South and west are emitted only on the outside rim, avoiding duplicates.
    if (!cells.has(key(cell.x, cell.z + 1)) && cell.walls.S) addWall(x, z + HALF, true);
    if (!cells.has(key(cell.x - 1, cell.z)) && cell.walls.W) addWall(x - HALF, z, false);
  }

  // Instancing keeps the wall material variants efficient on Android.
  const addWallInstances = (geometry, positions, material, horizontal) => {
    if (!positions.length) return;
    const instances = new THREE.InstancedMesh(geometry, material, positions.length);
    const transform = new THREE.Object3D();
    positions.forEach((item, i) => {
      transform.position.set(item.x, WALL_HEIGHT / 2, item.z);
      const scale = item.length / (CELL + .16);
      transform.scale.set(horizontal ? scale : 1, 1, horizontal ? 1 : scale);
      transform.updateMatrix();
      instances.setMatrixAt(i, transform.matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
    instances.castShadow = true;
    instances.receiveShadow = true;
    instances.computeBoundingSphere();
    scene.add(instances);
  };

  batches.forEach((batch, index) => {
    addWallInstances(wallGeo, batch.horizontal, wallMaterials[index], true);
    addWallInstances(wallGeoRotated, batch.vertical, wallMaterials[index], false);
  });

  // Circular plaza wall uses the original stone, while the adjoining maze walls
  // are clipped to the same radius so both the meshes and colliders meet it.
  addCircularPlazaWall(wallMaterials[0]);

  const clearing = new THREE.Mesh(
    new THREE.CircleGeometry(18.5, 72),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, map: clearingTexture })
  );
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.y = 0.015;
  clearing.receiveShadow = true;
  scene.add(clearing);

  const marker = new THREE.Mesh(
    new THREE.CylinderGeometry(1.25, 1.45, .28, 16),
    new THREE.MeshStandardMaterial({ color: 0xd4c49a, roughness: .9 })
  );
  marker.position.set(0, .14, 0);
  marker.castShadow = true;
  marker.receiveShadow = true;
  scene.add(marker);
  const markerTop = new THREE.Mesh(
    new THREE.CylinderGeometry(.82, .82, .06, 16),
    new THREE.MeshStandardMaterial({ color: 0x57774b, roughness: .8 })
  );
  markerTop.position.set(0, .31, 0);
  scene.add(markerTop);

  createGroundWearPatches(dryTexture, dryHeight, worldCells);
  createWallBaseDetails();
  createExitGate(wallMaterials[0]);
}

function getWorldMapBounds(cells) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const cell of cells) {
    const x = cell.x * CELL;
    const z = cell.z * CELL;
    minX = Math.min(minX, x - HALF);
    maxX = Math.max(maxX, x + HALF);
    minZ = Math.min(minZ, z - HALF);
    maxZ = Math.max(maxZ, z + HALF);
  }
  return { minX, maxX, minZ, maxZ };
}

function wallMaterialVariant(x, z) {
  // Larger, stable regions avoid a noisy patchwork of individual wall blocks.
  const sx = Math.floor((x + 240) / (CELL * 3));
  const sz = Math.floor((z + 240) / (CELL * 3));
  const value = Math.abs(Math.sin(sx * 127.1 + sz * 311.7) * 43758.5453) % 1;
  if (value < 0.48) return 0;
  return value < 0.75 ? 1 : 2;
}

function clipWallToPlaza(x, z, horizontal) {
  const halfLength = (CELL + .16) / 2;
  const fixed = horizontal ? z : x;
  const start = (horizontal ? x : z) - halfLength;
  const end = (horizontal ? x : z) + halfLength;
  const intervals = [];

  if (Math.abs(fixed) >= PLAZA_RADIUS) {
    intervals.push([start, end]);
  } else {
    const inner = Math.sqrt(Math.max(0, PLAZA_RADIUS * PLAZA_RADIUS - fixed * fixed));
    if (start < -inner) intervals.push([start, Math.min(end, -inner)]);
    if (end > inner) intervals.push([Math.max(start, inner), end]);
  }

  return intervals
    .filter(([a, b]) => b - a > .18)
    .map(([a, b]) => {
      const middle = (a + b) / 2;
      return horizontal
        ? { x: middle, z, length: b - a }
        : { x, z: middle, length: b - a };
    });
}

function createGroundWearPatches(dryTexture, dryHeight, cells) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 38, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(.66, 'rgba(255,255,255,.92)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const alphaMap = new THREE.CanvasTexture(canvas);
  alphaMap.colorSpace = THREE.NoColorSpace;

  const material = new THREE.MeshStandardMaterial({
    map: dryTexture, bumpMap: dryHeight, bumpScale: .055,
    alphaMap, transparent: true, opacity: .82,
    depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1
  });
  const candidates = [];
  for (const cell of cells) {
    const x = cell.x * CELL;
    const z = cell.z * CELL;
    if (Math.hypot(x, z) < 28) continue;
    const hash = Math.abs(Math.sin(cell.x * 91.7 + cell.z * 53.3) * 24634.6345) % 1;
    if (hash > .14) continue;
    const jitterX = Math.sin(cell.x * 21.3 + cell.z * 2.7) * 1.4;
    const jitterZ = Math.cos(cell.z * 17.9 - cell.x * 4.1) * 1.4;
    const radius = 2.8 + hash * 2.8;
    candidates.push({ x: x + jitterX, z: z + jitterZ, radius, rotation: hash * Math.PI * 2 });
  }
  if (!candidates.length) return;

  const patchGeometry = new THREE.CircleGeometry(1, 28);
  const patches = new THREE.InstancedMesh(patchGeometry, material, candidates.length);
  const dummy = new THREE.Object3D();
  candidates.forEach((patch, i) => {
    dummy.position.set(patch.x, .008, patch.z);
    dummy.rotation.set(-Math.PI / 2, patch.rotation, 0);
    dummy.scale.set(patch.radius, patch.radius, 1);
    dummy.updateMatrix();
    patches.setMatrixAt(i, dummy.matrix);
  });
  patches.instanceMatrix.needsUpdate = true;
  patches.receiveShadow = true;
  patches.computeBoundingSphere();
  scene.add(patches);
}

function createWallBaseDetails() {
  const rocks = [];
  const plants = [];
  for (let i = 0; i < wallSegments.length; i++) {
    const wall = wallSegments[i];
    if (wall.circular || Math.hypot(wall.x, wall.z) < 27) continue;
    const hash = Math.abs(Math.sin(wall.x * 12.9898 + wall.z * 78.233) * 43758.5453) % 1;
    if (hash > .25) continue;
    const alongSeed = Math.abs(Math.sin(wall.x * 17.17 + wall.z * 43.91) * 19341.713) % 1;
    const sideSeed = Math.abs(Math.sin(wall.x * 31.7 - wall.z * 7.13) * 9321.17) % 1;
    const rotation = Math.abs(Math.sin(wall.x * 3.7 + wall.z * 19.1) * 6217.3) % 1;
    const along = (alongSeed - .5) * (wall.axis === 'x' ? wall.halfX : wall.halfZ) * 1.5;
    const side = sideSeed > .5 ? 1 : -1;
    const offset = (wall.axis === 'x' ? wall.halfZ : wall.halfX) + .34;
    const x = wall.x + (wall.axis === 'x' ? along : side * offset);
    const z = wall.z + (wall.axis === 'z' ? along : side * offset);
    if (hash < .13) plants.push({ x, z, scale: .65 + rotation * .75, rotation: rotation * Math.PI * 2 });
    else rocks.push({ x, z, scale: .65 + rotation * .65, rotation: rotation * Math.PI * 2 });
  }

  if (rocks.length) {
    const geometry = new THREE.DodecahedronGeometry(.34, 0);
    const material = new THREE.MeshStandardMaterial({ color: 0x777568, roughness: 1 });
    const mesh = new THREE.InstancedMesh(geometry, material, rocks.length);
    const dummy = new THREE.Object3D();
    rocks.forEach((item, i) => {
      dummy.position.set(item.x, .22 * item.scale, item.z);
      dummy.rotation.set(item.rotation * .3, item.rotation, item.rotation * .2);
      dummy.scale.set(item.scale, item.scale * .62, item.scale * .86);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }

  if (plants.length) {
    const geometry = new THREE.ConeGeometry(.18, .72, 4);
    const material = new THREE.MeshStandardMaterial({ color: 0x617b3d, roughness: 1 });
    const mesh = new THREE.InstancedMesh(geometry, material, plants.length);
    const dummy = new THREE.Object3D();
    plants.forEach((item, i) => {
      dummy.position.set(item.x, .36 * item.scale, item.z);
      dummy.rotation.set(0, item.rotation, 0);
      dummy.scale.set(item.scale, item.scale, item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}

function createExitGate(stoneMaterial) {
  if (!mazeExit) return;
  const edgeZ = mazeExit.z * CELL - HALF;
  const centerX = mazeExit.x * CELL;
  const pillarMaterial = stoneMaterial;
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0xb49a61, roughness: .82, metalness: .05 });
  const postGeometry = new THREE.BoxGeometry(.86, 8.7, 1.18);
  const trimGeometry = new THREE.BoxGeometry(1.02, .32, 1.34);

  for (const side of [-1, 1]) {
    const x = centerX + side * 4.38;
    const post = new THREE.Mesh(postGeometry, pillarMaterial);
    post.position.set(x, 4.35, edgeZ);
    post.castShadow = true;
    post.receiveShadow = true;
    scene.add(post);

    const cap = new THREE.Mesh(trimGeometry, trimMaterial);
    cap.position.set(x, 8.15, edgeZ);
    cap.castShadow = true;
    scene.add(cap);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.18, .48, 1.42), trimMaterial);
    plinth.position.set(x, .24, edgeZ);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    scene.add(plinth);

    // The physical gate posts participate in the same player/camera collision system.
    wallColliders.push({ minX: -.59, maxX: .59, minZ: -.71, maxZ: .71, x, z: edgeZ, angle: 0 });
  }

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(9.25, .92, 1.28), pillarMaterial);
  lintel.position.set(centerX, 8.75, edgeZ);
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  scene.add(lintel);

  const threshold = new THREE.Mesh(
    new THREE.BoxGeometry(7.75, .18, 2.1),
    new THREE.MeshStandardMaterial({ color: 0x9b927c, roughness: 1 })
  );
  threshold.position.set(centerX, .06, edgeZ + .78);
  threshold.receiveShadow = true;
  scene.add(threshold);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 512;
  signCanvas.height = 128;
  const signCtx = signCanvas.getContext('2d');
  signCtx.fillStyle = '#493827';
  signCtx.fillRect(0, 0, 512, 128);
  signCtx.strokeStyle = '#d4bd82';
  signCtx.lineWidth = 9;
  signCtx.strokeRect(8, 8, 496, 112);
  signCtx.fillStyle = '#f5e5bd';
  signCtx.font = 'bold 72px Georgia, serif';
  signCtx.textAlign = 'center';
  signCtx.textBaseline = 'middle';
  signCtx.fillText('SALIDA', 256, 67);
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6.9, 1.28),
    new THREE.MeshStandardMaterial({ map: signTexture, roughness: .86, metalness: 0 })
  );
  sign.position.set(centerX, 10.05, edgeZ + .68);
  sign.castShadow = true;
  scene.add(sign);

  // Amber stone markers make the gate recognizable without revealing it on the map.
  const beaconMaterial = new THREE.MeshStandardMaterial({
    color: 0xffd27a, emissive: 0x9b5d12, emissiveIntensity: 1.4,
    roughness: .42, metalness: .05
  });
  for (const side of [-1, 1]) {
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(.34, 0), beaconMaterial);
    beacon.position.set(centerX + side * 3.45, 6.9, edgeZ + .12);
    beacon.castShadow = true;
    scene.add(beacon);
  }
}

function key(x, z) { return `${x},${z}`; }


function addCircularPlazaWall(material) {
  const radius = PLAZA_RADIUS;
  const segments = 128;
  const segmentLength = (Math.PI * 2 * radius) / segments;
  const openingHalfAngle = PLAZA_GATE_HALF_ANGLE;
  const geometry = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, 1);
  const instances = [];

  for (let i = 0; i < segments; i++) {
    const angle = (i + 0.5) * Math.PI * 2 / segments;
    const normalized = normalizeAngle(angle);
    const atEastGate = Math.abs(normalized) < openingHalfAngle;
    const atWestGate = Math.abs(Math.abs(normalized) - Math.PI) < openingHalfAngle;
    if (atEastGate || atWestGate) continue;

    const rotationY = -angle;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const length = segmentLength + 0.12;
    instances.push({ x, z, rotationY, length });
    wallColliders.push({
      minX: -WALL_THICKNESS / 2,
      maxX: WALL_THICKNESS / 2,
      minZ: -length / 2,
      maxZ: length / 2,
      x, z, angle: rotationY
    });
    wallSegments.push({
      x, z, halfX: WALL_THICKNESS / 2, halfZ: length / 2,
      angle: rotationY, axis: 'z', circular: true
    });
  }

  const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < instances.length; i++) {
    const item = instances[i];
    dummy.position.set(item.x, WALL_HEIGHT / 2, item.z);
    dummy.rotation.set(0, item.rotationY, 0);
    dummy.scale.set(1, 1, item.length);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  scene.add(mesh);
}

function normalizeAngle(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function generateMazeCells() {
  const cells = new Map();
  const limit = 12;
  for (let z = -limit; z <= limit; z++) {
    for (let x = -limit; x <= limit; x++) {
      if (Math.hypot(x, z) <= GRID_RADIUS) {
        cells.set(key(x, z), { x, z, walls: { N: true, E: true, S: true, W: true }, visited: false });
      }
    }
  }

  const dirs = [
    { dx: 0, dz: -1, wall: 'N', opposite: 'S' },
    { dx: 1, dz: 0, wall: 'E', opposite: 'W' },
    { dx: 0, dz: 1, wall: 'S', opposite: 'N' },
    { dx: -1, dz: 0, wall: 'W', opposite: 'E' }
  ];
  const start = cells.get(key(0, 0));
  const stack = [start];
  start.visited = true;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = dirs.map(d => ({ d, next: cells.get(key(current.x + d.dx, current.z + d.dz)) }))
      .filter(item => item.next && !item.next.visited);
    if (!options.length) { stack.pop(); continue; }
    const chosen = options[Math.floor(Math.random() * options.length)];
    current.walls[chosen.d.wall] = false;
    chosen.next.walls[chosen.d.opposite] = false;
    chosen.next.visited = true;
    stack.push(chosen.next);
  }

  // Two opposite entrances in the central ring remain the only ways out of the plaza.
  const eastGate = cells.get(key(2, 0));
  const westGate = cells.get(key(-2, 0));
  if (eastGate) eastGate.walls.E = false;
  if (westGate) westGate.walls.W = false;
  const eastOutside = cells.get(key(3, 0));
  const westOutside = cells.get(key(-3, 0));
  if (eastOutside) eastOutside.walls.W = false;
  if (westOutside) westOutside.walls.E = false;

  // One outer boundary wall becomes a real, walk-through exit gate.
  mazeExit = cells.get(key(EXIT_CELL.x, EXIT_CELL.z));
  if (mazeExit) mazeExit.walls.N = false;
  return cells;
}

async function loadCharacters() {
  const loader = new FBXLoader();
  loadingDetail.textContent = 'Cargando Swat y sus animaciones';
  const [swatFBX, runningFBX, idleFBX] = await Promise.all([
    loader.loadAsync(`${ASSET}T-Pose.fbx`),
    loader.loadAsync(`${ASSET}Running.fbx`),
    loader.loadAsync(`${ASSET}Idle.fbx`)
  ]);

  if (!swatFBX.children.length) throw new Error('T-Pose.fbx no contiene un modelo 3D visible.');
  runningClip = makeInPlaceClip(runningFBX.animations?.[0] || null);
  idleClip = makeInPlaceClip(idleFBX.animations?.[0] || null);
  if (!runningClip) console.warn('No se encontró una animación dentro de Running.fbx.');
  if (!idleClip) console.warn('No se encontró una animación dentro de Idle.fbx.');

  // T-Pose.fbx is the new Swat body. Running/Idle are used only as animation clips;
  // all three exports use Mixamo bone names, allowing the clips to drive this skeleton.
  const character = swatFBX;
  prepareCharacterModel(character, 1.92);

  playerRoot = new THREE.Group();
  playerRoot.position.set(0, 0, 0);
  playerVisual = new THREE.Group();
  playerVisual.add(character);
  playerVisual.rotation.y = Math.PI;
  playerRoot.add(playerVisual);
  scene.add(playerRoot);

  playerMixer = new THREE.AnimationMixer(character);
  if (idleClip) {
    idleAction = playerMixer.clipAction(idleClip);
    configureLoopingAction(idleAction, 1);
  }
  if (runningClip) {
    runningAction = playerMixer.clipAction(runningClip);
    configureLoopingAction(runningAction, 1.04);
  }
  if (idleAction) { idleAction.play(); activeAction = idleAction; }
  else if (runningAction) { runningAction.play(); activeAction = runningAction; }

  revealNearbyWorld();
}

function prepareCharacterModel(object, targetHeight) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const height = Math.max(.001, bounds.max.y - bounds.min.y);
  const scale = targetHeight / height;
  object.scale.setScalar(scale);
  object.position.y -= bounds.min.y * scale;
  object.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    if (Array.isArray(child.material)) {
      child.material = child.material.map(m => tuneMaterial(m));
    } else if (child.material) {
      child.material = tuneMaterial(child.material);
    }
  });
  object.updateMatrixWorld(true);
}

function tuneMaterial(material) {
  const mat = material.clone();
  if ('roughness' in mat) mat.roughness = Math.max(.58, mat.roughness ?? .8);
  if ('metalness' in mat) mat.metalness = 0;
  return mat;
}

function setupControls() {
  joystick.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    joystickPointer = event.pointerId;
    joystick.setPointerCapture(event.pointerId);
    updateJoystick(event);
  });
  joystick.addEventListener('pointermove', (event) => {
    if (event.pointerId === joystickPointer) { event.preventDefault(); updateJoystick(event); }
  });
  const releaseJoystick = (event) => {
    if (event.pointerId !== joystickPointer) return;
    joystickPointer = null;
    joystickVector = { x: 0, y: 0 };
    joystickKnob.style.transform = 'translate(0px, 0px)';
  };
  joystick.addEventListener('pointerup', releaseJoystick);
  joystick.addEventListener('pointercancel', releaseJoystick);

  renderer.domElement.addEventListener('pointerdown', (event) => {
    if (event.clientX < window.innerWidth * .34) return;
    cameraDragging = true;
    previousPointer = { x: event.clientX, y: event.clientY };
    renderer.domElement.setPointerCapture?.(event.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (!cameraDragging) return;
    const dx = event.clientX - previousPointer.x;
    const dy = event.clientY - previousPointer.y;
    previousPointer = { x: event.clientX, y: event.clientY };
    cameraYaw -= dx * .006;
    cameraPitch = clamp(cameraPitch + dy * .003, .10, .62);
  });
  const stopLook = () => { cameraDragging = false; };
  renderer.domElement.addEventListener('pointerup', stopLook);
  renderer.domElement.addEventListener('pointercancel', stopLook);

  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
    keys.add(e.key.toLowerCase());
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  window.getKeyboardInput = () => ({
    x: (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0),
    y: (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0)
  });

  resetCameraButton.addEventListener('click', () => { cameraYaw = 0; cameraPitch = .22; });
}

function updateJoystick(event) {
  const rect = joystick.querySelector('.joystick-ring').getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = event.clientX - cx;
  const dy = event.clientY - cy;
  const max = 35;
  const len = Math.hypot(dx, dy) || 1;
  const factor = Math.min(1, max / len);
  const px = dx * factor;
  const py = dy * factor;
  joystickKnob.style.transform = `translate(${px}px, ${py}px)`;
  joystickVector = { x: px / max, y: -py / max };
}

function updatePlayer(delta) {
  if (!playerRoot) return;
  const kb = window.getKeyboardInput?.() || { x: 0, y: 0 };
  let ix = joystickVector.x;
  let iy = joystickVector.y;
  if (Math.abs(kb.x) + Math.abs(kb.y) > 0) { ix = kb.x; iy = kb.y; }
  const inputLength = Math.hypot(ix, iy);
  const moving = inputLength > .08;
  if (moving) {
    ix /= Math.max(1, inputLength);
    iy /= Math.max(1, inputLength);
    const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    const right = new THREE.Vector3(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    const direction = right.multiplyScalar(ix).add(forward.multiplyScalar(iy)).normalize();
    lastMoveDirection.copy(direction);
    const distance = PLAYER_SPEED * delta;
    // Substeps prevent crossing thin wall edges during a frame spike. Resolve X
    // and Z separately so the player can slide naturally along a wall.
    const steps = Math.max(1, Math.ceil(distance / 0.22));
    const stepX = direction.x * distance / steps;
    const stepZ = direction.z * distance / steps;
    for (let step = 0; step < steps; step++) {
      const nextX = playerRoot.position.x + stepX;
      if (canOccupy(nextX, playerRoot.position.z)) playerRoot.position.x = nextX;
      const nextZ = playerRoot.position.z + stepZ;
      if (canOccupy(playerRoot.position.x, nextZ)) playerRoot.position.z = nextZ;
    }
    playerVisual.rotation.y = Math.atan2(direction.x, direction.z);
    switchAction(runningAction);
  } else {
    switchAction(idleAction || runningAction);
  }
}

function worldToWallLocal(x, z, wall) {
  const dx = x - wall.x;
  const dz = z - wall.z;
  const angle = wall.angle || 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}

function canOccupy(x, z) {
  // Circle-vs-oriented-box collision. This also handles the curved plaza wall segments.
  for (const wall of wallColliders) {
    const local = worldToWallLocal(x, z, wall);
    if (local.x + PLAYER_RADIUS < wall.minX || local.x - PLAYER_RADIUS > wall.maxX ||
        local.z + PLAYER_RADIUS < wall.minZ || local.z - PLAYER_RADIUS > wall.maxZ) continue;
    const closestX = clamp(local.x, wall.minX, wall.maxX);
    const closestZ = clamp(local.z, wall.minZ, wall.maxZ);
    const dx = local.x - closestX;
    const dz = local.z - closestZ;
    if (dx * dx + dz * dz < PLAYER_RADIUS * PLAYER_RADIUS) return false;
  }
  return true;
}

function configureLoopingAction(action, timeScale = 1) {
  action.enabled = true;
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.clampWhenFinished = false;
  action.timeScale = timeScale;
  action.setEffectiveWeight(1);
}

function switchAction(next) {
  if (!next || next === activeAction) return;
  next.reset();
  configureLoopingAction(next, next === runningAction ? 1.04 : 1);
  next.fadeIn(.18).play();
  if (activeAction) activeAction.fadeOut(.18);
  activeAction = next;
}

function rayBoxDistance2D(originX, originZ, dirX, dirZ, box, maxDistance) {
  const angle = box.angle || 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dx = originX - box.x;
  const dz = originZ - box.z;
  const localOriginX = c * dx - s * dz;
  const localOriginZ = s * dx + c * dz;
  const localDirX = c * dirX - s * dirZ;
  const localDirZ = s * dirX + c * dirZ;
  let near = 0;
  let far = maxDistance;
  const axes = [
    [localOriginX, localDirX, box.minX - 0.20, box.maxX + 0.20],
    [localOriginZ, localDirZ, box.minZ - 0.20, box.maxZ + 0.20]
  ];
  for (const [origin, direction, min, max] of axes) {
    if (Math.abs(direction) < 1e-7) {
      if (origin < min || origin > max) return null;
      continue;
    }
    let t1 = (min - origin) / direction;
    let t2 = (max - origin) / direction;
    if (t1 > t2) [t1, t2] = [t2, t1];
    near = Math.max(near, t1);
    far = Math.min(far, t2);
    if (far < near) return null;
  }
  return near >= 0 && near <= maxDistance ? near : null;
}

function hasClearMapRay(targetX, targetZ, ignoredWallIndex = -1) {
  const startX = playerRoot.position.x;
  const startZ = playerRoot.position.z;
  const dx = targetX - startX;
  const dz = targetZ - startZ;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return true;
  const dirX = dx / distance;
  const dirZ = dz / distance;
  const maxDistance = Math.max(0, distance - 0.42);
  for (let i = 0; i < wallColliders.length; i++) {
    if (i === ignoredWallIndex) continue;
    const hit = rayBoxDistance2D(startX, startZ, dirX, dirZ, wallColliders[i], maxDistance);
    if (hit !== null && hit < maxDistance) return false;
  }
  return true;
}

function revealNearbyWorld() {
  if (!playerRoot) return;
  const px = playerRoot.position.x;
  const pz = playerRoot.position.z;
  const cellRadius = EXPLORE_RADIUS + CELL * 0.6;

  for (const cell of worldCells) {
    const wx = cell.x * CELL;
    const wz = cell.z * CELL;
    const distance = Math.hypot(wx - px, wz - pz);
    if (distance > cellRadius || exploredCells.has(key(cell.x, cell.z))) continue;
    if (hasClearMapRay(wx, wz)) exploredCells.add(key(cell.x, cell.z));
  }

  for (let i = 0; i < wallSegments.length; i++) {
    if (exploredWalls.has(i)) continue;
    const wall = wallSegments[i];
    const distance = Math.hypot(wall.x - px, wall.z - pz);
    if (distance > cellRadius + CELL * 0.35) continue;
    if (hasClearMapRay(wall.x, wall.z, i)) exploredWalls.add(i);
  }
}

function updateCamera(delta) {
  if (!playerRoot) return;

  // A closer over-the-shoulder view, with a slightly elevated look angle.
  const target = new THREE.Vector3(
    playerRoot.position.x,
    playerRoot.position.y + 1.22,
    playerRoot.position.z
  );
  const desiredDistance = 4.35;
  const cameraHeight = 1.95 + cameraPitch * 2.0;
  const desiredPosition = playerRoot.position.clone().add(
    new THREE.Vector3(
      Math.sin(cameraYaw) * desiredDistance,
      cameraHeight,
      Math.cos(cameraYaw) * desiredDistance
    )
  );

  const offset = desiredPosition.clone().sub(target);
  const horizontalLength = Math.hypot(offset.x, offset.z);
  const dirX = offset.x / Math.max(0.001, horizontalLength);
  const dirZ = offset.z / Math.max(0.001, horizontalLength);
  let safeHorizontalDistance = horizontalLength;

  // Keep the camera on the player's side of any wall between the player and
  // the desired camera position. The broad-phase list is already available
  // from the same wall geometry used by player collision.
  for (const wall of wallColliders) {
    const hitDistance = rayBoxDistance2D(
      target.x, target.z, dirX, dirZ, wall, safeHorizontalDistance
    );
    if (hitDistance !== null && hitDistance < safeHorizontalDistance) {
      safeHorizontalDistance = Math.max(0.42, hitDistance - 0.38);
    }
  }

  const fraction = safeHorizontalDistance / Math.max(0.001, horizontalLength);
  const safePosition = target.clone().add(offset.multiplyScalar(fraction));

  // Move the camera inward promptly when a wall blocks its view; ease it back
  // out when the corridor opens again.
  const easing = 1 - Math.exp(-(safeHorizontalDistance < horizontalLength ? 20 : 9) * delta);
  camera.position.lerp(safePosition, easing);
  camera.lookAt(target.x, target.y, target.z);
}

function drawMinimap() {
  const w = minimap.width, h = minimap.height;
  const cx = w / 2, cy = h / 2;
  const radius = Math.min(w, h) / 2 - 5;
  mapCtx.clearRect(0, 0, w, h);
  mapCtx.save();
  mapCtx.beginPath();
  mapCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  mapCtx.clip();
  mapCtx.fillStyle = '#05090a';
  mapCtx.fillRect(0, 0, w, h);

  if (playerRoot && worldCells.length) {
    const px = playerRoot.position.x;
    const pz = playerRoot.position.z;
    const direction = lastMoveDirection;
    const facing = Math.atan2(direction.x, -direction.z);
    const c = Math.cos(facing);
    const sn = Math.sin(facing);

    // Keep the complete maze in view instead of cropping to a local player window.
    const bounds = mapWorldBounds;
    const mapCenterX = (bounds.minX + bounds.maxX) / 2;
    const mapCenterZ = (bounds.minZ + bounds.maxZ) / 2;
    let farthest = 1;
    // Measure the real circular footprint, not the unused corners of its square bounds.
    for (const cell of worldCells) {
      const x = cell.x * CELL;
      const z = cell.z * CELL;
      for (const dx of [-HALF, HALF]) {
        for (const dz of [-HALF, HALF]) {
          farthest = Math.max(farthest, Math.hypot(x + dx - mapCenterX, z + dz - mapCenterZ));
        }
      }
    }
    // A fixed overview scale keeps every edge of the full labyrinth visible.
    // The player marker moves over the overview instead of cropping the map.
    const scale = (radius - MAP_PADDING) / farthest;
    const toMap = (x, z) => {
      const dx = x - mapCenterX;
      const dz = z - mapCenterZ;
      // Rotate the complete map around its centre so the player's facing stays up.
      const rx = c * dx + sn * dz;
      const rz = -sn * dx + c * dz;
      return { x: cx + rx * scale, y: cy + rz * scale };
    };
    const playerPoint = toMap(px, pz);

    // Full floor plan is present from the start, but every unexplored cell is black.
    mapCtx.fillStyle = '#09100f';
    for (const cell of worldCells) {
      const x = cell.x * CELL;
      const z = cell.z * CELL;
      const cornersOnMap = [
        toMap(x - HALF, z - HALF), toMap(x + HALF, z - HALF),
        toMap(x + HALF, z + HALF), toMap(x - HALF, z + HALF)
      ];
      mapCtx.beginPath();
      mapCtx.moveTo(cornersOnMap[0].x, cornersOnMap[0].y);
      for (let i = 1; i < cornersOnMap.length; i++) mapCtx.lineTo(cornersOnMap[i].x, cornersOnMap[i].y);
      mapCtx.closePath();
      mapCtx.fill();
    }

    // Discovered corridors remain illuminated permanently.
    mapCtx.fillStyle = 'rgba(102,137,85,.88)';
    for (const cell of worldCells) {
      if (!exploredCells.has(key(cell.x, cell.z))) continue;
      const x = cell.x * CELL;
      const z = cell.z * CELL;
      const points = [
        toMap(x - HALF, z - HALF), toMap(x + HALF, z - HALF),
        toMap(x + HALF, z + HALF), toMap(x - HALF, z + HALF)
      ];
      mapCtx.beginPath();
      mapCtx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) mapCtx.lineTo(points[i].x, points[i].y);
      mapCtx.closePath();
      mapCtx.fill();
    }

    // Draw every wall as a very dark silhouette, including areas not yet explored.
    mapCtx.strokeStyle = 'rgba(45,57,51,.82)';
    mapCtx.lineWidth = Math.max(.65, 1.25 * scale / .45);
    mapCtx.lineCap = 'square';
    for (const wall of wallSegments) {
      const [ax, az, bx, bz] = wallEndpoints(wall);
      const a = toMap(ax, az);
      const b = toMap(bx, bz);
      mapCtx.beginPath();
      mapCtx.moveTo(a.x, a.y);
      mapCtx.lineTo(b.x, b.y);
      mapCtx.stroke();
    }

    // Revealed walls are brighter and stay visible after the player moves away.
    mapCtx.strokeStyle = 'rgba(229,218,185,.98)';
    mapCtx.lineWidth = Math.max(1.0, 2.05 * scale / .45);
    mapCtx.lineCap = 'round';
    for (const wallIndex of exploredWalls) {
      const wall = wallSegments[wallIndex];
      if (!wall) continue;
      const [ax, az, bx, bz] = wallEndpoints(wall);
      const a = toMap(ax, az);
      const b = toMap(bx, bz);
      mapCtx.beginPath();
      mapCtx.moveTo(a.x, a.y);
      mapCtx.lineTo(b.x, b.y);
      mapCtx.stroke();
    }

    // A small GPS-style cone remains fixed at the centre, pointing up the map.
    mapCtx.fillStyle = 'rgba(255,218,104,.22)';
    mapCtx.beginPath();
    mapCtx.moveTo(playerPoint.x, playerPoint.y);
    mapCtx.lineTo(playerPoint.x - 14, playerPoint.y - 31);
    mapCtx.arc(playerPoint.x, playerPoint.y, 34, -Math.PI / 2 - .43, -Math.PI / 2 + .43);
    mapCtx.closePath();
    mapCtx.fill();

    mapCtx.fillStyle = '#ffe27d';
    mapCtx.strokeStyle = 'rgba(17,27,23,.95)';
    mapCtx.lineWidth = 1.6;
    mapCtx.beginPath();
    mapCtx.moveTo(playerPoint.x, playerPoint.y - 7.5);
    mapCtx.lineTo(playerPoint.x + 5.8, playerPoint.y + 5.5);
    mapCtx.lineTo(playerPoint.x, playerPoint.y + 3.0);
    mapCtx.lineTo(playerPoint.x - 5.8, playerPoint.y + 5.5);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.stroke();
  }

  mapCtx.restore();
  mapCtx.strokeStyle = 'rgba(239,244,225,.82)';
  mapCtx.lineWidth = 2;
  mapCtx.beginPath();
  mapCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  mapCtx.stroke();
}

function wallEndpoints(wall) {
  if (wall.axis === 'x') {
    return [wall.x - wall.halfX, wall.z, wall.x + wall.halfX, wall.z];
  }
  const ux = Math.sin(wall.angle || 0);
  const uz = Math.cos(wall.angle || 0);
  return [
    wall.x - ux * wall.halfZ, wall.z - uz * wall.halfZ,
    wall.x + ux * wall.halfZ, wall.z + uz * wall.halfZ
  ];
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), .05);
  elapsed += delta;
  mapTimer += delta;
  if (playerMixer) playerMixer.update(delta);
  if (playerRoot) updatePlayer(delta);
  updateCamera(delta);
  if (mapTimer >= .18) { revealNearbyWorld(); drawMinimap(); mapTimer = 0; }
  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
}
