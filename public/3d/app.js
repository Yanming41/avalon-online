import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { createMaterials, buildAllModels } from './models.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#stage');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0c0907);
scene.fog = new THREE.FogExp2(0x0c0907, 0.042);

// 程序化 HDR 环境贴图（金属反射立刻电影级！）
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.8, 7.6);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.minDistance = 2.6;
controls.maxDistance = 18;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.3;

// 三点戏剧灯光
const keyLight = new THREE.DirectionalLight(0xffcf86, 3.2);
keyLight.position.set(-5, 7, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 25;
const sc = 8;
keyLight.shadow.camera.left = -sc; keyLight.shadow.camera.right = sc;
keyLight.shadow.camera.top = sc; keyLight.shadow.camera.bottom = -sc;
keyLight.shadow.bias = -0.0005;

const rimLight = new THREE.DirectionalLight(0x6bb8ff, 1.9);
rimLight.position.set(6, 3, -6);

const fillLight = new THREE.PointLight(0xffa044, 1.6, 18, 1.6);
fillLight.position.set(0, -3.5, 4);

const hemiLight = new THREE.HemisphereLight(0x6d6152, 0x16110e, 0.65);

scene.add(keyLight, rimLight, fillLight, hemiLight);

// 暗石陈列圆台（给模型柔和投影）
const stageDisc = new THREE.Mesh(
  new THREE.CylinderGeometry(8.5, 9.2, 0.4, 72),
  new THREE.MeshStandardMaterial({ color: 0x15100c, metalness: 0.3, roughness: 0.72 }),
);
stageDisc.position.y = -3.15;
stageDisc.receiveShadow = true;
scene.add(stageDisc);

// Subtle golden floor ring
const floorRing = new THREE.Mesh(
  new THREE.TorusGeometry(4.4, 0.025, 8, 96),
  new THREE.MeshStandardMaterial({ color: 0xc99c4c, emissive: 0x3b2608, emissiveIntensity: 0.6, metalness: 0.85, roughness: 0.35 }),
);
floorRing.rotation.x = Math.PI / 2;
floorRing.position.y = -2.94;
scene.add(floorRing);

// 飘浮金色尘埃粒子（增加中世纪氛围）
const dustCount = 120;
const dustPos = new Float32Array(dustCount * 3);
for (let i = 0; i < dustCount; i++) {
  const rad = 2.5 + Math.random() * 8;
  const ang = Math.random() * Math.PI * 2;
  dustPos[i * 3] = Math.cos(ang) * rad;
  dustPos[i * 3 + 1] = -2.5 + Math.random() * 7.5;
  dustPos[i * 3 + 2] = Math.sin(ang) * rad;
}
const dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xf0c975, size: 0.055, transparent: true, opacity: 0.48 }));
scene.add(dust);

// 光影预设
const LIGHTS = {
  candle: { bg: 0x0c0907, fog: 0x0c0907, key: [0xffcc7c, 3.4, -5, 7, 6], rim: [0x6bb8ff, 1.85, 6, 3, -6], fill: [0xff9a38, 1.7], hemi: [0x705d49, 0x16110e, 0.65], env: 0.85, exp: 1.2 },
  moon:   { bg: 0x060b14, fog: 0x060b14, key: [0xcde7ff, 3.2, -5, 7, 6], rim: [0x3aa3ff, 2.5, 6, 4, -5], fill: [0x4c8dff, 1.4], hemi: [0x3c5a80, 0x0b101a, 0.72], env: 0.95, exp: 1.18 },
  studio: { bg: 0x181716, fog: 0x181716, key: [0xfff4e4, 3.6, 4, 8, 7], rim: [0xddeaff, 2.0, -6, 4, -5], fill: [0xfff0dd, 1.3], hemi: [0xffffff, 0x33302c, 0.95], env: 1.15, exp: 1.25 },
};
function applyLight(name) {
  const L = LIGHTS[name] || LIGHTS.candle;
  scene.background.setHex(L.bg);
  scene.fog.color.setHex(L.fog);
  keyLight.color.setHex(L.key[0]); keyLight.intensity = L.key[1]; keyLight.position.set(L.key[2], L.key[3], L.key[4]);
  rimLight.color.setHex(L.rim[0]); rimLight.intensity = L.rim[1]; rimLight.position.set(L.rim[2], L.rim[3], L.rim[4]);
  fillLight.color.setHex(L.fill[0]); fillLight.intensity = L.fill[1];
  hemiLight.color.setHex(L.hemi[0]); hemiLight.groundColor.setHex(L.hemi[1]); hemiLight.intensity = L.hemi[2];
  scene.environmentIntensity = L.env;
  renderer.toneMappingExposure = L.exp;
  document.querySelectorAll('#lightSeg button').forEach((b) => b.classList.toggle('on', b.dataset.l === name));
}

// 构建所有模型
const mats = createMaterials();
const MODELS = buildAllModels(mats);
const holder = new THREE.Group();
scene.add(holder);

let active = null;
let refMode = false;
let flipped = false;
let targetFlipY = 0;

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('on'), 2400);
}

function selectModel(id, instant = false) {
  const m = MODELS.find((x) => x.id === id) || MODELS[0];
  if (active && active.group.parent) holder.remove(active.group);
  active = m;
  holder.add(m.group);
  refMode = false;
  flipped = false;
  targetFlipY = 0;
  holder.rotation.y = 0;
  if (m.setRefMode) m.setRefMode(false);
  if (m.setExplode) m.setExplode(0);
  $('#expRange').value = 0;
  $('#expVal').textContent = '0%';
  $('#btnMode').style.display = m.hasRef ? '' : 'none';
  $('#btnMode').classList.remove('on');
  $('#btnMode').textContent = '🎨 对比 AI 贴图';
  $('#mTitle').textContent = `${m.icon} ${m.name}`;
  $('#mDesc').textContent = m.desc;
  $('#mSpec').textContent = m.spec;
  document.querySelectorAll('.item-card').forEach((c) => c.classList.toggle('on', c.dataset.id === m.id));

  // Context actions (e.g. Flip Seal / Flip Hourglass)
  const ca = $('#ctxActions');
  ca.innerHTML = '';
  if (m.actions) {
    for (const a of m.actions) {
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = a.label;
      b.onclick = () => { a.fn(); };
      ca.appendChild(b);
    }
  }

  // Camera framing
  controls.target.set(0, 0, 0);
  const distScale = window.innerWidth < 760 ? 1.32 : 1.0;
  camera.position.set(m.camPos[0] * distScale, m.camPos[1] * distScale, m.camPos[2] * distScale);
  controls.update();
  if (!instant) toast(`已切换：${m.name}`);
}

// 左侧模型卡片
const rail = $('#rail');
for (const m of MODELS) {
  const b = document.createElement('button');
  b.className = 'item-card';
  b.dataset.id = m.id;
  b.innerHTML = `<div class="ic-t"><span>${m.icon}</span><span>${m.name}</span></div><div class="ic-s">${m.sub}</div>`;
  b.onclick = () => selectModel(m.id);
  rail.appendChild(b);
}

// 交互事件绑定
$('#expRange').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  $('#expVal').textContent = `${v}%`;
  if (active && active.setExplode) active.setExplode(v / 100);
});
$('#lightSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-l]');
  if (b) applyLight(b.dataset.l);
});
$('#btnSpin').onclick = () => {
  controls.autoRotate = !controls.autoRotate;
  $('#btnSpin').classList.toggle('on', controls.autoRotate);
  $('#btnSpin').textContent = controls.autoRotate ? '开' : '关';
};
$('#btnFlip').onclick = () => {
  flipped = !flipped;
  targetFlipY = flipped ? Math.PI : 0;
  controls.autoRotate = false;
  $('#btnSpin').classList.remove('on');
  $('#btnSpin').textContent = '关';
  toast(flipped ? '已翻至背面（圆桌罗盘暗纹）' : '已翻回正面');
};
$('#btnReset').onclick = () => {
  if (!active) return;
  selectModel(active.id, true);
  toast('视角已复位');
};
$('#btnMode').onclick = () => {
  if (!active || !active.hasRef) return;
  refMode = !refMode;
  active.setRefMode(refMode);
  $('#btnMode').classList.toggle('on', refMode);
  $('#btnMode').textContent = refMode ? '🧊 切回 3D 几何' : '🎨 对比 AI 贴图';
  toast(refMode ? '当前：AI 铸币母版参考贴图' : '当前：纯几何 PBR 浮雕');
};
$('#btnInsp').onclick = () => $('#inspector').classList.toggle('open');
canvas.addEventListener('dblclick', () => active && selectModel(active.id, true));

// Raycaster：在「五轮任务记分盘」上直接点击火漆筹码翻面！
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
let downPos = null;
canvas.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downPos || !active || !active.flipSeal) return;
  if (Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 6) return;
  ptr.x = (e.clientX / window.innerWidth) * 2 - 1;
  ptr.y = -(e.clientY / window.innerHeight) * 2 + 1;
  ray.setFromCamera(ptr, camera);
  const hits = ray.intersectObjects(active.seals, true);
  if (hits.length) {
    const idx = hits[0].object.userData.idx;
    if (typeof idx === 'number') {
      active.flipSeal(idx);
      toast(`已翻转第 ${idx + 1} 轮火漆印章`);
    }
  }
});

// 导出 GLB & STL
function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
$('#btnGlb').onclick = () => {
  if (!active) return;
  const exp = new GLTFExporter();
  toast('正在导出 .GLB…');
  exp.parse(active.group, (res) => {
    const blob = new Blob([res], { type: 'model/gltf-binary' });
    downloadBlob(blob, `deerlon-${active.id}.glb`);
    toast(`已导出 deerlon-${active.id}.glb（${Math.round(blob.size / 1024)} KB）`);
  }, (err) => toast('导出失败：' + err.message), { binary: true });
};
$('#btnStl').onclick = () => {
  if (!active) return;
  const exp = new STLExporter();
  toast('正在导出 3D 打印 .STL…');
  const clone = active.group.clone(true);
  clone.scale.setScalar(active.stlScale || 20); // mm scale
  clone.updateMatrixWorld(true);
  const buf = exp.parse(clone, { binary: true });
  const blob = new Blob([buf], { type: 'application/octet-stream' });
  downloadBlob(blob, `deerlon-${active.id}.stl`);
  toast(`已导出 deerlon-${active.id}.stl（${Math.round(blob.size / 1024)} KB，毫米比例）`);
};

// 初始化 + 主循环
applyLight('candle');
const initId = new URLSearchParams(location.search).get('m') || 'leader';
selectModel(initId, true);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastT = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  holder.rotation.y += (targetFlipY - holder.rotation.y) * Math.min(1, dt * 8);
  if (active && active.tick) active.tick(dt);
  dust.rotation.y += dt * 0.03;
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);

// Expose helper for automated visual QA screenshots
window.__AV3D = {
  select: (id) => { selectModel(id, true); controls.autoRotate = false; },
  setLight: (l) => applyLight(l),
  setExplode: (t) => { $('#expRange').value = Math.round(t * 100); $('#expVal').textContent = `${Math.round(t * 100)}%`; active?.setExplode?.(t); },
  setRef: (on) => { if (active?.hasRef) { refMode = on; active.setRefMode(on); } },
  setCamera: (x, y, z) => { camera.position.set(x, y, z); controls.target.set(0, 0, 0); controls.update(); },
  list: () => MODELS.map((m) => m.id),
  renderNow: () => renderer.render(scene, camera),
  testExport: () => new Promise((resolve) => {
    const gExp = new GLTFExporter();
    const sExp = new STLExporter();
    const clone = active.group.clone(true); clone.scale.setScalar(active.stlScale || 20); clone.updateMatrixWorld(true);
    const stl = sExp.parse(clone, { binary: true });
    gExp.parse(active.group, (glb) => {
      resolve({ id: active.id, glbBytes: glb.byteLength, stlBytes: stl.byteLength });
    }, (err) => resolve({ id: active.id, error: err.message, stlBytes: stl.byteLength }), { binary: true });
  }),
};
