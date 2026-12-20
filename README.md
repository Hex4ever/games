# Hex games

Static browser games. No build step: deploy the repository root to Vercel (or any static host) and open `/`.

## Games

### Neon Apex (`/neon-apex/`)

A 3D street racer built with [three.js](https://threejs.org).

- Five detailed cars (Goblin V12, Falcon LM, Phoenix 455, NFX, Kaze 34), each balanced on the same 12-point budget across speed, acceleration and handling, with 14 colours and six paint finishes
- Three tracks: Neon Downtown (night city with neon towers and skyline), Sunset Coast (cliff road along the ocean, sculpted hills) and Grand Prix Circuit (daytime parkland circuit)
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

- Goblin V12: [Fictional supercar - V12 Goblin](https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786) by ollitei, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- NFX: [NFX Car](https://sketchfab.com/3d-models/nfx-car-979875e117814e46ace66d1fc8697b5d) by Paulo.liv, CC BY 4.0.
- Phoenix 455: [Phoenix 455 '71](https://sketchfab.com/3d-models/phoenix-455-71-low-poly-model-955edc733c6d44fabc0ad7c246a15896) by Daniel Zhabotinsky, CC BY 4.0.
- Kaze 34: [Toyota Supra "DEKZTRAX" [34]](https://sketchfab.com/3d-models/toyota-supra-dekztrax-34-d86f2a93aaac4a79ac06c7f790255de6) by TRINIKZ, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) (non-commercial use only).
- Falcon LM: [2006 Ford GT LM Spec II Test Car](https://sketchfab.com/3d-models/2006-ford-gt-lm-spec-ll-test-car-dd6c3effdb1e43ecadace447ccbda68d) by kevin, CC BY 4.0.
- All five cars were simplified, re-rigged and made recolourable in Blender for this game.
- Skies: the Grand Prix sky is the Zwartkops Straight Afternoon HDRI by [Poly Haven](https://polyhaven.com) (CC0). The city night sky, sunset sky and clouds are generated in code.
- Track props and textures by [Poly Haven](https://polyhaven.com) (CC0), simplified in Blender for the web: Concrete Road Barrier 02, Street Lamp 01, Old Tyre, Coast Land Rocks 02, and the Asphalt Track, Coast Sand 01 and Aerial Grass Rock textures.
- Networking: [PeerJS](https://github.com/peers/peerjs) (MIT), loaded from the jsDelivr CDN.
- Engine: [three.js](https://github.com/mrdoob/three.js) (MIT), loaded from the jsDelivr CDN.
- Fonts: Chakra Petch and Rajdhani from Google Fonts (SIL Open Font License).
