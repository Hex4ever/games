import * as THREE from 'three';
import { getTexture } from './textures.js';

const PEAK = 6, BELOW = 4 / 180 * Math.PI; // must match tools/blender/sky.py

// Photographed sky on a dome that follows the camera. Below the horizon it runs into the fog colour.
export function makeSky(theme, sunAzimuth, photoAzimuth, gain, fogColor) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { tSky: { value: getTexture('sky_' + theme) }, uTurn: { value: photoAzimuth - sunAzimuth }, uGain: { value: gain }, uFog: { value: new THREE.Color(fogColor) }, uHaze: { value: 1 }, uGrey: { value: 0 } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform sampler2D tSky; uniform float uTurn, uGain, uHaze, uGrey; uniform vec3 uFog; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir); float el = asin(clamp(d.y, -1.0, 1.0));
        float u = (atan(d.z, d.x) + uTurn) / 6.2831853 + 0.5, v = (el + ${BELOW.toFixed(5)}) / ${(Math.PI / 2 + BELOW).toFixed(5)};
        vec3 c = textureGrad(tSky, vec2(fract(u), clamp(v, 0.002, 0.998)), vec2(0.0), vec2(0.0)).rgb;
        c = c * c * ${PEAK.toFixed(1)} * uGain;
        c = mix(c, uFog, uHaze * exp(-max(el, 0.0) * 14.0) * 0.85); if (el < 0.0) c = mix(c, uFog, uHaze * smoothstep(0.0, -0.05, el));
        c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), uGrey);
        gl_FragColor = vec4(min(c, vec3(4.5)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  dome.frustumCulled = false; dome.renderOrder = -10;
  return dome;
}

// Image-based light from the same photograph, with sunlit ground underneath
export function makeEnvironment(renderer, dome, ground) {
  const scene = new THREE.Scene(), sky = dome.clone();
  sky.material = dome.material.clone(); sky.material.uniforms.tSky.value = dome.material.uniforms.tSky.value; sky.material.uniforms.uHaze.value = 0.4; sky.material.uniforms.uGrey.value = 0.55; // a pure blue fill turns shaded sand slate grey
  sky.material.toneMapped = false;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...ground) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -12;
  scene.add(sky, floor);
  const pmrem = new THREE.PMREMGenerator(renderer), map = pmrem.fromScene(scene, 0, 0.1, 2000).texture;
  pmrem.dispose(); floor.geometry.dispose(); floor.material.dispose(); sky.material.dispose();
  return map;
}
