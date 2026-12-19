import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { TRACK_DATA, TRACK_CONFIG, getGridSpawnTransform } from './shared/trackData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
});

const PORT = process.env.PORT || 3000;
const MAX_RACERS = 8;
const BOT_NAMES = ['ApexBot', 'VortexAI', 'TurboMax', 'DriftKing', 'NovaRS', 'BlitzGT', 'ZenithF1'];
const CAR_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#a855f7', '#ec4899', '#06b6d4', '#f97316'];

// Serve built Vite bundle (disable caching on index.html so rebuilds load immediately)
const distDir = path.join(__dirname, 'dist');
app.use(
  express.static(distDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);

app.get('/', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get('/health', (_req, res) => res.json({ ok: true }));

const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function getRoomPublicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status, // 'lobby' | 'countdown' | 'racing' | 'finished'
    isPublic: room.isPublic,
    totalLaps: TRACK_CONFIG.TOTAL_LAPS,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      ready: p.ready,
      isBot: p.isBot,
      slot: p.slot,
      lap: p.lap,
      finished: p.finished,
      finishTime: p.finishTime,
      bestLapTime: p.bestLapTime,
    })),
  };
}

function broadcastRoomState(room) {
  io.to(room.code).emit('room_state', getRoomPublicState(room));
}

function reassignSlots(room) {
  let slot = 0;
  for (const p of room.players.values()) {
    p.slot = slot++;
  }
}

function createBot(room) {
  const usedNames = new Set(Array.from(room.players.values()).map((p) => p.name));
  const availableName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot-${room.players.size + 1}`;
  const usedColors = new Set(Array.from(room.players.values()).map((p) => p.color));
  const color = CAR_COLORS.find((c) => !usedColors.has(c)) || CAR_COLORS[room.players.size % CAR_COLORS.length];
  const id = `bot_${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    name: availableName,
    color,
    ready: true,
    isBot: true,
    slot: room.players.size,
    // Bot AI params
    botSpeedFactor: 0.84 + Math.random() * 0.14,
    botLateralOffset: (Math.random() - 0.5) * 8,
    botTrackFloat: 0,
    // Race state
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    steer: 0,
    braking: false,
    nitro: false,
    lap: 1,
    checkpoint: 0,
    progress: 0,
    finished: false,
    finishTime: null,
    bestLapTime: null,
    lapStartTime: 0,
  };
}

function initRaceForRoom(room) {
  reassignSlots(room);
  room.status = 'countdown';
  room.raceStartTime = null;

  const samplesCount = TRACK_DATA.samples.length;
  for (const p of room.players.values()) {
    const spawn = getGridSpawnTransform(p.slot);
    p.x = spawn.x;
    p.y = spawn.y;
    p.z = spawn.z;
    p.yaw = spawn.yaw;
    p.speed = 0;
    p.steer = 0;
    p.braking = false;
    p.nitro = false;
    p.lap = 1;
    p.checkpoint = 0;
    p.progress = (spawn.trackIndex - samplesCount) / samplesCount; // slightly negative behind line
    p.score = 0;
    p.finished = false;
    p.finishTime = null;
    p.bestLapTime = null;
    p.lapStartTime = 0;
    if (p.isBot) {
      p.botTrackFloat = spawn.trackIndex;
    }
  }

  broadcastRoomState(room);
  io.to(room.code).emit('race_countdown', {
    seconds: 3,
    racers: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      slot: p.slot,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
    })),
  });

  if (room.countdownTimer) clearTimeout(room.countdownTimer);
  room.countdownTimer = setTimeout(() => {
    if (!rooms.has(room.code)) return;
    room.status = 'racing';
    room.raceStartTime = Date.now();
    for (const p of room.players.values()) {
      p.lapStartTime = room.raceStartTime;
    }
    broadcastRoomState(room);
    io.to(room.code).emit('race_go', { startTime: room.raceStartTime });
    startRoomTick(room);
  }, 3200);
}

function updateBots(room, dt) {
  const samples = TRACK_DATA.samples;
  const n = samples.length;
  const now = Date.now();

  for (const p of room.players.values()) {
    if (!p.isBot || p.finished) continue;

    const idx = Math.floor(p.botTrackFloat) % n;
    const nextIdx = (idx + 6) % n;
    const sCurr = samples[idx];
    const sAhead = samples[nextIdx];

    // Measure curvature ahead to slow down in tight corners
    let yawDiff = sAhead.yaw - sCurr.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const cornerFactor = Math.max(0.55, 1 - Math.abs(yawDiff) * 0.9);
    const maxBotSpeed = 52 * p.botSpeedFactor * cornerFactor;
    const accel = 26;

    if (p.speed < maxBotSpeed) {
      p.speed = Math.min(maxBotSpeed, p.speed + accel * dt);
      p.braking = false;
    } else {
      p.speed = Math.max(maxBotSpeed, p.speed - 28 * dt);
      p.braking = p.speed > maxBotSpeed + 4;
    }

    p.nitro = cornerFactor > 0.95 && p.speed > 36 && Math.random() < 0.08;
    const effectiveSpeed = p.nitro ? p.speed * 1.12 : p.speed;

    // Advance along spline
    const stepSamples = (effectiveSpeed * dt) / (TRACK_DATA.totalLength / n);
    const prevIdx = Math.floor(p.botTrackFloat) % n;
    p.botTrackFloat += stepSamples;
    const currIdx = Math.floor(p.botTrackFloat) % n;

    // Smoothly vary lateral offset
    if (Math.random() < 0.02) {
      p.botLateralOffset = (Math.random() - 0.5) * 9;
    }

    const frac = p.botTrackFloat - Math.floor(p.botTrackFloat);
    const s0 = samples[currIdx];
    const s1 = samples[(currIdx + 1) % n];

    const targetX = s0.x + (s1.x - s0.x) * frac + s0.rx * p.botLateralOffset;
    const targetY = s0.y + (s1.y - s0.y) * frac;
    const targetZ = s0.z + (s1.z - s0.z) * frac + s0.rz * p.botLateralOffset;

    p.x += (targetX - p.x) * Math.min(1, dt * 8);
    p.y = targetY;
    p.z += (targetZ - p.z) * Math.min(1, dt * 8);
    p.steer = Math.max(-0.4, Math.min(0.4, yawDiff * 1.5));

    // Smooth yaw interpolation
    let dyaw = s0.yaw - p.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    p.yaw += dyaw * Math.min(1, dt * 10);

    // Checkpoints & Lap counting for bots
    const cp = Math.floor((currIdx / n) * TRACK_CONFIG.NUM_CHECKPOINTS);
    if (cp > p.checkpoint && cp <= p.checkpoint + 2) {
      p.checkpoint = cp;
    }
    if (prevIdx > n * 0.85 && currIdx < n * 0.15 && p.checkpoint >= TRACK_CONFIG.NUM_CHECKPOINTS - 2) {
      const lapTime = now - p.lapStartTime;
      if (!p.bestLapTime || lapTime < p.bestLapTime) p.bestLapTime = lapTime;
      p.lapStartTime = now;
      p.checkpoint = 0;

      if (p.lap >= TRACK_CONFIG.TOTAL_LAPS) {
        p.finished = true;
        p.finishTime = now - room.raceStartTime;
        p.speed = 0;
        p.score = Math.round((p.score || 0) + 1500);
      } else {
        p.lap += 1;
        p.score = Math.round((p.score || 0) + 500);
      }
    }

    p.score = Math.round((p.score || 0) + effectiveSpeed * dt * 0.8);

    if (p.lap === 1 && p.checkpoint === 0 && currIdx > n * 0.8) {
      p.progress = (currIdx - n) / n;
    } else {
      p.progress = p.lap - 1 + currIdx / n;
    }
  }
}

function startRoomTick(room) {
  if (room.tickInterval) clearInterval(room.tickInterval);
  let lastTime = Date.now();

  room.tickInterval = setInterval(() => {
    if (!rooms.has(room.code) || room.status !== 'racing') {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
      return;
    }

    const now = Date.now();
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    updateBots(room, dt);

    // Compute live standings
    const racersList = Array.from(room.players.values());
    racersList.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });

    const snapshot = racersList.map((p, idx) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      pos: idx + 1,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      steer: p.steer,
      braking: p.braking,
      nitro: p.nitro,
      lap: p.lap,
      progress: p.progress,
      score: Math.round(p.score || 0),
      finished: p.finished,
      finishTime: p.finishTime,
      bestLapTime: p.bestLapTime,
    }));

    io.to(room.code).emit('race_snapshot', {
      serverTime: now,
      elapsed: now - room.raceStartTime,
      racers: snapshot,
    });

    // Check if all human players finished
    const humans = racersList.filter((p) => !p.isBot);
    if (humans.length > 0 && humans.every((p) => p.finished)) {
      room.status = 'finished';
      clearInterval(room.tickInterval);
      room.tickInterval = null;
      broadcastRoomState(room);
      io.to(room.code).emit('race_finished', { standings: snapshot });
    }
  }, 50); // 20Hz snapshot broadcast
}

function cleanupRoom(room) {
  if (room.tickInterval) clearInterval(room.tickInterval);
  if (room.countdownTimer) clearTimeout(room.countdownTimer);
  rooms.delete(room.code);
}

io.on('connection', (socket) => {
  let currentRoomCode = null;

  function leaveCurrentRoom() {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (room) {
      room.players.delete(socket.id);
      socket.leave(currentRoomCode);

      const remainingHumans = Array.from(room.players.values()).filter((p) => !p.isBot);
      if (remainingHumans.length === 0) {
        cleanupRoom(room);
      } else {
        if (room.hostId === socket.id) {
          room.hostId = remainingHumans[0].id;
        }
        reassignSlots(room);
        broadcastRoomState(room);
      }
    }
    currentRoomCode = null;
  }

  function joinRoomHelper(room, playerName, carColor) {
    leaveCurrentRoom();
    const safeName = (playerName || 'Racer').trim().slice(0, 16) || 'Racer';
    const color = carColor || CAR_COLORS[room.players.size % CAR_COLORS.length];

    const player = {
      id: socket.id,
      name: safeName,
      color,
      ready: room.hostId === socket.id,
      isBot: false,
      slot: room.players.size,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      steer: 0,
      braking: false,
      nitro: false,
      lap: 1,
      checkpoint: 0,
      progress: 0,
      finished: false,
      finishTime: null,
      bestLapTime: null,
    };

    room.players.set(socket.id, player);
    socket.join(room.code);
    currentRoomCode = room.code;
    broadcastRoomState(room);
    return getRoomPublicState(room);
  }

  socket.on('create_room', ({ playerName, carColor, isPublic = false }, cb) => {
    const code = generateRoomCode();
    const room = {
      code,
      hostId: socket.id,
      status: 'lobby',
      isPublic,
      players: new Map(),
      tickInterval: null,
      countdownTimer: null,
      raceStartTime: null,
    };
    rooms.set(code, room);
    const state = joinRoomHelper(room, playerName, carColor);
    if (typeof cb === 'function') cb({ ok: true, room: state, playerId: socket.id });
  });

  socket.on('join_room', ({ roomCode, playerName, carColor }, cb) => {
    const code = (roomCode || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      if (typeof cb === 'function') cb({ ok: false, error: `Room "${code}" not found.` });
      return;
    }
    if (room.status !== 'lobby') {
      if (typeof cb === 'function') cb({ ok: false, error: 'Race already in progress.' });
      return;
    }
    if (room.players.size >= MAX_RACERS) {
      if (typeof cb === 'function') cb({ ok: false, error: 'Room is full (max 8 racers).' });
      return;
    }
    const state = joinRoomHelper(room, playerName, carColor);
    if (typeof cb === 'function') cb({ ok: true, room: state, playerId: socket.id });
  });

  socket.on('quick_match', ({ playerName, carColor }, cb) => {
    let targetRoom = null;
    for (const r of rooms.values()) {
      if (r.isPublic && r.status === 'lobby' && r.players.size < MAX_RACERS) {
        targetRoom = r;
        break;
      }
    }
    if (!targetRoom) {
      const code = generateRoomCode();
      targetRoom = {
        code,
        hostId: socket.id,
        status: 'lobby',
        isPublic: true,
        players: new Map(),
        tickInterval: null,
        countdownTimer: null,
        raceStartTime: null,
      };
      rooms.set(code, targetRoom);
    }
    const state = joinRoomHelper(targetRoom, playerName, carColor);
    if (typeof cb === 'function') cb({ ok: true, room: state, playerId: socket.id });
  });

  socket.on('update_player', ({ carColor, playerName, ready }) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.status !== 'lobby') return;
    const p = room.players.get(socket.id);
    if (!p) return;

    if (carColor) p.color = carColor;
    if (playerName) p.name = playerName.trim().slice(0, 16) || p.name;
    if (typeof ready === 'boolean') p.ready = ready;
    broadcastRoomState(room);
  });

  socket.on('add_bot', () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;
    if (room.players.size >= MAX_RACERS) return;
    const bot = createBot(room);
    room.players.set(bot.id, bot);
    broadcastRoomState(room);
  });

  socket.on('remove_bot', ({ botId }) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;
    const bot = room.players.get(botId);
    if (bot && bot.isBot) {
      room.players.delete(botId);
      reassignSlots(room);
      broadcastRoomState(room);
    }
  });

  socket.on('start_race', () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;
    initRaceForRoom(room);
  });

  socket.on('player_state', (data) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.status !== 'racing') return;
    const p = room.players.get(socket.id);
    if (!p) return;

    p.x = data.x;
    p.y = data.y;
    p.z = data.z;
    p.yaw = data.yaw;
    p.speed = data.speed;
    p.steer = data.steer;
    p.braking = !!data.braking;
    p.nitro = !!data.nitro;
    p.lap = data.lap;
    p.progress = data.progress;
    if (typeof data.score === 'number') p.score = Math.round(data.score);
    if (data.bestLapTime && (!p.bestLapTime || data.bestLapTime < p.bestLapTime)) {
      p.bestLapTime = data.bestLapTime;
    }
    if (data.finished && !p.finished) {
      p.finished = true;
      p.finishTime = Date.now() - room.raceStartTime;
    }
  });

  socket.on('return_to_lobby', () => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room || room.hostId !== socket.id) return;
    if (room.tickInterval) clearInterval(room.tickInterval);
    if (room.countdownTimer) clearTimeout(room.countdownTimer);
    room.status = 'lobby';
    for (const p of room.players.values()) {
      p.finished = false;
      p.finishTime = null;
      p.lap = 1;
      p.progress = 0;
      p.ready = p.isBot || p.id === room.hostId;
    }
    broadcastRoomState(room);
  });

  socket.on('leave_room', () => {
    leaveCurrentRoom();
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom();
  });
});

httpServer.listen(PORT, () => {
  console.log(`Apex Velocity Multiplayer Racing Server running at http://localhost:${PORT}`);
});
