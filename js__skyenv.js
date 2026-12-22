// ============================================================
// Cielo atmosferico procedurale (Rayleigh/Mie style) +
// environment map PMREM per i riflessi metallici.
// ============================================================
import * as THREE from 'three';

const SKY_VERT = `
  varying vec3 vDir;
  void main(){
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_Position.z = gl_Position.w; // depth = far
  }`;

const SKY_FRAG = `
  uniform vec3 uZenith, uHorizon, uGround, uSunColor, uSunDir;
  uniform float uTime, uCloud, uNight;
  varying vec3 vDir;

  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y);
  }
  float fbm(vec2 p){
    float a=0., w=0.5;
    for(int i=0;i<4;i++){ a+=w*noise(p); p*=2.03; w*=0.5; }
    return a;
  }

  void main(){
    vec3 d = normalize(vDir);
    float y = d.y;
    // gradiente atmosferico: rayleigh verso lo zenith, alone all'orizzonte
    float t = pow(clamp(y, 0.0, 1.0), 0.55);
    vec3 col = mix(uHorizon, uZenith, t);
    if (y < 0.0) col = mix(uHorizon, uGround, clamp(-y*4.0, 0.0, 1.0));

    float sd = max(dot(d, uSunDir), 0.0);
    // disco solare
    float disc = smoothstep(0.9993, 0.99975, sd);
    // alone (mie): alone vicino + alone largo
    float mie = pow(sd, 220.0) * 0.9 + pow(sd, 18.0) * 0.28;
    col += uSunColor * (disc * 26.0 + mie);

    // nubi: strati cirroiformi proiettati sul piano del cielo
    if (y > 0.015 && uCloud > 0.001) {
      vec2 cuv = d.xz / (y + 0.18);
      cuv = cuv * 1.4 + vec2(uTime * 0.006, uTime * 0.0022);
      float cl = fbm(cuv * 1.6);
      float cover = smoothstep(0.52, 0.78, cl) * uCloud * smoothstep(0.015, 0.25, y);
      // due strati di quota diversa
      float cl2 = fbm(cuv * 3.4 + vec2(4.7, 1.3) - vec2(uTime*0.004, 0.0));
      cover += smoothstep(0.6, 0.85, cl2) * uCloud * 0.45 * smoothstep(0.05, 0.4, y);
      vec3 cloudCol = mix(uHorizon * 1.06 + vec3(0.06), vec3(1.0), 0.55 + 0.45*sd);
      cloudCol += uSunColor * pow(sd, 6.0) * 0.55; // bordo dorato verso il sole
      col = mix(col, cloudCol, clamp(cover, 0.0, 0.85));
    }

    // stelle notturne (solo overlay tenue in basso)
    if (uNight > 0.001 && y > 0.05) {
      vec2 sp = d.xz / (y + 0.4) * 90.0;
      float st = step(0.9975, hash(floor(sp))) * smoothstep(0.05, 0.3, y);
      col += vec3(st) * uNight * (0.6 + 0.4*sin(uTime*3.0 + hash(floor(sp))*40.0));
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

// Costruisce la cupola celeste e la sua environment map PMREM.
// Ritorna { mesh, sunDir, mat, envRT }
export function buildSky(scene, map, renderer) {
  const sunDir = new THREE.Vector3(...(map.sunDir || map.sunPos || [80, 90, -110]))
    .normalize().clone();

  const uniforms = {
    uZenith: { value: new THREE.Color(map.skyTop) },
    uHorizon: { value: new THREE.Color(map.skyMid ?? map.skyBottom) },
    uGround: { value: new THREE.Color(map.skyBottom).multiplyScalar(0.55) },
    uSunColor: { value: new THREE.Color(map.sunColor ?? 0xfff0cf) },
    uSunDir: { value: sunDir },
    uTime: { value: 0 },
    uCloud: { value: map.theme === 'space' ? 0.15 : 0.85 },
    uNight: { value: (map.theme === 'space' || map.theme === 'neon') ? 0.8 : map.theme === 'ice' ? 0.25 : 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1400, 40, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);

  // environment map: scena separata contenente solo la cupola
  let envRT = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const skyScene = new THREE.Scene();
    const envMesh = new THREE.Mesh(mesh.geometry, mat);
    envMesh.position.set(0, 0, 0);
    skyScene.add(envMesh);
    envRT = pmrem.fromScene(skyScene, 0.05, 1, 1400);
    pmrem.dispose();
  } catch (e) { /* env map opzionale */ }

  return {
    mesh, mat, sunDir, envRT,
    update(t, camPos) {
      uniforms.uTime.value = t;
      mesh.position.copy(camPos);
    },
  };
}
