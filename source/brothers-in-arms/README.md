# Brothers in Arms

A multiplayer 3D team shooter that runs in the browser. Red team vs blue team, 10-minute matches, and the team with the most kills wins. Respawns are unlimited, and you pick a new primary gun every time you respawn. The pistol is always your sidearm.

## Play it (Mac)

1. Double-click **`start-game.command`**. The first run installs what it needs (about a minute) and then opens the game at http://localhost:3000.
   You can also run it from a terminal: `npm install`, then `npm run play`.
2. Type a name, choose a room code (for example `friday-night`) and click **DEPLOY**.

### Playing with friends

- **Same Wi-Fi:** when the server starts, the terminal prints an address like `http://192.168.1.23:3000`. Friends open that address and type the same room code.
- **Over the internet:** double-click **`share-online.command`** while the game is running. It prints a public `https://….trycloudflare.com` link you can send to friends. It needs `cloudflared`, which you install once with `brew install cloudflared`.
- **Always-on hosting:** push this folder to GitHub and create a free Web Service on [Render](https://render.com) from it. `render.yaml` is already set up. Any host that runs Node and allows WebSockets works (Railway, Fly.io, a VPS).

Press **ESC** in-game to see the invite link, switch teams, or change how many bots fill each team.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse / Left click | Aim / Shoot |
| Right click | Aim down sights (scope on the sniper) |
| Shift | Sprint |
| Space | Jump |
| C or Ctrl | Crouch (slide while sprinting) |
| R | Reload |
| 1 / 2 / Q / mouse wheel | Primary / pistol |
| Tab | Scoreboard |
| T or Enter | Chat |

## Weapons

| Gun | Role |
| --- | --- |
| M9 Sidearm (pistol) | Always equipped |
| Vanguard AR | Accurate all-rounder |
| Viper SMG | Very fast fire, fast movement |
| Breacher 12G | Shotgun for close range |
| Longshot .338 | Sniper, one-shot headshots |
| Thunder LMG | 80-round magazine |

## Maps

- **Dune Citadel**: a walled desert fortress with a market plaza, houses you can climb onto, a watch tower and side alleys.
- **Frostbite Harbor**: a snowy container port with a two-level warehouse, stacked containers you can climb, gantry cranes and frozen water.

Maps rotate after every match.

## Project layout

```
client/            three.js game (Vite)
  public/assets/   GLB models made in Blender
  src/             game code (world, player, weapons, HUD, audio, effects)
server/            Node + WebSocket game server (rooms, teams, hit checks, bots)
shared/            map layouts and weapon stats used by both client and server
blender/           build_assets.py, the Blender script that makes every model
dist/              prebuilt game, served by `npm start`
```

- To change a map, edit `shared/maps.js`. Every wall is an axis-aligned box, so the server can check line of sight.
- To change a weapon, edit `shared/weapons.js`.
- To regenerate models, open Blender, go to the Scripting tab and run `blender/build_assets.py`. The GLBs are written to `~/BrothersInArms/assets`. Copy them into `client/public/assets`.
- For development with hot reload, run `npm start` in one terminal and `npm run dev` in another, then open http://localhost:5173.
- `MATCH_TIME=60 npm start` makes matches shorter for testing.
