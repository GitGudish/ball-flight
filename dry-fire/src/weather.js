// Falling rain or snow. The graphics chip moves every drop, so it costs one draw call and no work each frame.
import { BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector3 } from 'three';

const TYPES = { // speed is metres a second. size is relative. shape: 0 round flake, 1 thin streak
  snow: { speed: new Vector3(0.35, -1.15, 0.2), sway: 0.35, size: 9, shape: 0, colour: '#f4f8ff', alpha: 0.85 },
  rain: { speed: new Vector3(0.5, -10, 0.4), sway: 0, size: 60, shape: 1, colour: '#dfe8ee', alpha: 0.3 },
};
const BOX = new Vector3(18, 9, 18);

export class Weather extends Points {
  constructor({ type, count }) {
    const t = TYPES[type], p = new Float32Array(count * 3);
    for (let i = 0; i < p.length; i++) p[i] = Math.random() * 18;
    const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(p, 3));
    super(geo, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, eye: { value: new Vector3() }, box: { value: BOX }, speed: { value: t.speed }, sway: { value: t.sway }, size: { value: t.size }, shape: { value: t.shape }, tint: { value: new Color(t.colour) }, alpha: { value: t.alpha } },
      vertexShader: `uniform float time, sway, size; uniform vec3 eye, box, speed; varying float fade;
        void main(){ vec3 q = position + speed * time; q.x += sin(time + position.z * 3.) * sway;
          vec3 w = eye + mod(q - eye, box) - box * .5; w.y += 2.5; // a box of weather that follows you
          vec4 v = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * v; float d = -v.z; fade = smoothstep(.5, 1.4, d) * (1. - smoothstep(6., 9., d));
          gl_PointSize = w.y < 0. ? 0. : size * projectionMatrix[1][1] * (.6 + .8 * fract(position.x * 7.)) / max(d, .5); }`,
      fragmentShader: `uniform vec3 tint; uniform float shape, alpha; varying float fade;
        void main(){ vec2 c = gl_PointCoord - .5; float r = shape > .5 ? max(abs(c.x) * 34., abs(c.y) * 2.) : length(c) * 2.; if (r > 1.) discard;
          gl_FragColor = vec4(tint, alpha * fade * (1. - r * r)); }`,
    }));
    this.count = count; this.frustumCulled = false; this.renderOrder = 5;
  }
  setShare(share) { this.geometry.setDrawRange(0, Math.round(this.count * share)); }
  update(now, eye) { const u = this.material.uniforms; u.time.value = (now / 1000) % 3600; u.eye.value.copy(eye); }
}
