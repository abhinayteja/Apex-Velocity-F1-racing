import * as THREE from 'three';

function createNameLabel(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(12, 10, 232, 44, 12);
  } else {
    ctx.rect(12, 10, 232, 44);
  }
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 14), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.6, 0.9, 1);
  sprite.position.set(0, 2.35, 0);
  return sprite;
}

function createExtrudedShape(shape, depth, bevelSize = 0.06, bevelSegments = 4) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments,
    curveSegments: 16,
  });
  geo.center();
  return geo;
}

// Shared Materials (created once across all car instances)
const SHARED_MATERIALS = {
  limeMat: new THREE.MeshStandardMaterial({
    color: 0xc2d500,
    roughness: 0.35,
    metalness: 0.25,
  }),
  carbonMat: new THREE.MeshStandardMaterial({
    color: 0x181a1f,
    roughness: 0.55,
    metalness: 0.3,
  }),
  tireMat: new THREE.MeshStandardMaterial({
    color: 0x111215,
    roughness: 0.85,
  }),
  rimMat: new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.85,
    roughness: 0.2,
  }),
  flameOuterMat: new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
  }),
  flameInnerMat: new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
  }),
};

// Shared Geometries (created once across all car instances)
const SHARED_GEOS = (() => {
  // Floor
  const floorShape = new THREE.Shape();
  floorShape.moveTo(-0.55, -1.8);
  floorShape.quadraticCurveTo(-1.05, -0.8, -1.0, 0.4);
  floorShape.quadraticCurveTo(-0.95, 1.8, -0.6, 2.25);
  floorShape.lineTo(0.6, 2.25);
  floorShape.quadraticCurveTo(0.95, 1.8, 1.0, 0.4);
  floorShape.quadraticCurveTo(1.05, -0.8, 0.55, -1.8);
  floorShape.closePath();
  const floorGeo = createExtrudedShape(floorShape, 0.06, 0.03, 3);
  floorGeo.rotateX(Math.PI / 2);

  // Monocoque & Nose
  const monocoqueGeo = new THREE.CapsuleGeometry(0.46, 2.2, 10, 20);
  const noseGeo = new THREE.CylinderGeometry(0.18, 0.42, 2.0, 24);
  noseGeo.rotateX(Math.PI / 2);
  const noseTipGeo = new THREE.SphereGeometry(0.18, 16, 12);

  // Sidepods
  const podShape = new THREE.Shape();
  podShape.moveTo(0, 0);
  podShape.quadraticCurveTo(0.15, 0.34, 0.7, 0.36);
  podShape.quadraticCurveTo(1.75, 0.34, 2.15, 0.12);
  podShape.lineTo(2.15, 0);
  podShape.closePath();
  const podGeo = createExtrudedShape(podShape, 0.42, 0.07, 4);
  podGeo.rotateY(-Math.PI / 2);
  const stripeGeo = new THREE.CapsuleGeometry(0.028, 1.75, 6, 12);

  // Engine cover & shark fin
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.9, 0);
  finShape.quadraticCurveTo(-0.7, 0.52, -0.1, 0.52);
  finShape.quadraticCurveTo(0.55, 0.48, 0.95, 0.18);
  finShape.lineTo(0.95, 0);
  finShape.closePath();
  const finGeo = createExtrudedShape(finShape, 0.24, 0.06, 4);
  finGeo.rotateY(-Math.PI / 2);
  const airboxGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.4, 16);
  const spineGeo = new THREE.CapsuleGeometry(0.025, 1.4, 6, 12);

  // Cockpit & Halo
  const cockpitGeo = new THREE.CapsuleGeometry(0.32, 0.6, 8, 16);
  const helmetGeo = new THREE.SphereGeometry(0.19, 16, 14);
  const visorGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.08, 16, 1, false, -0.9, 1.8);
  const haloBarGeo = new THREE.TorusGeometry(0.38, 0.042, 12, 24, Math.PI);
  const haloPillarGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.28, 10);

  // Front wing
  const fwShape = new THREE.Shape();
  fwShape.moveTo(-1.18, 0.1);
  fwShape.quadraticCurveTo(0, -0.18, 1.18, 0.1);
  fwShape.lineTo(1.15, 0.48);
  fwShape.quadraticCurveTo(0, 0.34, -1.15, 0.48);
  fwShape.closePath();
  const fwGeo = createExtrudedShape(fwShape, 0.05, 0.025, 3);
  fwGeo.rotateX(Math.PI / 2);
  const frontWingTrimGeo = new THREE.CapsuleGeometry(0.025, 2.25, 6, 12);

  // Rear wing & endplates
  const wingPillarGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.65, 12);
  const rwShape = new THREE.Shape();
  rwShape.moveTo(-0.88, -0.22);
  rwShape.quadraticCurveTo(0, -0.28, 0.88, -0.22);
  rwShape.lineTo(0.88, 0.22);
  rwShape.quadraticCurveTo(0, 0.18, -0.88, 0.22);
  rwShape.closePath();
  const rwGeo = createExtrudedShape(rwShape, 0.05, 0.025, 3);
  rwGeo.rotateX(Math.PI / 2);
  const rearWingFlapGeo = new THREE.CapsuleGeometry(0.028, 1.72, 6, 12);

  const epShape = new THREE.Shape();
  epShape.moveTo(-0.3, -0.2);
  epShape.quadraticCurveTo(-0.32, 0.24, 0.25, 0.25);
  epShape.lineTo(0.32, -0.18);
  epShape.closePath();
  const epGeo = createExtrudedShape(epShape, 0.04, 0.02, 3);
  epGeo.rotateY(Math.PI / 2);

  // Diffuser & rain light
  const diffuserGeo = new THREE.CylinderGeometry(0.55, 0.65, 0.35, 16);
  const rainLightGeo = new THREE.CapsuleGeometry(0.055, 0.12, 6, 12);

  // Wheels & rims
  const wheelGeoFront = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 28);
  const wheelGeoRear = new THREE.CylinderGeometry(0.44, 0.44, 0.56, 28);
  wheelGeoFront.rotateZ(Math.PI / 2);
  wheelGeoRear.rotateZ(Math.PI / 2);

  const rimGeoFront = new THREE.CylinderGeometry(0.24, 0.24, 0.44, 20);
  const rimGeoRear = new THREE.CylinderGeometry(0.25, 0.25, 0.58, 20);
  rimGeoFront.rotateZ(Math.PI / 2);
  rimGeoRear.rotateZ(Math.PI / 2);

  const wheelRingGeo = new THREE.TorusGeometry(0.23, 0.018, 8, 24);
  const wishboneGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 8);

  // Two-layer nitro flame cones
  const flameOuterGeo = new THREE.ConeGeometry(0.24, 1.35, 12);
  flameOuterGeo.rotateX(-Math.PI / 2);
  const flameInnerGeo = new THREE.ConeGeometry(0.11, 0.85, 10);
  flameInnerGeo.rotateX(-Math.PI / 2);

  return {
    floorGeo,
    monocoqueGeo,
    noseGeo,
    noseTipGeo,
    podGeo,
    stripeGeo,
    finGeo,
    airboxGeo,
    spineGeo,
    cockpitGeo,
    helmetGeo,
    visorGeo,
    haloBarGeo,
    haloPillarGeo,
    fwGeo,
    frontWingTrimGeo,
    wingPillarGeo,
    rwGeo,
    rearWingFlapGeo,
    epGeo,
    diffuserGeo,
    rainLightGeo,
    wheelGeoFront,
    wheelGeoRear,
    rimGeoFront,
    rimGeoRear,
    wheelRingGeo,
    wishboneGeo,
    flameOuterGeo,
    flameInnerGeo,
  };
})();

function addWishboneStrut(parent, from, to) {
  const start = new THREE.Vector3(...from);
  const end = new THREE.Vector3(...to);
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();

  const strut = new THREE.Mesh(SHARED_GEOS.wishboneGeo, SHARED_MATERIALS.carbonMat);
  strut.position.copy(start).addScaledVector(dir, 0.5);
  strut.scale.set(1, len, 1);
  strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(strut);
}

export function createAstonMartinF1Car(liveryColor = 0x00594f) {
  const car = new THREE.Group();
  const { limeMat, carbonMat, tireMat, rimMat } = SHARED_MATERIALS;

  // Per-car materials (livery color & independent rain light blink)
  const greenMat = new THREE.MeshStandardMaterial({
    color: liveryColor,
    roughness: 0.26,
    metalness: 0.55,
  });

  const rainLightMat = new THREE.MeshStandardMaterial({
    color: 0xff0000,
    emissive: 0xff1100,
    emissiveIntensity: 2.0,
  });

  // 1. Sculpted Carbon Floor / Underbody
  const floor = new THREE.Mesh(SHARED_GEOS.floorGeo, carbonMat);
  floor.position.set(0, 0.16, 0.2);
  car.add(floor);

  // 2. Smooth Monocoque Tub
  const monocoque = new THREE.Mesh(SHARED_GEOS.monocoqueGeo, greenMat);
  monocoque.rotation.x = Math.PI / 2;
  monocoque.scale.set(1.15, 1, 0.72);
  monocoque.position.set(0, 0.46, 0.05);
  car.add(monocoque);

  // 3. Tapered Smooth Nose Cone + Rounded Nose Tip
  const nose = new THREE.Mesh(SHARED_GEOS.noseGeo, greenMat);
  nose.scale.set(1.15, 0.65, 1);
  nose.position.set(0, 0.36, -2.0);
  nose.rotation.x = 0.07;
  car.add(nose);

  const noseTip = new THREE.Mesh(SHARED_GEOS.noseTipGeo, greenMat);
  noseTip.scale.set(1.15, 0.65, 1.4);
  noseTip.position.set(0, 0.29, -3.02);
  car.add(noseTip);

  // 4. Sculpted Aerodynamic Sidepods
  [-0.72, 0.72].forEach((x) => {
    const pod = new THREE.Mesh(SHARED_GEOS.podGeo, greenMat);
    pod.position.set(x, 0.38, 0.35);
    car.add(pod);

    const stripe = new THREE.Mesh(SHARED_GEOS.stripeGeo, limeMat);
    stripe.rotation.x = Math.PI / 2;
    stripe.position.set(x > 0 ? x + 0.22 : x - 0.22, 0.56, 0.32);
    car.add(stripe);
  });

  // 5. Smooth Engine Cover & Sweeping Shark Fin
  const engineCover = new THREE.Mesh(SHARED_GEOS.finGeo, greenMat);
  engineCover.position.set(0, 0.74, 0.85);
  car.add(engineCover);

  const airbox = new THREE.Mesh(SHARED_GEOS.airboxGeo, carbonMat);
  airbox.rotation.x = Math.PI / 2;
  airbox.position.set(0, 0.96, 0.15);
  car.add(airbox);

  const spine = new THREE.Mesh(SHARED_GEOS.spineGeo, limeMat);
  spine.rotation.x = Math.PI / 2 + 0.12;
  spine.position.set(0, 1.03, 0.88);
  car.add(spine);

  // 6. Cockpit, Driver Helmet & Smooth Halo
  const cockpit = new THREE.Mesh(SHARED_GEOS.cockpitGeo, carbonMat);
  cockpit.rotation.x = Math.PI / 2;
  cockpit.scale.set(1.1, 1, 0.55);
  cockpit.position.set(0, 0.64, -0.28);
  car.add(cockpit);

  const helmet = new THREE.Mesh(SHARED_GEOS.helmetGeo, limeMat);
  helmet.position.set(0, 0.78, -0.2);
  car.add(helmet);

  const visor = new THREE.Mesh(SHARED_GEOS.visorGeo, carbonMat);
  visor.position.set(0, 0.8, -0.21);
  visor.rotation.y = Math.PI;
  car.add(visor);

  const haloBar = new THREE.Mesh(SHARED_GEOS.haloBarGeo, greenMat);
  haloBar.rotation.x = Math.PI / 2;
  haloBar.position.set(0, 0.84, -0.22);
  car.add(haloBar);

  const haloPillar = new THREE.Mesh(SHARED_GEOS.haloPillarGeo, greenMat);
  haloPillar.position.set(0, 0.74, -0.58);
  haloPillar.rotation.x = 0.45;
  car.add(haloPillar);

  // 7. Swept Smooth Front Wing
  const frontWing = new THREE.Mesh(SHARED_GEOS.fwGeo, carbonMat);
  frontWing.position.set(0, 0.16, -3.15);
  car.add(frontWing);

  const frontWingTrim = new THREE.Mesh(SHARED_GEOS.frontWingTrimGeo, limeMat);
  frontWingTrim.rotation.z = Math.PI / 2;
  frontWingTrim.position.set(0, 0.2, -3.38);
  car.add(frontWingTrim);

  // 8. Smooth Rear Wing & Endplates
  const wingPillar = new THREE.Mesh(SHARED_GEOS.wingPillarGeo, carbonMat);
  wingPillar.position.set(0, 0.82, 2.02);
  wingPillar.rotation.x = -0.15;
  car.add(wingPillar);

  const rearWingMain = new THREE.Mesh(SHARED_GEOS.rwGeo, greenMat);
  rearWingMain.position.set(0, 1.14, 2.1);
  rearWingMain.rotation.x = 0.16;
  car.add(rearWingMain);

  const rearWingFlap = new THREE.Mesh(SHARED_GEOS.rearWingFlapGeo, limeMat);
  rearWingFlap.rotation.z = Math.PI / 2;
  rearWingFlap.position.set(0, 1.2, 2.34);
  car.add(rearWingFlap);

  [-0.9, 0.9].forEach((x) => {
    const endplate = new THREE.Mesh(SHARED_GEOS.epGeo, carbonMat);
    endplate.position.set(x, 1.0, 2.1);
    car.add(endplate);
  });

  // 9. Rear diffuser + glowing red rain light
  const diffuser = new THREE.Mesh(SHARED_GEOS.diffuserGeo, carbonMat);
  diffuser.rotation.x = Math.PI / 2;
  diffuser.scale.set(1.1, 1, 0.35);
  diffuser.position.set(0, 0.22, 2.18);
  car.add(diffuser);

  const rainLight = new THREE.Mesh(SHARED_GEOS.rainLightGeo, rainLightMat);
  rainLight.position.set(0, 0.36, 2.36);
  car.add(rainLight);

  // 10. Wheels (front wrapped in steer pivots) + Carbon Suspension Wishbones
  const wheels = [];
  const frontPivots = [];
  const positions = [
    { x: -1.15, y: 0.42, z: -1.75, front: true, geo: SHARED_GEOS.wheelGeoFront, rimGeo: SHARED_GEOS.rimGeoFront, ringOff: 0.22 },
    { x: 1.15, y: 0.42, z: -1.75, front: true, geo: SHARED_GEOS.wheelGeoFront, rimGeo: SHARED_GEOS.rimGeoFront, ringOff: 0.22 },
    { x: -1.18, y: 0.44, z: 1.7, front: false, geo: SHARED_GEOS.wheelGeoRear, rimGeo: SHARED_GEOS.rimGeoRear, ringOff: 0.29 },
    { x: 1.18, y: 0.44, z: 1.7, front: false, geo: SHARED_GEOS.wheelGeoRear, rimGeo: SHARED_GEOS.rimGeoRear, ringOff: 0.29 },
  ];

  positions.forEach((p) => {
    const wheelGroup = new THREE.Group();
    const tire = new THREE.Mesh(p.geo, tireMat);
    const rim = new THREE.Mesh(p.rimGeo, rimMat);
    const ring = new THREE.Mesh(SHARED_GEOS.wheelRingGeo, limeMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = p.x < 0 ? -p.ringOff : p.ringOff;
    wheelGroup.add(tire, rim, ring);

    if (p.front) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(p.x, p.y, p.z);
      steerPivot.add(wheelGroup);
      car.add(steerPivot);
      frontPivots.push(steerPivot);
    } else {
      wheelGroup.position.set(p.x, p.y, p.z);
      car.add(wheelGroup);
    }
    wheels.push(wheelGroup);

    // Upper & lower suspension wishbones connecting chassis to wheel hub
    const side = Math.sign(p.x);
    const hubX = p.x - side * 0.2;
    const chassisX = side * 0.28;
    const spreadZ = 0.24;
    // Upper A-arm
    addWishboneStrut(car, [chassisX, p.y + 0.12, p.z - spreadZ], [hubX, p.y + 0.05, p.z]);
    addWishboneStrut(car, [chassisX, p.y + 0.12, p.z + spreadZ], [hubX, p.y + 0.05, p.z]);
    // Lower A-arm
    addWishboneStrut(car, [chassisX, p.y - 0.12, p.z - spreadZ], [hubX, p.y - 0.06, p.z]);
    addWishboneStrut(car, [chassisX, p.y - 0.12, p.z + spreadZ], [hubX, p.y - 0.06, p.z]);
  });

  car.userData = { wheels, frontPivots, rainLight };
  return car;
}

export function createCarMesh({ color = '#00594f', name = '', isLocal = false }) {
  const group = new THREE.Group();
  const f1Car = createAstonMartinF1Car(new THREE.Color(color));
  // Align -Z nose of F1 model to +Z forward axis of CarPhysics
  f1Car.rotation.y = Math.PI;
  group.add(f1Car);

  // Two-layer glowing nitro exhaust thruster
  const nitroGroup = new THREE.Group();
  const flameOuter = new THREE.Mesh(SHARED_GEOS.flameOuterGeo, SHARED_MATERIALS.flameOuterMat);
  const flameInner = new THREE.Mesh(SHARED_GEOS.flameInnerGeo, SHARED_MATERIALS.flameInnerMat);
  flameInner.position.z = 0.2;
  nitroGroup.add(flameOuter, flameInner);
  nitroGroup.position.set(0, 0.36, -3.05);
  nitroGroup.visible = false;
  group.add(nitroGroup);

  if (!isLocal && name) {
    group.add(createNameLabel(name));
  }

  return {
    group,
    f1Car,
    updateVisuals({ speed = 0, braking = false, nitro = false, steer = 0 }) {
      // Spin all 4 wheels in forward (+Z world / -Z f1Car) direction
      f1Car.userData.wheels.forEach((wheel) => {
        wheel.rotation.x -= speed * 0.025;
      });

      // Steer front wheel pivots independently of spin
      f1Car.userData.frontPivots.forEach((pivot) => {
        pivot.rotation.y = steer * 0.65;
      });

      // Blink red F1 rain light (or glow steady bright when braking)
      if (braking) {
        f1Car.userData.rainLight.material.emissiveIntensity = 3.2;
      } else {
        const time = performance.now() * 0.008;
        f1Car.userData.rainLight.material.emissiveIntensity = Math.sin(time) > 0 ? 2.5 : 0.2;
      }

      // Two-layer nitro flame pulse
      nitroGroup.visible = !!nitro;
      if (nitro) {
        nitroGroup.scale.set(1, 1, 0.8 + Math.random() * 0.5);
      }
    },
  };
}
