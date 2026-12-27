import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import bakeUrl from "../assets/bake.bin?url";
import { Companion, REST, type Pose } from "./character";
import { dyn, light, patchDynamic } from "./materials";
import { nearest, route } from "./nav";
import { BULB, buildRoom, CHAIR, GLOBE, S, sunAt, type Room } from "./room";
import { bookCover, bookPage, loadTextures } from "./textures";

/**
 * Softer, unbanded sun edges: 22 taps on a rotated spiral instead of a fixed grid.
 */
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)/,
  `#if defined( SHADOWMAP_TYPE_PCF )
    vec2 px = vec2( shadowRadius ) / shadowMapSize;
    float ang = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    shadow = 0.0;
    for ( int i = 0; i < 22; i ++ ) {
      float r = sqrt( ( float( i ) + 0.5 ) / 22.0 );
      float a = float( i ) * 2.39996 + ang;
      shadow += texture2DCompare( shadowMap, shadowCoord.xy + vec2( cos( a ), sin( a ) ) * r * px, shadowCoord.z );
    }
    shadow /= 22.0;
  #elif defined( SHADOWMAP_TYPE_PCF_SOFT )`
);

export type ActivityId = "flowers" | "read" | "music" | "sofa" | "nap" | "sun" | "work";
export type Mode = "overview" | "follow";
export type Mood = "day" | "evening";

export interface StageEvents {
  onReady: (portrait: string) => void;
  onMode: (m: Mode) => void;
  onActivity: (id: ActivityId) => void;
  onLog: (open: boolean, highlight: ActivityId | null) => void;
  onMood: (m: Mood) => void;
  onMoveMode: (on: boolean) => void;
}

type Task = Generator<void, void, number>;
type View = { yaw: number; pitch: number; dist: number; h: number; o?: [number, number] };

/** Local time of each log entry: it decides where the sun stands. */
const HOUR: Record<ActivityId, number> = { flowers: 11, read: 11.5, music: 12, sofa: 12.5, nap: 13, sun: 13.5, work: 14 };

const DEG = Math.PI / 180;
/** The whole video is shot through one very long lens. */
const FOV = 6.24;
const PER_UNIT = 2 * Math.tan((FOV / 2) * DEG);
const OVERVIEW = new THREE.Vector3(1.23, 0.7, 1.3);
const OVER_VIEW: View = { yaw: 43.3, pitch: 23.96, dist: 88, h: 0 };

const VIEWS: Record<string, View> = {
  work: { yaw: 35.6, pitch: 23.7, dist: 15.5, h: 0.331, o: [-0.05, 0.07] },
  walk: { yaw: 33, pitch: 23.7, dist: 15.5, h: 0.36 },
  greet: { yaw: 24.8, pitch: 12.3, dist: 13.1, h: 0.322, o: [0.008, -0.018] },
  table: { yaw: 89.4, pitch: 24, dist: 15.8, h: 0.44, o: [0.17, 0] },
  read: { yaw: 88, pitch: 24, dist: 15.8, h: 0.27 },
  readEnd: { yaw: 21, pitch: 24, dist: 15.4, h: 0.22 },
  flowers: { yaw: 24, pitch: 12, dist: 18.6, h: 0.76, o: [0.06, -0.3] },
  music: { yaw: 66, pitch: 20, dist: 14.4, h: 0.4 },
  sofa: { yaw: 33, pitch: 22, dist: 14.6, h: 0.27 },
  nap: { yaw: 40, pitch: 30, dist: 15.5, h: 0.05 },
  sun: { yaw: 58, pitch: 22, dist: 14.6, h: 0.27 },
};

const SIT: Partial<Pose> = { legL: -1.42, legR: -1.42, splay: 0.16, squash: 0.05 };
const HOLD: Partial<Pose> = { armLx: -1.02, armRx: -1.02, armLz: 0.5, armRz: 0.5, foreL: -0.55, foreR: -0.55 };

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp = THREE.MathUtils.clamp;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function makeBook() {
  const W = 0.152;
  const Hh = 0.206;
  const th = 0.018;
  const g = new THREE.Group();
  const inner = new THREE.Group();
  g.add(inner);
  const mk = (o: THREE.MeshStandardMaterialParameters) => patchDynamic(new THREE.MeshStandardMaterial({ roughness: 0.75, envMapIntensity: 0.4, ...o }));
  const cover = mk({ map: bookCover() });
  const board = mk({ color: 0x24263a });
  const paper = mk({ color: 0xcfcbc1 });
  const pageA = mk({ map: bookPage(0) });
  const pageB = mk({ map: bookPage(1) });
  const add = (p: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, z: number, ry = 0) => {
    const k = new THREE.Mesh(geo, m);
    k.position.set(x, 0, z);
    k.rotation.y = ry;
    k.castShadow = k.receiveShadow = true;
    p.add(k);
    return k;
  };
  const boardG = new THREE.BoxGeometry(W, Hh, 0.0024);
  const block = new THREE.BoxGeometry(W - 0.005, Hh - 0.008, th / 2 - 0.001);
  const sheet = new THREE.PlaneGeometry(W - 0.005, Hh - 0.008);
  const face = new THREE.PlaneGeometry(W, Hh);
  add(inner, boardG, board, 0, th / 2);
  add(inner, face, cover, 0, th / 2 + 0.0014);
  add(inner, block, paper, 0, th / 4);
  add(inner, sheet, pageA, 0, -0.0006, Math.PI);
  const hinge = new THREE.Group();
  hinge.position.x = -W / 2;
  inner.add(hinge);
  add(hinge, boardG, board, W / 2, -th / 2);
  add(hinge, block, paper, W / 2, -th / 4);
  add(hinge, sheet, pageB, W / 2, 0.0006);
  const leaf = new THREE.Group();
  leaf.position.x = -W / 2;
  inner.add(leaf);
  const leafMat = mk({ map: bookPage(1), side: THREE.DoubleSide });
  add(leaf, sheet, leafMat, W / 2, 0);
  let open = 0;
  return {
    group: g,
    set(o: number, flip: number) {
      open = o;
      const full = 2.72;
      hinge.rotation.y = open * full;
      leaf.visible = open > 0.6 && flip > 0.001 && flip < 0.999;
      leaf.rotation.y = 0.05 + flip * (open * full - 0.1);
      inner.position.x = open * (W / 2) * 0.94;
    },
  };
}

export class Stage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 1, 300);
  private controls: OrbitControls;
  private room!: Room;
  private who!: Companion;
  private body = new THREE.Group();
  private tilt = new THREE.Group();
  private book = makeBook();
  private sun = new THREE.DirectionalLight(0xffffff, 5);
  private blob!: THREE.Mesh;
  private ring!: THREE.Mesh;
  private raf = 0;
  private last = 0;
  private time = 0;
  private dead = false;
  private ready = false;

  mode: Mode = "overview";
  mood: Mood = "day";
  moveMode = false;
  activity: ActivityId = "work";

  private view: View = { yaw: OVER_VIEW.yaw * DEG, pitch: OVER_VIEW.pitch * DEG, dist: OVER_VIEW.dist, h: 0 };
  private tween: { from: View; to: View; t: number; dur: number; k: number } | null = null;
  private tgt = OVERVIEW.clone();
  private aimH = 0.3;
  private aimO: [number, number] = [0, 0];
  private aspect = 1;

  private task: Task | null = null;
  private film: Task | null = null;
  private seat: "none" | "chair" | "sofa" | "bed" | "floor" = "chair";
  private heading = 0;
  private headingTo = 0;
  private spin = 1;
  private look: "none" | "camera" = "none";
  private lookHold = 0;
  private bookMode: "table" | "upright" | "open" = "table";
  private bookBlend = 0;
  private bookPose = 0;
  private bookOpen = 0;
  private flip = 0;
  private flipT = 5;
  private typing = 0;
  private sway = 0;
  private moodK = 0;
  private slow = 0;
  private frames = 0;
  private tick = false;
  private bg = new THREE.Color();
  private groundU = { uBg: { value: new THREE.Color() }, uSunK: { value: 1 }, uNoon: { value: 0 } };
  private hour = 14;
  private gobo?: THREE.Mesh;
  private backMat!: THREE.MeshBasicMaterial;
  private bulbMat = new THREE.MeshBasicMaterial();
  private globeU = { uK: { value: 1 } };

  constructor(private host: HTMLElement, private ev: StageEvents) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.toneMapping = THREE.NoToneMapping;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.domElement.className = "block h-full w-full touch-none outline-none";
    host.appendChild(r.domElement);

    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, enablePan: false, rotateSpeed: 0.55, zoomSpeed: 0.7,
      minPolarAngle: 14 * DEG, maxPolarAngle: 86 * DEG, minAzimuthAngle: -8 * DEG, maxAzimuthAngle: 98 * DEG,
      minDistance: 7, maxDistance: 170,
    });
    this.controls.addEventListener("start", () => {
      this.tween = null;
      this.stopFilm();
    });
    r.domElement.addEventListener("pointerdown", this.onDown);
    r.domElement.addEventListener("pointerup", this.onUp);
    window.addEventListener("resize", this.resize);
    this.init();
  }

  /* --------------------------------------------------------------- setup */

  private async init() {
    const [tex, bake] = await Promise.all([loadTextures(), fetch(bakeUrl).then((q) => q.arrayBuffer())]);
    if (this.dead) return;
    const room = (this.room = buildRoom(tex));
    this.scene.add(room.root);

    // attach the baked light
    const data = new Uint8Array(bake);
    let off = 0;
    room.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.userData.bake) return;
      const n = m.geometry.attributes.position.count * 3;
      let part = data.subarray(off, off + n);
      if (part.length < n) part = new Uint8Array(n).fill(110);
      m.geometry.setAttribute("bake", new THREE.BufferAttribute(part, 3, true));
      off += n;
    });

    room.ground.material = new THREE.ShaderMaterial({
      uniforms: this.groundU,
      vertexShader: `attribute vec3 bake; varying vec3 vB; varying vec3 vP;
        void main(){ vB = bake*bake*2.0; vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vB; varying vec3 vP; uniform vec3 uBg; uniform float uSunK; uniform float uNoon;
        void main(){
          float amb = clamp(vB.r, 0.0, 1.0);
          float f = 0.3*mix(1.0, clamp(mix(vB.g, vB.b, uNoon),0.0,1.0), uSunK) + 0.7*mix(1.0, amb, 0.86);
          float d = length(max(abs(vP.xz - vec2(2.0, 2.6)) - vec2(3.0, 3.4), 0.0));
          f = mix(f, 1.0, smoothstep(0.6, 5.5, d));
          gl_FragColor = vec4(uBg*f, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.backMat = room.backdrop.material as THREE.MeshBasicMaterial;
    room.globe.material = new THREE.ShaderMaterial({
      uniforms: this.globeU,
      vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vN; uniform float uK; void main(){ float f = clamp(vN.z,0.0,1.0);
        vec3 c = mix(vec3(0.86,0.70,0.58), vec3(1.0,0.915,0.82), smoothstep(0.0,0.5,f)); c += 0.05*max(vN.y,0.0);
        gl_FragColor = vec4(c*uK, 1.0);
        #include <colorspace_fragment>
      }`,
    });
    room.bulb.material = this.bulbMat;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(BULB.r * 1.02, 32, 20),
      new THREE.MeshBasicMaterial({ color: 0xfff3dd, transparent: true, opacity: 0.35, depthWrite: false })
    );
    halo.position.copy(room.bulb.position);
    room.bulb.scale.setScalar(0.62);
    room.root.add(halo);

    // sun, plus an unseen tree outside that dapples the light
    const s = this.sun;
    s.castShadow = true;
    s.shadow.mapSize.set(3072, 3072);
    Object.assign(s.shadow.camera, { left: -3.5, right: 3.5, top: 3.1, bottom: -3.1, near: 2, far: 16 });
    s.shadow.radius = 11;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.012;
    this.scene.add(s, s.target);
    this.moveSun();
    const gobo = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.35),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );
    gobo.position.set(0.72, 2.35, -1.35);
    gobo.castShadow = true;
    gobo.customDepthMaterial = new THREE.ShaderMaterial({
      uniforms: { m: { value: tex.branches } },
      side: THREE.DoubleSide,
      vertexShader: `varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `#include <packing>
        uniform sampler2D m; varying vec2 u; void main(){ if (texture2D(m, vec2(0.36+0.6*u.x, 0.08+0.9*u.y)).r > 0.5) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }`,
    });
    this.scene.add(gobo);
    this.gobo = gobo;

    this.scene.environment = this.makeEnvironment();
    dyn.uGlobe.value.set(...GLOBE.p);
    dyn.uGlobeR2.value = GLOBE.r * GLOBE.r;

    const small = Math.min(window.innerWidth, window.innerHeight) < 500;
    this.who = new Companion(small ? 20 : 28);
    this.body.add(this.tilt);
    this.tilt.add(this.who.root);
    const portrait = this.portrait();
    this.scene.add(this.body, this.book.group);

    const bc = document.createElement("canvas");
    bc.width = bc.height = 128;
    const g2 = bc.getContext("2d")!;
    const gr = g2.createRadialGradient(64, 64, 6, 64, 64, 63);
    gr.addColorStop(0, "rgba(0,0,0,.8)");
    gr.addColorStop(0.45, "rgba(0,0,0,.45)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g2.fillStyle = gr;
    g2.fillRect(0, 0, 128, 128);
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.56), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bc), transparent: true, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2;
    this.scene.add(this.blob);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.085, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.scene.add(this.ring);

    this.place("work");
    this.applyMood(1);
    this.resize();
    this.view.dist = this.fit(OVER_VIEW).dist;
    this.aimCamera();
    this.ready = true;
    this.renderer.compile(this.scene, this.camera);
    this.ev.onReady(portrait);
    this.last = performance.now();
    if (!import.meta.env.VITE_DEBUG) this.raf = requestAnimationFrame(this.loop);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) this.task = this.idle("work");
    else this.playFilm();
  }

  /** Reflections: bright open sides, dim walls behind. */
  private makeEnvironment() {
    const sc = new THREE.Scene();
    const panel = (c: number, w: number, h: number, p: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c, c * 0.97), side: THREE.DoubleSide }));
      m.position.set(...p);
      m.lookAt(0, 0, 0);
      sc.add(m);
    };
    sc.background = new THREE.Color(0.2, 0.2, 0.19);
    panel(1.15, 14, 9, [7, 3, 4]);
    panel(1.0, 14, 9, [3, 3, 8]);
    panel(0.8, 12, 12, [2, 9, 2]);
    panel(2.2, 4, 3.4, [-1, 2.5, -7]);
    panel(0.1, 20, 20, [0, -7, 0]);
    const p = new THREE.PMREMGenerator(this.renderer);
    const t = p.fromScene(sc, 0.015).texture;
    p.dispose();
    return t;
  }

  private portrait() {
    const sc = new THREE.Scene();
    sc.background = new THREE.Color(0x000000);
    sc.environment = this.scene.environment;
    const l = new THREE.DirectionalLight(0xffffff, 2.4);
    l.position.set(-1, 2, 2);
    sc.add(l);
    light.uSky.value.setRGB(0.75, 0.74, 0.71);
    this.who.update(1 / 60, 0);
    sc.add(this.body);
    const cam = new THREE.PerspectiveCamera(9.4, 1, 0.5, 20);
    cam.position.set(0, 0.62, 3.5);
    cam.lookAt(0, 0.47, 0);
    const pr = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(192, 192, false);
    this.renderer.render(sc, cam);
    const url = this.renderer.domElement.toDataURL("image/png");
    this.renderer.setPixelRatio(pr);
    sc.remove(this.body);
    return url;
  }

  private resize = () => {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    if (this.ready && this.mode === "overview" && !this.tween) {
      this.view.dist = this.fit(OVER_VIEW).dist;
      this.aimCamera();
    }
  };

  /** Adapt a calibrated (phone-shaped) view to the current aspect ratio. */
  private fit(v: View): View {
    if (v === OVER_VIEW) return { ...v, dist: Math.max(6.1, 6.66 / this.aspect) / PER_UNIT };
    const k = this.aspect < 0.695 ? Math.pow(0.695 / this.aspect, 0.6) : this.aspect > 1.2 ? 1.06 : 1;
    return { ...v, dist: v.dist * k };
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /* --------------------------------------------------------------- camera */

  private fly(v: View, dur: number) {
    const to = this.fit(v);
    this.aimH = v.h;
    this.aimO = v.o ?? [0, 0];
    this.tween = { from: { ...this.view }, to: { yaw: to.yaw * DEG, pitch: to.pitch * DEG, dist: to.dist, h: v.h }, t: 0, dur, k: 0 };
  }

  setMode(m: Mode, v?: View, dur = 1.15) {
    if (m !== this.mode) {
      this.mode = m;
      this.ev.onMode(m);
    }
    this.fly(m === "overview" ? OVER_VIEW : v ?? this.viewNow(), dur);
  }

  toggleCamera() {
    this.stopFilm();
    this.setMode(this.mode === "overview" ? "follow" : "overview");
  }

  private viewNow(): View {
    if (this.seat === "chair") return VIEWS.work;
    if (this.activity === "read" && this.seat === "sofa") return VIEWS.readEnd;
    if (this.seat === "none" && Math.hypot(this.body.position.x - 3.74, this.body.position.z - 1.13) < 0.2) return VIEWS.greet;
    if (this.seat === "none" && this.activity !== "flowers" && this.activity !== "music") return VIEWS.walk;
    return VIEWS[this.activity] ?? VIEWS.walk;
  }

  private updateCamera(dt: number) {
    const c = this.camera;
    this.controls.enabled = true;
    this.controls.update();
    const off = c.position.clone().sub(this.controls.target);
    const v = this.view;
    if (this.tween) {
      const w = this.tween;
      w.t += dt;
      const k = ease(Math.min(1, w.t / w.dur));
      w.k = k;
      v.yaw = w.from.yaw + (w.to.yaw - w.from.yaw) * k;
      v.pitch = w.from.pitch + (w.to.pitch - w.from.pitch) * k;
      v.dist = Math.exp(Math.log(w.from.dist) + (Math.log(w.to.dist) - Math.log(w.from.dist)) * k);
      if (w.t >= w.dur) this.tween = null;
    } else {
      v.dist = off.length();
      v.pitch = Math.asin(clamp(off.y / v.dist, -1, 1));
      v.yaw = Math.atan2(off.z, off.x);
    }
    const want = this.mode === "overview" ? OVERVIEW : this.body.position.clone().add(new THREE.Vector3(this.aimO[0], this.aimH, this.aimO[1]));
    if (this.mode === "follow" && this.seat !== "chair" && this.tilt.rotation.x < -0.5) want.x -= 0.35;
    const rate = this.tween ? 7.5 : this.mode === "overview" ? 8 : 4.2;
    this.tgt.lerp(want, 1 - Math.exp(-dt * rate));
    this.aimCamera();
    const near = Math.max(1, v.dist - 13);
    if (Math.abs(c.near - near) > 0.5) {
      c.near = near;
      c.far = v.dist + 34;
      c.updateProjectionMatrix();
    }
  }

  private aimCamera() {
    const c = this.camera;
    const v = this.view;
    this.controls.target.copy(this.tgt);
    c.position.set(
      this.tgt.x + Math.cos(v.yaw) * Math.cos(v.pitch) * v.dist,
      this.tgt.y + Math.sin(v.pitch) * v.dist,
      this.tgt.z + Math.sin(v.yaw) * Math.cos(v.pitch) * v.dist
    );
    c.lookAt(this.tgt);
  }

  /* ----------------------------------------------------------- choreography */

  private pose(...p: Partial<Pose>[]) {
    Object.assign(this.who.target, REST, ...p);
  }

  private at(x: number, y: number, z: number, h: number) {
    this.body.position.set(x, y, z);
    this.heading = this.headingTo = h;
    this.body.rotation.y = h;
    this.tilt.rotation.x = 0;
    this.tilt.position.set(0, 0, 0);
  }

  private chairSeat(): THREE.Vector3 {
    const a = this.room.chair.rotation.y;
    return new THREE.Vector3(CHAIR[0] + Math.sin(a) * 0.06, 0.41, CHAIR[2] + Math.cos(a) * 0.06);
  }

  private *wait(t: number): Task {
    let e = 0;
    while (e < t) e += yield;
  }

  private *swivel(to: number, dur: number): Task {
    const from = this.room.chair.rotation.y;
    let e = 0;
    while (e < dur) {
      e += yield;
      const k = Math.min(1, e / dur);
      const s = k * k * (3 - 2 * k);
      this.room.chair.rotation.y = from + (to - from) * s;
      const p = this.chairSeat();
      this.at(p.x, p.y, p.z, this.room.chair.rotation.y);
    }
  }

  private *hop(x: number, y: number, z: number, h: number, dur = 0.55, arc = 0.16): Task {
    const a = this.body.position.clone();
    const b = new THREE.Vector3(x, y, z);
    const h0 = this.heading;
    const dh = wrap(h - h0);
    this.who.target.squash = 0.12;
    this.who.stiffness = 18;
    yield* this.wait(0.14);
    this.who.target.squash = -0.07;
    this.seat = "none";
    let e = 0;
    while (e < dur) {
      e += yield;
      const k = Math.min(1, e / dur);
      this.body.position.lerpVectors(a, b, k);
      this.body.position.y = a.y + (b.y - a.y) * k + arc * 4 * k * (1 - k);
      this.heading = this.headingTo = h0 + dh * k;
    }
    this.who.target.squash = 0.15;
    yield* this.wait(0.1);
    this.who.target.squash = 0;
    yield* this.wait(0.14);
    this.who.stiffness = 9;
  }

  private *walk(x: number, z: number, speed = 0.82): Task {
    const p = this.body.position;
    const path = route([p.x, p.z], [x, z]);
    let phase = 0;
    let v = 0;
    this.pose();
    for (let i = 0; i < path.length; i++) {
      const [tx, tz] = path[i];
      const last = i === path.length - 1;
      for (;;) {
        const dt: number = yield;
        const dx = tx - p.x;
        const dz = tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < (last ? 0.012 : 0.07)) break;
        const want = last ? Math.min(speed, 0.16 + d * 2.6) : speed;
        v += (want - v) * Math.min(1, dt * 6);
        this.headingTo = Math.atan2(dx, dz);
        const turn = Math.abs(wrap(this.headingTo - this.heading));
        const step = Math.min(d, v * dt * Math.max(0.25, Math.cos(Math.min(turn, 1.3))));
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
        p.y *= Math.exp(-dt * 12);
        phase += step * 15.5;
        const s = Math.sin(phase);
        const k = Math.min(1, v / speed);
        this.who.add = {
          legL: s * 0.72 * k, legR: -s * 0.72 * k, side: Math.cos(phase) * 0.075 * k, twist: s * 0.13 * k,
          armLx: -s * 0.5 * k, armRx: s * 0.5 * k, armLz: -0.14 * k, armRz: -0.14 * k, lean: 0.07 * k, headZ: -Math.cos(phase) * 0.05 * k,
        };
        this.tilt.position.y = Math.abs(Math.cos(phase)) * 0.018 * k;
      }
    }
    this.who.add = {};
    this.tilt.position.y = 0;
  }

  private *turn(h: number, dur = 0.45): Task {
    this.headingTo = h;
    yield* this.wait(dur);
  }

  /** Get up from wherever it is currently sitting or lying. */
  private *leave(): Task {
    this.typing = 0;
    this.sway = 0;
    this.who.sleepy = 0;
    this.bookMode = "table";
    if (this.seat === "chair") {
      this.look = "camera";
      this.pose(SIT, { armLx: -0.5, armRx: -0.5, armLz: -0.55, armRz: -0.55 });
      yield* this.wait(0.3);
      yield* this.swivel(1.12, 0.75);
      yield* this.wait(0.3);
      this.look = "none";
      this.pose(SIT, { legL: -0.7, legR: -0.7, armLz: -0.7, armRz: -0.7 });
      yield* this.hop(1.64, 0, 2.95, 1.35, 0.5, 0.1);
    } else if (this.seat === "sofa") {
      this.pose({ armLz: -0.6, armRz: -0.6 });
      yield* this.hop(3.24, 0, 2.2, 2.4, 0.5, 0.14);
    } else if (this.seat === "bed") {
      this.tilt.rotation.x = 0;
      this.body.position.set(1.4, 0.3, 1.36);
      this.pose({ armLz: -0.6, armRz: -0.6 });
      yield* this.hop(2.03, 0, 1.6, 1.57, 0.55, 0.14);
    } else if (this.seat === "floor") {
      this.pose();
      yield* this.hop(this.body.position.x, 0, this.body.position.z, this.heading, 0.3, 0.06);
    }
    this.seat = "none";
    this.pose();
  }

  /** Put the companion straight into an activity, as the log does in the video. */
  private place(id: ActivityId) {
    const w = this.who;
    this.activity = id;
    this.typing = this.sway = 0;
    this.look = "none";
    w.sleepy = 0;
    w.add = {};
    w.stiffness = 9;
    this.bookMode = "table";
    this.tilt.position.set(0, 0, 0);
    if (id !== "work") this.room.chair.rotation.y = 0.35;
    switch (id) {
      case "work": {
        this.room.chair.rotation.y = 0;
        const p = this.chairSeat();
        this.at(p.x, p.y, p.z, 0);
        this.seat = "chair";
        this.workPose();
        this.typing = 1;
        break;
      }
      case "read":
        this.at(3.26, -0.066, 2.46, 0.42);
        this.seat = "floor";
        this.pose(SIT, { lean: 0.42, headX: 0.2, armLx: -1.25, armRx: -1.25, armLz: 0.2, armRz: 0.1 });
        break;
      case "music":
        this.at(2.6, 0, 0.8, 2.3);
        this.seat = "none";
        this.pose({ headX: 0.12 });
        this.sway = 1;
        break;
      case "flowers":
        this.at(3.52, 0, 0.8, 2.75);
        this.seat = "none";
        this.pose({ headX: -0.32, lean: -0.05 });
        break;
      case "sofa":
        this.at(2.76, 0.29, 2.42, 1.42);
        this.seat = "sofa";
        this.pose(SIT, { lean: -0.17, armLz: -0.12, armRz: -0.12, armLx: -0.35, armRx: -0.35 });
        break;
      case "nap":
        this.at(1.16, 0.485, 1.36, Math.PI / 2);
        this.tilt.rotation.x = -Math.PI / 2 + 0.05;
        this.seat = "bed";
        this.pose({ armLz: 0.55, armLx: -0.5, armRz: 0.6, armRx: -0.45, foreL: -0.25, foreR: -0.25, headY: 0.35, headX: 0.12, splay: 0.12 });
        w.sleepy = 1;
        break;
      case "sun":
        this.at(1.52, -0.066, 2.5, 1.05);
        this.seat = "floor";
        this.pose(SIT, { lean: -0.16, headX: -0.24, headY: 0.1, armLx: 0.35, armRx: 0.35, armLz: -0.35, armRz: -0.35 });
        w.sleepy = 1;
        break;
    }
    w.snap();
    if (!this.film) this.ev.onActivity(id);
  }

  private workPose() {
    this.pose(SIT, { lean: 0.24, headX: 0.2, armLx: -1.24, armRx: -1.24, armLz: 0.14, armRz: 0.14, foreL: -0.05, foreR: -0.05 });
  }

  /** Life after arriving: small idle beats that loop forever. */
  private *idle(id: ActivityId | "greet"): Task {
    for (;;) {
      const r = Math.random();
      if (id === "work") {
        yield* this.wait(3 + r * 4);
        if (r < 0.45) {
          this.look = "camera";
          this.typing = 0;
          this.pose(SIT, { lean: 0.2, armLx: -0.95, armRx: -0.95, armLz: 0.1, armRz: 0.1 });
          yield* this.wait(1.5);
          this.look = "none";
          this.workPose();
          this.typing = 1;
        } else if (r < 0.7) {
          this.who.target.headX = 0.34;
          yield* this.wait(0.7);
          this.who.target.headX = 0.16;
        }
      } else if (id === "greet") {
        yield* this.greetBeat();
      } else if (id === "flowers") {
        yield* this.wait(2.2 + r * 2);
        this.pose({ headX: -0.38, headZ: r > 0.5 ? 0.2 : -0.2, lean: -0.05 });
        yield* this.wait(1.8);
        if (r < 0.4) {
          this.look = "camera";
          yield* this.wait(1.6);
          this.look = "none";
        }
        this.pose({ headX: -0.22, lean: 0.06, armLx: r < 0.5 ? -0.7 : 0, armLz: 0.1 });
      } else if (id === "music") {
        yield* this.wait(4 + r * 3);
        this.look = "camera";
        yield* this.wait(1.8);
        this.look = "none";
      } else if (id === "sofa") {
        yield* this.wait(3 + r * 3);
        this.look = "camera";
        yield* this.wait(2);
        this.look = "none";
        this.who.target.headY = r - 0.5;
      } else yield* this.wait(5);
    }
  }

  private *greetBeat(): Task {
    this.look = "camera";
    yield* this.wait(1.4);
    this.who.target.headZ = 0.24;
    this.who.target.side = 0.05;
    yield* this.wait(1.9);
    this.who.target.headZ = -0.25;
    this.who.target.side = -0.05;
    yield* this.wait(2.1);
    this.who.target.headZ = 0;
    this.who.target.side = 0;
    yield* this.wait(3.2);
  }

  /** Reading, exactly as in the video: at the table first, then up onto the sofa. */
  private *read(film = false): Task {
    yield* this.wait(0.75);
    this.bookMode = "upright";
    this.pose(SIT, HOLD, { lean: 0.12, headX: 0.12 });
    yield* this.wait(0.5);
    this.headingTo = 0.05;
    yield* this.wait(0.55);
    this.headingTo = 1.15;
    yield* this.wait(0.75);
    this.pose(SIT, HOLD, { lean: 0.35, headX: 0.2 });
    yield* this.wait(0.35);
    if (this.mode === "follow") this.fly(VIEWS.read, 1.5);
    this.pose(SIT, HOLD, { lean: 0.1, headX: 0.1 });
    yield* this.hop(2.73, 0.29, 2.42, 0.2, 0.62, 0.22);
    this.seat = "sofa";
    this.pose(SIT, HOLD, { lean: 0.02, headX: 0.16 });
    yield* this.wait(film ? 1.9 : 1.6);
    this.bookMode = "open";
    this.pose(SIT, HOLD, { lean: 0.36, headX: 0.24, armLz: 0.4, armRz: 0.4, armLx: -1.0, armRx: -1.0 });
    if (this.mode === "follow" && !this.userMoved) this.fly(VIEWS.readEnd, 7.6);
    for (;;) {
      yield* this.wait(3.5 + Math.random() * 3);
      if (Math.random() < 0.3) {
        this.look = "camera";
        yield* this.wait(1.4);
        this.look = "none";
      }
    }
  }

  private userMoved = false;

  private *arrive(id: ActivityId): Task {
    if (id === "read") yield* this.read();
    else yield* this.idle(id);
  }

  /** Called by the bell: hop down, look around, come to the front corner. */
  private *summonTask(slowly: boolean): Task {
    yield* this.leave();
    if (slowly) {
      yield* this.walk(1.33, 2.44);
      yield* this.turn(-2.2, 0.35);
      this.pose({ armLx: -1.7, armLz: -0.35, foreL: -0.4, headY: 0.3 });
      yield* this.wait(0.75);
      this.pose({ armLx: -1.2, armLz: -0.5, headY: 0.55, side: 0.05 });
      yield* this.wait(0.55);
      this.pose({ armLx: -1.75, armLz: -0.3, foreL: -0.5, headY: 0.1 });
      yield* this.wait(0.6);
      this.pose({ headY: -0.45 });
      yield* this.turn(-1.2, 0.5);
      this.pose();
      yield* this.wait(0.2);
    }
    if (this.mode === "follow") this.fly(VIEWS.walk, 2.6);
    yield* this.walk(3.745, 1.13);
    if (this.mode === "follow") this.fly(VIEWS.greet, 1.7);
    yield* this.turn(this.cameraHeading(), 0.6);
    yield* this.idle("greet");
  }

  private cameraHeading() {
    const c = this.camera.position;
    const p = this.body.position;
    const to = this.tween?.to.yaw;
    return to !== undefined ? Math.PI / 2 - to : Math.atan2(c.x - p.x, c.z - p.z);
  }

  /* ----------------------------------------------------------- public API */

  /** Tap on a log entry: cut the companion to that moment and swoop over. */
  play(id: ActivityId, fromFilm = false) {
    if (!this.ready) return;
    if (!fromFilm) this.stopFilm();
    this.userMoved = false;
    this.place(id);
    this.setMode("follow", id === "read" ? VIEWS.table : VIEWS[id], 1.5);
    this.task = this.arrive(id);
  }

  summon(slowly = false) {
    if (!this.ready) return;
    this.setMode("follow", this.seat === "chair" ? VIEWS.work : VIEWS.walk, 1.1);
    this.task = this.summonTask(slowly);
  }

  callOver() {
    this.stopFilm();
    this.summon(true);
  }

  setMoveMode(on: boolean) {
    this.stopFilm();
    this.moveMode = on;
    this.ev.onMoveMode(on);
    if (on && this.mode === "follow") this.setMode("overview");
  }

  setMood(m: Mood) {
    this.mood = m;
    this.ev.onMood(m);
  }

  replay() {
    this.setMoveMode(false);
    this.setMood("day");
    this.place("work");
    this.setMode("overview", undefined, 1.2);
    this.playFilm();
  }

  private playFilm() {
    this.task = this.idle("work");
    this.film = this.filmTask();
  }

  stopFilm() {
    this.userMoved = true;
    if (this.film) {
      this.film = null;
      this.ev.onLog(false, null);
    }
  }

  /** The reference video, second by second. */
  private *filmTask(): Task {
    yield* this.wait(3.4);
    this.task = null;
    this.setMode("follow", VIEWS.work, 0.95);
    yield* this.wait(4.9);
    this.typing = 0;
    this.look = "camera";
    this.pose(SIT, { lean: 0.2, armLx: -0.95, armRx: -0.95, armLz: 0.1, armRz: 0.1 });
    yield* this.wait(0.55);
    this.look = "none";
    this.workPose();
    yield* this.wait(0.05);
    this.summon(true);
    yield* this.wait(20.1);
    this.ev.onLog(true, null);
    yield* this.wait(2.5);
    this.ev.onLog(true, "read");
    yield* this.wait(0.28);
    this.userMoved = false;
    this.play("read", true);
    yield* this.wait(1.1);
    this.ev.onLog(false, null);
    yield* this.wait(16);
    this.film = null;
  }

  /* --------------------------------------------------------------- input */

  private downAt = [0, 0, 0];
  private onDown = (e: PointerEvent) => {
    this.downAt = [e.clientX, e.clientY, performance.now()];
  };
  private onUp = (e: PointerEvent) => {
    if (!this.ready) return;
    const [x, y, t] = this.downAt;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 7 || performance.now() - t > 450) return;
    const b = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    if (this.moveMode) {
      const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
      if (p && p.x > -0.2 && p.z > -0.2 && p.x < S + 0.2 && p.z < S + 0.2) this.goTo(p.x, p.z);
      return;
    }
    // tapping the companion makes it look up, or zooms in from the overview
    const c = this.body.position.clone().add(new THREE.Vector3(0, 0.36, 0));
    if (ray.ray.distanceToPoint(c) < 0.32) {
      if (this.mode === "overview") this.setMode("follow");
      this.lookHold = 2.4;
    }
  };

  goTo(x: number, z: number) {
    const [a, b] = nearest(x, z);
    this.ring.position.set(a, 0.016, b);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.9;
    const self = this;
    this.task = (function* (): Task {
      yield* self.leave();
      yield* self.walk(a, b);
      yield* self.turn(self.cameraHeading(), 0.4);
      yield* self.idle("greet");
    })();
  }

  /* --------------------------------------------------------------- frame */

  private moveSun() {
    const c = this.sun.target.position.set(1.9, 0.9, 2.2);
    this.sun.position.copy(c).addScaledVector(sunAt(this.hour), -9);
    if (this.gobo) this.gobo.visible = this.hour > 13.2;
    this.groundU.uNoon.value = clamp((14 - this.hour) / 2.5, 0, 1);
  }

  private applyMood(k: number) {
    this.moodK += ((this.mood === "evening" ? 1 : 0) - this.moodK) * k;
    const e = this.moodK;
    const mix = (a: number, b: number) => a + (b - a) * e;
    const sun = mix(1.62, 0);
    this.sun.color.setRGB(1, 0.968, 0.892);
    this.sun.intensity = sun * Math.PI;
    light.uSky.value.setRGB(mix(0.47, 0.062), mix(0.468, 0.072), mix(0.452, 0.1));
    light.uSunBounce.value.setRGB(sun * 0.8, sun * 0.77, sun * 0.7);
    light.uLamp.value.setRGB(mix(0.85, 7.2), mix(0.76, 5.0), mix(0.62, 2.9));
    this.bg.setRGB(0.973, 0.947, 0.905).lerp(new THREE.Color(0.02, 0.0205, 0.025), e);
    this.scene.background = this.bg;
    this.groundU.uBg.value.copy(this.bg);
    this.groundU.uSunK.value = 1 - e;
    this.backMat.color.setRGB(mix(1, 0.03), mix(0.995, 0.04), mix(0.985, 0.075));
    this.bulbMat.color.setRGB(1, mix(0.93, 0.86), mix(0.78, 0.62));
    this.globeU.uK.value = mix(1, 1.04);
  }

  private bookTo = { p: new THREE.Vector3(), q: new THREE.Quaternion() };

  private updateBook(dt: number) {
    const held = this.bookMode !== "table";
    const k = 1 - Math.exp(-dt * (held ? 6.5 : 14));
    this.bookBlend += ((held ? 1 : 0) - this.bookBlend) * k;
    this.bookPose += ((this.bookMode === "open" ? 1 : 0) - this.bookPose) * (1 - Math.exp(-dt * 3.2));
    this.bookOpen += ((this.bookMode === "open" ? 1 : 0) - this.bookOpen) * (1 - Math.exp(-dt * 2.6));
    this.flipT -= dt;
    if (this.flipT < 0 && this.bookMode === "open") {
      this.flip += dt / 0.8;
      if (this.flip >= 1) {
        this.flip = 0;
        this.flipT = 4 + Math.random() * 4;
      }
    }
    this.book.set(this.bookOpen, this.flip);
    // resting place: on top of the purple novel, cover up
    const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0.42));
    const tp = new THREE.Vector3(3.655, 0.3225, 2.805);
    // in the paws, relative to the body
    const o = this.bookPose;
    const hp = new THREE.Vector3(0, 0.38 - o * 0.115, 0.285 + o * 0.085);
    const hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14 + o * 1.2 + Math.sin(this.time * 0.8) * 0.02, 0, 0));
    this.body.updateMatrixWorld();
    hp.applyMatrix4(this.tilt.matrixWorld);
    hq.premultiply(this.tilt.getWorldQuaternion(new THREE.Quaternion()));
    const b = this.bookBlend;
    this.book.group.scale.setScalar(1 + 0.1 * b);
    this.bookTo.p.lerpVectors(tp, hp, b).y += Math.sin(b * Math.PI) * 0.06;
    this.bookTo.q.slerpQuaternions(tq, hq, b);
    this.book.group.position.copy(this.bookTo.p);
    this.book.group.quaternion.copy(this.bookTo.q);
  }

  private simulate(dt: number) {
    this.time += dt;
    const t = this.time;
    this.film?.next(dt);
    this.task?.next(dt);

    // body heading
    this.heading += wrap(this.headingTo - this.heading) * (1 - Math.exp(-dt * 8));
    this.body.rotation.y = this.heading;

    // procedural layers
    const w = this.who;
    if (this.typing) {
      const burst = Math.sin(t * 0.9) > -0.55 ? 1 : 0.1;
      w.add = {
        foreL: Math.sin(t * 15) * 0.085 * burst, foreR: Math.sin(t * 13.3 + 1.7) * 0.085 * burst,
        armLz: Math.sin(t * 2.3) * 0.035, armRz: Math.sin(t * 2.7) * 0.035, headY: Math.sin(t * 0.7) * 0.05, lean: Math.sin(t * 1.1) * 0.02,
      };
    } else if (this.sway) {
      const b = t * 5.2;
      w.add = { side: Math.sin(b / 2) * 0.085, headZ: Math.sin(b / 2 + 0.5) * 0.12, headX: Math.abs(Math.sin(b / 2)) * 0.07, armLz: -0.12 + Math.sin(b) * 0.05, armRz: -0.12 - Math.sin(b) * 0.05, squash: Math.abs(Math.sin(b / 2)) * 0.02 };
    }

    // look at the camera
    this.lookHold = Math.max(0, this.lookHold - dt);
    const keep = { headY: w.target.headY, headX: w.target.headX };
    if (this.look === "camera" || this.lookHold > 0) {
      const c = this.camera.position;
      const p = this.body.position;
      const rel = wrap(Math.atan2(c.x - p.x, c.z - p.z) - this.heading);
      w.target.headY = clamp(rel, -1.0, 1.0);
      w.target.headX = -this.view.pitch * 0.42;
      w.gaze.set(clamp((rel - w.target.headY) * 0.9, -1, 1), 0.25);
    } else w.gaze.set(Math.sin(t * 0.53) * 0.25, this.bookMode === "open" ? -0.55 : this.typing ? -0.25 : Math.sin(t * 0.41) * 0.12);
    w.update(dt, t);
    Object.assign(w.target, keep);

    this.room.vinyl.rotation.y -= dt * 3.49 * this.spin;
    this.updateBook(dt);

    // soft contact shadow under the companion
    const y = this.body.position.y;
    const base = this.seat === "chair" ? 0.445 : this.seat === "sofa" ? 0.38 : 0.0155;
    this.blob.position.set(this.body.position.x, base, this.body.position.z);
    this.blob.visible = this.seat !== "bed" && this.seat !== "chair" && this.seat !== "sofa";
    (this.blob.material as THREE.MeshBasicMaterial).opacity = clamp(0.8 - y * 2.4, 0, 0.8);
    this.blob.scale.setScalar(1 + y * 0.8);
    dyn.uFloor.value = this.seat === "chair" || this.seat === "sofa" ? y + 0.03 : 0;
    dyn.uOcc.value = this.seat === "sofa" ? 0.85 : 1;

    const rm = this.ring.material as THREE.MeshBasicMaterial;
    rm.opacity = Math.max(0, rm.opacity - dt * 0.55);
    this.ring.scale.setScalar(1 + (0.9 - rm.opacity) * 0.7);

    this.applyMood(1 - Math.exp(-dt * 2.4));
    const hour = HOUR[this.activity];
    if (Math.abs(hour - this.hour) > 0.002) {
      this.hour += (hour - this.hour) * (1 - Math.exp(-dt * 3.2));
      this.moveSun();
    }
    this.updateCamera(dt);
  }

  private loop = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(raw, 0.05);
    this.simulate(dt);
    // the sun map is refreshed on every other frame, which is not noticeable
    this.renderer.shadowMap.needsUpdate = (this.tick = !this.tick);
    this.renderer.render(this.scene, this.camera);
    this.adapt(raw);
  };

  /** Drop resolution on slower devices to stay smooth. */
  private adapt(raw: number) {
    if (raw > 0.25) return;
    this.frames++;
    this.slow += raw > 0.026 ? 1 : 0;
    if (this.frames < 90) return;
    const bad = this.slow / this.frames;
    this.frames = this.slow = 0;
    const pr = this.renderer.getPixelRatio();
    if (bad > 0.6 && pr > 0.9) {
      this.renderer.setPixelRatio(Math.max(0.85, pr * 0.8));
      this.resize();
    }
  }

  /** Test helper: advance the simulation without rendering every step. */
  step(seconds: number) {
    for (let i = 0; i < seconds * 60; i++) this.simulate(1 / 60);
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }
}
