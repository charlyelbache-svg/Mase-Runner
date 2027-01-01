import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { makeZombieAssetPaths } from './zombie-assets.js';

// Vite copies files from assets/ to the root of dist/ for the Android bundle.
const ASSET = import.meta.env.PROD ? './' : './assets/';
const ZOMBIE_ASSETS = makeZombieAssetPaths(ASSET);
const CELL = 9.6;
const HALF = CELL / 2;
const LEVELS = Object.freeze([
  { id: 1, name: 'EL PRIMER RECORRIDO', subtitle: 'Aprende a sobrevivir', difficulty: 'FÁCIL', radius: 8.25, zombies: 2, tanks: 1, patrol: 1.45, chase: 4.45, detect: 28, hearing: 9, attackDistance: 2.55, attackDamage: 12, attackCooldown: 1.45, seed: 1103 },
  { id: 2, name: 'LA ZONA DE SOMBRAS', subtitle: 'Más caminos, más peligro', difficulty: 'NORMAL', radius: 10.25, zombies: 3, tanks: 1, patrol: 1.65, chase: 5.2, detect: 35, hearing: 11, attackDistance: 2.7, attackDamage: 15, attackCooldown: 1.32, seed: 2207 },
  { id: 3, name: 'EL GRAN LABERINTO', subtitle: 'El laberinto actual', difficulty: 'DIFÍCIL', radius: 12.25, zombies: 3, tanks: 1, patrol: 1.9, chase: 6.0, detect: 43, hearing: 13, attackDistance: 2.85, attackDamage: 18, attackCooldown: 1.22, seed: 3301 },
  { id: 4, name: 'TERRITORIO HOSTIL', subtitle: 'Un laberinto más extenso', difficulty: 'MUY DIFÍCIL', radius: 14.25, zombies: 4, tanks: 2, patrol: 2.1, chase: 6.65, detect: 49, hearing: 15, attackDistance: 3.0, attackDamage: 21, attackCooldown: 1.08, seed: 4409 },
  { id: 5, name: 'LA PESADILLA', subtitle: 'Sobrevive al desafío final', difficulty: 'EXTREMO', radius: 16.25, zombies: 5, tanks: 2, patrol: 2.35, chase: 7.25, detect: 55, hearing: 17, attackDistance: 3.15, attackDamage: 24, attackCooldown: .98, seed: 5519 }
]);
const PROGRESSION_KEY = 'maze-runner-unlocked-level-v1';
let currentLevel = 1;
let activeLevelConfig = LEVELS[0];
let levelFinished = false;
let mazeRandomState = 0x12345678;
let GRID_RADIUS = activeLevelConfig.radius;
const WALL_HEIGHT = 9.2;
const WALL_THICKNESS = 0.82;
const PLAZA_HALF_SIZE = 21.8;
const PLAZA_GATE_HALF_WIDTH = 4.85;
let EXIT_CELL = { x: 0, z: -Math.floor(GRID_RADIUS) };
const MAP_PADDING = 9;
const PLAYER_RADIUS = 1.10;
const PLAYER_SPEED = 6.35;
const PLAYER_MODEL_HEIGHT = 2.30;
const ZOMBIE_MODEL_HEIGHT = 2.34;
let ZOMBIE_COUNT = activeLevelConfig.zombies;
const ZOMBIE_MAX_HEALTH = 100;
const TANK_MAX_HEALTH = 300; // El tanque necesita seis impactos normales de flecha.
const TANK_MODEL_HEIGHT = 3.85;
const TANK_FALLBACK_SCALE = 1.55;
const ARROW_DAMAGE = 50; // Dos impactos normales para eliminar un zombi.
let ZOMBIE_PATROL_SPEED = activeLevelConfig.patrol;
let ZOMBIE_CHASE_SPEED = activeLevelConfig.chase;
const ZOMBIE_RADIUS = 0.96;
let ZOMBIE_DETECT_DISTANCE = activeLevelConfig.detect;
let ZOMBIE_HEARING_DISTANCE = activeLevelConfig.hearing;
let ZOMBIE_ATTACK_DISTANCE = activeLevelConfig.attackDistance;
let ZOMBIE_ATTACK_DAMAGE = activeLevelConfig.attackDamage;
let ZOMBIE_ATTACK_COOLDOWN = activeLevelConfig.attackCooldown;
const BOW_PICKUP_DISTANCE = 2.65;
const STARTING_ARROWS = 10;
const ARROW_SPEED = 31;
const ARROW_MAX_DISTANCE = 72;
const HIT_REACTION_TIME = 0.34;
const BOW_ASSETS = Object.freeze({
  bow: `${ASSET}bow/luk.fbx`,
  arrow: `${ASSET}bow/strzala.fbx`,
  quiver: `${ASSET}bow/kolczan.fbx`,
  shooting: `${ASSET}bow/Shooting Arrow.fbx`
});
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
const healthValue = document.getElementById('health-value');
const healthFill = document.getElementById('health-fill');
const enemyStateLabel = document.getElementById('enemy-state');
const damageFlash = document.getElementById('damage-flash');
const actionButton = document.getElementById('action-button');
const ammoHud = document.getElementById('ammo-hud');
const ammoValue = document.getElementById('ammo-value');
const aimCrosshair = document.getElementById('aim-crosshair');
const levelSelectPanel = document.getElementById('level-select');
const levelCompletePanel = document.getElementById('level-complete');
const levelCompleteTitle = document.getElementById('level-complete-title');
const levelCompleteDetail = document.getElementById('level-complete-detail');
const nextLevelButton = document.getElementById('next-level-button');
const levelMenuButton = document.getElementById('level-menu-button');
const levelEyebrow = document.getElementById('level-eyebrow');
const levelTitle = document.getElementById('level-title');
const levelSubtitle = document.getElementById('level-subtitle');

let scene, camera, renderer, clock;
let playerRoot, playerMixer, runningAction, idleAction, activeAction;
let playerVisual;
let idleClip, runningClip;
let shootingClip = null;
let shootingAction = null;
let shootingInProgress = false;
let shootingReleasedArrow = false;
let shootingDrawAt = 0.26;
let shootingReleaseAt = 0.68;
let shootingTimer = 0;
let playerMoving = false;
let worldCellMap = new Map();
let zombies = [];
let zombieModelTemplate = null;
let tankModelTemplate = null;
let zombieClips = {};
let zombieUsesFbxModel = false;
let bowWorld = null;
let bowHandObject = null;
let bowHandBone = null;
let arrowHandBone = null;
let heldArrowObject = null;
let quiverObject = null;
let arrowTemplate = null;
let arrowLocalForward = new THREE.Vector3(0, 0, 1);
let bowPickedUp = false;
let arrowsRemaining = STARTING_ARROWS;
let bowPickupMarker = null;
let projectiles = [];
let arrowPickupDistance = Infinity;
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
let playerHealth = 100;
let playerInvulnerable = 0;
let damageFlashTimer = 0;
let playerRespawnTimer = 0;
const exploredCells = new Set();
const exploredWalls = new Set();
const EXPLORE_RADIUS = CELL * 3.0;

setupLevelSelection();
const launchParams = new URLSearchParams(window.location.search);
const launchLevel = Number(launchParams.get('level') || 1);
if (launchParams.get('start') === '1' && Number.isInteger(launchLevel) && launchLevel >= 1 && launchLevel <= getHighestUnlockedLevel()) {
  startGame(launchLevel);
} else {
  renderLevelSelection();
  levelSelectPanel?.classList.remove('hidden');
  loadingPanel?.classList.add('hidden');
}

function getHighestUnlockedLevel() {
  try {
    const saved = Number(localStorage.getItem(PROGRESSION_KEY) || 1);
    return clamp(Number.isFinite(saved) ? Math.floor(saved) : 1, 1, LEVELS.length);
  } catch (_) {
    return 1;
  }
}

function setHighestUnlockedLevel(level) {
  try { localStorage.setItem(PROGRESSION_KEY, String(clamp(level, 1, LEVELS.length))); }
  catch (error) { console.warn('[Maze Runner] No se pudo guardar el progreso en este dispositivo.', error); }
}

function setupLevelSelection() {
  document.querySelectorAll('[data-level]').forEach((button) => {
    button.addEventListener('click', () => {
      const level = Number(button.dataset.level);
      if (level <= getHighestUnlockedLevel()) navigateToLevel(level);
    });
  });
  nextLevelButton?.addEventListener('click', () => navigateToLevel(currentLevel + 1));
  levelMenuButton?.addEventListener('click', navigateToLevelMenu);
}

function renderLevelSelection() {
  const unlocked = getHighestUnlockedLevel();
  document.querySelectorAll('[data-level]').forEach((button) => {
    const id = Number(button.dataset.level);
    const open = id <= unlocked;
    button.disabled = !open;
    button.classList.toggle('locked', !open);
    const state = button.querySelector('.level-option-state');
    if (state) state.textContent = open ? (id === unlocked ? 'DISPONIBLE' : 'SUPERADO') : 'BLOQUEADO';
  });
  const progress = document.getElementById('level-progress');
  if (progress) progress.textContent = `Niveles disponibles: ${unlocked} de ${LEVELS.length}`;
}

function navigateToLevel(level) {
  if (level < 1 || level > LEVELS.length || level > getHighestUnlockedLevel()) return;
  const url = new URL(window.location.href);
  url.searchParams.set('start', '1');
  url.searchParams.set('level', String(level));
  window.location.assign(url.toString());
}

function navigateToLevelMenu() {
  const url = new URL(window.location.href);
  url.searchParams.delete('start');
  url.searchParams.delete('level');
  window.location.assign(url.toString());
}

function applyLevelSettings(level) {
  activeLevelConfig = LEVELS[level - 1];
  currentLevel = activeLevelConfig.id;
  GRID_RADIUS = activeLevelConfig.radius;
  ZOMBIE_COUNT = activeLevelConfig.zombies;
  ZOMBIE_PATROL_SPEED = activeLevelConfig.patrol;
  ZOMBIE_CHASE_SPEED = activeLevelConfig.chase;
  ZOMBIE_DETECT_DISTANCE = activeLevelConfig.detect;
  ZOMBIE_HEARING_DISTANCE = activeLevelConfig.hearing;
  ZOMBIE_ATTACK_DISTANCE = activeLevelConfig.attackDistance;
  ZOMBIE_ATTACK_DAMAGE = activeLevelConfig.attackDamage;
  ZOMBIE_ATTACK_COOLDOWN = activeLevelConfig.attackCooldown;
  EXIT_CELL = { x: 0, z: -Math.floor(GRID_RADIUS) };
  mazeRandomState = (activeLevelConfig.seed >>> 0) || 1;
  if (levelEyebrow) levelEyebrow.textContent = `NIVEL ${String(currentLevel).padStart(2, '0')} · ${activeLevelConfig.difficulty}`;
  if (levelTitle) levelTitle.textContent = activeLevelConfig.name;
  if (levelSubtitle) levelSubtitle.textContent = activeLevelConfig.subtitle;
  document.title = `Maze Runner — Nivel ${String(currentLevel).padStart(2, '0')}`;
}

function startGame(level) {
  applyLevelSettings(level);
  levelFinished = false;
  levelSelectPanel?.classList.add('hidden');
  levelCompletePanel?.classList.add('hidden');
  errorPanel?.classList.add('hidden');
  loadingPanel?.classList.remove('hidden');
  initScene();
  createWorld();
  setupControls();
  setupWeaponButton();
  loadCharacters().then(() => {
    loadingPanel.classList.add('hidden');
    loaded = true;
    animate();
  }).catch((error) => {
    console.error(error);
    loadingPanel.classList.add('hidden');
    errorMessage.textContent = `No se pudo abrir T-Pose.fbx, Running.fbx o Idle.fbx. ${error?.message || 'Comprueba los nombres y la carpeta assets.'}`;
    errorPanel.classList.remove('hidden');
    loaded = true;
    animate();
  });
}

function finishLevel() {
  if (levelFinished) return;
  levelFinished = true;
  const nextLevel = currentLevel + 1;
  if (nextLevel <= LEVELS.length) setHighestUnlockedLevel(Math.max(getHighestUnlockedLevel(), nextLevel));
  if (currentLevel < LEVELS.length) {
    levelCompleteTitle.textContent = `¡NIVEL ${String(currentLevel).padStart(2, '0')} SUPERADO!`;
    levelCompleteDetail.textContent = `Has desbloqueado el nivel ${String(nextLevel).padStart(2, '0')}: ${LEVELS[nextLevel - 1].name}.`;
    nextLevelButton.textContent = `JUGAR NIVEL ${String(nextLevel).padStart(2, '0')}`;
    nextLevelButton.classList.remove('hidden');
  } else {
    levelCompleteTitle.textContent = '¡CAMPAÑA COMPLETADA!';
    levelCompleteDetail.textContent = 'Has superado los cinco laberintos. Eres el superviviente final.';
    nextLevelButton.classList.add('hidden');
  }
  levelCompletePanel?.classList.remove('hidden');
}

function mazeRandom() {
  let t = mazeRandomState += 0x6D2B79F5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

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
  renderer.toneMappingExposure = 0.86;
  container.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xeaf7ff, 0x72815b, 1.18));
  const sun = new THREE.DirectionalLight(0xfff3d8, 1.75);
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
  const dryTexture = loadTiledTexture('textures/ground_dry.png', 2.8, 2.8);
  const clearingTexture = groundTexture.clone();
  clearingTexture.repeat.set(3.2, 3.2);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(139, 128),
    new THREE.MeshStandardMaterial({
      map: groundTexture,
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
  worldCellMap = cells;
  worldCells = [...cells.values()];
  mapWorldBounds = getWorldMapBounds(worldCells);

  // Retain the original textures and mix them with the two new wall variants.
  const wallTexture = loadTiledTexture('textures/wall_stone.png', 2, 2);
  const darkTexture = loadTiledTexture('textures/wall_stone_dark.png', 2, 2);
  const mossTexture = loadTiledTexture('textures/wall_stone_moss.png', 2, 2);

  const wallMaterials = [
    new THREE.MeshStandardMaterial({ map: wallTexture, roughness: 0.96, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: darkTexture, roughness: 0.98, metalness: 0 }),
    new THREE.MeshStandardMaterial({ map: mossTexture, roughness: 1, metalness: 0 })
  ];

  const wallGeo = new THREE.BoxGeometry(CELL + .16, WALL_HEIGHT, WALL_THICKNESS);
  const wallGeoRotated = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, CELL + .16);
  const batches = wallMaterials.map(() => ({ horizontal: [], vertical: [] }));

  const addWall = (x, z, horizontal, isOuterBoundary = false) => {
    const pieces = clipWallToPlaza(x, z, horizontal);
    const variant = wallMaterialVariant(isOuterBoundary);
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
    if (cell.walls.N) addWall(x, z - HALF, true, !cells.has(key(cell.x, cell.z - 1)));
    if (cell.walls.E) addWall(x + HALF, z, false, !cells.has(key(cell.x + 1, cell.z)));
    // South and west are emitted only on the outside rim, avoiding duplicates.
    if (!cells.has(key(cell.x, cell.z + 1)) && cell.walls.S) addWall(x, z + HALF, true, true);
    if (!cells.has(key(cell.x - 1, cell.z)) && cell.walls.W) addWall(x - HALF, z, false, true);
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

  // The central starting area is a square courtyard. Its wall mesh and collision
  // boxes share the exact same four edges, including the two side entrances.
  addSquarePlazaWall(wallMaterials[2]);

  const clearing = new THREE.Mesh(
    new THREE.PlaneGeometry(PLAZA_HALF_SIZE * 2, PLAZA_HALF_SIZE * 2),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, map: clearingTexture })
  );
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.y = 0.015;
  clearing.receiveShadow = true;
  scene.add(clearing);

  const marker = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, .28, 2.55),
    new THREE.MeshStandardMaterial({ color: 0xd4c49a, roughness: .9 })
  );
  marker.position.set(0, .14, 0);
  marker.castShadow = true;
  marker.receiveShadow = true;
  scene.add(marker);
  const markerTop = new THREE.Mesh(
    new THREE.BoxGeometry(1.72, .06, 1.72),
    new THREE.MeshStandardMaterial({ color: 0x57774b, roughness: .8 })
  );
  markerTop.position.set(0, .31, 0);
  scene.add(markerTop);

  createGroundWearPatches(dryTexture, worldCells);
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

function wallMaterialVariant(isOuterBoundary) {
  // Exact classification from the maze grid: only cells with no neighbour
  // contribute white perimeter walls; all inner corridors stay dark stone.
  return isOuterBoundary ? 0 : 1;
}

function clipWallToPlaza(x, z, horizontal) {
  const halfLength = (CELL + .16) / 2;
  const fixed = horizontal ? z : x;
  const start = (horizontal ? x : z) - halfLength;
  const end = (horizontal ? x : z) + halfLength;
  const intervals = [];
  const half = PLAZA_HALF_SIZE;

  // A segment whose fixed coordinate lies inside the square is clipped away
  // from the central courtyard, leaving only the parts outside its boundary.
  if (Math.abs(fixed) >= half) {
    intervals.push([start, end]);
  } else {
    if (start < -half) intervals.push([start, Math.min(end, -half)]);
    if (end > half) intervals.push([Math.max(start, half), end]);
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

function createGroundWearPatches(dryTexture, cells) {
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
    map: dryTexture,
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


function addSquarePlazaWall(material) {
  const half = PLAZA_HALF_SIZE;
  const gate = PLAZA_GATE_HALF_WIDTH;
  const segments = [];
  // North and south walls are continuous.
  segments.push({ x: 0, z: -half, horizontal: true, length: half * 2 });
  segments.push({ x: 0, z: half, horizontal: true, length: half * 2 });
  // East and west walls leave one wide, physical entrance each.
  for (const x of [-half, half]) {
    segments.push({ x, z: (-half - gate) / 2, horizontal: false, length: half - gate });
    segments.push({ x, z: (half + gate) / 2, horizontal: false, length: half - gate });
  }

  for (const segment of segments) {
    const horizontal = segment.horizontal;
    const halfX = horizontal ? segment.length / 2 : WALL_THICKNESS / 2;
    const halfZ = horizontal ? WALL_THICKNESS / 2 : segment.length / 2;
    const geometry = new THREE.BoxGeometry(
      horizontal ? segment.length : WALL_THICKNESS,
      WALL_HEIGHT,
      horizontal ? WALL_THICKNESS : segment.length
    );
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(segment.x, WALL_HEIGHT / 2, segment.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    wallColliders.push({
      minX: -halfX, maxX: halfX, minZ: -halfZ, maxZ: halfZ,
      x: segment.x, z: segment.z, angle: 0
    });
    wallSegments.push({
      x: segment.x, z: segment.z, halfX, halfZ,
      angle: 0, axis: horizontal ? 'x' : 'z', squarePlaza: true
    });
  }
}

function generateMazeCells() {
  const cells = new Map();
  const limit = Math.ceil(GRID_RADIUS);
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
  const isInsidePlazaCell = (cell) =>
    Math.max(Math.abs(cell.x * CELL), Math.abs(cell.z * CELL)) < PLAZA_HALF_SIZE - WALL_THICKNESS;

  // The square courtyard is one open room, not a maze. Mark its cells visited
  // first, then carve the surrounding labyrinth from a guaranteed east gate.
  for (const cell of cells.values()) {
    if (isInsidePlazaCell(cell)) cell.visited = true;
  }
  const carveFrom = (root) => {
    if (!root || root.visited) return;
    const stack = [root];
    root.visited = true;
    while (stack.length) {
      const current = stack[stack.length - 1];
      const options = dirs.map(d => ({ d, next: cells.get(key(current.x + d.dx, current.z + d.dz)) }))
        .filter(item => item.next && !item.next.visited && !isInsidePlazaCell(item.next));
      if (!options.length) { stack.pop(); continue; }
      const chosen = options[Math.floor(mazeRandom() * options.length)];
      current.walls[chosen.d.wall] = false;
      chosen.next.walls[chosen.d.opposite] = false;
      chosen.next.visited = true;
      stack.push(chosen.next);
    }
  };
  carveFrom(cells.get(key(3, 0)));
  // Defensive fallback for any disconnected outer island on an unusually small map.
  for (const cell of cells.values()) if (!cell.visited) carveFrom(cell);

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
  prepareCharacterModel(character, PLAYER_MODEL_HEIGHT);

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
  await loadWeaponAssets(loader);
  await loadZombies(loader, runningClip);
}


const ZOMBIE_NAV_DIRECTIONS = [
  { dx: 0, dz: -1, wall: 'N' },
  { dx: 1, dz: 0, wall: 'E' },
  { dx: 0, dz: 1, wall: 'S' },
  { dx: -1, dz: 0, wall: 'W' }
];

async function loadZombies(loader, sharedRunningClip) {
  loadingDetail.textContent = 'Preparando zombis y tanque';
  const [modelResult, tankResult, idleClip, walkClip, attackClip, dyingClip] = await Promise.all([
    loader.loadAsync(ZOMBIE_ASSETS.model).then(value => ({ value })).catch(error => ({ error })),
    loader.loadAsync(ZOMBIE_ASSETS.tankModel).then(value => ({ value })).catch(error => ({ error })),
    loadOptionalClip(loader, ZOMBIE_ASSETS.idle),
    loadOptionalClip(loader, ZOMBIE_ASSETS.walkTurnLeft),
    loadOptionalClip(loader, ZOMBIE_ASSETS.attack),
    loadOptionalClip(loader, ZOMBIE_ASSETS.dying)
  ]);

  zombieModelTemplate = modelResult.value || null;
  tankModelTemplate = tankResult.value || null;
  zombieUsesFbxModel = Boolean(zombieModelTemplate);
  zombieClips = { idle: idleClip, walk: walkClip, run: sharedRunningClip, attack: attackClip, dying: dyingClip };
  if (zombieModelTemplate) {
    prepareCharacterModel(zombieModelTemplate, ZOMBIE_MODEL_HEIGHT);
    console.info('[Maze Runner] Modelo FBX del zombi listo para esqueletos independientes.');
  } else {
    console.warn('[Maze Runner] No se encontró Zombie_Model.fbx; se mostrarán enemigos provisionales.', modelResult.error);
  }
  if (tankModelTemplate) {
    prepareCharacterModel(tankModelTemplate, TANK_MODEL_HEIGHT);
    console.info('[Maze Runner] FBX del tanque cargado desde', ZOMBIE_ASSETS.tankModel);
  } else {
    console.warn(`[Maze Runner] Falta ${ZOMBIE_ASSETS.tankModel}. Se usará temporalmente el modelo del zombi normal ampliado para mantener el tanque activo.`, tankResult.error);
  }

  const tankCount = Math.max(1, Number(activeLevelConfig.tanks) || 1);
  const totalEnemies = ZOMBIE_COUNT + tankCount;
  const spawns = findSeparatedZombieSpawns(totalEnemies);
  for (let index = 0; index < totalEnemies; index++) {
    const isTank = index >= ZOMBIE_COUNT;
    const tankIndex = index - ZOMBIE_COUNT;
    const cell = spawns[index] || findFarthestMazeCell(index * 2, 0);
    const root = new THREE.Group();
    root.position.set(cell.x * CELL, 0, cell.z * CELL);
    const visual = new THREE.Group();
    visual.rotation.y = Math.PI;
    root.add(visual);
    scene.add(root);

    const zombie = {
      id: index + 1,
      isTank,
      root, visual,
      model: null,
      mixer: null,
      actions: {},
      activeAction: null,
      actionName: '',
      fallbackParts: null,
      health: isTank ? TANK_MAX_HEALTH : ZOMBIE_MAX_HEALTH,
      maxHealth: isTank ? TANK_MAX_HEALTH : ZOMBIE_MAX_HEALTH,
      radius: isTank ? 1.48 : ZOMBIE_RADIUS,
      patrolSpeed: ZOMBIE_PATROL_SPEED * (isTank ? 0.58 : 1),
      chaseSpeed: ZOMBIE_CHASE_SPEED * (isTank ? 0.62 : 1),
      detectDistance: ZOMBIE_DETECT_DISTANCE * (isTank ? 0.92 : 1),
      hearingDistance: ZOMBIE_HEARING_DISTANCE * (isTank ? 1.25 : 1),
      attackDistance: isTank ? Math.max(3.15, ZOMBIE_ATTACK_DISTANCE * 1.18) : ZOMBIE_ATTACK_DISTANCE,
      attackDamage: isTank ? Math.round(ZOMBIE_ATTACK_DAMAGE * 1.65) : ZOMBIE_ATTACK_DAMAGE,
      attackCooldownDuration: isTank ? Math.max(2.25, ZOMBIE_ATTACK_COOLDOWN * 1.8) : ZOMBIE_ATTACK_COOLDOWN,
      attackDuration: isTank ? 1.58 : 0.92,
      attackImpactFraction: isTank ? 0.44 : 0.42 / 0.92,
      animationSpeeds: isTank ? { idle: 0.82, walk: 0.62, run: 0.68, attack: 0.68, dying: 0.78 } : { idle: 1, walk: 0.9, run: 1, attack: 1, dying: 0.9 },
      barHeight: isTank ? TANK_MODEL_HEIGHT + 0.35 : ZOMBIE_MODEL_HEIGHT + 0.28,
      dead: false,
      mode: 'patrol',
      lastKnown: null,
      alertTimer: 0,
      repathTimer: 0,
      attackRemaining: 0,
      attackCooldown: isTank ? 1.1 + tankIndex * 0.45 : 0.4 + index * 0.24,
      attackImpactTime: 0,
      attackImpactDone: false,
      patrolWaypoint: null,
      previousPatrolKey: null,
      patrolPause: 0,
      hitTimer: 0,
      motionTime: index * 1.7,
      hitLean: 0,
      healthCanvas: null,
      healthContext: null,
      healthTexture: null,
      healthSprite: null,
      torsoBone: null
    };

    const sourceModel = isTank ? (tankModelTemplate || zombieModelTemplate) : zombieModelTemplate;
    if (sourceModel) {
      const model = cloneSkeleton(sourceModel);
      if (isTank && !tankModelTemplate) model.scale.multiplyScalar(TANK_FALLBACK_SCALE);
      visual.add(model);
      zombie.model = model;
      zombie.mixer = new THREE.AnimationMixer(model);
      for (const [name, clip] of Object.entries(zombieClips)) {
        if (clip) zombie.actions[name] = zombie.mixer.clipAction(clip);
      }
      zombie.torsoBone = findBone(model, /spine2|spine1|spine/i);
      if (isTank) {
        const sourceBones = collectBoneNames(zombieModelTemplate);
        const tankBones = collectBoneNames(model);
        const overlap = [...tankBones].filter(name => sourceBones.has(name)).length;
        if (tankModelTemplate && overlap < 8) console.warn(`[Maze Runner] El esqueleto del tanque solo comparte ${overlap} nombres de huesos con el zombi base. Las animaciones compartidas podrían necesitar retargeting.`);
      }
    } else {
      zombie.fallbackParts = createZombieTestPlaceholder(visual);
      if (isTank) visual.scale.setScalar(TANK_FALLBACK_SCALE);
    }

    zombie.healthSprite = createZombieHealthBar(zombie);
    root.visible = true;
    zombies.push(zombie);
    setZombieAction(zombie, 'idle');
  }
  updatePlayerStatus(0);
  setZombieStatus('ZOMBIS: PATRULLANDO');
}

function findSeparatedZombieSpawns(count) {
  const start = worldCellMap.get(key(0, 0));
  if (!start) return [];
  const queue = [{ cell: start, distance: 0 }];
  const visited = new Set([key(start.x, start.z)]);
  const candidates = [];
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    const outside = Math.max(Math.abs(item.cell.x * CELL), Math.abs(item.cell.z * CELL)) > PLAZA_HALF_SIZE + CELL * .4;
    if (outside) candidates.push({ ...item.cell, distance: item.distance });
    for (const next of getMazeNeighbors(item.cell)) {
      const nextKey = key(next.x, next.z);
      if (visited.has(nextKey)) continue;
      visited.add(nextKey);
      queue.push({ cell: next, distance: item.distance + 1 });
    }
  }
  const chosen = [];
  while (chosen.length < count && candidates.length) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const spread = chosen.length
        ? Math.min(...chosen.map(other => Math.hypot(candidate.x - other.x, candidate.z - other.z)))
        : 0;
      const score = chosen.length ? spread * 4 + candidate.distance * .02 : candidate.distance;
      if (score > bestScore) { bestScore = score; bestIndex = i; }
    }
    const selected = candidates.splice(bestIndex, 1)[0];
    chosen.push({ x: selected.x, z: selected.z });
  }
  return chosen;
}

async function loadOptionalClip(loader, path) {
  try {
    const fbx = await loader.loadAsync(path);
    const clip = fbx.animations?.[0] || null;
    if (!clip) console.warn(`El archivo ${path} no contiene animación.`);
    return makeInPlaceClip(clip);
  } catch (error) {
    console.info(`[Maze Runner] Animación opcional no disponible todavía: ${path}`);
    return null;
  }
}

function collectBoneNames(object) {
  const names = new Set();
  if (!object) return names;
  object.traverse(node => { if (node.isBone) names.add(node.name); });
  return names;
}

function findBone(object, expression) {
  let found = null;
  object.traverse((node) => {
    if (!found && node.isBone && expression.test(node.name)) found = node;
  });
  return found;
}

function createZombieTestPlaceholder(parent) {
  const skin = new THREE.MeshStandardMaterial({ color: 0x58734a, roughness: 0.94 });
  const skinDark = new THREE.MeshStandardMaterial({ color: 0x354a31, roughness: 1 });
  const raggedCloth = new THREE.MeshStandardMaterial({ color: 0x463c32, roughness: 1 });
  const eye = new THREE.MeshStandardMaterial({ color: 0xd8c48a, emissive: 0x6e291e, emissiveIntensity: 0.7, roughness: 0.4 });
  const parts = {};
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 4, 8), raggedCloth);
  torso.position.set(0, 1.08, 0); torso.rotation.x = -0.10; torso.castShadow = true; parent.add(torso); parts.torso = torso;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), skin);
  head.position.set(0, 1.82, -0.04); head.scale.set(0.95, 1.08, 0.94); head.castShadow = true; parent.add(head); parts.head = head;
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.12, 0.24), skinDark);
  jaw.position.set(0, 1.61, 0.18); parent.add(jaw);
  for (const side of [-1, 1]) {
    const eyeMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eye);
    eyeMesh.position.set(side * 0.13, 1.87, 0.335); parent.add(eyeMesh);
    const armPivot = new THREE.Group(); armPivot.position.set(side * 0.43, 1.39, -0.01);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.57, 4, 7), skin);
    arm.position.set(0, -0.34, -0.015); arm.rotation.x = -0.24; arm.castShadow = true; armPivot.add(arm); parent.add(armPivot);
    parts[side < 0 ? 'leftArm' : 'rightArm'] = armPivot;
    const legPivot = new THREE.Group(); legPivot.position.set(side * 0.17, 0.62, 0.015);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.54, 4, 7), skinDark);
    leg.position.y = -0.29; leg.castShadow = true; legPivot.add(leg); parent.add(legPivot);
    parts[side < 0 ? 'leftLeg' : 'rightLeg'] = legPivot;
  }
  const shoulderTear = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.10, 0.40), skinDark);
  shoulderTear.position.set(-0.24, 1.42, -0.02); shoulderTear.rotation.z = -0.28; parent.add(shoulderTear);
  return parts;
}

function createZombieHealthBar(zombie) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.position.set(0, zombie.barHeight || ZOMBIE_MODEL_HEIGHT + 0.28, 0);
  sprite.scale.set(1.9, 0.48, 1);
  zombie.root.add(sprite);
  zombie.healthCanvas = canvas; zombie.healthContext = context; zombie.healthTexture = texture; zombie.healthSprite = sprite;
  drawZombieHealthBar(zombie);
  return sprite;
}

function drawZombieHealthBar(zombie) {
  const ctx = zombie.healthContext;
  if (!ctx) return;
  const w = zombie.healthCanvas.width, h = zombie.healthCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(9,13,12,.88)';
  roundedRect(ctx, 4, 5, w - 8, h - 10, 13); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.font = 'bold 21px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(zombie.isTank ? 'TANQUE' : `ZOMBI ${zombie.id}`, 17, 22);
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  roundedRect(ctx, 15, 37, w - 30, 15, 6); ctx.fill();
  const ratio = Math.max(0, zombie.health / (zombie.maxHealth || ZOMBIE_MAX_HEALTH));
  ctx.fillStyle = ratio > .5 ? '#91d36b' : ratio > .25 ? '#e4b64f' : '#e45f4d';
  if (ratio > 0) { roundedRect(ctx, 15, 37, (w - 30) * ratio, 15, 6); ctx.fill(); }
  zombie.healthTexture.needsUpdate = true;
  zombie.healthSprite.visible = !zombie.dead || zombie.health > 0;
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r); ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r); ctx.closePath();
}

function setZombieAction(zombie, name) {
  const fallbackName = name === 'run' && !zombie.actions.run ? 'walk' : name;
  const next = zombie.actions[fallbackName];
  if (!next) { zombie.mode = name; return; }
  if (zombie.activeAction === next && zombie.actionName === fallbackName) return;
  next.enabled = true; next.paused = false; next.reset(); next.setEffectiveWeight(1);
  if (name === 'attack' || name === 'dying') {
    next.setLoop(THREE.LoopOnce, 1); next.clampWhenFinished = true;
    next.timeScale = zombie.animationSpeeds?.[name] ?? (name === 'attack' ? 1.0 : 0.9);
  } else {
    next.setLoop(THREE.LoopRepeat, Infinity); next.clampWhenFinished = false;
    next.timeScale = zombie.animationSpeeds?.[name] ?? (name === 'run' ? 1.0 : 0.9);
  }
  next.fadeIn(0.13).play();
  if (zombie.activeAction && zombie.activeAction !== next) zombie.activeAction.fadeOut(0.13);
  zombie.activeAction = next; zombie.actionName = fallbackName;
}

function animateZombiePlaceholder(zombie, delta) {
  const parts = zombie.fallbackParts;
  if (!parts) return;
  zombie.motionTime += delta * (zombie.mode === 'chase' ? 8.5 : zombie.mode === 'patrol' ? 4.2 : 2.1);
  const stride = (zombie.mode === 'chase' ? 0.60 : zombie.mode === 'patrol' ? 0.34 : 0.05) * Math.sin(zombie.motionTime);
  const lean = zombie.mode === 'attack' ? 0.18 : 0;
  if (parts.leftArm) parts.leftArm.rotation.x = -0.28 + stride * 0.82 - lean;
  if (parts.rightArm) parts.rightArm.rotation.x = -0.28 - stride * 0.82 - lean;
  if (parts.leftLeg) parts.leftLeg.rotation.x = -stride * 0.72;
  if (parts.rightLeg) parts.rightLeg.rotation.x = stride * 0.72;
  if (parts.head) parts.head.rotation.z = Math.sin(zombie.motionTime * 0.6) * 0.035;
  if (parts.torso) { parts.torso.position.y = 1.08 + Math.abs(stride) * 0.045; parts.torso.rotation.x = -0.10 - lean; }
}

function getZombiePatrolWaypoint(zombie) {
  const cx = Math.round(zombie.root.position.x / CELL);
  const cz = Math.round(zombie.root.position.z / CELL);
  const cell = worldCellMap.get(key(cx, cz)) || worldCellMap.get(key(0, 0));
  const neighbors = getMazeNeighbors(cell);
  if (!neighbors.length) return { x: cell.x * CELL, z: cell.z * CELL };
  let options = neighbors.filter(next => key(next.x, next.z) !== zombie.previousPatrolKey);
  if (!options.length) options = neighbors;
  const chosen = options[Math.floor(Math.random() * options.length)];
  zombie.previousPatrolKey = key(cell.x, cell.z);
  return { x: chosen.x * CELL, z: chosen.z * CELL };
}

function updateZombies(delta) {
  if (!playerRoot) return;
  let nearestStatus = 'ZOMBIS: PATRULLANDO';
  let nearestDistance = Infinity;
  for (const zombie of zombies) {
    if (zombie.dead) {
      zombie.healthSprite.quaternion.copy(camera.quaternion);
      continue;
    }
    const dx = playerRoot.position.x - zombie.root.position.x;
    const dz = playerRoot.position.z - zombie.root.position.z;
    const distance = Math.hypot(dx, dz);
    const hasSight = distance <= zombie.detectDistance && hasClearSightBetween(
      zombie.root.position.x, zombie.root.position.z, playerRoot.position.x, playerRoot.position.z
    );
    // Hearing also counts as detection: nearby zombies switch to a run, not a walk.
    const sensedPlayer = hasSight || distance <= zombie.hearingDistance;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestStatus = zombie.isTank
        ? (hasSight ? 'TANQUE: TE DETECTÓ' : distance <= zombie.hearingDistance ? 'TANQUE: TE SINTIÓ' : zombie.mode === 'patrol' ? 'TANQUE: PATRULLANDO' : 'TANQUE: BUSCANDO')
        : (hasSight ? 'ZOMBI: TE DETECTÓ' : distance <= zombie.hearingDistance ? 'ZOMBI: TE SINTIÓ' : zombie.mode === 'patrol' ? 'ZOMBI: PATRULLANDO' : 'ZOMBI: BUSCANDO');
    }
    zombie.attackCooldown = Math.max(0, zombie.attackCooldown - delta);

    if (sensedPlayer) {
      zombie.lastKnown = { x: playerRoot.position.x, z: playerRoot.position.z };
      zombie.alertTimer = 8.5;
    } else {
      zombie.alertTimer = Math.max(0, zombie.alertTimer - delta);
    }

    if (zombie.hitTimer > 0) {
      zombie.hitTimer = Math.max(0, zombie.hitTimer - delta);
      zombie.hitLean = zombie.hitTimer / HIT_REACTION_TIME;
      zombie.visual.rotation.x = -0.22 * zombie.hitLean;
      if (zombie.hitTimer <= 0) {
        zombie.visual.rotation.x = 0;
        zombie.mode = zombie.alertTimer > 0 ? 'chase' : 'patrol';
        setZombieAction(zombie, zombie.mode === 'chase' ? 'run' : 'walk');
      }
      animateZombiePlaceholder(zombie, delta);
      zombie.healthSprite.quaternion.copy(camera.quaternion);
      continue;
    }

    if (zombie.attackRemaining > 0) {
      const previous = zombie.attackRemaining;
      zombie.attackRemaining = Math.max(0, zombie.attackRemaining - delta);
      if (!zombie.attackImpactDone && previous > zombie.attackImpactTime && zombie.attackRemaining <= zombie.attackImpactTime) {
        const currentDistance = Math.hypot(
          playerRoot.position.x - zombie.root.position.x,
          playerRoot.position.z - zombie.root.position.z
        );
        if (currentDistance <= zombie.attackDistance + .5 && hasClearSightBetween(
          zombie.root.position.x, zombie.root.position.z, playerRoot.position.x, playerRoot.position.z
        )) applyPlayerDamage(zombie.attackDamage);
        zombie.attackImpactDone = true;
      }
      if (zombie.attackRemaining <= 0) {
        zombie.mode = zombie.alertTimer > 0 ? 'chase' : 'patrol';
        setZombieAction(zombie, zombie.mode === 'chase' ? 'run' : 'walk');
      }
      animateZombiePlaceholder(zombie, delta);
      zombie.healthSprite.quaternion.copy(camera.quaternion);
      continue;
    }

    if (zombie.alertTimer > 0) {
      const currentTarget = sensedPlayer
        ? { x: playerRoot.position.x, z: playerRoot.position.z }
        : zombie.lastKnown;
      if (currentTarget) {
        zombie.repathTimer -= delta;
        if (zombie.repathTimer <= 0) {
          zombie.pathParents = makePathParentsFromPlayer(currentTarget.x, currentTarget.z);
          zombie.repathTimer = 0.38;
        }
        const cx = Math.round(zombie.root.position.x / CELL);
        const cz = Math.round(zombie.root.position.z / CELL);
        const nextKey = zombie.pathParents?.get(key(cx, cz));
        let target = currentTarget;
        if (nextKey) {
          const [nx, nz] = nextKey.split(',').map(Number);
          target = { x: nx * CELL, z: nz * CELL };
        }
        const chaseSpeed = sensedPlayer ? zombie.chaseSpeed : zombie.chaseSpeed * .72;
        moveZombieToward(zombie, target.x, target.z, delta, chaseSpeed);
      }
      if (distance <= zombie.attackDistance && hasSight && zombie.attackCooldown <= 0) {
        zombie.attackRemaining = zombie.attackDuration;
        zombie.attackImpactTime = zombie.attackDuration * zombie.attackImpactFraction;
        zombie.attackCooldown = zombie.attackCooldownDuration;
        zombie.attackImpactDone = false;
        setZombieAction(zombie, 'attack');
      } else {
        setZombieAction(zombie, sensedPlayer ? 'run' : 'walk');
      }
      zombie.mode = sensedPlayer ? 'chase' : 'search';
    } else {
      zombie.patrolPause = Math.max(0, zombie.patrolPause - delta);
      if (!zombie.patrolWaypoint || Math.hypot(
        zombie.patrolWaypoint.x - zombie.root.position.x,
        zombie.patrolWaypoint.z - zombie.root.position.z
      ) < 0.82) {
        if (zombie.patrolPause <= 0) {
          zombie.patrolWaypoint = getZombiePatrolWaypoint(zombie);
          zombie.patrolPause = 0.16 + Math.random() * .38;
        }
      }
      if (zombie.patrolWaypoint) moveZombieToward(zombie, zombie.patrolWaypoint.x, zombie.patrolWaypoint.z, delta, zombie.patrolSpeed);
      setZombieAction(zombie, 'walk');
      zombie.mode = 'patrol';
    }
    animateZombiePlaceholder(zombie, delta);
    zombie.healthSprite.quaternion.copy(camera.quaternion);
  }
  setZombieStatus(nearestStatus);
}

function moveZombieToward(zombie, targetX, targetZ, delta, speed) {
  const dx = targetX - zombie.root.position.x;
  const dz = targetZ - zombie.root.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return 0;
  const directionX = dx / distance;
  const directionZ = dz / distance;
  zombie.visual.rotation.y = Math.atan2(directionX, directionZ);
  const travel = Math.min(distance, speed * delta);
  const steps = Math.max(1, Math.ceil(travel / 0.18));
  const stepX = directionX * travel / steps;
  const stepZ = directionZ * travel / steps;
  for (let i = 0; i < steps; i++) {
    const nextX = zombie.root.position.x + stepX;
    if (canOccupy(nextX, zombie.root.position.z, zombie.radius || ZOMBIE_RADIUS)) zombie.root.position.x = nextX;
    const nextZ = zombie.root.position.z + stepZ;
    if (canOccupy(zombie.root.position.x, nextZ, zombie.radius || ZOMBIE_RADIUS)) zombie.root.position.z = nextZ;
  }
  return Math.hypot(targetX - zombie.root.position.x, targetZ - zombie.root.position.z);
}

function damageZombieInstance(zombie, amount = ARROW_DAMAGE, arrowObject = null) {
  if (!zombie || zombie.dead || !Number.isFinite(amount) || amount <= 0) return false;
  zombie.health = Math.max(0, zombie.health - amount);
  drawZombieHealthBar(zombie);
  if (arrowObject) stickArrowToZombie(zombie, arrowObject);
  if (zombie.health <= 0) {
    zombie.dead = true;
    zombie.alertTimer = 0; zombie.attackRemaining = 0; zombie.hitTimer = 0;
    zombie.mode = 'dead';
    setZombieAction(zombie, 'dying');
  } else {
    // Freeze movement on the exact impact frame and recoil briefly. If a hurt
    // clip is added later it can replace this compact procedural reaction.
    zombie.hitTimer = HIT_REACTION_TIME;
    zombie.hitLean = 1;
    zombie.mode = 'hit';
    zombie.actionName = 'hit';
    zombie.visual.rotation.x = -0.22;
    if (zombie.activeAction) zombie.activeAction.paused = true;
  }
  return true;
}

function stickArrowToZombie(zombie, arrowObject) {
  zombie.root.updateMatrixWorld(true);
  const impactPoint = arrowObject.position.clone();
  let attachment = zombie.torsoBone || zombie.root;
  if (zombie.model) {
    let bestDistance = Infinity;
    zombie.model.traverse((node) => {
      if (!node.isBone) return;
      const worldPosition = node.getWorldPosition(new THREE.Vector3());
      const distance = worldPosition.distanceToSquared(impactPoint);
      if (distance < bestDistance) { bestDistance = distance; attachment = node; }
    });
  }
  attachment.attach(arrowObject);
  arrowObject.userData.stuckToZombie = zombie.id;
}

function hasClearSightBetween(fromX, fromZ, toX, toZ) {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return true;
  const dirX = dx / distance;
  const dirZ = dz / distance;
  const maxDistance = Math.max(0, distance - 0.65);
  for (const wall of wallColliders) {
    const hit = rayBoxDistance2D(fromX, fromZ, dirX, dirZ, wall, maxDistance);
    if (hit !== null && hit < maxDistance) return false;
  }
  return true;
}

function applyPlayerDamage(amount) {
  if (playerInvulnerable > 0 || playerRespawnTimer > 0) return;
  playerHealth = Math.max(0, playerHealth - amount);
  playerInvulnerable = 0.72;
  damageFlashTimer = 0.24;
  damageFlash?.classList.add('active');
  updateHealthHud();
  setZombieStatus('¡UN ZOMBI TE GOLPEÓ!');
  if (playerHealth <= 0) {
    playerRespawnTimer = 0.85;
    playerRoot.position.set(0, 0, 0);
    playerHealth = 100;
    updateHealthHud();
  }
}

function updatePlayerStatus(delta) {
  playerInvulnerable = Math.max(0, playerInvulnerable - delta);
  if (damageFlashTimer > 0) {
    damageFlashTimer = Math.max(0, damageFlashTimer - delta);
    if (damageFlashTimer === 0) damageFlash?.classList.remove('active');
  }
  if (playerRespawnTimer > 0) playerRespawnTimer = Math.max(0, playerRespawnTimer - delta);
}

function updateHealthHud() {
  if (healthValue) healthValue.textContent = String(Math.round(playerHealth));
  if (healthFill) healthFill.style.width = `${Math.max(0, playerHealth)}%`;
}

function setZombieStatus(text) {
  if (enemyStateLabel && enemyStateLabel.textContent !== text) enemyStateLabel.textContent = text;
}

// Compatibility hook for quick browser tests: damageZombie(50, 1) hits zombie #1.
window.damageZombie = function damageZombie(amount = ARROW_DAMAGE, zombieNumber = 1) {
  const zombie = zombies.find(item => item.id === zombieNumber);
  return damageZombieInstance(zombie, amount);
};

async function loadWeaponAssets(loader) {
  loadingDetail.textContent = 'Cargando arco, carcaj y flechas';
  const [bowResult, arrowResult, quiverResult, shootingResult] = await Promise.all([
    loader.loadAsync(BOW_ASSETS.bow).then(value => ({ value })).catch(error => ({ error })),
    loader.loadAsync(BOW_ASSETS.arrow).then(value => ({ value })).catch(error => ({ error })),
    loader.loadAsync(BOW_ASSETS.quiver).then(value => ({ value })).catch(error => ({ error })),
    loader.loadAsync(BOW_ASSETS.shooting).then(value => ({ value })).catch(error => ({ error }))
  ]);

  const bowTemplate = bowResult.value || createFallbackBow();
  arrowTemplate = arrowResult.value || createFallbackArrow();
  const quiverTemplate = quiverResult.value || createFallbackQuiver();
  arrowLocalForward = detectLongestModelAxis(arrowTemplate);
  normalizeProp(bowTemplate, 1.72);
  normalizeProp(arrowTemplate, 1.38);
  normalizeProp(quiverTemplate, 1.12);
  preparePropMaterials(bowTemplate);
  preparePropMaterials(arrowTemplate);
  preparePropMaterials(quiverTemplate);

  shootingClip = makeInPlaceClip(shootingResult.value?.animations?.[0] || null);
  shootingAction = shootingClip ? playerMixer.clipAction(shootingClip) : null;
  if (!bowResult.value) console.warn('[Maze Runner] No se encontró luk.fbx; se usará un arco provisional visible.', bowResult.error);
  if (!arrowResult.value) console.warn('[Maze Runner] No se encontró strzala.fbx; se usará una flecha provisional visible.', arrowResult.error);
  if (!quiverResult.value) console.warn('[Maze Runner] No se encontró kolczan.fbx; se usará un carcaj provisional visible.', quiverResult.error);
  if (!shootingAction) console.warn('[Maze Runner] No se pudo cargar Shooting Arrow.fbx; el ataque mantiene la animación de Swat si está disponible.');

  // One clearly visible pickup bundle on the floor: bow, quiver and three arrows.
  const bowPosition = new THREE.Vector3(3.25, 0.035, -1.65);
  bowWorld = new THREE.Group();
  const floorBow = bowTemplate.clone(true);
  floorBow.position.set(-.18, .16, -.10);
  floorBow.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  bowWorld.add(floorBow);

  const floorQuiver = quiverTemplate.clone(true);
  floorQuiver.position.set(.50, .25, .20);
  floorQuiver.rotation.set(Math.PI / 2, 0, -.22);
  bowWorld.add(floorQuiver);

  for (let i = 0; i < 3; i++) {
    const floorArrow = arrowTemplate.clone(true);
    floorArrow.position.set(.22 + i * .10, .12 + i * .035, -.55 + i * .20);
    floorArrow.quaternion.setFromUnitVectors(arrowLocalForward, new THREE.Vector3(1, 0, 0));
    bowWorld.add(floorArrow);
  }
  bowWorld.position.copy(bowPosition);
  scene.add(bowWorld);

  bowPickupMarker = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.32, 40),
    new THREE.MeshBasicMaterial({ color: 0xe7cc75, transparent: true, opacity: .82, side: THREE.DoubleSide })
  );
  bowPickupMarker.rotation.x = -Math.PI / 2;
  bowPickupMarker.position.set(bowPosition.x, .055, bowPosition.z);
  scene.add(bowPickupMarker);

  const character = playerVisual?.children?.[0];
  // Keep equipment attached to the animated bones, compensating for the FBX
  // model's own scale so props remain human-sized in world units.
  bowHandBone = character ? findBone(character, /left.?hand$/i) : null;
  arrowHandBone = character ? findBone(character, /right.?hand$/i) : null;
  const handParent = bowHandBone || playerVisual;
  bowHandObject = attachWorldSizedProp(bowTemplate, handParent,
    new THREE.Vector3(.02, .02, .02), new THREE.Euler(Math.PI / 2, 0, Math.PI / 2));

  const arrowParent = arrowHandBone || playerVisual;
  heldArrowObject = attachWorldSizedProp(arrowTemplate, arrowParent,
    new THREE.Vector3(.02, .01, .04), null);
  heldArrowObject.quaternion.setFromUnitVectors(arrowLocalForward, new THREE.Vector3(0, 0, 1));
  heldArrowObject.visible = false;

  const backBone = character ? findBone(character, /spine2?$|spine1$/i) : null;
  const backParent = backBone || playerVisual;
  quiverObject = attachWorldSizedProp(quiverTemplate, backParent,
    new THREE.Vector3(.17, .02, -.20), new THREE.Euler(0, Math.PI, 0));
  quiverObject.visible = false;

  bowHandObject.visible = false;
  updateWeaponHud();
}

function preparePropMaterials(object) {
  object.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    const setMaterial = (material) => {
      const copy = material.clone();
      if ('roughness' in copy) copy.roughness = Math.max(.55, copy.roughness ?? .8);
      if ('metalness' in copy) copy.metalness = Math.min(.12, copy.metalness ?? 0);
      if ('emissiveIntensity' in copy) copy.emissiveIntensity = Math.min(copy.emissiveIntensity || 0, .12);
      return copy;
    };
    node.material = Array.isArray(node.material) ? node.material.map(setMaterial) : setMaterial(node.material);
  });
}

function attachWorldSizedProp(template, parent, worldPosition, rotation) {
  const prop = template.clone(true);
  const parentScale = parent.getWorldScale(new THREE.Vector3());
  const safeScale = new THREE.Vector3(
    1 / Math.max(Math.abs(parentScale.x), .00001),
    1 / Math.max(Math.abs(parentScale.y), .00001),
    1 / Math.max(Math.abs(parentScale.z), .00001)
  );
  prop.scale.multiply(safeScale);
  prop.position.set(
    worldPosition.x * safeScale.x,
    worldPosition.y * safeScale.y,
    worldPosition.z * safeScale.z
  );
  if (rotation) prop.rotation.copy(rotation);
  parent.add(prop);
  return prop;
}

function createFallbackBow() {
  const group = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(.58, .045, 10, 48, Math.PI * 1.45), new THREE.MeshStandardMaterial({ color: 0x8a5428, roughness: .8 }));
  bow.rotation.z = -Math.PI * .5;
  group.add(bow);
  const string = new THREE.Mesh(new THREE.CylinderGeometry(.009, .009, 1.05, 6), new THREE.MeshStandardMaterial({ color: 0xd9d0b6, roughness: .8 }));
  string.position.x = .34; group.add(string);
  return group;
}

function createFallbackArrow() {
  const group = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, 1.25, 7), new THREE.MeshStandardMaterial({ color: 0x9a6a39, roughness: .8 }));
  shaft.rotation.z = Math.PI / 2; group.add(shaft);
  const head = new THREE.Mesh(new THREE.ConeGeometry(.07, .20, 6), new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: .22, roughness: .5 }));
  head.rotation.z = -Math.PI / 2; head.position.x = .72; group.add(head);
  return group;
}

function createFallbackQuiver() {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.20, .28, .86, 10), new THREE.MeshStandardMaterial({ color: 0x4b3022, roughness: .9 }));
  group.add(body);
  return group;
}

function detectLongestModelAxis(object) {
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object);
  const min = bounds.min;
  const max = bounds.max;
  const size = new THREE.Vector3(); bounds.getSize(size);
  let axis = new THREE.Vector3(1, 0, 0);
  let minimum = min.x, maximum = max.x;
  if (size.y > size.x && size.y >= size.z) { axis.set(0, 1, 0); minimum = min.y; maximum = max.y; }
  else if (size.z > size.x && size.z > size.y) { axis.set(0, 0, 1); minimum = min.z; maximum = max.z; }
  // Most downloaded arrow FBX files place the shaft from their origin toward
  // the positive end of the longest axis; flip only when the pivot is nearer max.
  if (Math.abs(maximum) < Math.abs(minimum)) axis.negate();
  return axis;
}

function normalizeProp(object, maxDimension) {
  object.updateMatrixWorld(true);
  const initialBounds = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3(); initialBounds.getSize(size);
  const largestDimension = Math.max(size.x, size.y, size.z, .001);
  object.scale.multiplyScalar(maxDimension / largestDimension);
  object.updateMatrixWorld(true);
  // FBX pivots are not always at the model center. Recenter each prop so the
  // ground pickup and the hand attachment use the same predictable origin.
  const centeredBounds = new THREE.Box3().setFromObject(object);
  const center = centeredBounds.getCenter(new THREE.Vector3());
  object.position.sub(center);
  object.updateMatrixWorld(true);
}

function setupWeaponButton() {
  actionButton.addEventListener('click', () => {
    if (!bowPickedUp) {
      if (arrowPickupDistance <= BOW_PICKUP_DISTANCE) pickUpBow();
      return;
    }
    fireArrow();
  });
  updateWeaponHud();
}

function pickUpBow() {
  if (bowPickedUp || !bowHandObject) return;
  bowPickedUp = true;
  bowHandObject.visible = true;
  if (bowPickupMarker) bowPickupMarker.visible = false;
  if (bowWorld) { bowWorld.visible = false; bowWorld.removeFromParent(); }
  if (quiverObject) quiverObject.visible = true;
  ammoHud.classList.remove('hidden');
  aimCrosshair.classList.remove('hidden');
  updateWeaponHud();
}

function updateWeaponHud() {
  if (!actionButton) return;
  if (!bowPickedUp) {
    const close = arrowPickupDistance <= BOW_PICKUP_DISTANCE;
    actionButton.textContent = close ? 'TOMAR' : 'ATACAR';
    actionButton.disabled = !close;
    actionButton.classList.toggle('ready', close);
  } else {
    actionButton.textContent = arrowsRemaining > 0 ? (shootingInProgress ? '...' : 'ATACAR') : 'SIN FLECHAS';
    actionButton.disabled = arrowsRemaining <= 0 || shootingInProgress;
  }
  if (ammoValue) ammoValue.textContent = String(arrowsRemaining);
}

function fireArrow() {
  if (!bowPickedUp || arrowsRemaining <= 0 || shootingInProgress || !arrowTemplate) return;
  shootingInProgress = true;
  shootingReleasedArrow = false;
  shootingTimer = 0;
  shootingDrawAt = shootingClip ? shootingClip.duration * .26 : .15;
  shootingReleaseAt = shootingClip ? shootingClip.duration * .68 : .38;
  if (heldArrowObject) heldArrowObject.visible = false;
  if (shootingAction) {
    shootingAction.enabled = true;
    shootingAction.reset();
    shootingAction.setLoop(THREE.LoopOnce, 1);
    shootingAction.clampWhenFinished = true;
    shootingAction.timeScale = 1;
    shootingAction.setEffectiveWeight(1);
    shootingAction.fadeIn(.08).play();
    if (activeAction && activeAction !== shootingAction) activeAction.fadeOut(.10);
    activeAction = shootingAction;
  }
  updateWeaponHud();
}

function spawnArrowProjectile() {
  if (!arrowTemplate || arrowsRemaining <= 0) return;
  const arrow = arrowTemplate.clone(true);
  arrow.visible = true;
  const cameraDirection = new THREE.Vector3(); camera.getWorldDirection(cameraDirection);
  const targetPoint = camera.position.clone().addScaledVector(cameraDirection, 48);
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(playerVisual.quaternion).normalize();
  const start = bowHandObject ? bowHandObject.getWorldPosition(new THREE.Vector3()) : playerRoot.position.clone().add(new THREE.Vector3(0, 1.55, 0));
  start.addScaledVector(facing, .34).add(new THREE.Vector3(0, .06, 0));
  const direction = targetPoint.sub(start).normalize();
  arrow.position.copy(start);
  arrow.quaternion.setFromUnitVectors(arrowLocalForward, direction);
  scene.add(arrow);
  projectiles.push({ object: arrow, direction, distance: 0, life: 0, active: true });
  arrowsRemaining = Math.max(0, arrowsRemaining - 1);
  updateWeaponHud();
}

function updateWeapon(delta) {
  if (shootingInProgress) {
    shootingTimer += delta;
    const animationTime = shootingAction ? shootingAction.time : shootingTimer;
    if (!shootingReleasedArrow && animationTime >= shootingDrawAt && heldArrowObject) heldArrowObject.visible = true;
    if (!shootingReleasedArrow && animationTime >= shootingReleaseAt) {
      shootingReleasedArrow = true;
      if (heldArrowObject) heldArrowObject.visible = false;
      spawnArrowProjectile();
    }
    const duration = shootingClip?.duration || .9;
    if (shootingTimer >= duration + .08) {
      shootingInProgress = false;
      if (heldArrowObject) heldArrowObject.visible = false;
      if (shootingAction) shootingAction.fadeOut(.08);
      switchAction(playerMoving ? runningAction : idleAction || runningAction);
      updateWeaponHud();
    }
  }

  if (!bowPickedUp && bowWorld && bowWorld.parent === scene) {
    arrowPickupDistance = Math.hypot(
      playerRoot.position.x - bowWorld.position.x,
      playerRoot.position.z - bowWorld.position.z
    );
    if (bowPickupMarker) {
      bowPickupMarker.rotation.z += delta * .65;
      const pulse = 1 + Math.sin(elapsed * 2.6) * .035;
      bowPickupMarker.scale.setScalar(pulse);
    }
  } else if (!bowPickedUp) {
    arrowPickupDistance = Infinity;
  }
  updateWeaponHud();

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const projectile = projectiles[i];
    const step = ARROW_SPEED * delta;
    const origin = projectile.object.position.clone();
    const horizontal = Math.hypot(projectile.direction.x, projectile.direction.z);
    let wallDistance = Infinity;
    if (horizontal > .0001) {
      const distance2D = getNearestWallHit(origin.x, origin.z, projectile.direction.x / horizontal, projectile.direction.z / horizontal, ARROW_SPEED * delta * horizontal + .02);
      if (distance2D !== null) wallDistance = distance2D / horizontal;
    }

    const raycaster = new THREE.Raycaster(origin, projectile.direction, 0, step + .12);
    let nearestHit = null;
    let nearestZombie = null;
    for (const zombie of zombies) {
      if (zombie.dead) continue;
      const targets = zombie.model ? [zombie.model] : zombie.visual.children;
      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length && (!nearestHit || hits[0].distance < nearestHit.distance)) {
        nearestHit = hits[0]; nearestZombie = zombie;
      }
    }

    if (nearestHit && nearestHit.distance <= Math.min(step + .12, wallDistance)) {
      projectile.object.position.copy(nearestHit.point);
      damageZombieInstance(nearestZombie, ARROW_DAMAGE, projectile.object);
      projectiles.splice(i, 1);
      continue;
    }
    if (wallDistance <= step) {
      scene.remove(projectile.object);
      projectiles.splice(i, 1);
      continue;
    }

    projectile.object.position.addScaledVector(projectile.direction, step);
    projectile.distance += step; projectile.life += delta;
    if (projectile.distance >= ARROW_MAX_DISTANCE || projectile.life > 3.2) {
      scene.remove(projectile.object);
      projectiles.splice(i, 1);
    }
  }
}

function getNearestWallHit(x, z, dirX, dirZ, maxDistance) {
  let nearest = null;
  for (const wall of wallColliders) {
    const hit = rayBoxDistance2D(x, z, dirX, dirZ, wall, maxDistance);
    if (hit !== null && (nearest === null || hit < nearest)) nearest = hit;
  }
  return nearest;
}

function getMazeNeighbors(cell) {
  const result = [];
  const cellInsidePlaza = Math.max(Math.abs(cell.x * CELL), Math.abs(cell.z * CELL)) < PLAZA_HALF_SIZE - WALL_THICKNESS;
  for (const direction of ZOMBIE_NAV_DIRECTIONS) {
    const next = worldCellMap.get(key(cell.x + direction.dx, cell.z + direction.dz));
    if (!next) continue;
    const nextInsidePlaza = Math.max(Math.abs(next.x * CELL), Math.abs(next.z * CELL)) < PLAZA_HALF_SIZE - WALL_THICKNESS;

    // The square courtyard is physically open, so its internal grid walls
    // must not split the navigation graph.
    if (cellInsidePlaza && nextInsidePlaza) {
      result.push(next);
      continue;
    }

    // Only the two real east/west openings in the square wall connect the courtyard.
    if (cellInsidePlaza !== nextInsidePlaza) {
      if (!cell.walls[direction.wall] && passageClearsCentralPlaza(cell, next)) result.push(next);
      continue;
    }

    if (!cell.walls[direction.wall]) result.push(next);
  }
  return result;
}

function passageClearsCentralPlaza(a, b) {
  const midX = (a.x + b.x) * 0.5 * CELL;
  const midZ = (a.z + b.z) * 0.5 * CELL;
  // The square courtyard has entrances only through its east and west sides.
  const crossesEastWestSide = Math.abs(midX) >= PLAZA_HALF_SIZE - CELL * .35;
  return crossesEastWestSide && Math.abs(midZ) <= PLAZA_GATE_HALF_WIDTH + CELL * .18;
}

function findFarthestMazeCell(startX, startZ) {
  const startKey = key(startX, startZ);
  const startCell = worldCellMap.get(startKey) || worldCellMap.get(key(0, 0));
  const queue = [{ cell: startCell, distance: 0 }];
  const visited = new Set([key(startCell.x, startCell.z)]);
  let farthestAny = startCell;
  let farthestOutside = null;
  let farthestAnyDistance = -1;
  let farthestOutsideDistance = -1;
  for (let i = 0; i < queue.length; i++) {
    const { cell, distance } = queue[i];
    if (distance > farthestAnyDistance) {
      farthestAny = cell;
      farthestAnyDistance = distance;
    }
    const outsideSquare = Math.max(Math.abs(cell.x * CELL), Math.abs(cell.z * CELL));
    if (outsideSquare > PLAZA_HALF_SIZE + CELL * 0.35 && distance > farthestOutsideDistance) {
      farthestOutside = cell;
      farthestOutsideDistance = distance;
    }
    for (const next of getMazeNeighbors(cell)) {
      const nextKey = key(next.x, next.z);
      if (visited.has(nextKey)) continue;
      visited.add(nextKey);
      queue.push({ cell: next, distance: distance + 1 });
    }
  }
  // Prefer a reachable outer-maze cell so the test enemy does not spawn in the courtyard.
  return farthestOutside || farthestAny;
}

function makePathParentsFromPlayer(targetX, targetZ) {
  const targetCellX = Math.round(targetX / CELL);
  const targetCellZ = Math.round(targetZ / CELL);
  const targetCell = worldCellMap.get(key(targetCellX, targetCellZ)) || worldCellMap.get(key(0, 0));
  const targetKey = key(targetCell.x, targetCell.z);
  const queue = [targetCell];
  const parents = new Map([[targetKey, null]]);
  while (queue.length) {
    const current = queue.shift();
    const currentKey = key(current.x, current.z);
    for (const next of getMazeNeighbors(current)) {
      const nextKey = key(next.x, next.z);
      if (parents.has(nextKey)) continue;
      parents.set(nextKey, currentKey);
      queue.push(next);
    }
  }
  return parents;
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
  if (!playerRoot || levelFinished) return;
  if (shootingInProgress) { playerMoving = false; return; }
  const kb = window.getKeyboardInput?.() || { x: 0, y: 0 };
  let ix = joystickVector.x;
  let iy = joystickVector.y;
  if (Math.abs(kb.x) + Math.abs(kb.y) > 0) { ix = kb.x; iy = kb.y; }
  const inputLength = Math.hypot(ix, iy);
  const moving = inputLength > .08;
  playerMoving = moving;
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
  checkLevelExit();
}

function checkLevelExit() {
  if (!playerRoot || !mazeExit || levelFinished) return;
  const exitEdgeZ = mazeExit.z * CELL - HALF;
  const insideGateWidth = Math.abs(playerRoot.position.x - mazeExit.x * CELL) <= 3.15;
  if (insideGateWidth && playerRoot.position.z <= exitEdgeZ - 1.35) finishLevel();
}

function worldToWallLocal(x, z, wall) {
  const dx = x - wall.x;
  const dz = z - wall.z;
  const angle = wall.angle || 0;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}

function canOccupy(x, z, radius = PLAYER_RADIUS) {
  // Circle-vs-oriented-box collision. This also handles the curved plaza wall segments.
  for (const wall of wallColliders) {
    const local = worldToWallLocal(x, z, wall);
    if (local.x + radius < wall.minX || local.x - radius > wall.maxX ||
        local.z + radius < wall.minZ || local.z - radius > wall.maxZ) continue;
    const closestX = clamp(local.x, wall.minX, wall.maxX);
    const closestZ = clamp(local.z, wall.minZ, wall.maxZ);
    const dx = local.x - closestX;
    const dz = local.z - closestZ;
    if (dx * dx + dz * dz < radius * radius) return false;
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

  // The camera stays behind Swat, but its aim point is projected far ahead.
  // This moves the effective aiming point off the character instead of aiming
  // into Swat's own chest as the previous player-centered lookAt did.
  const cameraAnchor = new THREE.Vector3(
    playerRoot.position.x,
    playerRoot.position.y + 1.42,
    playerRoot.position.z
  );
  const forward = new THREE.Vector3(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
  const aimTarget = cameraAnchor.clone().addScaledVector(forward, 24);
  aimTarget.y += (0.22 - cameraPitch) * 10.5;

  const desiredDistance = 4.7;
  const cameraHeight = 2.18 + cameraPitch * 2.0;
  const desiredPosition = playerRoot.position.clone().add(
    new THREE.Vector3(
      Math.sin(cameraYaw) * desiredDistance,
      cameraHeight,
      Math.cos(cameraYaw) * desiredDistance
    )
  );

  const offset = desiredPosition.clone().sub(cameraAnchor);
  const horizontalLength = Math.hypot(offset.x, offset.z);
  const dirX = offset.x / Math.max(0.001, horizontalLength);
  const dirZ = offset.z / Math.max(0.001, horizontalLength);
  let safeHorizontalDistance = horizontalLength;
  for (const wall of wallColliders) {
    const hitDistance = rayBoxDistance2D(
      cameraAnchor.x, cameraAnchor.z, dirX, dirZ, wall, safeHorizontalDistance
    );
    if (hitDistance !== null && hitDistance < safeHorizontalDistance) {
      safeHorizontalDistance = Math.max(0.42, hitDistance - 0.38);
    }
  }

  const fraction = safeHorizontalDistance / Math.max(0.001, horizontalLength);
  const safePosition = cameraAnchor.clone().add(offset.multiplyScalar(fraction));
  const easing = 1 - Math.exp(-(safeHorizontalDistance < horizontalLength ? 20 : 9) * delta);
  camera.position.lerp(safePosition, easing);
  camera.lookAt(aimTarget.x, aimTarget.y, aimTarget.z);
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
      // North-up map: the maze itself never rotates. Only the player arrow turns.
      return { x: cx + dx * scale, y: cy + dz * scale };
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

    // Temporary test markers: all three enemies remain visible on the map,
    // even in unexplored/dark cells, until the marker is removed in a later pass.
    for (const zombie of zombies) {
      if (!zombie.root.visible) continue;
      const zombiePoint = toMap(zombie.root.position.x, zombie.root.position.z);
      mapCtx.save();
      mapCtx.shadowColor = '#ff1e18';
      mapCtx.shadowBlur = 9;
      mapCtx.fillStyle = zombie.dead ? '#8f7773' : '#ff3028';
      mapCtx.beginPath();
      mapCtx.arc(zombiePoint.x, zombiePoint.y, 4.3, 0, Math.PI * 2);
      mapCtx.fill();
      mapCtx.shadowBlur = 0;
      mapCtx.strokeStyle = '#fff1e8';
      mapCtx.lineWidth = 1.3;
      mapCtx.stroke();
      mapCtx.restore();
    }

    // The player direction rotates locally; the map remains north-up.
    mapCtx.save();
    mapCtx.translate(playerPoint.x, playerPoint.y);
    mapCtx.rotate(facing);
    mapCtx.fillStyle = 'rgba(255,218,104,.20)';
    mapCtx.beginPath();
    mapCtx.moveTo(0, 0);
    mapCtx.lineTo(-12, -29);
    mapCtx.arc(0, 0, 31, -Math.PI / 2 - .40, -Math.PI / 2 + .40);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.fillStyle = '#ffe27d';
    mapCtx.strokeStyle = 'rgba(17,27,23,.95)';
    mapCtx.lineWidth = 1.6;
    mapCtx.beginPath();
    mapCtx.moveTo(0, -7.5);
    mapCtx.lineTo(5.8, 5.5);
    mapCtx.lineTo(0, 3.0);
    mapCtx.lineTo(-5.8, 5.5);
    mapCtx.closePath();
    mapCtx.fill();
    mapCtx.stroke();
    mapCtx.restore();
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
  if (!levelFinished) {
    if (playerMixer) playerMixer.update(delta);
    if (playerRoot) updatePlayer(delta);
    for (const zombie of zombies) zombie.mixer?.update(delta);
    updateZombies(delta);
    updateWeapon(delta);
    updatePlayerStatus(delta);
  }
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
