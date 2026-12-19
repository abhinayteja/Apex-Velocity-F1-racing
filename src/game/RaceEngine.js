import * as THREE from 'three';
import { buildTrackScene } from './TrackBuilder.js';
import { createCarMesh } from './CarModel.js';
import { CarPhysics } from './CarPhysics.js';
import { getGridSpawnTransform } from '../../shared/trackData.js';

export class RaceEngine {
  constructor(container, { onHudUpdate, onSendState, onLapComplete, soundEngine }) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onSendState = onSendState;
    this.onLapComplete = onLapComplete;
    this.soundEngine = soundEngine;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.fog = new THREE.FogExp2(0x0f172a, 0.0022);

    this.camera = new THREE.PerspectiveCamera(
      70,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.2,
      900
    );

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = false;
    container.appendChild(this.renderer.domElement);

    this.setupLights();
    buildTrackScene(this.scene);

    this.physics = new CarPhysics();
    this.localPlayerId = null;
    this.localCar = null;
    this.remoteCars = new Map(); // id -> { meshObj, target: {x,y,z,yaw,speed,steer,braking,nitro}, current: {x,y,z,yaw} }
    this.racersSnapshot = [];

    this.canMove = false;
    this.cameraMode = 0; // 0: Chase, 1: Far, 2: Hood
    this.keys = new Set();
    this.touchInput = { throttle: 0, steer: 0, nitro: false };

    this.particles = [];
    this.particleGeo = new THREE.SphereGeometry(0.28, 6, 6);
    this.dustMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.55 });
    this.nitroMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.75 });

    this.lastFrameTime = performance.now();
    this.lastNetworkSend = 0;
    this.fpsFrames = 0;
    this.fpsLastTime = performance.now();
    this.currentFps = 60;
    this.frameMs = 16.7;
    this.animId = null;

    this._onResize = this.handleResize.bind(this);
    this._onKeyDown = this.handleKeyDown.bind(this);
    this._onKeyUp = this.handleKeyUp.bind(this);

    window.addEventListener('resize', this._onResize);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);

    this.startLoop();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.8);
    sun.position.set(120, 180, 90);
    this.scene.add(sun);
  }

  handleResize() {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  handleKeyDown(e) {
    this.keys.add(e.code);
    if (e.code === 'KeyC') {
      this.cameraMode = (this.cameraMode + 1) % 3;
    }
    if (e.code === 'KeyR' && this.canMove && !this.physics.finished) {
      this.physics.resetToTrack();
    }
  }

  handleKeyUp(e) {
    this.keys.delete(e.code);
  }

  setTouchInput(partial) {
    Object.assign(this.touchInput, partial);
  }

  cycleCamera() {
    this.cameraMode = (this.cameraMode + 1) % 3;
  }

  setupRace(racers, localPlayerId) {
    this.localPlayerId = localPlayerId;
    this.canMove = false;

    // Clear previous cars
    if (this.localCar) {
      this.scene.remove(this.localCar.group);
      this.localCar = null;
    }
    for (const rc of this.remoteCars.values()) {
      this.scene.remove(rc.meshObj.group);
    }
    this.remoteCars.clear();

    for (const r of racers) {
      const spawn = getGridSpawnTransform(r.slot ?? 0);
      const x = r.x ?? spawn.x;
      const y = r.y ?? spawn.y;
      const z = r.z ?? spawn.z;
      const yaw = r.yaw ?? spawn.yaw;

      if (r.id === localPlayerId) {
        this.localCar = createCarMesh({ color: r.color, name: r.name, isLocal: true });
        this.localCar.group.position.set(x, y, z);
        this.localCar.group.rotation.y = yaw;
        this.scene.add(this.localCar.group);
        this.physics.reset(x, y, z, yaw, spawn.trackIndex);
      } else {
        const meshObj = createCarMesh({ color: r.color, name: r.name, isLocal: false });
        meshObj.group.position.set(x, y, z);
        meshObj.group.rotation.y = yaw;
        this.scene.add(meshObj.group);
        this.remoteCars.set(r.id, {
          id: r.id,
          name: r.name,
          color: r.color,
          meshObj,
          current: { x, y, z, yaw },
          target: { x, y, z, yaw, speed: 0, steer: 0, braking: false, nitro: false },
        });
      }
    }

    this.racersSnapshot = racers;
    this.updateCamera(1);
  }

  setRaceActive(active) {
    this.canMove = active;
    if (active) {
      this.physics.lapStartTime = performance.now();
    }
  }

  applySnapshot(snapshot) {
    this.racersSnapshot = snapshot.racers;
    for (const r of snapshot.racers) {
      if (r.id === this.localPlayerId) continue;
      const rc = this.remoteCars.get(r.id);
      if (rc) {
        rc.target.x = r.x;
        rc.target.y = r.y;
        rc.target.z = r.z;
        rc.target.yaw = r.yaw;
        rc.target.speed = r.speed;
        rc.target.steer = r.steer;
        rc.target.braking = r.braking;
        rc.target.nitro = r.nitro;
      }
    }
  }

  getInput() {
    let throttle = 0;
    let steer = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;

    if (this.touchInput.throttle !== 0) throttle = this.touchInput.throttle;
    if (this.touchInput.steer !== 0) steer = this.touchInput.steer;

    const nitro =
      this.keys.has('Space') ||
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.touchInput.nitro;

    return { throttle, steer, nitro };
  }

  spawnParticle(x, y, z, isNitro = false) {
    if (this.particles.length > 28) return;
    const mesh = new THREE.Mesh(this.particleGeo, isNitro ? this.nitroMat : this.dustMat);
    mesh.position.set(
      x + (Math.random() - 0.5) * 0.8,
      y + 0.25,
      z + (Math.random() - 0.5) * 0.8
    );
    this.scene.add(mesh);
    this.particles.push({ mesh, life: 0.4 });
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.mesh.position.y += dt * 1.4;
      const s = Math.max(0.01, p.life * 2.2);
      p.mesh.scale.setScalar(s);
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  updateCamera(dt) {
    if (!this.localCar) {
      // Orbit smoothly over the start/finish straight while in menu/lobby
      const t = performance.now() * 0.00025;
      this.camera.position.set(Math.sin(t) * 65, 28, 120 + Math.cos(t) * 45);
      this.camera.lookAt(0, 2, 120);
      return;
    }
    const px = this.physics.x;
    const py = this.physics.y;
    const pz = this.physics.z;
    const yaw = this.physics.yaw;

    const targetFov = this.physics.nitro ? 83 : 70;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 8);
    this.camera.updateProjectionMatrix();

    let dist = 10.5;
    let height = 4.4;
    let lookAhead = 7;

    if (this.cameraMode === 1) {
      dist = 16;
      height = 6.8;
      lookAhead = 9;
    } else if (this.cameraMode === 2) {
      // Hood cam
      dist = -1.1;
      height = 1.45;
      lookAhead = 14;
    }

    const desiredX = px - Math.sin(yaw) * dist;
    const desiredY = py + height;
    const desiredZ = pz - Math.cos(yaw) * dist;

    const lerpAmt = this.cameraMode === 2 ? 1 : Math.min(1, dt * 10);
    this.camera.position.x += (desiredX - this.camera.position.x) * lerpAmt;
    this.camera.position.y += (desiredY - this.camera.position.y) * lerpAmt;
    this.camera.position.z += (desiredZ - this.camera.position.z) * lerpAmt;

    const lookX = px + Math.sin(yaw) * lookAhead;
    const lookY = py + 1.2;
    const lookZ = pz + Math.cos(yaw) * lookAhead;
    this.camera.lookAt(lookX, lookY, lookZ);
  }

  startLoop() {
    const tick = (now) => {
      this.animId = requestAnimationFrame(tick);
      const rawDelta = Math.max(1, now - this.lastFrameTime);
      const dt = Math.min(0.05, rawDelta / 1000);
      this.lastFrameTime = now;

      // Real-time 1-second frame-counted FPS & average frame time
      this.fpsFrames++;
      const currentTime = performance.now();
      const fpsElapsed = currentTime - this.fpsLastTime;
      if (fpsElapsed >= 1000) {
        this.currentFps = Math.round((this.fpsFrames * 1000) / fpsElapsed);
        this.frameMs = fpsElapsed / this.fpsFrames;
        this.fpsFrames = 0;
        this.fpsLastTime = currentTime;
      }

      if (this.localCar) {
        const input = this.getInput();
        const otherPositions = Array.from(this.remoteCars.values()).map((rc) => rc.current);
        const res = this.physics.update(dt, input, otherPositions, this.canMove);

        if (res.lapCompleted && this.onLapComplete) {
          this.onLapComplete(this.physics.lap, this.physics.finished);
        }

        this.localCar.group.position.set(this.physics.x, this.physics.y, this.physics.z);
        this.localCar.group.rotation.y = this.physics.yaw;
        this.localCar.updateVisuals({
          speed: this.physics.speed,
          steer: this.physics.steer,
          braking: this.physics.braking,
          nitro: this.physics.nitro,
          dt,
        });

        if (this.canMove && (this.physics.drifting || this.physics.offRoad) && this.physics.speed > 15) {
          this.spawnParticle(this.physics.x, this.physics.y, this.physics.z, false);
        } else if (this.canMove && this.physics.nitro) {
          this.spawnParticle(
            this.physics.x - Math.sin(this.physics.yaw) * 2.2,
            this.physics.y + 0.2,
            this.physics.z - Math.cos(this.physics.yaw) * 2.2,
            true
          );
        }

        if (this.soundEngine) {
          this.soundEngine.updateEngine(this.physics.speed, this.physics.nitro, this.canMove && !this.physics.finished);
        }

        // Send state to server at 25Hz
        if (this.canMove && now - this.lastNetworkSend >= 40) {
          this.lastNetworkSend = now;
          this.onSendState({
            x: this.physics.x,
            y: this.physics.y,
            z: this.physics.z,
            yaw: this.physics.yaw,
            speed: this.physics.speed,
            steer: this.physics.steer,
            braking: this.physics.braking,
            nitro: this.physics.nitro,
            lap: this.physics.lap,
            progress: this.physics.progress,
            score: Math.round(this.physics.score),
            bestLapTime: this.physics.bestLapTime,
            finished: this.physics.finished,
          });
        }
      }

      // Interpolate remote cars
      for (const rc of this.remoteCars.values()) {
        const lerpF = Math.min(1, dt * 14);
        rc.current.x += (rc.target.x - rc.current.x) * lerpF;
        rc.current.y += (rc.target.y - rc.current.y) * lerpF;
        rc.current.z += (rc.target.z - rc.current.z) * lerpF;

        let dyaw = rc.target.yaw - rc.current.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        rc.current.yaw += dyaw * lerpF;

        rc.meshObj.group.position.set(rc.current.x, rc.current.y, rc.current.z);
        rc.meshObj.group.rotation.y = rc.current.yaw;
        rc.meshObj.updateVisuals({
          speed: rc.target.speed,
          steer: rc.target.steer,
          braking: rc.target.braking,
          nitro: rc.target.nitro,
          dt,
        });
      }

      this.updateParticles(dt);
      this.updateCamera(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.onHudUpdate) {
        this.onHudUpdate({
          fps: Math.round(this.currentFps),
          frameMs: this.frameMs,
          speedKmh: Math.round(this.physics.speed * 4.2),
          nitroAmount: this.physics.nitroAmount,
          lap: this.physics.lap,
          score: Math.round(this.physics.score),
          finished: this.physics.finished,
          bestLapTime: this.physics.bestLapTime,
          localPos: { x: this.physics.x, z: this.physics.z },
          racers: this.racersSnapshot,
        });
      }
    };
    this.animId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this.animId) cancelAnimationFrame(this.animId);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
