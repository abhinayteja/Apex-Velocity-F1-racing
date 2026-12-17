import * as THREE from 'three';
import { TRACK_DATA, TRACK_CONFIG } from '../../shared/trackData.js';

function createAsphaltTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Base dark asphalt
  ctx.fillStyle = '#262930';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle grain noise
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 30 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // White edge lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Dashed center line
  ctx.fillStyle = '#f8fafc';
  for (let y = 0; y < 512; y += 128) {
    ctx.fillRect(252, y + 16, 8, 64);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createKerbTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 128, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCheckerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const size = 16;
  for (let y = 0; y < 64; y += size) {
    for (let x = 0; x < 256; x += size) {
      ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? '#ffffff' : '#111827';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createGrassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1e4620';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = Math.random() > 0.5 ? '#255427' : '#183a1a';
    ctx.fillRect(x, y, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(45, 45);
  return tex;
}

function buildRibbonGeometry(samples, halfWidthInner, halfWidthOuter, yOffset = 0.02, uScale = 1, vScale = 0.12) {
  const n = samples.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const x1 = s.x + s.rx * halfWidthInner;
    const z1 = s.z + s.rz * halfWidthInner;
    const x2 = s.x + s.rx * halfWidthOuter;
    const z2 = s.z + s.rz * halfWidthOuter;

    positions.push(x1, s.y + yOffset, z1);
    positions.push(x2, s.y + yOffset, z2);

    const v = i * vScale;
    uvs.push(0, v);
    uvs.push(uScale, v);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildTrackScene(scene) {
  const samples = TRACK_DATA.samples;
  const n = samples.length;
  const roadHalf = TRACK_CONFIG.ROAD_HALF_WIDTH;
  const kerbW = TRACK_CONFIG.KERB_WIDTH;
  const barrierHalf = TRACK_CONFIG.BARRIER_HALF_WIDTH;

  // 1. Ground terrain
  const groundGeo = new THREE.PlaneGeometry(1400, 1400);
  const groundMat = new THREE.MeshLambertMaterial({ map: createGrassTexture() });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.15;
  ground.receiveShadow = true;
  scene.add(ground);

  // 2. Road embankment / gravel runoff
  const runoffGeo = buildRibbonGeometry(samples, -barrierHalf, barrierHalf, 0.0, 1, 0.2);
  const runoffMat = new THREE.MeshLambertMaterial({ color: 0x3b4238, side: THREE.DoubleSide });
  const runoff = new THREE.Mesh(runoffGeo, runoffMat);
  runoff.receiveShadow = true;
  scene.add(runoff);

  // 3. Main Asphalt Road
  const roadGeo = buildRibbonGeometry(samples, -roadHalf, roadHalf, 0.04, 1, 0.18);
  const roadMat = new THREE.MeshStandardMaterial({
    map: createAsphaltTexture(),
    roughness: 0.85,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  scene.add(road);

  // 4. Left & Right Kerbs
  const kerbMat = new THREE.MeshStandardMaterial({
    map: createKerbTexture(),
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const leftKerb = new THREE.Mesh(
    buildRibbonGeometry(samples, -roadHalf - kerbW, -roadHalf, 0.055, 1, 0.45),
    kerbMat
  );
  leftKerb.receiveShadow = true;
  const rightKerb = new THREE.Mesh(
    buildRibbonGeometry(samples, roadHalf, roadHalf + kerbW, 0.055, 1, 0.45),
    kerbMat
  );
  rightKerb.receiveShadow = true;
  scene.add(leftKerb, rightKerb);

  // 5. Guardrails (continuous low wall on left and right at barrierHalf)
  const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const positions = [];
    const indices = [];
    const offset = side * barrierHalf;
    for (let i = 0; i <= n; i++) {
      const s = samples[i % n];
      const bx = s.x + s.rx * offset;
      const bz = s.z + s.rz * offset;
      positions.push(bx, s.y, bz);
      positions.push(bx, s.y + 1.35, bz);
      if (i < n) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2);
        indices.push(b + 1, b + 3, b + 2);
      }
    }
    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    railGeo.setIndex(indices);
    railGeo.computeVertexNormals();
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.castShadow = true;
    rail.receiveShadow = true;
    scene.add(rail);
  }

  // 6. Start / Finish Line & Gantry
  const s0 = samples[0];
  const finishLineGeo = new THREE.PlaneGeometry(roadHalf * 2, 3.2);
  const finishLineMat = new THREE.MeshBasicMaterial({ map: createCheckerTexture() });
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  finishLine.position.set(s0.x, s0.y + 0.07, s0.z);
  finishLine.rotation.order = 'YXZ';
  finishLine.rotation.y = s0.yaw;
  finishLine.rotation.x = -Math.PI / 2;
  scene.add(finishLine);

  const gantryGroup = new THREE.Group();
  const pillarGeo = new THREE.BoxGeometry(1.4, 9, 1.4);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 });
  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(-roadHalf - 2.2, 4.5, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(roadHalf + 2.2, 4.5, 0);
  rightPillar.castShadow = true;

  const bannerGeo = new THREE.BoxGeometry((roadHalf + 2.5) * 2, 2.2, 1.2);
  const bannerMat = new THREE.MeshStandardMaterial({ map: createCheckerTexture(), roughness: 0.4 });
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 8.2, 0);
  banner.castShadow = true;

  // Glowing start lights on gantry
  const lightBarGeo = new THREE.BoxGeometry(8, 0.7, 1.35);
  const lightBarMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const lightBar = new THREE.Mesh(lightBarGeo, lightBarMat);
  lightBar.position.set(0, 6.9, 0);

  gantryGroup.add(leftPillar, rightPillar, banner, lightBar);
  gantryGroup.position.set(s0.x, s0.y, s0.z);
  gantryGroup.rotation.y = s0.yaw;
  scene.add(gantryGroup);

  // 7. Trackside Scenery (Instanced Trees & Light Pylons for 60 FPS)
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5c4033 });
  const leavesMat = new THREE.MeshLambertMaterial({ color: 0x15803d });
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.3 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const pylonTransforms = [];
  const treeTransforms = [];

  for (let i = 0; i < n; i += 12) {
    const s = samples[i];
    if (i % 24 === 0) {
      for (const side of [-1, 1]) {
        const px = s.x + s.rx * side * (barrierHalf + 1.8);
        const pz = s.z + s.rz * side * (barrierHalf + 1.8);
        pylonTransforms.push({
          px,
          py: s.y,
          pz,
          lx: px - s.rx * side * 0.8,
          lz: pz - s.rz * side * 0.8,
          yaw: s.yaw,
        });
      }
    }

    const side = (i % 24 === 0) ? 1 : -1;
    const dist = barrierHalf + 10 + ((i * 17) % 18);
    const tx = s.x + s.rx * side * dist;
    const tz = s.z + s.rz * side * dist;

    let tooClose = false;
    for (let j = 0; j < n; j += 8) {
      const other = samples[j];
      const dx = tx - other.x;
      const dz = tz - other.z;
      if (dx * dx + dz * dz < (barrierHalf + 4) * (barrierHalf + 4)) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      treeTransforms.push({
        tx,
        tz,
        scale: 0.85 + ((i * 13) % 10) * 0.05,
      });
    }
  }

  const dummy = new THREE.Object3D();

  if (pylonTransforms.length > 0) {
    const poleInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.25, 8, 6), pylonMat, pylonTransforms.length);
    const lampInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 0.35, 0.6), lampMat, pylonTransforms.length);
    pylonTransforms.forEach((pt, idx) => {
      dummy.position.set(pt.px, pt.py + 4, pt.pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(pt.lx, pt.py + 8, pt.lz);
      dummy.rotation.set(0, pt.yaw, 0);
      dummy.updateMatrix();
      lampInst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(poleInst, lampInst);
  }

  if (treeTransforms.length > 0) {
    const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.55, 2.5, 6), trunkMat, treeTransforms.length);
    const cone1Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 5, 7), leavesMat, treeTransforms.length);
    const cone2Inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1.9, 4, 7), leavesMat, treeTransforms.length);
    treeTransforms.forEach((tt, idx) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(tt.scale);

      dummy.position.set(tt.tx, -0.1 + 1.25 * tt.scale, tt.tz);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tt.tx, -0.1 + 4.5 * tt.scale, tt.tz);
      dummy.updateMatrix();
      cone1Inst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tt.tx, -0.1 + 7.0 * tt.scale, tt.tz);
      dummy.updateMatrix();
      cone2Inst.setMatrixAt(idx, dummy.matrix);
    });
    scene.add(trunkInst, cone1Inst, cone2Inst);
  }

  // Grandstand near start/finish straight
  const standGroup = new THREE.Group();
  const standBase = new THREE.Mesh(
    new THREE.BoxGeometry(10, 6, 44),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })
  );
  standBase.position.y = 3;
  standBase.castShadow = true;
  const standRoof = new THREE.Mesh(
    new THREE.BoxGeometry(12, 0.6, 46),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 })
  );
  standRoof.position.set(-1, 8.5, 0);
  standRoof.castShadow = true;
  standGroup.add(standBase, standRoof);
  const sStand = samples[8];
  standGroup.position.set(
    sStand.x + sStand.rx * (barrierHalf + 10),
    sStand.y,
    sStand.z + sStand.rz * (barrierHalf + 10)
  );
  standGroup.rotation.y = sStand.yaw;
  scene.add(standGroup);
}
