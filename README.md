# Apex Velocity — 3D Multiplayer F1 Racing

![Apex Velocity Hero](docs/images/hero-race.jpg)

A real-time 3D multiplayer Formula 1 circuit racing game built with **Three.js**, **Socket.IO**, **Express**, and **Vite**. Race against up to **8 players** (or AI bots) in public lobbies or private 4-character room codes.

---

## Features

- **Real-Time Multiplayer Rooms**:
  - **Quick Race**: Automatically joins an open public lobby or creates one.
  - **Private Rooms**: Create a room with a shareable 4-character code (`Join Room`).
  - **AI Bots**: Hosts can add/remove server-simulated AI racers (up to 8 total racers per grid).
- **Sculpted Aston Martin F1 Car Models**:
  - Smooth beveled `ExtrudeGeometry` sidepods, shark-fin engine cover, swept front/rear wings, carbon floor, Halo cockpit with driver helmet, upper/lower carbon suspension wishbones, independent front wheel steering pivots, blinking F1 rain light (brightens on braking), and a two-layer glowing nitro exhaust thruster.
  - Shared materials and geometries across car instances for high multiplayer performance.
- **60 FPS Optimized 3D Circuit**:
  - Closed-loop Catmull-Rom Grand Prix circuit (`480` arc-length-uniform samples) with elevation changes, kerbs, guardrails, start/finish gantry, and instanced trackside trees and light pylons (`THREE.InstancedMesh`).
  - Real-time smoothed **FPS & frame-time meter** (`ms`) always visible in the UI.
- **Physics, Scoring & HUD**:
  - Arcade-sim physics with drifting, recharging nitro boost, off-road drag, barrier deflection, car-to-car collisions, and sequential 8-sector checkpoint/lap validation (3 laps).
  - Live **Position**, **Lap**, **Race Timer**, **Score** (checkpoints, laps, speed/drift/nitro bonuses), **Speedometer (KM/H)**, **Nitro Bar**, and **Live Circuit Minimap**.
  - 3 Camera Modes (`Chase`, `Far`, `Hood`) + Web Audio API synthesized engine, countdown, and lap audio.

---

## Car Models & Liveries

Choose from **8 F1 liveries** in the lobby. Every car features the sculpted Aston Martin F1 chassis, lime-green (`#c2d500`) accents, carbon-fiber wings, suspension wishbones, and lime wheel rim rings:

| British Racing Green (`#00594f`) | Crimson Red (`#ef4444`) | Cobalt Blue (`#3b82f6`) | Amber Gold (`#f59e0b`) |
| :---: | :---: | :---: | :---: |
| ![British Racing Green F1](docs/images/car-green.jpg) | ![Crimson Red F1](docs/images/car-red.jpg) | ![Cobalt Blue F1](docs/images/car-blue.jpg) | ![Amber Gold F1](docs/images/car-amber.jpg) |

| Royal Purple (`#a855f7`) | Hot Pink (`#ec4899`) | Electric Cyan (`#06b6d4`) | Racing Orange (`#f97316`) |
| :---: | :---: | :---: | :---: |
| ![Royal Purple F1](docs/images/car-purple.jpg) | ![Hot Pink F1](docs/images/car-pink.jpg) | ![Electric Cyan F1](docs/images/car-cyan.jpg) | ![Racing Orange F1](docs/images/car-orange.jpg) |

---

## Controls

| Action | Desktop | Mobile / Touch |
| :--- | :--- | :--- |
| **Accelerate / Brake & Reverse** | `W` / `S` or `↑` / `↓` | `▲` / `▼` buttons |
| **Steer Left / Right** | `A` / `D` or `←` / `→` | `◀` / `▶` buttons |
| **Nitro Boost** | `Space` or `Shift` | `⚡` button |
| **Cycle Camera** | `C` | `Cam` button |
| **Reset to Track** | `R` | — |
| **Mute / Unmute Audio** | — | `Sound` button |

---

## Quick Start (Local)

```bash
# 1. Install dependencies
npm install

# 2. Build the Vite client bundle (outputs to dist/)
npm run build

# 3. Start the multiplayer server (http://localhost:3000)
npm start
```

Open **http://localhost:3000** in two or more browser tabs (or share `http://<your-local-ip>:3000` on your local Wi-Fi) to race together.

For frontend development with hot reload alongside the Node server:
```bash
# Terminal 1: multiplayer server
npm start

# Terminal 2: Vite dev server (proxies /socket.io to localhost:3000)
npm run dev
```

---

## Project Structure

```text
├── server.js                 # Express static server + Socket.IO rooms, countdown, 20Hz snapshots & AI bots
├── shared/
│   └── trackData.js          # Shared Catmull-Rom circuit spline, grid spawns & closest-sample lookup
├── src/
│   ├── main.js               # Lobby UI, Socket.IO client, HUD, minimap & FPS meter
│   ├── style.css             # Dark motorsport UI & responsive touch controls
│   └── game/
│       ├── CarModel.js       # Sculpted Aston Martin F1 mesh, shared geos/mats, wishbones & 2-layer nitro
│       ├── CarPhysics.js     # Car physics, collisions, checkpoints, laps & live score
│       ├── RaceEngine.js     # Three.js scene, camera modes, remote car interpolation & FPS tracking
│       ├── TrackBuilder.js   # Asphalt, kerbs, guardrails, gantry & instanced trees/pylons
│       └── SoundEngine.js    # Procedural Web Audio API engine & race cues
├── docs/images/              # README hero & car livery renders
├── index.html                # App shell, lobby overlays & HUD
├── vite.config.js            # Vite config & /socket.io dev proxy
└── package.json
```

---

## Deployment Notes

- **Build Command**: `npm run build`
- **Start Command**: `npm start` (`node server.js`, listens on `process.env.PORT || 3000`)
- **Hosting Requirement**: Because rooms are stored in memory (`rooms` Map in `server.js`) and Socket.IO uses persistent WebSockets, deploy to a **single-instance persistent Node.js host** (e.g., Render, Railway, Fly.io, or a VPS) rather than static/serverless hosting.
- Once deployed, anyone opening your public URL can join your lobby with your 4-character room code.
