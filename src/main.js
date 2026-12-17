import './style.css';
import { io } from 'socket.io-client';
import { RaceEngine } from './game/RaceEngine.js';
import { SoundEngine } from './game/SoundEngine.js';
import { TRACK_DATA, TRACK_CONFIG } from '../shared/trackData.js';

const CAR_COLORS = ['#00594f', '#ef4444', '#3b82f6', '#f59e0b', '#a855f7', '#ec4899', '#06b6d4', '#f97316'];

let selectedColor = CAR_COLORS[0];
let myId = null;
let currentRoom = null;
let raceStartTime = 0;

const socket = io();
socket.on('connect', () => {
  myId = socket.id;
});
const soundEngine = new SoundEngine();

window.addEventListener('error', (e) => {
  const errEl = document.getElementById('menu-error');
  if (errEl) errEl.textContent = `Runtime error: ${e.message}`;
});

// DOM Elements
const menuScreen = document.getElementById('menu-screen');
const lobbyScreen = document.getElementById('lobby-screen');
const finishScreen = document.getElementById('finish-screen');
const hud = document.getElementById('hud');
const countdownBanner = document.getElementById('countdown-banner');

const playerNameInput = document.getElementById('player-name');
const roomCodeInput = document.getElementById('room-code-input');
const menuError = document.getElementById('menu-error');
const colorPickerEl = document.getElementById('color-picker');

const lobbyCodeEl = document.getElementById('lobby-code');
const lobbyPlayersEl = document.getElementById('lobby-players');
const btnAddBot = document.getElementById('btn-add-bot');
const btnReady = document.getElementById('btn-ready');
const btnStartRace = document.getElementById('btn-start-race');
const btnReturnLobby = document.getElementById('btn-return-lobby');

const hudPos = document.getElementById('hud-pos');
const hudTotal = document.getElementById('hud-total');
const hudLap = document.getElementById('hud-lap');
const hudTime = document.getElementById('hud-time');
const hudScore = document.getElementById('hud-score');
const fpsMeterEl = document.getElementById('fps-meter');
const fpsValueEl = document.getElementById('fps-value');
const fpsMsEl = document.getElementById('fps-ms');
const hudSpeed = document.getElementById('hud-speed');
const hudNitroFill = document.getElementById('hud-nitro-fill');
const standingsList = document.getElementById('standings-list');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');

// Precompute minimap bounds
const mapBounds = (() => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of TRACK_DATA.samples) {
    if (s.x < minX) minX = s.x;
    if (s.x > maxX) maxX = s.x;
    if (s.z < minZ) minZ = s.z;
    if (s.z > maxZ) maxZ = s.z;
  }
  const pad = 28;
  const span = Math.max(maxX - minX, maxZ - minZ) + pad * 2;
  return { minX: minX - pad, minZ: minZ - pad, span };
})();

function drawMinimap(racers, localPos) {
  const ctx = minimapCtx;
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  ctx.clearRect(0, 0, w, h);

  const toMap = (x, z) => ({
    mx: ((x - mapBounds.minX) / mapBounds.span) * w,
    my: ((z - mapBounds.minZ) / mapBounds.span) * h,
  });

  // Track outline
  ctx.beginPath();
  TRACK_DATA.samples.forEach((s, i) => {
    const { mx, my } = toMap(s.x, s.z);
    if (i === 0) ctx.moveTo(mx, my);
    else ctx.lineTo(mx, my);
  });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Start line dot
  const s0 = toMap(TRACK_DATA.samples[0].x, TRACK_DATA.samples[0].z);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(s0.mx - 2, s0.my - 2, 4, 4);

  // Remote racers
  for (const r of racers) {
    if (r.id === myId) continue;
    const { mx, my } = toMap(r.x, r.z);
    ctx.beginPath();
    ctx.arc(mx, my, 4, 0, Math.PI * 2);
    ctx.fillStyle = r.color || '#cbd5e1';
    ctx.fill();
  }

  // Local player dot on top
  if (localPos) {
    const { mx, my } = toMap(localPos.x, localPos.z);
    ctx.beginPath();
    ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = selectedColor;
    ctx.stroke();
  }
}

function formatTime(ms) {
  if (!ms || ms < 0) return '00:00.0';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function ordinal(n) {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}

// Build Color Picker
CAR_COLORS.forEach((c) => {
  const btn = document.createElement('button');
  btn.className = 'color-swatch' + (c === selectedColor ? ' selected' : '');
  btn.style.backgroundColor = c;
  btn.addEventListener('click', () => {
    selectedColor = c;
    document.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('selected'));
    btn.classList.add('selected');
  });
  colorPickerEl.appendChild(btn);
});

// Initialize 3D Race Engine
const engine = new RaceEngine(document.getElementById('game-container'), {
  soundEngine,
  onSendState: (state) => {
    socket.emit('player_state', state);
  },
  onLapComplete: (_lap, _finished) => {
    soundEngine.playLapChime();
  },
  onHudUpdate: ({ fps, frameMs, speedKmh, nitroAmount, lap, score, finished, localPos, racers }) => {
    if (fpsValueEl && typeof fps === 'number') {
      fpsValueEl.textContent = String(fps);
      fpsMsEl.textContent = (frameMs ?? 16.7).toFixed(1);
      fpsMeterEl.classList.toggle('warn', fps >= 30 && fps < 50);
      fpsMeterEl.classList.toggle('low', fps < 30);
    }
    if (hud.classList.contains('hidden')) return;
    hudSpeed.textContent = speedKmh;
    hudNitroFill.style.width = `${Math.round(nitroAmount)}%`;
    hudLap.textContent = `${Math.min(lap, TRACK_CONFIG.TOTAL_LAPS)} / ${TRACK_CONFIG.TOTAL_LAPS}`;
    if (hudScore) hudScore.textContent = String(score ?? 0);

    if (raceStartTime > 0 && !finished) {
      hudTime.textContent = formatTime(Date.now() - raceStartTime);
    }

    const myRank = racers.findIndex((r) => r.id === myId);
    if (myRank >= 0) {
      hudPos.textContent = ordinal(myRank + 1);
      hudTotal.textContent = `/ ${racers.length}`;
    }

    drawMinimap(racers, localPos);
  },
});

function showScreen(screen) {
  menuScreen.classList.remove('active');
  lobbyScreen.classList.remove('active');
  finishScreen.classList.remove('active');
  if (screen) screen.classList.add('active');
}

function renderLobby(room) {
  currentRoom = room;
  lobbyCodeEl.textContent = room.code;
  const isHost = room.hostId === myId;
  const me = room.players.find((p) => p.id === myId);

  btnAddBot.classList.toggle('hidden', !isHost || room.players.length >= 8);
  btnStartRace.classList.toggle('hidden', !isHost);
  btnReady.classList.toggle('hidden', isHost);

  if (me && !isHost) {
    btnReady.textContent = me.ready ? 'Unready' : 'Ready';
  }

  lobbyPlayersEl.innerHTML = '';
  room.players.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'player-row';

    const left = document.createElement('div');
    left.className = 'player-info';
    const dot = document.createElement('span');
    dot.className = 'player-dot';
    dot.style.backgroundColor = p.color;
    const name = document.createElement('strong');
    name.textContent = p.name + (p.id === myId ? ' (You)' : '');
    left.append(dot, name);

    if (p.id === room.hostId) {
      const tag = document.createElement('span');
      tag.className = 'tag host';
      tag.textContent = 'HOST';
      left.appendChild(tag);
    } else if (p.isBot) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = 'AI BOT';
      left.appendChild(tag);
    }

    const right = document.createElement('div');
    right.style.display = 'flex';
    right.style.gap = '8px';
    right.style.alignItems = 'center';

    const readyTag = document.createElement('span');
    readyTag.className = 'tag' + (p.ready ? ' ready' : '');
    readyTag.textContent = p.ready ? 'READY' : 'WAITING';
    right.appendChild(readyTag);

    if (isHost && p.isBot) {
      const rmBtn = document.createElement('button');
      rmBtn.className = 'btn btn-sm';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', () => socket.emit('remove_bot', { botId: p.id }));
      right.appendChild(rmBtn);
    }

    row.append(left, right);
    lobbyPlayersEl.appendChild(row);
  });
}

// Menu Actions
document.getElementById('btn-quick-match').addEventListener('click', () => {
  soundEngine.init();
  menuError.textContent = '';
  socket.emit('quick_match', { playerName: playerNameInput.value, carColor: selectedColor }, (res) => {
    if (!res.ok) {
      menuError.textContent = res.error;
      return;
    }
    myId = res.playerId;
    renderLobby(res.room);
    showScreen(lobbyScreen);
  });
});

document.getElementById('btn-create-room').addEventListener('click', () => {
  soundEngine.init();
  menuError.textContent = '';
  socket.emit('create_room', { playerName: playerNameInput.value, carColor: selectedColor, isPublic: false }, (res) => {
    if (!res.ok) {
      menuError.textContent = res.error;
      return;
    }
    myId = res.playerId;
    renderLobby(res.room);
    showScreen(lobbyScreen);
  });
});

document.getElementById('btn-join-room').addEventListener('click', () => {
  soundEngine.init();
  menuError.textContent = '';
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) {
    menuError.textContent = 'Please enter a 4-letter room code.';
    return;
  }
  socket.emit('join_room', { roomCode: code, playerName: playerNameInput.value, carColor: selectedColor }, (res) => {
    if (!res.ok) {
      menuError.textContent = res.error;
      return;
    }
    myId = res.playerId;
    renderLobby(res.room);
    showScreen(lobbyScreen);
  });
});

// Lobby Actions
document.getElementById('btn-copy-code').addEventListener('click', () => {
  if (!currentRoom) return;
  navigator.clipboard?.writeText(currentRoom.code);
  const btn = document.getElementById('btn-copy-code');
  btn.textContent = 'Copied!';
  setTimeout(() => (btn.textContent = 'Copy Code'), 1500);
});

btnAddBot.addEventListener('click', () => socket.emit('add_bot'));
btnStartRace.addEventListener('click', () => socket.emit('start_race'));
btnReady.addEventListener('click', () => {
  const me = currentRoom?.players.find((p) => p.id === myId);
  if (me) socket.emit('update_player', { ready: !me.ready });
});

document.getElementById('btn-leave-room').addEventListener('click', () => {
  socket.emit('leave_room');
  currentRoom = null;
  showScreen(menuScreen);
});

// HUD Buttons
document.getElementById('btn-cam').addEventListener('click', () => engine.cycleCamera());
document.getElementById('btn-mute').addEventListener('click', (e) => {
  const next = !soundEngine.muted;
  soundEngine.setMuted(next);
  e.target.textContent = next ? 'Sound: Off' : 'Sound: On';
});

// Finish Screen Actions
btnReturnLobby.addEventListener('click', () => socket.emit('return_to_lobby'));
document.getElementById('btn-finish-leave').addEventListener('click', () => {
  socket.emit('leave_room');
  hud.classList.add('hidden');
  showScreen(menuScreen);
});

// Touch controls
function bindTouch(id, onStart, onEnd) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('touchstart', (e) => { e.preventDefault(); onStart(); });
  el.addEventListener('touchend', (e) => { e.preventDefault(); onEnd(); });
}
bindTouch('touch-left', () => engine.setTouchInput({ steer: 1 }), () => engine.setTouchInput({ steer: 0 }));
bindTouch('touch-right', () => engine.setTouchInput({ steer: -1 }), () => engine.setTouchInput({ steer: 0 }));
bindTouch('touch-gas', () => engine.setTouchInput({ throttle: 1 }), () => engine.setTouchInput({ throttle: 0 }));
bindTouch('touch-brake', () => engine.setTouchInput({ throttle: -1 }), () => engine.setTouchInput({ throttle: 0 }));
bindTouch('touch-nitro', () => engine.setTouchInput({ nitro: true }), () => engine.setTouchInput({ nitro: false }));

// Socket Events
socket.on('room_state', (room) => {
  renderLobby(room);
  if (room.status === 'lobby') {
    hud.classList.add('hidden');
    showScreen(lobbyScreen);
  }
});

socket.on('race_countdown', ({ seconds, racers }) => {
  showScreen(null);
  hud.classList.remove('hidden');
  raceStartTime = 0;
  hudTime.textContent = '00:00.0';
  const localId = myId || socket.id;
  engine.setupRace(racers, localId);
  drawMinimap(racers, { x: engine.physics.x, z: engine.physics.z });

  let count = seconds;
  countdownBanner.classList.remove('hidden');
  countdownBanner.textContent = String(count);
  soundEngine.playBeep(false);

  const timer = setInterval(() => {
    count -= 1;
    if (count > 0) {
      countdownBanner.textContent = String(count);
      soundEngine.playBeep(false);
    } else {
      clearInterval(timer);
    }
  }, 1000);
});

socket.on('race_go', ({ startTime }) => {
  raceStartTime = startTime;
  countdownBanner.textContent = 'GO!';
  soundEngine.playBeep(true);
  engine.setRaceActive(true);
  setTimeout(() => countdownBanner.classList.add('hidden'), 900);
});

socket.on('race_snapshot', (snapshot) => {
  engine.applySnapshot(snapshot);
});

socket.on('race_finished', ({ standings }) => {
  engine.setRaceActive(false);
  const isHost = currentRoom && currentRoom.hostId === myId;
  btnReturnLobby.classList.toggle('hidden', !isHost);

  standingsList.innerHTML = '';
  standings.forEach((r, idx) => {
    const row = document.createElement('div');
    row.className = 'standing-row';
    const left = document.createElement('div');
    left.className = 'player-info';
    const pos = document.createElement('strong');
    pos.textContent = ordinal(idx + 1);
    pos.style.width = '42px';
    const dot = document.createElement('span');
    dot.className = 'player-dot';
    dot.style.backgroundColor = r.color;
    const name = document.createElement('span');
    name.textContent = r.name + (r.id === myId ? ' (You)' : '');
    left.append(pos, dot, name);

    const time = document.createElement('span');
    time.className = 'mono';
    time.textContent = `${r.score ?? 0} pts · ${r.finishTime ? formatTime(r.finishTime) : 'DNF'}`;
    row.append(left, time);
    standingsList.appendChild(row);
  });

  showScreen(finishScreen);
});
