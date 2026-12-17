import { TRACK_DATA, TRACK_CONFIG, getClosestTrackSample } from '../../shared/trackData.js';

export class CarPhysics {
  constructor() {
    this.reset(0, 0, 0, 0, 0);
  }

  reset(x, y, z, yaw, trackIndex = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.steer = 0;
    this.braking = false;
    this.nitro = false;
    this.nitroAmount = 100; // 0..100
    this.offRoad = false;
    this.drifting = false;

    this.trackIndex = trackIndex;
    this.prevTrackIndex = trackIndex;
    this.lap = 1;
    this.checkpoint = 0;
    this.progress = (trackIndex - TRACK_DATA.samples.length) / TRACK_DATA.samples.length;
    this.finished = false;
    this.lapStartTime = performance.now();
    this.bestLapTime = null;
    this.lastLapTime = null;
    this.score = 0;
  }

  resetToTrack() {
    const { sample, index } = getClosestTrackSample(this.x, this.z, this.trackIndex);
    this.x = sample.x;
    this.y = sample.y;
    this.z = sample.z;
    this.yaw = sample.yaw;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.trackIndex = index;
  }

  update(dt, input, otherRacers = [], canMove = true) {
    if (!canMove || this.finished) {
      this.vx *= Math.max(0, 1 - dt * 5);
      this.vz *= Math.max(0, 1 - dt * 5);
      this.speed = Math.hypot(this.vx, this.vz);
      this.nitro = false;
      this.braking = !canMove ? false : this.speed > 1;
      return { lapCompleted: false, hitWall: false };
    }

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    // Current forward & lateral velocity components
    let forwardSpeed = this.vx * forwardX + this.vz * forwardZ;
    let lateralSpeed = this.vx * rightX + this.vz * rightZ;

    // Nitro handling
    const wantsNitro = input.nitro && input.throttle > 0 && this.nitroAmount > 2;
    this.nitro = wantsNitro;
    if (this.nitro) {
      this.nitroAmount = Math.max(0, this.nitroAmount - 26 * dt);
    } else {
      this.nitroAmount = Math.min(100, this.nitroAmount + 9 * dt);
    }

    // Acceleration / Braking
    const maxSpeed = this.nitro ? 72 : 56;
    const accelRate = this.nitro ? 48 : 30;
    const brakeRate = 46;
    const reverseMax = -18;

    this.braking = false;
    if (input.throttle > 0) {
      forwardSpeed += accelRate * dt;
    } else if (input.throttle < 0) {
      if (forwardSpeed > 1) {
        forwardSpeed -= brakeRate * dt;
        this.braking = true;
      } else {
        forwardSpeed -= 20 * dt;
      }
    } else {
      // Natural rolling resistance
      forwardSpeed *= Math.max(0, 1 - dt * 0.9);
    }

    // Clamp forward speed
    forwardSpeed = Math.max(reverseMax, Math.min(maxSpeed, forwardSpeed));

    // Steering
    const targetSteer = input.steer * 0.62;
    this.steer += (targetSteer - this.steer) * Math.min(1, dt * 12);

    const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 14);
    const highSpeedDamp = 1 - Math.min(0.42, Math.abs(forwardSpeed) / 140);
    const turnDir = forwardSpeed >= -0.5 ? 1 : -1;
    const turnRate = 3.1 * speedFactor * highSpeedDamp * turnDir;
    this.yaw += this.steer * turnRate * dt;

    // Recompute basis after yaw update
    const nForwardX = Math.sin(this.yaw);
    const nForwardZ = Math.cos(this.yaw);
    const nRightX = Math.cos(this.yaw);
    const nRightZ = -Math.sin(this.yaw);

    // Lateral grip (higher = less slide, lower = driftier)
    const grip = Math.abs(this.steer) > 0.35 && Math.abs(forwardSpeed) > 32 ? 5.5 : 9.5;
    lateralSpeed *= Math.max(0, 1 - grip * dt);
    this.drifting = Math.abs(lateralSpeed) > 4.2 && Math.abs(forwardSpeed) > 22;

    // Reconstruct world velocity
    this.vx = nForwardX * forwardSpeed + nRightX * lateralSpeed;
    this.vz = nForwardZ * forwardSpeed + nRightZ * lateralSpeed;

    // Integrate position
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Track surface & barrier collision
    const n = TRACK_DATA.samples.length;
    this.prevTrackIndex = this.trackIndex;
    const closest = getClosestTrackSample(this.x, this.z, this.trackIndex);
    this.trackIndex = closest.index;
    const s = closest.sample;
    this.y += (s.y - this.y) * Math.min(1, dt * 18);

    // Signed lateral offset from centerline
    const dx = this.x - s.x;
    const dz = this.z - s.z;
    const lateralDist = dx * s.rx + dz * s.rz;

    this.offRoad = Math.abs(lateralDist) > TRACK_CONFIG.ROAD_HALF_WIDTH + TRACK_CONFIG.KERB_WIDTH;
    if (this.offRoad) {
      // Off-road drag
      this.vx *= Math.max(0, 1 - dt * 2.2);
      this.vz *= Math.max(0, 1 - dt * 2.2);
    }

    let hitWall = false;
    const maxLat = TRACK_CONFIG.BARRIER_HALF_WIDTH - 1.25;
    if (Math.abs(lateralDist) > maxLat) {
      hitWall = true;
      const sign = Math.sign(lateralDist);
      const excess = Math.abs(lateralDist) - maxLat;
      this.x -= s.rx * sign * excess;
      this.z -= s.rz * sign * excess;

      // Reflect/dampen outward velocity along barrier normal
      const vOut = this.vx * s.rx + this.vz * s.rz;
      if (vOut * sign > 0) {
        this.vx -= s.rx * vOut * 1.25;
        this.vz -= s.rz * vOut * 1.25;
        this.vx *= 0.85;
        this.vz *= 0.85;
      }
    }

    // Car-to-car collision
    const minCarDist = 2.35;
    for (const other of otherRacers) {
      const cdx = this.x - other.x;
      const cdz = this.z - other.z;
      const dSq = cdx * cdx + cdz * cdz;
      if (dSq > 0.001 && dSq < minCarDist * minCarDist) {
        const d = Math.sqrt(dSq);
        const overlap = minCarDist - d;
        const nx = cdx / d;
        const nz = cdz / d;
        this.x += nx * overlap * 0.6;
        this.z += nz * overlap * 0.6;
        this.vx += nx * 6;
        this.vz += nz * 6;
      }
    }

    this.speed = Math.hypot(this.vx, this.vz);

    // Checkpoint & Lap Progression (advance checkpoints 1..N-1; reset to 0 only on lap completion)
    const cp = Math.floor((this.trackIndex / n) * TRACK_CONFIG.NUM_CHECKPOINTS);
    if (cp > this.checkpoint && cp <= this.checkpoint + 2) {
      this.checkpoint = cp;
      this.score += 150;
    }

    let lapCompleted = false;
    if (
      this.prevTrackIndex > n * 0.82 &&
      this.trackIndex < n * 0.18 &&
      this.checkpoint >= TRACK_CONFIG.NUM_CHECKPOINTS - 2
    ) {
      const now = performance.now();
      this.lastLapTime = now - this.lapStartTime;
      if (!this.bestLapTime || this.lastLapTime < this.bestLapTime) {
        this.bestLapTime = this.lastLapTime;
      }
      this.lapStartTime = now;
      this.checkpoint = 0;
      lapCompleted = true;
      this.score += 500;

      if (this.lap >= TRACK_CONFIG.TOTAL_LAPS) {
        this.finished = true;
        this.score += 1000;
      } else {
        this.lap += 1;
      }
    }

    // Distance & drift/nitro score accumulation
    if (this.speed > 5 && !this.offRoad) {
      this.score += this.speed * dt * (this.nitro ? 1.6 : this.drifting ? 1.4 : 0.8);
    }

    // Keep pre-start-line progress negative on Lap 1 so cars behind the line don't rank ahead of Lap 1 racers
    if (this.lap === 1 && this.checkpoint === 0 && this.trackIndex > n * 0.8) {
      this.progress = (this.trackIndex - n) / n;
    } else {
      this.progress = this.lap - 1 + this.trackIndex / n;
    }

    return { lapCompleted, hitWall };
  }
}
