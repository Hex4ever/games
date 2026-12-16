# Hex games

Static browser games. No build step: deploy the repository root to Vercel (or any static host) and open `/`.

## Games

### Neon Apex (`/neon-apex/`)

A 3D street racer built with [three.js](https://threejs.org).

- Four cars with different handling (track coupe, grand tourer, hypercar, concept), picked in the lobby
- Three tracks: Neon Downtown (night city), Sunset Coast (cliff road by the ocean) and Grand Prix Circuit (daytime circuit)
- Nitro, drifting that charges nitro, AI rivals, lap timing and results
- Keyboard controls on desktop (W/↑ gas, S/↓ brake, A/D steer, Space drift, Shift boost) and touch buttons on phones
- Adjusts its own graphics quality on slower devices

### Multiplayer

- Everyone on the site starts in the open lobby. Type the same room code and tap Join to race only with friends.
- The first person in a room is the host and picks the track and laps. Everyone else taps Ready, and the host's Start unlocks once all players are ready.
- If the host leaves, another player takes over the room automatically.
- On the website, multiplayer uses [PeerJS](https://peerjs.com) (WebRTC): players connect directly, and PeerJS's free public server only helps them find each other. No backend or account is needed. A few strict mobile or office networks can block direct connections.
- Inside Claude, the same game uses Claude's artifact room feature instead.
- AI rivals are local to each player, so turn them off for friends-only races.

## Credits and licences

- Cars: Apex GT2, Apex RX4 and Apex Hyper are original designs built from our own design sheets with `tools/traced/` (outline tracing, rounded body, texture baked from the sheet views), then finished in Blender.
- Cars: Zenith GT, Vortex R and Raven Spyder are built in Blender from a generic sport coupe model from Fab (fab.com). `tools/na_coupe.py` converts it to the game's car format and `tools/na_variants.py` adds the rear wing (Vortex R) and the open-top conversion (Raven Spyder).
- Vertex car model: [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) by Eric Chadwick, © 2024 Darmstadt Graphics Group, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Simplified, compressed and recoloured for this game.
- Skies: HDRIs by [Poly Haven](https://polyhaven.com) (CC0): Moonless Golf and Spruit Sunrise (from the three.js example assets) and Zwartkops Straight Afternoon.
- Track props and textures by [Poly Haven](https://polyhaven.com) (CC0), simplified in Blender for the web: Concrete Road Barrier 02, Street Lamp 01, Old Tyre, Coast Land Rocks 02, and the Asphalt Track, Coast Sand 01 and Aerial Grass Rock textures.
- Networking: [PeerJS](https://github.com/peers/peerjs) (MIT), loaded from the jsDelivr CDN.
- Engine: [three.js](https://github.com/mrdoob/three.js) (MIT), loaded from the jsDelivr CDN.
- Fonts: Chakra Petch and Rajdhani from Google Fonts (SIL Open Font License).
