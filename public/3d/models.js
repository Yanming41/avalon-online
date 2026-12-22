import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// ---------- 程序化 PBR 纹理（零外部依赖） ----------
function makeNoiseBump(size = 256, intensity = 1, streaks = false) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < size; y++) {
    const rowJitter = streaks ? rand() * 40 : 0;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = 128 + (rand() - 0.5) * 90 * intensity + (rowJitter - 20) * (streaks ? 0.6 : 0);
      const v = Math.max(0, Math.min(255, n));
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Subtle hammered dimples
  if (!streaks) {
    for (let i = 0; i < 180; i++) {
      const cx = rand() * size, cy = rand() * size, rr = 4 + rand() * 14;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      g.addColorStop(0, 'rgba(60,60,60,0.35)');
      g.addColorStop(0.7, 'rgba(180,180,180,0.2)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeCompassBackTex() {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#181412';
  ctx.fillRect(0, 0, S, S);
  const c = S / 2;
  const grad = ctx.createRadialGradient(c, c, 20, c, c, 230);
  grad.addColorStop(0, '#443a30');
  grad.addColorStop(0.6, '#26201a');
  grad.addColorStop(1, '#120f0d');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(c, c, 240, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = '#c89e4e';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(c, c, 210, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(c, c, 172, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(c, c, 74, 0, Math.PI * 2); ctx.stroke();

  // 12 round-table ticks
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.strokeStyle = i % 3 === 0 ? '#e8c46f' : '#8d7240';
    ctx.lineWidth = i % 3 === 0 ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 80, c + Math.sin(a) * 80);
    ctx.lineTo(c + Math.cos(a) * 168, c + Math.sin(a) * 168);
    ctx.stroke();
  }
  // 8-point star center
  ctx.fillStyle = '#d4ad5c';
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 64 : 22;
    const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();

  ctx.font = 'bold 26px Cinzel, serif';
  ctx.fillStyle = '#d8b464';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DEERLON', c, c - 122);
  ctx.fillText('AVALON', c, c + 124);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeQuestLabelTex(text, sub = '', warn = false) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = warn ? '#ff9d7a' : '#e6c273';
  ctx.font = 'bold 54px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, sub ? 48 : 66);
  if (sub) {
    ctx.font = 'bold 26px "Noto Serif SC", serif';
    ctx.fillStyle = '#ff6d59';
    ctx.fillText(sub, 128, 96);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 共享 PBR 材质库
const bumpHammer = makeNoiseBump(256, 1.0, false);
const bumpFine = makeNoiseBump(256, 0.45, true);
const texBack = makeCompassBackTex();
const texLoader = new THREE.TextureLoader();

export function createMaterials() {
  return {
    forgedIron: new THREE.MeshStandardMaterial({
      color: 0x5c5750, metalness: 0.88, roughness: 0.42, bumpMap: bumpHammer, bumpScale: 0.035,
    }),
    darkIron: new THREE.MeshStandardMaterial({
      color: 0x262320, metalness: 0.85, roughness: 0.52, bumpMap: bumpHammer, bumpScale: 0.028,
    }),
    antiqueBronze: new THREE.MeshStandardMaterial({
      color: 0x9b7438, metalness: 0.9, roughness: 0.36, bumpMap: bumpHammer, bumpScale: 0.022,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xf4c44e, metalness: 0.96, roughness: 0.2, bumpMap: bumpFine, bumpScale: 0.008,
    }),
    brightSilver: new THREE.MeshStandardMaterial({
      color: 0xeaf2fa, metalness: 0.95, roughness: 0.18, bumpMap: bumpFine, bumpScale: 0.006,
    }),
    enamelCrimson: new THREE.MeshPhysicalMaterial({
      color: 0x6f0b11, metalness: 0.15, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.12,
    }),
    enamelCobalt: new THREE.MeshPhysicalMaterial({
      color: 0x0b3c8a, metalness: 0.18, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.1,
    }),
    enamelPlum: new THREE.MeshPhysicalMaterial({
      color: 0x45155a, metalness: 0.18, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.12,
    }),
    enamelAmber: new THREE.MeshPhysicalMaterial({
      color: 0x6b350f, metalness: 0.16, roughness: 0.2, clearcoat: 0.95, clearcoatRoughness: 0.14,
    }),
    ruby: new THREE.MeshPhysicalMaterial({
      color: 0xd91026, emissive: 0x4d040c, emissiveIntensity: 0.8, metalness: 0.1, roughness: 0.06, clearcoat: 1.0, transmission: 0.35, thickness: 0.4,
    }),
    sapphire: new THREE.MeshPhysicalMaterial({
      color: 0x1680ff, emissive: 0x042b66, emissiveIntensity: 0.9, metalness: 0.1, roughness: 0.06, clearcoat: 1.0, transmission: 0.4, thickness: 0.4,
    }),
    moonGlow: new THREE.MeshStandardMaterial({
      color: 0xbceeff, emissive: 0x2c9be8, emissiveIntensity: 0.62, metalness: 0.52, roughness: 0.22,
    }),
    parchment: new THREE.MeshStandardMaterial({
      color: 0xe6d6b0, metalness: 0.04, roughness: 0.72, bumpMap: bumpFine, bumpScale: 0.015,
    }),
    leather: new THREE.MeshStandardMaterial({
      color: 0x2c1b12, metalness: 0.05, roughness: 0.78, bumpMap: bumpHammer, bumpScale: 0.025,
    }),
    obsidian: new THREE.MeshPhysicalMaterial({
      color: 0x181518, metalness: 0.2, roughness: 0.32, clearcoat: 0.65, bumpMap: bumpHammer, bumpScale: 0.015,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xe6f2ff, metalness: 0.0, roughness: 0.05, transmission: 0.92, ior: 1.48, thickness: 0.35, transparent: true, opacity: 0.95,
    }),
    sand: new THREE.MeshStandardMaterial({
      color: 0xe9bf63, emissive: 0x4e350d, emissiveIntensity: 0.22, metalness: 0.18, roughness: 0.78,
    }),
    waxBlue: new THREE.MeshPhysicalMaterial({
      color: 0x1947a6, metalness: 0.08, roughness: 0.32, clearcoat: 0.65, clearcoatRoughness: 0.24, bumpMap: bumpHammer, bumpScale: 0.02,
    }),
    waxRed: new THREE.MeshPhysicalMaterial({
      color: 0x8f1515, metalness: 0.08, roughness: 0.32, clearcoat: 0.65, clearcoatRoughness: 0.24, bumpMap: bumpHammer, bumpScale: 0.02,
    }),
    backDisc: new THREE.MeshStandardMaterial({
      map: texBack, metalness: 0.65, roughness: 0.42, bumpMap: texBack, bumpScale: 0.02,
    }),
  };
}

// 统一铸币模具底座（D2 标准：外径 50mm = 2.5 radius，12% 宽斜纹锻铁边框 + 48 颗细珠内环 + 背面圆桌罗盘）
function createMintedCoinShell(mats, enamelMat, backTexOpt = null) {
  const root = new THREE.Group();
  const rimLayer = new THREE.Group(); rimLayer.name = 'rim_body';
  const enamelLayer = new THREE.Group(); enamelLayer.name = 'enamel_inlay';
  const reliefLayer = new THREE.Group(); reliefLayer.name = 'center_relief';

  // Coin profile via LatheGeometry (in XY, rotated to face +Z)
  const pts = [
    new THREE.Vector2(0.001, -0.30),
    new THREE.Vector2(2.38, -0.30),
    new THREE.Vector2(2.50, -0.18),
    new THREE.Vector2(2.50, 0.18),
    new THREE.Vector2(2.36, 0.30),
    new THREE.Vector2(1.94, 0.30),
    new THREE.Vector2(1.88, 0.16),
    new THREE.Vector2(1.76, 0.16),
    new THREE.Vector2(1.72, -0.04),
    new THREE.Vector2(0.001, -0.04),
  ];
  const shellGeo = new THREE.LatheGeometry(pts, 72);
  shellGeo.rotateX(Math.PI / 2);
  const shell = new THREE.Mesh(shellGeo, mats.forgedIron);
  shell.castShadow = true; shell.receiveShadow = true;
  rimLayer.add(shell);

  // Angled forged-iron hatching notches around outer bezel (48 pcs)
  const notchGeo = new RoundedBoxGeometry(0.11, 0.46, 0.10, 2, 0.02);
  const notches = new THREE.InstancedMesh(notchGeo, mats.antiqueBronze, 48);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 2.18, Math.sin(a) * 2.18, 0.27);
    dummy.rotation.set(0, 0, a + 0.42);
    dummy.updateMatrix();
    notches.setMatrixAt(i, dummy.matrix);
  }
  notches.castShadow = true; notches.receiveShadow = true;
  rimLayer.add(notches);

  // Crisp 48-bead continuous inner ring (matching D2 Crown master!)
  const beadGeo = new THREE.SphereGeometry(0.088, 12, 10);
  const beads = new THREE.InstancedMesh(beadGeo, mats.antiqueBronze, 48);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 1.84, Math.sin(a) * 1.84, 0.20);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 0.72);
    dummy.updateMatrix();
    beads.setMatrixAt(i, dummy.matrix);
  }
  beads.castShadow = true; beads.receiveShadow = true;
  rimLayer.add(beads);

  // Back face compass medallion
  const backGeo = new THREE.CylinderGeometry(2.12, 2.12, 0.03, 64);
  backGeo.rotateX(Math.PI / 2);
  const back = new THREE.Mesh(backGeo, backTexOpt ? new THREE.MeshStandardMaterial({ map: backTexOpt, metalness: 0.55, roughness: 0.36 }) : mats.backDisc);
  back.position.z = -0.295;
  back.rotation.z = Math.PI;
  rimLayer.add(back);

  // Inner recessed enamel disc (clean separable inlay part!)
  const discGeo = new THREE.CylinderGeometry(1.75, 1.75, 0.14, 64);
  discGeo.rotateX(Math.PI / 2);
  const disc = new THREE.Mesh(discGeo, enamelMat);
  disc.position.z = 0.03;
  disc.receiveShadow = true;
  enamelLayer.add(disc);

  // Subtle metallic thin inner halo ring
  const ringGeo = new THREE.TorusGeometry(1.73, 0.032, 12, 72);
  const ring = new THREE.Mesh(ringGeo, mats.gold);
  ring.position.z = 0.105;
  enamelLayer.add(ring);

  root.add(rimLayer, enamelLayer, reliefLayer);
  return {
    root,
    rimLayer,
    enamelLayer,
    reliefLayer,
    setExplode: (t) => {
      rimLayer.position.z = -t * 0.9;
      enamelLayer.position.z = t * 0.05;
      reliefLayer.position.z = t * 1.15;
    },
  };
}

// 1. 队长皇冠 · 统一铸币徽章
function buildLeaderCoin(mats) {
  const coin = createMintedCoinShell(mats, mats.enamelCrimson);
  const r = coin.reliefLayer;

  // Main crown silhouette via ExtrudeGeometry with bevel
  const sh = new THREE.Shape();
  sh.moveTo(-1.12, -0.58);
  sh.lineTo(-1.26, 0.50);
  sh.lineTo(-0.72, 0.06);
  sh.lineTo(-0.42, 0.78);
  sh.lineTo(-0.14, 0.14);
  sh.lineTo(0.0, 1.02);
  sh.lineTo(0.14, 0.14);
  sh.lineTo(0.42, 0.78);
  sh.lineTo(0.72, 0.06);
  sh.lineTo(1.26, 0.50);
  sh.lineTo(1.12, -0.58);
  sh.quadraticCurveTo(0, -0.78, -1.12, -0.58);

  const cGeo = new THREE.ExtrudeGeometry(sh, {
    depth: 0.24, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 4, curveSegments: 24,
  });
  cGeo.center();
  const crown = new THREE.Mesh(cGeo, mats.gold);
  crown.position.set(0, 0.02, 0.26);
  crown.castShadow = true; crown.receiveShadow = true;
  r.add(crown);

  // Lower ornate headband curved bar
  const bandGeo = new THREE.TorusGeometry(1.18, 0.11, 14, 36, 1.9);
  const band = new THREE.Mesh(bandGeo, mats.gold);
  band.rotation.z = Math.PI + (Math.PI - 1.9) / 2;
  band.position.set(0, 0.42, 0.34);
  band.scale.set(1.0, 0.85, 0.9);
  band.castShadow = true;
  r.add(band);

  // Peak orbs + side pearls
  const orbPts = [[-1.24, 0.54, 0.11], [-0.42, 0.82, 0.11], [0.42, 0.82, 0.11], [1.24, 0.54, 0.11]];
  for (const [x, y, rad] of orbPts) {
    const o = new THREE.Mesh(new THREE.SphereGeometry(rad, 16, 14), mats.gold);
    o.position.set(x, y, 0.32);
    o.castShadow = true;
    r.add(o);
  }
  // Royal cross atop center peak
  const cv = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.38, 0.12, 2, 0.02), mats.gold);
  cv.position.set(0, 1.18, 0.32);
  const ch = new THREE.Mesh(new RoundedBoxGeometry(0.30, 0.11, 0.12, 2, 0.02), mats.gold);
  ch.position.set(0, 1.22, 0.32);
  r.add(cv, ch);

  // Center glowing ruby cabochon + side mini gems
  const ruby = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), mats.ruby);
  ruby.scale.set(0.88, 1.12, 0.72);
  ruby.position.set(0, -0.05, 0.44);
  r.add(ruby);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.045, 12, 28), mats.antiqueBronze);
  bezel.scale.set(0.92, 1.12, 1.0);
  bezel.position.set(0, -0.05, 0.40);
  r.add(bezel);

  for (const gx of [-0.66, 0.66]) {
    const g = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 1), mats.ruby);
    g.position.set(gx, -0.46, 0.43);
    g.scale.set(1, 0.85, 0.65);
    r.add(g);
  }

  // Optional AI reference texture overlay (toggled by user)
  const texRef = texLoader.load('img/badges-3d/d2_crown.webp');
  texRef.colorSpace = THREE.SRGBColorSpace;
  const flatRef = new THREE.Mesh(
    new THREE.CircleGeometry(2.49, 64),
    new THREE.MeshStandardMaterial({ map: texRef, transparent: true, metalness: 0.45, roughness: 0.35 }),
  );
  flatRef.position.z = 0.32;
  flatRef.visible = false;
  coin.root.add(flatRef);

  return {
    id: 'leader',
    icon: '👑',
    name: '队长皇冠 · 铸币',
    sub: 'D2 统一铸币模具',
    desc: '严格按 D2 铸币母版打造：50mm 直径、6mm 厚度、48 道锻铁斜纹外齿 + 48 颗细珠内环 + 深血红珐琅内盘 + 立体金冠红宝石。背面带圆桌罗盘暗纹。',
    spec: '分件：3 件可拆解（锻铁外圈 / 血红珐琅盘 / 金冠+宝石镶座）· 建议压配公差 0.15mm',
    group: coin.root,
    setExplode: coin.setExplode,
    setRefMode: (on) => {
      coin.enamelLayer.visible = !on;
      coin.reliefLayer.visible = !on;
      flatRef.visible = on;
    },
    hasRef: true,
    camPos: [0, 0.6, 9.6],
    stlScale: 20, // 2.5 radius -> 50mm diameter
  };
}

// 2. 湖中仙女 · 统一铸币徽章（100% 同一副外圈模具）
function buildLadyCoin(mats) {
  const coin = createMintedCoinShell(mats, mats.enamelCobalt);
  const r = coin.reliefLayer;

  // Lathe sacred chalice rising from water
  const cupPts = [
    new THREE.Vector2(0.001, -0.58),
    new THREE.Vector2(0.46, -0.58),
    new THREE.Vector2(0.42, -0.46),
    new THREE.Vector2(0.14, -0.34),
    new THREE.Vector2(0.11, -0.05),
    new THREE.Vector2(0.24, 0.04),
    new THREE.Vector2(0.14, 0.12),
    new THREE.Vector2(0.50, 0.24),
    new THREE.Vector2(0.62, 0.66),
    new THREE.Vector2(0.66, 0.72),
    new THREE.Vector2(0.54, 0.72),
    new THREE.Vector2(0.48, 0.34),
    new THREE.Vector2(0.001, 0.24),
  ];
  const cupGeo = new THREE.LatheGeometry(cupPts, 40);
  const cup = new THREE.Mesh(cupGeo, mats.brightSilver);
  cup.scale.set(1.0, 1.0, 0.52);
  cup.position.set(0, -0.04, 0.26);
  cup.castShadow = true; cup.receiveShadow = true;
  r.add(cup);

  // Glowing sapphire orb inside chalice bowl
  const droplet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), mats.moonGlow);
  droplet.scale.set(0.85, 1.15, 0.7);
  droplet.position.set(0, 0.78, 0.30);
  r.add(droplet);

  // Crescent moon halo behind chalice (opening upward like a U cradle!)
  const moonShape = new THREE.Shape();
  moonShape.absarc(0, 0, 1.05, 0.48, Math.PI * 2 - 0.48, false);
  moonShape.absarc(0.24, 0, 0.88, Math.PI * 2 - 0.56, 0.56, true);
  const moonGeo = new THREE.ExtrudeGeometry(moonShape, {
    depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 3, curveSegments: 40,
  });
  moonGeo.center();
  const moon = new THREE.Mesh(moonGeo, mats.moonGlow);
  moon.rotation.z = Math.PI / 2;
  moon.position.set(0, 0.14, 0.17);
  r.add(moon);

  // Concentric crescent lake ripples
  for (let i = 0; i < 3; i++) {
    const rw = 0.72 + i * 0.28;
    const wg = new THREE.TorusGeometry(rw, 0.052 - i * 0.008, 12, 36, Math.PI * 0.78);
    const wave = new THREE.Mesh(wg, i === 0 ? mats.brightSilver : mats.moonGlow);
    wave.rotation.z = Math.PI + Math.PI * 0.11;
    wave.scale.set(1.05, 0.46, 0.8);
    wave.position.set(0, -0.34 - i * 0.16, 0.22 - i * 0.03);
    r.add(wave);
  }

  const texRef = texLoader.load('img/badges-3d/d3_lady.webp');
  texRef.colorSpace = THREE.SRGBColorSpace;
  const flatRef = new THREE.Mesh(
    new THREE.CircleGeometry(2.49, 64),
    new THREE.MeshStandardMaterial({ map: texRef, transparent: true, metalness: 0.45, roughness: 0.32 }),
  );
  flatRef.position.z = 0.32;
  flatRef.visible = false;
  coin.root.add(flatRef);

  return {
    id: 'lady',
    icon: '🧜‍♀️',
    name: '湖中仙女 · 铸币',
    sub: '同模具 · 宝蓝银杯',
    desc: '与队长皇冠共享 100% 同模具锻铁宽边与 48 颗细珠内环。深宝蓝珐琅底 + 车削高光银圣杯 + 发光新月水波涟漪，大屏 32px 一眼认出。',
    spec: '分件：3 件可拆解（同模锻铁外圈 / 宝蓝珐琅盘 / 银杯+月光水波）',
    group: coin.root,
    setExplode: coin.setExplode,
    setRefMode: (on) => {
      coin.enamelLayer.visible = !on;
      coin.reliefLayer.visible = !on;
      flatRef.visible = on;
    },
    hasRef: true,
    camPos: [0, 0.6, 9.6],
    stlScale: 20,
  };
}

// 3. 王者之剑 · Excalibur 立牌令牌（可拆解榫槽）
function buildExcaliburStandee(mats) {
  const root = new THREE.Group();
  const baseLayer = new THREE.Group();
  const swordLayer = new THREE.Group();

  // Weighted stepped circular base
  const basePts = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(1.65, 0),
    new THREE.Vector2(1.68, 0.14),
    new THREE.Vector2(1.52, 0.34),
    new THREE.Vector2(1.22, 0.42),
    new THREE.Vector2(0.001, 0.42),
  ];
  const baseGeo = new THREE.LatheGeometry(basePts, 64);
  const base = new THREE.Mesh(baseGeo, mats.forgedIron);
  base.castShadow = true; base.receiveShadow = true;
  baseLayer.add(base);

  // Decorative brass ring on plinth + dark slot frame
  const bRing = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.055, 12, 64), mats.antiqueBronze);
  bRing.rotation.x = Math.PI / 2; bRing.position.y = 0.34;
  baseLayer.add(bRing);

  const slot = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.09, 0.34, 2, 0.02), mats.darkIron);
  slot.position.y = 0.41;
  baseLayer.add(slot);

  // Excalibur sword plaque standing vertically in slot
  const bladeSh = new THREE.Shape();
  bladeSh.moveTo(-0.24, 0.0);
  bladeSh.lineTo(0.24, 0.0);
  bladeSh.lineTo(0.18, 2.35);
  bladeSh.lineTo(0.0, 2.95);
  bladeSh.lineTo(-0.18, 2.35);
  bladeSh.closePath();

  const bGeo = new THREE.ExtrudeGeometry(bladeSh, {
    depth: 0.10, bevelEnabled: true, bevelThickness: 0.055, bevelSize: 0.04, bevelSegments: 3,
  });
  bGeo.center();
  const blade = new THREE.Mesh(bGeo, mats.brightSilver);
  blade.rotation.z = Math.PI; // point down into stone plinth
  blade.position.y = 1.92;
  blade.castShadow = true; blade.receiveShadow = true;
  swordLayer.add(blade);

  // Central fuller groove strip
  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.25, 0.23), mats.antiqueBronze);
  fuller.position.y = 2.08;
  swordLayer.add(fuller);

  // Ornate Gothic crossguard
  const guardSh = new THREE.Shape();
  guardSh.moveTo(-1.05, 0.14);
  guardSh.quadraticCurveTo(-0.55, 0.24, 0, 0.18);
  guardSh.quadraticCurveTo(0.55, 0.24, 1.05, 0.14);
  guardSh.lineTo(1.14, 0.0);
  guardSh.lineTo(1.00, -0.14);
  guardSh.quadraticCurveTo(0.45, -0.22, 0, -0.32);
  guardSh.quadraticCurveTo(-0.45, -0.22, -1.00, -0.14);
  guardSh.lineTo(-1.14, 0.0);
  guardSh.closePath();
  const gGeo = new THREE.ExtrudeGeometry(guardSh, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3 });
  gGeo.center();
  const guard = new THREE.Mesh(gGeo, mats.gold);
  guard.position.y = 3.36;
  guard.castShadow = true;
  swordLayer.add(guard);

  // Guard side flares + sapphire diamond gem
  for (const sx of [-1.08, 1.08]) {
    const fin = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), mats.gold);
    fin.position.set(sx, 3.36, 0);
    swordLayer.add(fin);
  }
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), mats.sapphire);
  gem.scale.set(0.85, 1.15, 0.68);
  gem.position.set(0, 3.36, 0.18);
  swordLayer.add(gem);
  const gemB = gem.clone(); gemB.position.z = -0.18;
  swordLayer.add(gemB);

  // Leather-wrapped grip + gold wire bands + ringed pommel
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.96, 20), mats.leather);
  grip.position.y = 3.96;
  grip.castShadow = true;
  swordLayer.add(grip);
  for (let i = 0; i < 4; i++) {
    const wr = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.022, 8, 24), mats.gold);
    wr.rotation.x = Math.PI / 2;
    wr.position.y = 3.66 + i * 0.22;
    swordLayer.add(wr);
  }
  const pommel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.075, 14, 28), mats.gold);
  pommel.position.y = 4.62;
  pommel.castShadow = true;
  swordLayer.add(pommel);
  const pGem = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), mats.sapphire);
  pGem.position.y = 4.62;
  swordLayer.add(pGem);

  // Base mortise tab under sword blade (visible when exploded!)
  const tab = new THREE.Mesh(new RoundedBoxGeometry(0.88, 0.42, 0.18, 2, 0.02), mats.forgedIron);
  tab.position.y = 0.48;
  swordLayer.add(tab);

  root.add(baseLayer, swordLayer);
  root.position.y = -2.1;

  return {
    id: 'excalibur',
    icon: '⚔️',
    name: '王者之剑 · 立牌',
    sub: '可插拔榫槽摆件',
    desc: '重型铸铁阶梯圆底座 + 垂直插拔 Excalibur 圣剑立牌。拉动「分件拆解」滑块可以直接把剑从底座榫槽里拔出来看配合公差。',
    spec: '高度 ~92mm · 底座 Ø44mm · 榫槽滑动配合建议单边公差 0.2mm',
    group: root,
    setExplode: (t) => {
      swordLayer.position.y = t * 1.45;
      baseLayer.position.y = -t * 0.35;
    },
    camPos: [0, 1.1, 10.6],
    stlScale: 18,
  };
}

// 4. 五轮任务记分盘 + 双面翻转火漆筹码 + 滑动否决盾牌
function buildQuestTableau(mats) {
  const root = new THREE.Group();
  const baseLayer = new THREE.Group();
  const sealsLayer = new THREE.Group();
  const trackLayer = new THREE.Group();

  // Dark stone pill-shaped beveled base
  const tray = new THREE.Mesh(new RoundedBoxGeometry(10.6, 0.48, 3.2, 4, 0.16), mats.obsidian);
  tray.position.y = -0.24;
  tray.receiveShadow = true; tray.castShadow = true;
  baseLayer.add(tray);

  // Gold perimeter trim
  const trim = new THREE.Mesh(new RoundedBoxGeometry(10.72, 0.12, 3.32, 3, 0.06), mats.antiqueBronze);
  trim.position.y = -0.06;
  baseLayer.add(trim);

  const labels = [['2', '', false], ['3', '', false], ['3', '', false], ['4', '需 2 败', true], ['4', '', false]];
  const seals = [];
  const sealState = [true, false, true, null, null]; // true=success, false=fail, null=empty

  for (let i = 0; i < 5; i++) {
    const x = -4.0 + i * 2.0;
    const isQ4 = i === 3;
    // Recessed socket ring
    const sock = new THREE.Mesh(new THREE.TorusGeometry(0.84, isQ4 ? 0.085 : 0.06, 14, 48), isQ4 ? mats.ruby : mats.antiqueBronze);
    sock.rotation.x = Math.PI / 2;
    sock.position.set(x, 0.03, -0.35);
    baseLayer.add(sock);

    const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.80, 0.80, 0.04, 48), mats.darkIron);
    floor.position.set(x, 0.01, -0.35);
    floor.receiveShadow = true;
    baseLayer.add(floor);

    // Label plaque underneath socket
    const lTex = makeQuestLabelTex(labels[i][0], labels[i][1], labels[i][2]);
    const lPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.56), new THREE.MeshBasicMaterial({ map: lTex, transparent: true }));
    lPlane.rotation.x = -Math.PI / 2;
    lPlane.position.set(x, 0.025, 0.72);
    baseLayer.add(lPlane);

    // Reversible scalloped wax seal coin
    const sGroup = new THREE.Group();
    sGroup.position.set(x, 0.16, -0.35);
    sGroup.userData = { interactive: 'seal', idx: i };

    // Top side (Success = blue wax + gold chalice relief)
    const topHalf = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.78, 0.11, 20), mats.waxBlue);
    topHalf.position.y = 0.055;
    topHalf.castShadow = true; topHalf.receiveShadow = true;
    topHalf.userData = sGroup.userData;
    sGroup.add(topHalf);

    const chalice = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.001, -0.22), new THREE.Vector2(0.24, -0.22), new THREE.Vector2(0.07, -0.10),
      new THREE.Vector2(0.07, 0.02), new THREE.Vector2(0.28, 0.14), new THREE.Vector2(0.32, 0.30),
      new THREE.Vector2(0.24, 0.30), new THREE.Vector2(0.001, 0.14),
    ], 24), mats.gold);
    chalice.rotation.x = -Math.PI / 2;
    chalice.scale.set(1, 1, 0.32);
    chalice.position.set(0, 0.13, 0);
    chalice.userData = sGroup.userData;
    sGroup.add(chalice);

    // Bottom side (Fail = red wax + silver dagger relief)
    const botHalf = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.76, 0.11, 20), mats.waxRed);
    botHalf.position.y = -0.055;
    botHalf.castShadow = true; botHalf.receiveShadow = true;
    botHalf.userData = sGroup.userData;
    sGroup.add(botHalf);

    const dBlade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.72, 4), mats.brightSilver);
    dBlade.rotation.x = Math.PI / 2;
    dBlade.rotation.y = Math.PI / 4;
    dBlade.scale.set(1.1, 1.0, 0.45);
    dBlade.position.set(0, -0.125, -0.10);
    dBlade.userData = sGroup.userData;
    sGroup.add(dBlade);
    const dGuard = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.10, 0.11, 2, 0.02), mats.gold);
    dGuard.position.set(0, -0.125, 0.22);
    dGuard.userData = sGroup.userData;
    sGroup.add(dGuard);
    const dGrip = new THREE.Mesh(new RoundedBoxGeometry(0.10, 0.09, 0.24, 2, 0.02), mats.antiqueBronze);
    dGrip.position.set(0, -0.125, 0.36);
    dGrip.userData = sGroup.userData;
    sGroup.add(dGrip);

    // Gold scalloped rim ring
    const sRim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.04, 10, 32), mats.gold);
    sRim.rotation.x = Math.PI / 2;
    sRim.userData = sGroup.userData;
    sGroup.add(sRim);

    const cur = sealState[i];
    sGroup.visible = cur !== null;
    sGroup.rotation.x = cur === false ? Math.PI : 0;
    sGroup.userData.state = cur;
    sGroup.userData.targetRot = sGroup.rotation.x;
    sealsLayer.add(sGroup);
    seals.push(sGroup);
  }

  // Sliding Vote Rejection Track along front edge
  const rail = new THREE.Mesh(new RoundedBoxGeometry(6.8, 0.08, 0.24, 2, 0.02), mats.darkIron);
  rail.position.set(0, 0.02, 1.24);
  trackLayer.add(rail);
  for (let i = 0; i < 5; i++) {
    const dx = -2.8 + i * 1.4;
    const pip = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.06, 24), i === 4 ? mats.ruby : mats.antiqueBronze);
    pip.position.set(dx, 0.03, 1.24);
    trackLayer.add(pip);
  }
  let rejectIdx = 1;
  const shield = new THREE.Group();
  const shMesh = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.56, 6), mats.gold);
  shMesh.position.y = 0.28;
  shMesh.castShadow = true;
  shield.add(shMesh);
  const shCap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), mats.ruby);
  shCap.position.y = 0.60;
  shield.add(shCap);
  shield.position.set(-2.8 + rejectIdx * 1.4, 0.06, 1.24);
  trackLayer.add(shield);

  root.add(baseLayer, sealsLayer, trackLayer);

  const flipSeal = (i) => {
    const s = seals[i]; if (!s) return;
    const next = s.userData.state === null ? true : s.userData.state === true ? false : null;
    s.userData.state = next;
    s.visible = next !== null;
    if (next !== null) s.userData.targetRot = next ? 0 : Math.PI;
  };
  const stepReject = () => { rejectIdx = (rejectIdx + 1) % 5; };

  return {
    id: 'tableau',
    icon: '🪙',
    name: '五轮任务记分盘',
    sub: '可点击翻面 + 否决滑块',
    desc: '对应阿瓦隆 7–10 人局：5 个槽位标出每轮人数（第 4 轮红框「需 2 败」）。直接点击桌面上任意火漆筹码可在「成功蓝圣杯 ↔ 失败红匕首 ↔ 空槽」间 3D 翻转切换！',
    spec: '240 × 68 × 12mm · 双面火漆 Ø41mm · 前缘 5 格滑动否决盾牌',
    group: root,
    seals,
    flipSeal,
    stepReject,
    tick: (dt) => {
      for (const s of seals) {
        if (!s.visible) continue;
        const diff = s.userData.targetRot - s.rotation.x;
        s.rotation.x += diff * Math.min(1, dt * 10);
        // Little pop while flipping
        s.position.y = 0.16 + Math.abs(Math.sin(s.rotation.x)) * 0.45 + (s.userData.explodeY || 0);
      }
      const tx = -2.8 + rejectIdx * 1.4;
      shield.position.x += (tx - shield.position.x) * Math.min(1, dt * 10);
    },
    setExplode: (t) => {
      seals.forEach((s) => { s.userData.explodeY = t * 1.2; });
      trackLayer.position.z = t * 0.7;
      baseLayer.position.y = -t * 0.45;
    },
    actions: [
      { label: '↻ 翻转随机一轮火漆', fn: () => flipSeal(Math.floor(Math.random() * 5)) },
      { label: '▸ 推进否决盾牌', fn: stepReject },
    ],
    camPos: [0, 6.4, 11.4],
    stlScale: 22,
  };
}

// 5. 哥特尖拱 · 轮流发言沙漏（实时流沙 + 180° 翻转）
function buildHourglass(mats) {
  const root = new THREE.Group();
  const topCap = new THREE.Group();
  const botCap = new THREE.Group();
  const pillars = new THREE.Group();
  const core = new THREE.Group();

  // Hexagonal stepped caps
  for (const [grp, y, flip] of [[botCap, -2.15, false], [topCap, 2.15, true]]) {
    const p1 = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.88, 0.28, 6), mats.forgedIron);
    p1.position.y = flip ? 0.14 : -0.14;
    p1.castShadow = true; p1.receiveShadow = true;
    const p2 = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.62, 0.22, 6), mats.antiqueBronze);
    p2.position.y = flip ? -0.10 : 0.10;
    p2.castShadow = true;
    grp.add(p1, p2);
    grp.position.y = y;
  }

  // 3 graceful curved Gothic flying-buttress pillars
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 1.44, -2.02, Math.sin(a) * 1.44),
      new THREE.Vector3(Math.cos(a) * 1.62, -1.05, Math.sin(a) * 1.62),
      new THREE.Vector3(Math.cos(a) * 1.18, 0.0, Math.sin(a) * 1.18),
      new THREE.Vector3(Math.cos(a) * 1.62, 1.05, Math.sin(a) * 1.62),
      new THREE.Vector3(Math.cos(a) * 1.44, 2.02, Math.sin(a) * 1.44),
    ]);
    const pGeo = new THREE.TubeGeometry(curve, 32, 0.10, 12, false);
    const pm = new THREE.Mesh(pGeo, mats.antiqueBronze);
    pm.castShadow = true;
    pillars.add(pm);
    // Mid collar ring ornament
    const node = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mats.gold);
    node.position.set(Math.cos(a) * 1.18, 0, Math.sin(a) * 1.18);
    pillars.add(node);
  }
  const waist = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.055, 10, 48), mats.gold);
  waist.rotation.x = Math.PI / 2;
  pillars.add(waist);

  // Glass double bulb
  const bulbPts = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32; // 0 bottom -> 1 top
    const y = (t - 0.5) * 3.85;
    const d = Math.abs(t - 0.5) * 2; // 0 neck -> 1 end
    const r = 0.14 + 1.05 * Math.pow(Math.sin(Math.min(1, d) * Math.PI * 0.68), 1.3);
    bulbPts.push(new THREE.Vector2(r, y));
  }
  const glassMesh = new THREE.Mesh(new THREE.LatheGeometry(bulbPts, 48), mats.glass);
  core.add(glassMesh);

  // Dynamic sand cones (tucked neatly inside bulb walls)
  const topSand = new THREE.Mesh(new THREE.ConeGeometry(0.76, 1.38, 36), mats.sand);
  topSand.rotation.x = Math.PI;
  const botSand = new THREE.Mesh(new THREE.ConeGeometry(0.84, 1.38, 36), mats.sand);
  core.add(topSand, botSand);

  // Falling golden sand particles
  const pCount = 90;
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 0.08;
    pPos[i * 3 + 1] = -Math.random() * 1.8;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 0.08;
  }
  const streamGeo = new THREE.BufferGeometry();
  streamGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const stream = new THREE.Points(streamGeo, new THREE.PointsMaterial({ color: 0xf7d274, size: 0.075, transparent: true, opacity: 0.92 }));
  core.add(stream);

  root.add(topCap, botCap, pillars, core);

  let prog = 0.25;
  let flipTarget = 0;
  const triggerFlip = () => {
    flipTarget += Math.PI;
    prog = 0.02;
  };

  return {
    id: 'hourglass',
    icon: '⏳',
    name: '哥特尖拱 · 沙漏',
    sub: '实时流沙 + 翻转动画',
    desc: '对应阿瓦隆圆桌中央「轮流发言」沙漏。上下六角铸铁阶梯座 + 3 根弧形哥特飞扶壁立柱 + 折射双锥玻璃体 + 金色流沙粒子实时倾泻。',
    spec: '高度 ~110mm · 六角座 Ø84mm · 3 根承重立柱适合做应力测试',
    group: root,
    tick: (dt) => {
      root.rotation.z += (flipTarget - root.rotation.z) * Math.min(1, dt * 5);
      prog = (prog + dt * 0.065) % 1;
      const remain = Math.max(0.05, 1 - prog);
      const fill = Math.max(0.05, prog);
      topSand.scale.set(Math.sqrt(remain), remain, Math.sqrt(remain));
      topSand.position.y = 0.14 + 0.72 * remain;
      botSand.scale.set(Math.sqrt(fill), fill, Math.sqrt(fill));
      botSand.position.y = -1.86 + 0.72 * fill;
      const arr = streamGeo.attributes.position.array;
      for (let i = 0; i < pCount; i++) {
        arr[i * 3 + 1] -= dt * 2.2;
        if (arr[i * 3 + 1] < -1.8 + 1.4 * fill) arr[i * 3 + 1] = 0.06 - Math.random() * 0.12;
      }
      streamGeo.attributes.position.needsUpdate = true;
    },
    setExplode: (t) => {
      topCap.position.y = 2.15 + t * 1.1;
      botCap.position.y = -2.15 - t * 1.1;
      pillars.scale.set(1 + t * 0.35, 1, 1 + t * 0.35);
    },
    actions: [{ label: '↻ 翻转沙漏重新计时', fn: triggerFlip }],
    camPos: [0, 1.1, 9.6],
    stlScale: 24,
  };
}

// 6. 双子徽章：阴谋密印 & 信使密信（同模具宽边）
function buildTwinTokens(mats) {
  const root = new THREE.Group();

  // Left: Plot seal (plum enamel + gold crescent + sculpted diagonal dagger)
  const plot = createMintedCoinShell(mats, mats.enamelPlum);
  const pr = plot.reliefLayer;
  const cmSh = new THREE.Shape();
  cmSh.absarc(0, 0, 1.05, 0.35, Math.PI * 2 - 0.35, false);
  cmSh.absarc(0.32, 0, 0.85, Math.PI * 2 - 0.45, 0.45, true);
  const cmGeo = new THREE.ExtrudeGeometry(cmSh, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 3 });
  cmGeo.center();
  const moon = new THREE.Mesh(cmGeo, mats.gold);
  moon.rotation.z = -0.35;
  moon.position.set(-0.18, 0.02, 0.22);
  pr.add(moon);
  const daggerG = new THREE.Group();
  const pdBlade = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.38, 4), mats.brightSilver);
  pdBlade.scale.set(1.0, 1.0, 0.42);
  pdBlade.rotation.z = Math.PI;
  pdBlade.position.y = -0.22;
  const pdGuard = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.13, 0.14, 2, 0.03), mats.gold);
  pdGuard.position.y = 0.44;
  const pdGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.42, 16), mats.leather);
  pdGrip.position.y = 0.70;
  const pdPommel = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), mats.gold);
  pdPommel.position.y = 0.96;
  daggerG.add(pdBlade, pdGuard, pdGrip, pdPommel);
  daggerG.rotation.z = -0.52;
  daggerG.position.set(0.12, 0.02, 0.38);
  pr.add(daggerG);
  plot.root.position.set(-2.9, 0, 0);
  plot.root.rotation.y = 0.22;

  // Right: Messenger token (amber enamel + warm parchment envelope + crimson wax seal + full gold wings)
  const msg = createMintedCoinShell(mats, mats.enamelAmber);
  const mr = msg.reliefLayer;
  const env = new THREE.Mesh(new RoundedBoxGeometry(1.38, 0.92, 0.14, 2, 0.04), mats.parchment);
  env.position.set(0, 0.02, 0.22);
  mr.add(env);
  const flapSh = new THREE.Shape();
  flapSh.moveTo(-0.67, 0.42); flapSh.lineTo(0.67, 0.42); flapSh.lineTo(0, -0.06); flapSh.closePath();
  const flapGeo = new THREE.ExtrudeGeometry(flapSh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
  const flap = new THREE.Mesh(flapGeo, mats.antiqueBronze);
  flap.position.set(0, 0.04, 0.29);
  mr.add(flap);
  const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.26, 0.10, 24), mats.ruby);
  seal.rotation.x = Math.PI / 2;
  seal.position.set(0, -0.02, 0.38);
  mr.add(seal);
  for (const dir of [-1, 1]) {
    for (let f = 0; f < 4; f++) {
      const feather = new THREE.Mesh(new RoundedBoxGeometry(0.68 - f * 0.11, 0.19 - f * 0.015, 0.12, 2, 0.05), f === 0 ? mats.gold : mats.antiqueBronze);
      feather.position.set(dir * (0.94 - f * 0.07), 0.34 - f * 0.19, 0.19 - f * 0.02);
      feather.rotation.z = dir * (0.36 - f * 0.16);
      mr.add(feather);
    }
  }
  msg.root.position.set(2.9, 0, 0);
  msg.root.rotation.y = -0.22;

  root.add(plot.root, msg.root);

  return {
    id: 'tokens',
    icon: '📜',
    name: '阴谋 & 信使 · 双子币',
    sub: '同模具扩充系列',
    desc: '同一副 D2 铸币模具延伸出的两枚扩充徽章：左为紫金「新月匕首密印（阴谋卡）」，右为暖琥珀「双翼火漆密信（信使）」。',
    spec: '2 枚 Ø50mm 同模代币 · 可一键导出整体摆台 GLB / STL',
    group: root,
    setExplode: (t) => { plot.setExplode(t); msg.setExplode(t); },
    camPos: [0, 0.7, 14.0],
    stlScale: 20,
  };
}

export function buildAllModels(mats) {
  return [
    buildLeaderCoin(mats),
    buildLadyCoin(mats),
    buildExcaliburStandee(mats),
    buildQuestTableau(mats),
    buildHourglass(mats),
    buildTwinTokens(mats),
  ];
}
