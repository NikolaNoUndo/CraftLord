// The pilot on your panel: a small, simple 3D bust. It is rendered once for each
// mood and then used as a picture.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { lin } from './kit';

const W = 504, H = 320;

function bust(coat: { main: string; light: string }, hurt: boolean) {
  const g = new THREE.Group(), head = new THREE.Group();
  const mat = (color: string, rough: number, metal = 0) => new THREE.MeshStandardMaterial({ color: lin(color), roughness: rough, metalness: metal });
  const leather = mat('#8d5230', 0.5), dark = mat('#2c2220', 0.6), skin = mat('#eeb48e', 0.62), brass = mat('#d3a24c', 0.28, 1), wool = mat('#efe0c4', 1), jacket = mat('#5a3522', 0.55), scarf = mat(coat.main, 0.75), badge = mat(coat.light, 0.4), hair = mat('#3a2016', 0.8);
  const glass = new THREE.MeshPhysicalMaterial({ color: lin(hurt ? '#e8421e' : '#1d6fb0'), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, emissive: lin(hurt ? '#c22a10' : '#0b3f70'), emissiveIntensity: hurt ? 0.9 : 0.6 });
  const add = (to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, at: number[], size: number[] = [1, 1, 1], turn: number[] = [0, 0, 0]) => { const o = new THREE.Mesh(geo, m); o.position.set(at[0], at[1], at[2]); o.scale.set(size[0], size[1], size[2]); o.rotation.set(turn[0], turn[1], turn[2]); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const ball = new THREE.SphereGeometry(1, 48, 32);
  // Face, then the helmet pulled over it from behind.
  add(head, ball, skin, [0, -0.12, 0.1], [0.86, 0.98, 0.92]); add(head, ball, skin, [0, -0.66, 0.34], [0.56, 0.42, 0.56]);
  add(head, ball, skin, [0, -0.22, 1.08], [0.14, 0.2, 0.17], [-0.25, 0, 0]);
  add(head, ball, leather, [0, 0.16, -0.12], [1.05, 1.05, 1.08]);
  add(head, new THREE.TorusGeometry(0.93, 0.07, 12, 60, Math.PI), leather, [0, 0.3, 0.3], [1, 0.92, 1], [0.12, 0, 0]);
  for (const s of [-1, 1]) {
    add(head, ball, leather, [s * 0.86, -0.32, 0.12], [0.26, 0.62, 0.42]);
    add(head, new THREE.CylinderGeometry(0.3, 0.34, 0.16, 32), dark, [s * 1.08, -0.16, 0.08], [1, 1, 1], [0, 0, Math.PI / 2]);
    add(head, new THREE.CylinderGeometry(0.2, 0.2, 0.2, 32), badge, [s * 1.1, -0.16, 0.08], [1, 1, 1], [0, 0, Math.PI / 2]);
    add(head, new THREE.TorusGeometry(0.33, 0.085, 16, 40), brass, [s * 0.385, 0.12, 1.04], [1, 0.94, 1], [0, s * 0.3, 0]);
    add(head, new THREE.CylinderGeometry(0.34, 0.36, 0.3, 40), dark, [s * 0.36, 0.12, 0.88], [1, 1, 0.94], [Math.PI / 2, 0, s * -0.3]);
    add(head, ball, glass, [s * 0.385, 0.12, 1.01], [0.31, 0.29, 0.1], [0, s * 0.3, 0]);
    add(head, ball, hair, [s * 0.19, -0.44, 0.97], [0.25, 0.1, 0.13], [0, s * 0.35, s * -0.32]);
  }
  add(head, new THREE.TorusGeometry(1.06, 0.1, 12, 60), dark, [0, 0.14, -0.08], [1.0, 1.06, 1.2], [Math.PI / 2, 0, 0]);
  add(head, new THREE.CapsuleGeometry(0.035, 0.12, 6, 12), brass, [0, 0.16, 1.1], [1, 1, 1], [0, 0, Math.PI / 2]);
  if (hurt) add(head, new THREE.CapsuleGeometry(0.075, 0.2, 6, 16), wool, [0, -0.62, 0.89], [1, 1, 0.4], [0, 0, Math.PI / 2]);
  add(head, new THREE.TorusGeometry(0.78, 0.055, 10, 40, Math.PI), dark, [0, -0.5, 0.16], [1, 0.8, 1], [0.35, 0, Math.PI]);
  head.rotation.set(hurt ? 0.12 : 0.02, 0.5, hurt ? 0.07 : 0);
  g.add(head);
  add(g, new THREE.TorusGeometry(0.62, 0.27, 16, 48), scarf, [0.02, -1.22, 0.05], [1.05, 1, 0.72], [Math.PI / 2 - 0.12, 0, 0]);
  add(g, new THREE.TorusGeometry(1.0, 0.36, 16, 48), wool, [0, -1.62, -0.05], [1.1, 1, 0.9], [Math.PI / 2 - 0.1, 0, 0]);
  add(g, ball, jacket, [0, -2.6, -0.1], [2.1, 1.25, 1.3]);
  return g;
}

export function renderPilot(gl: THREE.WebGLRenderer, env: THREE.Texture | null, coat: { main: string; light: string; dark: string }, hurt: boolean): HTMLCanvasElement {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, W / H, 0.5, 30), man = bust(coat, hurt);
  scene.environment = env; scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(lin('#fff0d8'), 4), rim = new THREE.DirectionalLight(lin(hurt ? '#ff7a5a' : '#bfe0ff'), 3.2);
  key.position.set(3.5, 4, 5); rim.position.set(-4, 2.5, -3.5);
  scene.add(man, key, rim); cam.position.set(0.05, -0.2, 6.6); cam.lookAt(0.05, -0.2, 0);

  const big = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), flat = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { t: { value: big.texture } }, depthTest: false, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: 'uniform sampler2D t; varying vec2 u; void main(){ vec4 c=texture2D(t,u); vec3 k=c.rgb/max(c.a,.001); k=k*(1.+k*.12)/(1.+k*.42); k=mix(k*12.92,1.055*pow(max(k,0.),vec3(1./2.4))-.055,step(.0031308,k)); gl_FragColor=vec4(k,c.a); }',
  }));
  const was = { target: gl.getRenderTarget(), color: gl.getClearColor(new THREE.Color()), alpha: gl.getClearAlpha(), shadows: gl.shadowMap.enabled };
  const px = new Uint8Array(W * H * 4);
  gl.shadowMap.enabled = false; gl.setClearColor(0, 0);
  gl.setRenderTarget(big); gl.clear(); gl.render(scene, cam);
  gl.setRenderTarget(flat); gl.clear(); quad.render(gl);
  gl.readRenderTargetPixels(flat, 0, 0, W, H, px);
  gl.setRenderTarget(was.target); gl.setClearColor(was.color, was.alpha); gl.shadowMap.enabled = was.shadows;
  big.dispose(); flat.dispose(); quad.material.dispose(); quad.dispose();
  man.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });

  const cut = document.createElement('canvas'), all = document.createElement('canvas');
  cut.width = all.width = W; cut.height = all.height = H;
  const c = cut.getContext('2d')!, img = c.createImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  c.putImageData(img, 0, 0);
  // Behind the pilot: the colour of the plane, darker to the left.
  const a = all.getContext('2d')!, back = a.createLinearGradient(0, H, W, 0);
  back.addColorStop(0, coat.dark); back.addColorStop(1, coat.main); a.fillStyle = back; a.fillRect(0, 0, W, H); a.drawImage(cut, 0, 0);
  return all;
}
