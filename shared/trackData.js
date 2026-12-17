// Shared track geometry and math used by both server (bots/checkpoints) and client (Three.js rendering/physics)

export const TRACK_CONFIG = {
  ROAD_HALF_WIDTH: 11,
  KERB_WIDTH: 1.6,
  BARRIER_HALF_WIDTH: 17.5,
  TOTAL_LAPS: 3,
  NUM_SAMPLES: 480,
  NUM_CHECKPOINTS: 8,
};

// Closed-loop Grand Prix circuit control points [x, y, z]
export const TRACK_CONTROL_POINTS = [
  [0, 0, 120],
  [100, 0, 120],
  [170, 2.2, 92],
  [190, 4.0, 22],
  [138, 3.0, -35],
  [175, 1.2, -105],
  [115, 0, -155],
  [20, 0, -145],
  [-75, 2.0, -160],
  [-160, 4.0, -110],
  [-185, 2.0, -35],
  [-125, 0, 15],
  [-162, 0, 82],
  [-95, 0, 120],
];

// Catmull-Rom centripetal/uniform spline evaluator (closed loop)
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    0.5 * ((2 * p1[2]) + (-p0[2] + p2[2]) * t + (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 + (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3),
  ];
}

function buildTrackSamples(numSamples = TRACK_CONFIG.NUM_SAMPLES) {
  const pts = TRACK_CONTROL_POINTS;
  const n = pts.length;
  // First oversample to compute arc-length parameterization
  const rawCount = numSamples * 4;
  const raw = [];
  const cumLen = [0];
  let totalLen = 0;

  for (let i = 0; i < rawCount; i++) {
    const u = (i / rawCount) * n;
    const seg = Math.floor(u) % n;
    const localT = u - Math.floor(u);
    const p0 = pts[(seg - 1 + n) % n];
    const p1 = pts[seg];
    const p2 = pts[(seg + 1) % n];
    const p3 = pts[(seg + 2) % n];
    const p = catmullRom(p0, p1, p2, p3, localT);
    raw.push(p);
    if (i > 0) {
      const dx = p[0] - raw[i - 1][0];
      const dy = p[1] - raw[i - 1][1];
      const dz = p[2] - raw[i - 1][2];
      totalLen += Math.hypot(dx, dy, dz);
      cumLen.push(totalLen);
    }
  }
  // Close loop length
  const closeDx = raw[0][0] - raw[rawCount - 1][0];
  const closeDy = raw[0][1] - raw[rawCount - 1][1];
  const closeDz = raw[0][2] - raw[rawCount - 1][2];
  totalLen += Math.hypot(closeDx, closeDy, closeDz);

  // Resample uniformly by arc length
  const samples = [];
  let rawIdx = 0;
  for (let i = 0; i < numSamples; i++) {
    const targetLen = (i / numSamples) * totalLen;
    while (rawIdx < rawCount - 2 && cumLen[rawIdx + 1] < targetLen) {
      rawIdx++;
    }
    const segStart = cumLen[rawIdx];
    const segEnd = rawIdx < rawCount - 1 ? cumLen[rawIdx + 1] : totalLen;
    const alpha = segEnd > segStart ? (targetLen - segStart) / (segEnd - segStart) : 0;
    const a = raw[rawIdx];
    const b = raw[(rawIdx + 1) % rawCount];
    samples.push({
      x: a[0] + (b[0] - a[0]) * alpha,
      y: a[1] + (b[1] - a[1]) * alpha,
      z: a[2] + (b[2] - a[2]) * alpha,
      t: i / numSamples,
      index: i,
    });
  }

  // Compute tangents & horizontal right vectors
  for (let i = 0; i < numSamples; i++) {
    const prev = samples[(i - 1 + numSamples) % numSamples];
    const next = samples[(i + 1) % numSamples];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, ty, tz) || 1;
    tx /= len;
    ty /= len;
    tz /= len;

    // Right vector in XZ plane (cross(tangent, up(0,1,0)) => (-tz, 0, tx))
    let rx = -tz;
    let rz = tx;
    const rLen = Math.hypot(rx, rz) || 1;
    rx /= rLen;
    rz /= rLen;

    samples[i].tx = tx;
    samples[i].ty = ty;
    samples[i].tz = tz;
    samples[i].rx = rx;
    samples[i].rz = rz;
    samples[i].yaw = Math.atan2(tx, tz);
  }

  return { samples, totalLength: totalLen };
}

export const TRACK_DATA = buildTrackSamples();

export function getClosestTrackSample(x, z, hintIndex = -1) {
  const samples = TRACK_DATA.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex >= 0 && hintIndex < n) {
    // Search local window first
    const window = 30;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const s = samples[idx];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    if (bestDistSq < 900) {
      return { sample: samples[bestIdx], dist: Math.sqrt(bestDistSq), index: bestIdx };
    }
  }

  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  return { sample: samples[bestIdx], dist: Math.sqrt(bestDistSq), index: bestIdx };
}

export function getGridSpawnTransform(slotIndex) {
  const samples = TRACK_DATA.samples;
  const n = samples.length;
  // Place cars behind the start line (index 0) in a 2-wide F1-style staggered grid
  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2; // 0 = left, 1 = right
  const sampleOffset = -(row * 5 + 4);
  const idx = ((sampleOffset % n) + n) % n;
  const s = samples[idx];
  const lateral = (col === 0 ? -1 : 1) * 4.2;

  return {
    x: s.x + s.rx * lateral,
    y: s.y,
    z: s.z + s.rz * lateral,
    yaw: s.yaw,
    trackIndex: idx,
  };
}
