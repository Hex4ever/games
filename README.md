# Hex games

Static browser games. No build step: deploy the repository root to Vercel (or any static host) and open `/`.

## Games

### Neon Apex (`/neon-apex/`)

A 3D street racer built with [three.js](https://threejs.org).

- Three tracks: Neon Downtown (night city), Sunset Coast (cliff road by the ocean) and Grand Prix Circuit (daytime circuit)
- Nitro, drifting that charges nitro, AI rivals, lap timing and results
- Keyboard controls on desktop (W/↑ gas, S/↓ brake, A/D steer, Space drift, Shift boost) and touch buttons on phones
- Adjusts its own graphics quality on slower devices

Live multiplayer uses Claude's artifact room feature, so it only works when the game is opened inside Claude. On a normal website the game runs in solo mode against AI rivals. Adding multiplayer here would need a realtime backend (for example a WebSocket server or a service like Liveblocks, PartyKit or Supabase Realtime).

## Credits and licences

- Car model: [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Eric Chadwick, © 2024 Darmstadt Graphics Group, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Simplified, compressed and recoloured for this game.
- Skies: HDRIs by [Poly Haven](https://polyhaven.com) (CC0): Moonless Golf, Spruit Sunrise and Quarry 01, taken from the three.js example assets.
- Engine: [three.js](https://github.com/mrdoob/three.js) (MIT), loaded from the jsDelivr CDN.
- Fonts: Chakra Petch and Rajdhani from Google Fonts (SIL Open Font License).
