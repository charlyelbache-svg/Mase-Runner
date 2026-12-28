import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Vite copies files from assets/ to the root of dist/ for the Android bundle.
const ASSET = import.meta.env.PROD ? './' : './assets/';
const CELL = 9.6;
const HALF = CELL / 2;
const GRID_RADIUS = 12.25;
const WALL_HEIGHT = 9.2;
const WALL_THICKNESS = 0.82;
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
let npcCharacters = [];
let wallColliders = [];
let wallSegments = [];
let worldCells = [];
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
  errorMessage.textContent = `No se pudo abrir Running.fbx o Idle.fbx. ${error?.message || 'Comprueba los nombres y la carpeta assets.'}`;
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

function loadTiledTexture(relativePath, repeatX, repeatY, maxAnisotropy = 8) {
  const texture = new THREE.TextureLoader().load(
    `${ASSET}${relativePath}`,
    undefined,
    undefined,
    (error) => console.error(`No se pudo cargar la textura ${relativePath}`, error)
  );
  texture.colorSpace = THREE.SRGBColorSpace;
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
  const clearingTexture = groundTexture.clone();
  clearingTexture.repeat.set(3.2, 3.2);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(139, 128),
    new THREE.MeshStandardMaterial({ map: groundTexture, roughness: 1, color: 0xffffff })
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
  const wallTexture = loadTiledTexture('textures/wall_stone.png', 2, 2);
  const wallMaterial = new THREE.MeshStandardMaterial({
    map: wallTexture,
    roughness: .94,
    metalness: 0,
    color: 0xffffff
  });
  const wallGeo = new THREE.BoxGeometry(CELL + .16, WALL_HEIGHT, WALL_THICKNESS);
  const wallGeoRotated = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, CELL + .16);
  const horizontalWalls = [];
  const verticalWalls = [];
  const addWall = (x, z, horizontal) => {
    (horizontal ? horizontalWalls : verticalWalls).push({ x, z });
    const halfX = horizontal ? (CELL + .16) / 2 : WALL_THICKNESS / 2;
    const halfZ = horizontal ? WALL_THICKNESS / 2 : (CELL + .16) / 2;
    wallColliders.push({ minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ });
    wallSegments.push({ x, z, halfX, halfZ });
  };

  for (const cell of cells.values()) {
    const x = cell.x * CELL;
    const z = cell.z * CELL;
    if (cell.walls.N) addWall(x, z - HALF, true);
    if (cell.walls.E) addWall(x + HALF, z, false);
    // South and west are emitted only on the outside rim, avoiding duplicates.
    if (!cells.has(key(cell.x, cell.z + 1))) addWall(x, z + HALF, true);
    if (!cells.has(key(cell.x - 1, cell.z))) addWall(x - HALF, z, false);
  }

  // Instancing keeps the many repeated wall blocks to two draw calls, which is friendlier to phones.
  const addWallInstances = (geometry, positions) => {
    if (!positions.length) return;
    const instances = new THREE.InstancedMesh(geometry, wallMaterial, positions.length);
    const transform = new THREE.Object3D();
    positions.forEach((p, i) => {
      transform.position.set(p.x, WALL_HEIGHT / 2, p.z);
      transform.updateMatrix();
      instances.setMatrixAt(i, transform.matrix);
    });
    instances.instanceMatrix.needsUpdate = true;
    instances.castShadow = true;
    instances.receiveShadow = true;
    instances.computeBoundingSphere();
    scene.add(instances);
  };
  addWallInstances(wallGeo, horizontalWalls);
  addWallInstances(wallGeoRotated, verticalWalls);

  // Central start clearing: a soft grassy circle, kept free of walls by the maze generator.
  const clearing = new THREE.Mesh(
    new THREE.CircleGeometry(18.5, 72),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, map: clearingTexture })
  );
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.y = 0.015;
  clearing.receiveShadow = true;
  scene.add(clearing);

  // A small landmark at the centre makes the starting clearing easy to recognise.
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
}

function key(x, z) { return `${x},${z}`; }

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

  // Depth-first maze generation from the centre. The broad cell size creates generous passages.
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

  // Open the middle into a broad circular plaza with several exits into the maze.
  for (const cell of cells.values()) {
    const cx = cell.x * CELL;
    const cz = cell.z * CELL;
    for (const d of dirs) {
      const edgeX = cx + d.dx * HALF;
      const edgeZ = cz + d.dz * HALF;
      if (Math.hypot(edgeX, edgeZ) < 19.3) {
        cell.walls[d.wall] = false;
        const neighbor = cells.get(key(cell.x + d.dx, cell.z + d.dz));
        if (neighbor) neighbor.walls[d.opposite] = false;
      }
    }
  }
  return cells;
}

async function loadCharacters() {
  const loader = new FBXLoader();
  loadingDetail.textContent = 'Leyendo Running.fbx e Idle.fbx';
  const [runningFBX, idleFBX] = await Promise.all([
    loader.loadAsync(`${ASSET}Running.fbx`),
    loader.loadAsync(`${ASSET}Idle.fbx`)
  ]);

  if (!runningFBX.children.length) throw new Error('Running.fbx no contiene un modelo 3D visible.');
  runningClip = makeInPlaceClip(runningFBX.animations?.[0] || null);
  idleClip = makeInPlaceClip(idleFBX.animations?.[0] || null);
  if (!runningClip) console.warn('No se encontró una animación dentro de Running.fbx.');
  if (!idleClip) console.warn('No se encontró una animación dentro de Idle.fbx.');

  const character = runningFBX;
  prepareCharacterModel(character, 1.92);
  // Idle.fbx also contains its own skinned character mesh, so it can serve as a second body.
  prepareCharacterModel(idleFBX, 1.92);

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

  addNameLabel(playerRoot, 'JUGADOR', '#173d2e');

  // Three figures are shown in the starting plaza: the Running body, the separate
  // skinned body included in Idle.fbx, and one temporary clone while a third unique FBX is absent.
  const npcDefinitions = [
    { body: idleFBX, x: -6.2, z: -5.0, name: 'PERSONAJE 02', tint: 0x8a9fc5 },
    { body: SkeletonUtils.clone(character), x: 6.2, z: -5.0, name: 'PERSONAJE 03', tint: 0xb7a078 }
  ];
  for (const info of npcDefinitions) {
    const body = info.body;
    tintModel(body, info.tint);
    const group = new THREE.Group();
    group.position.set(info.x, 0, info.z);
    const visual = new THREE.Group();
    visual.add(body);
    visual.rotation.y = Math.PI;
    group.add(visual);
    scene.add(group);
    addNameLabel(group, info.name, '#34445f');
    const mixer = new THREE.AnimationMixer(body);
    const idle = idleClip ? mixer.clipAction(idleClip) : null;
    if (idle) idle.play();
    npcCharacters.push({ root: group, mixer, idle });
  }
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

function tintModel(object, tint) {
  const tintColor = new THREE.Color(tint);
  object.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const apply = (m) => {
      const mat = m.clone();
      if (mat.color) mat.color.lerp(tintColor, .16);
      return mat;
    };
    child.material = Array.isArray(child.material) ? child.material.map(apply) : apply(child.material);
  });
}

function addNameLabel(parent, label, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(248,250,241,.91)';
  roundRect(ctx, 10, 15, 492, 98, 26); ctx.fill();
  ctx.strokeStyle = 'rgba(39,56,43,.22)'; ctx.lineWidth = 4; roundRect(ctx, 10, 15, 492, 98, 26); ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = '800 43px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 65);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(3.3, .83, 1);
  sprite.position.set(0, 2.65, 0);
  parent.add(sprite);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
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

function canOccupy(x, z) {
  // Circular player-vs-wall collision against every nearby axis-aligned wall segment.
  for (const wall of wallColliders) {
    if (x + PLAYER_RADIUS < wall.minX || x - PLAYER_RADIUS > wall.maxX || z + PLAYER_RADIUS < wall.minZ || z - PLAYER_RADIUS > wall.maxZ) continue;
    const closestX = clamp(x, wall.minX, wall.maxX);
    const closestZ = clamp(z, wall.minZ, wall.maxZ);
    const dx = x - closestX;
    const dz = z - closestZ;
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
  let near = 0;
  let far = maxDistance;
  const axes = [
    [originX, dirX, box.minX - 0.20, box.maxX + 0.20],
    [originZ, dirZ, box.minZ - 0.20, box.maxZ + 0.20]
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
  mapCtx.clearRect(0, 0, w, h);
  mapCtx.save();
  mapCtx.beginPath(); mapCtx.arc(w/2, h/2, 86, 0, Math.PI * 2); mapCtx.clip();
  mapCtx.fillStyle = 'rgba(20,39,34,.88)'; mapCtx.fillRect(0, 0, w, h);
  if (playerRoot) {
    const range = 122;
    const scale = 82 / range;
    const px = playerRoot.position.x;
    const pz = playerRoot.position.z;
    mapCtx.strokeStyle = 'rgba(223,218,183,.82)';
    mapCtx.lineWidth = 1.65;
    for (const wall of wallSegments) {
      const cx = wall.x - px;
      const cz = wall.z - pz;
      if (Math.abs(cx) > range || Math.abs(cz) > range) continue;
      mapCtx.beginPath();
      if (wall.halfX > wall.halfZ) {
        mapCtx.moveTo(w/2 + (cx - wall.halfX) * scale, h/2 + cz * scale);
        mapCtx.lineTo(w/2 + (cx + wall.halfX) * scale, h/2 + cz * scale);
      } else {
        mapCtx.moveTo(w/2 + cx * scale, h/2 + (cz - wall.halfZ) * scale);
        mapCtx.lineTo(w/2 + cx * scale, h/2 + (cz + wall.halfZ) * scale);
      }
      mapCtx.stroke();
    }
    mapCtx.fillStyle = '#ffe27d';
    mapCtx.beginPath(); mapCtx.arc(w/2, h/2, 4.2, 0, Math.PI*2); mapCtx.fill();
    mapCtx.strokeStyle = 'rgba(255,226,125,.8)'; mapCtx.lineWidth = 1;
    mapCtx.beginPath(); mapCtx.moveTo(w/2, h/2); mapCtx.lineTo(w/2 + lastMoveDirection.x * 12, h/2 + lastMoveDirection.z * 12); mapCtx.stroke();
    for (const npc of npcCharacters) {
      const nx = w/2 + (npc.root.position.x - px) * scale;
      const nz = h/2 + (npc.root.position.z - pz) * scale;
      if (Math.hypot(nx - w/2, nz - h/2) < 82) {
        mapCtx.fillStyle = '#8ed3ff'; mapCtx.beginPath(); mapCtx.arc(nx, nz, 3, 0, Math.PI*2); mapCtx.fill();
      }
    }
  }
  mapCtx.restore();
  mapCtx.strokeStyle = 'rgba(239,244,225,.78)'; mapCtx.lineWidth = 2;
  mapCtx.beginPath(); mapCtx.arc(w/2, h/2, 87, 0, Math.PI*2); mapCtx.stroke();
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), .05);
  elapsed += delta;
  mapTimer += delta;
  if (playerMixer) playerMixer.update(delta);
  for (const npc of npcCharacters) npc.mixer.update(delta);
  if (playerRoot) updatePlayer(delta);
  updateCamera(delta);
  if (mapTimer >= .12) { drawMinimap(); mapTimer = 0; }
  renderer.render(scene, camera);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight);
}
