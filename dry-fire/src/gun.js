import * as THREE from 'three';

// The gun's own space: the palm is the origin, the barrel points along -Z.
const BORE = 0.055, MUZZLE = -0.15, ZERO = 13.7; // sighted in at 15 yards
const IRON = BORE + 0.021, DOT = BORE + 0.036;

export class Gun extends THREE.Group {
  constructor() {
    super();
    const dark = new THREE.MeshLambertMaterial({ color: 0x24272b }), steel = new THREE.MeshLambertMaterial({ color: 0x3b4046 });
    const black = new THREE.MeshBasicMaterial({ color: 0x08090a });
    const box = (parent, mat, w, h, d, x, y, z, tilt = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.rotation.x = tilt; parent.add(m); return m;
    };
    box(this, dark, 0.028, 0.11, 0.045, 0, -0.012, 0.012, -0.3);  // grip
    box(this, dark, 0.024, 0.02, 0.15, 0, BORE - 0.022, -0.062);  // frame
    box(this, dark, 0.008, 0.004, 0.05, 0, 0.005, -0.045);        // trigger guard
    box(this, dark, 0.008, 0.03, 0.004, 0, 0.018, -0.07);
    this.trigger = box(this, steel, 0.006, 0.02, 0.005, 0, 0.02, -0.042);
    this.slide = new THREE.Group(); this.add(this.slide);
    box(this.slide, steel, 0.026, 0.027, 0.185, 0, BORE, -0.057);

    // Sight tops sit level at IRON, so a level picture points where the bullet goes.
    this.irons = new THREE.Group(); this.slide.add(this.irons);
    const post = (w, h, d, x, z) => box(this.irons, black, w, h, d, x, IRON - h / 2, z);
    post(0.0032, 0.0075, 0.004, 0, -0.14);
    post(0.0075, 0.0075, 0.005, -0.0058, 0.027); post(0.0075, 0.0075, 0.005, 0.0058, 0.027);
    const bead = new THREE.Mesh(new THREE.CircleGeometry(0.0011, 16), new THREE.MeshBasicMaterial({ color: 0x5dff4f }));
    bead.position.set(0, IRON - 0.002, -0.1379); this.irons.add(bead);

    this.optic = new THREE.Group(); this.slide.add(this.optic);
    for (const x of [-0.0135, 0.0135]) box(this.optic, black, 0.002, 0.032, 0.006, x, DOT - 0.004, 0);
    box(this.optic, black, 0.029, 0.002, 0.006, 0, DOT + 0.012, 0);
    box(this.optic, black, 0.029, 0.006, 0.035, 0, BORE + 0.017, 0.012);
    // A real red dot appears infinitely far away. Drawing it by view direction gets that right for each eye.
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.025, 0.022), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { toGun: { value: new THREE.Matrix3() } },
      vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: `uniform mat3 toGun; varying vec3 w;
        void main(){ vec3 d = toGun * normalize(w - cameraPosition);
          float a = d.z < 0. ? length(d.xy) : 1., k = 1. - smoothstep(.0009, .0017, a);
          gl_FragColor = vec4(mix(vec3(.25,.4,.5), vec3(1.,.12,.08), k), max(.07, k)); }`,
    }));
    glass.position.set(0, DOT, 0); this.optic.add(glass); this.glass = glass;

    this.flash = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.09, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.8 }));
    this.flash.rotation.x = -Math.PI / 2; this.flash.position.set(0, BORE, MUZZLE - 0.045); this.flash.visible = false; this.add(this.flash);
    this.setSight('irons');
  }
  setSight(kind) { this.optic.visible = kind === 'dot'; this.irons.visible = kind !== 'dot'; this.sightHeight = kind === 'dot' ? DOT : IRON; }
  /** The bullet's path: from the muzzle to where the sights point at the zero distance. */
  ray() {
    this.updateMatrixWorld();
    const origin = this.localToWorld(new THREE.Vector3(0, BORE, MUZZLE));
    return { origin, dir: this.localToWorld(new THREE.Vector3(0, this.sightHeight, -ZERO)).sub(origin).normalize() };
  }
  fire(now) { this.firedAt = now; }
  animate(now, pull = 0) {
    const age = now - (this.firedAt ?? -1e9);
    this.flash.visible = age < 35;
    this.slide.position.z = age < 80 ? 0.035 * Math.sin((age / 80) * Math.PI) : 0;
    this.trigger.position.z = -0.042 + 0.007 * pull;
    this.glass.material.uniforms.toGun.value.setFromMatrix4(this.matrixWorld).transpose();
  }
}
