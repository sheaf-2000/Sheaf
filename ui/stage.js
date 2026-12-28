// The sheaf itself: one glowing rod per stock, tied at the waist, standing in a dark room.
// Every rod's height is that stock's move today. Untie it and the rods line up side by side.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Mesh, Group, Vector2, Vector3, Raycaster, CylinderGeometry, TorusGeometry, PlaneGeometry,
  MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, BufferGeometry, BufferAttribute, CanvasTexture, SRGBColorSpace,
  AdditiveBlending, NormalBlending, DoubleSide, PointLight, SpotLight, DirectionalLight, ShadowMaterial, PCFSoftShadowMap, PMREMGenerator, ACESFilmicToneMapping, HalfFloatType, WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const TWIST = 0.98, FLOOR = -2.15, UP = new Vector3(0, 1, 0);
const LIGHT = new Vector3(-1.05, -0.8, 0.62); // where the light falls: down, left and towards you
const steady = new URLSearchParams(location.search).get("quality") === "full"; // never drop detail on slow machines
const ROOM = "#1d1b28"; // reads as the page colour once tone mapped
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

function rodTexture() {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const g = c.getContext("2d"), grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#ffd27a"); grad.addColorStop(0.35, "#f59a1b"); grad.addColorStop(0.75, "#8f4204"); grad.addColorStop(1, "#2c1002");
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
const glow = (soft) => new ShaderMaterial({
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
  uniforms: { color: { value: new Color("#ff9d1f") }, power: { value: 1 }, day: { value: 0 } },
  vertexShader: "attribute vec2 k; varying vec2 v; void main(){ v = k; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform vec3 color; uniform float power; uniform float day; varying vec2 v;
    void main(){ float a = ${soft ? "pow(max(0.0, 1.0 - abs(v.y)), 1.4) * mix(1.0, 0.25, v.x)" : "v.x * v.x"}; gl_FragColor = vec4(mix(color * a * power, pow(color, vec3(0.4545)), day), min(1.0, a * power)); }`,
});
function sheet(points, ks, index) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(points * 3), 3));
  g.setAttribute("k", new BufferAttribute(new Float32Array(ks), 2));
  g.setIndex(index);
  return g;
}

export function createStage() {
  const el = document.createElement("div");
  el.className = "stage";
  const canvas = document.createElement("canvas");
  const labels = document.createElement("div");
  labels.className = "stage-labels";
  el.append(canvas, labels);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  scene.background = new Color(ROOM);
  scene.fog = new Fog(ROOM, 12, 24);
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;
  const camera = new PerspectiveCamera(30, 1, 2, 60);
  const look = new Vector3(0, 0.02, 0);
  renderer.setClearColor(0, 0);
  renderer.shadowMap.type = PCFSoftShadowMap;

  const floor = new Mesh(new PlaneGeometry(60, 60), new MeshStandardMaterial({ color: "#15131f", roughness: 0.62, metalness: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR;
  scene.add(floor);
  const warm = new PointLight("#ff9a2b", 16, 11, 1.8);
  warm.position.set(-0.4, -0.5, 1.4);
  const key = new SpotLight("#cbbcff", 130, 24, 0.5, 0.9, 1.6);
  key.position.set(5, 6.5, -4);
  scene.add(warm, key, key.target);
  // by day: a sun from the same side, a soft shadow, and amber light through the rods
  const ground = new Mesh(floor.geometry, new ShadowMaterial({ color: "#2a2350", opacity: 0.16 }));
  ground.receiveShadow = true;
  ground.rotation.copy(floor.rotation); ground.position.copy(floor.position);
  const sun = new DirectionalLight("#fff4e0", 2.6);
  sun.position.copy(LIGHT).multiplyScalar(-8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 7; sun.shadow.bias = -0.002;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 26 });
  scene.add(ground, sun);
  let light = false;

  // ---- rods, made on demand and reused
  const rodGeo = new CylinderGeometry(0.165, 0.165, 1, 40, 1);
  const map = rodTexture();
  const rods = [];
  const group = new Group();
  scene.add(group);
  function makeRod() {
    const side = new MeshStandardMaterial({ color: "#c07a1c", emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.9, roughness: 0.28, metalness: 0.55 });
    const cap = new MeshBasicMaterial({ color: "#ffd58a" });
    const mesh = new Mesh(rodGeo, [side, cap, side]);
    const strip = new Mesh(sheet(4, [0, -1, 0, 1, 1, -1, 1, 1], [0, 1, 2, 2, 1, 3]), glow(true));
    const beam = new Mesh(sheet(3, [0.75, 0, 0.5, 0, 0, 0], [0, 1, 2]), glow(false));
    mesh.castShadow = true;
    for (const m of [strip, beam]) { m.material.uniforms.day.value = light ? 1 : 0; m.material.blending = light ? NormalBlending : AdditiveBlending; }
    strip.frustumCulled = beam.frustumCulled = false;
    const tag = document.createElement("a");
    tag.className = "tag";
    labels.append(tag);
    group.add(mesh);
    scene.add(strip, beam);
    return { mesh, side, cap, strip, beam, tag, a: new Vector3(0, FLOOR, 0), b: new Vector3(0, FLOOR + 0.1, 0), va: new Vector3(), vb: new Vector3(), ta: new Vector3(), tb: new Vector3(), lit: 0, on: false, data: null };
  }
  const band = new Mesh(new TorusGeometry(1, 0.1, 20, 90), new MeshStandardMaterial({ color: "#6a45ff", emissive: "#5a35ff", emissiveIntensity: 1, roughness: 0.35, metalness: 0.3 }));
  band.rotation.x = Math.PI / 2;
  band.castShadow = true;
  group.add(band);
  const tie = { r: 0.6, y: 0, open: 0 };

  // ---- light and lens
  const target = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new Vector2(4, 4), 0.3, 0.7, 0.7);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let data = [], loose = false, count = 0, spin = 0.5, drag = null, hover = -1, focus = 0, focusAt = 0, flash = 0;
  const mouse = new Vector2(9, 9), ease = new Vector2();

  function layout() {
    const n = count, max = Math.max(0.01, ...data.map((d) => Math.abs(d.move ?? 0)));
    const ring = n > 5 ? n - 1 : n; // one in the middle once there are enough
    const inner = n > 9 ? Math.round((n - 1) * 0.32) : 0, outer = ring - inner, wide = inner ? 1.3 : n > 5 ? 1.12 : 0.98; // two rings for a big bundle
    data.forEach((d, i) => {
      const r = rods[i], lift = ((d.move ?? 0) / max) * 0.62;
      if (loose) {
        const gap = Math.min(0.92, 6 / n), x = (i - (n - 1) / 2) * gap, z = n > 14 ? (i % 2 ? 0.3 : -0.3) : 0;
        r.ta.set(x, FLOOR, z);
        r.tb.set(x, FLOOR + 2.5 + lift * 2, z);
      } else {
        const mid = ring < n && i === n - 1, far = i < outer, a = mid ? 0 : (far ? i / outer : (i - outer) / inner + 0.07) * Math.PI * 2, R = mid ? 0 : far ? wide : wide * 0.52, tw = TWIST;
        r.ta.set(Math.cos(a - tw) * R, FLOOR, Math.sin(a - tw) * R);
        r.tb.set(Math.cos(a + tw) * R * 1.1, 2.05 + lift, Math.sin(a + tw) * R * 1.1);
      }
    });
    tie.r = wide * Math.cos(TWIST) + 0.25;
  }

  const tmp = new Vector3(), dir = new Vector3(), side = new Vector3(), pa = new Vector3(), pb = new Vector3();
  const fall = (p, out) => out.copy(p).addScaledVector(LIGHT, (FLOOR + 0.03 - p.y) / LIGHT.y);
  const spring = (p, v, t, dt) => {
    if (calm) { p.copy(t); return; }
    tmp.copy(t).sub(p).multiplyScalar(58 * dt); v.add(tmp).multiplyScalar(Math.exp(-9.5 * dt)); p.addScaledVector(v, dt);
  };

  let W = 1, H = 1, top = 60, ratio = Math.min(devicePixelRatio || 1, 1.75), slow = 0;
  function resize() {
    W = el.clientWidth; H = el.clientHeight;
    if (!W || !H) return;
    renderer.setPixelRatio(ratio); composer.setPixelRatio(ratio);
    renderer.setSize(W, H, false); composer.setSize(W, H);
    camera.aspect = W / H;
    const want = 6.9, wide = W / H > 1.25; // keep the whole bundle in frame
    top = 48;
    camera.fov = 30;
    const byHeight = want / 2 / Math.tan((15 * Math.PI) / 180), byWidth = 6 / 2 / Math.tan((15 * Math.PI) / 180) / camera.aspect;
    camera.userData.dist = Math.max(byHeight, wide ? 0 : byWidth);
    camera.updateProjectionMatrix();
  }

  const draw = (dt = 0) => (light ? renderer.render(scene, camera) : composer.render(dt));
  let seen = true, last = 0, raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!seen || document.hidden || !el.isConnected || !count) { last = now; return; }
    const raw = now - last;
    last = now;
    const dt = Math.min(raf ? raw / 1000 : 0.016, 0.04);
    // a phone that cannot keep up gets fewer pixels, then no bloom
    slow = raw > 45 && raw < 1000 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 25 && !steady) { slow = 0; if (ratio > 0.8) { ratio = Math.max(0.75, ratio * 0.7); resize(); } else bloom.enabled = false; }

    if (!drag) {
      if (loose) spin += (Math.round(spin / (Math.PI * 2)) * Math.PI * 2 - spin) * Math.min(1, dt * 6);
      else if (!calm) spin += dt * 0.22;
    }
    group.rotation.y = spin;
    ease.lerp(mouse.x > 5 ? tmp.set(0, 0, 0) : mouse, Math.min(1, dt * 3));
    const D = camera.userData.dist ?? 11;
    camera.position.set(ease.x * 0.9, 0.95 + ease.y * 0.45, D);
    camera.lookAt(look);

    if (hover < 0 && now - focusAt > 2600 && (!loose || count > 9)) { focus = (focus + 1) % count; focusAt = now; }
    if (hover >= 0) { focus = hover; focusAt = now; }
    flash *= Math.exp(-dt * 1.6);
    group.updateMatrixWorld();

    for (let i = 0; i < rods.length; i++) {
      const r = rods[i], used = i < count;
      r.mesh.visible = r.strip.visible = r.beam.visible = used;
      if (!used) { r.tag.style.opacity = 0; continue; }
      const hot = i === focus && (hover >= 0 || !loose || count > 9);
      r.lit += ((hot ? 1 : 0) - r.lit) * Math.min(1, dt * 7);
      spring(r.a, r.va, r.ta, dt);
      pb.copy(r.tb); pb.y += r.lit * 0.16;
      spring(r.b, r.vb, pb, dt);
      dir.copy(r.b).sub(r.a);
      const len = dir.length();
      r.mesh.position.copy(r.a).addScaledVector(dir, 0.5);
      r.mesh.scale.set(1, len, 1);
      r.mesh.quaternion.setFromUnitVectors(UP, dir.divideScalar(len));
      const p = r.power + r.lit * 0.75 + flash * 1.5;
      r.side.emissiveIntensity = light ? 0.3 + p * 0.2 : 0.5 + p * 0.55;
      if (light) r.cap.color.setRGB(1, 0.72 + p * 0.1, 0.24 + p * 0.1); else r.cap.color.setRGB(1.15 + p * 0.7, 0.66 + p * 0.4, 0.2 + p * 0.14);
      // the light it throws: a sheet through the air and a bar across the floor
      const A = pa.copy(r.a).applyMatrix4(group.matrixWorld), B = pb.copy(r.b).applyMatrix4(group.matrixWorld);
      fall(B, tmp);
      side.set(-(tmp.z - A.z), 0, tmp.x - A.x).normalize().multiplyScalar(0.2);
      const s = r.strip.geometry.attributes.position, y = FLOOR + 0.03 + i * 0.004;
      s.setXYZ(0, A.x - side.x, y, A.z - side.z); s.setXYZ(1, A.x + side.x, y, A.z + side.z);
      s.setXYZ(2, tmp.x - side.x, y, tmp.z - side.z); s.setXYZ(3, tmp.x + side.x, y, tmp.z + side.z);
      s.needsUpdate = true;
      r.strip.material.uniforms.power.value = light ? 0.3 + p * 0.3 : 0.34 + p * 0.5;
      const b = r.beam.geometry.attributes.position;
      b.setXYZ(0, B.x, B.y, B.z); b.setXYZ(1, A.x, A.y, A.z); b.setXYZ(2, tmp.x, y, tmp.z);
      b.needsUpdate = true;
      r.beam.material.uniforms.power.value = light ? 0.05 + r.lit * 0.2 + flash * 0.3 : 0.2 + r.lit * 0.3 + flash * 0.3;
      // name plate
      B.y += 0.2; B.project(camera);
      r.tag.style.opacity = loose && count <= 9 ? 1 : r.lit;
      r.tag.style.transform = `translate(${((B.x + 1) / 2 * W).toFixed(1)}px,${Math.max(top, (1 - B.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%)`;
    }
    tie.open += ((loose ? 1 : 0) - tie.open) * (calm ? 1 : Math.min(1, dt * 5));
    const R = tie.r * (1 + tie.open * 0.7);
    band.scale.set(R, R, 2 - tie.open * 1.1);
    band.position.y = -0.05 + (FLOOR + 0.12) * tie.open;
    band.position.z = tie.open * 1.25;
    band.material.emissiveIntensity = (light ? 0.35 : 0.95) + flash * 3 - tie.open * 0.3;
    warm.intensity = light ? 0 : 16 + flash * 40;
    draw(dt);
  }

  // ---- pointer: drag to turn, hover to pick, tap to open
  const ray = new Raycaster();
  function pick(ev) {
    const box = canvas.getBoundingClientRect();
    mouse.set(((ev.clientX - box.left) / box.width) * 2 - 1, 1 - ((ev.clientY - box.top) / box.height) * 2);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(rods.slice(0, count).map((r) => r.mesh))[0];
    return hit ? rods.findIndex((r) => r.mesh === hit.object) : -1;
  }
  canvas.addEventListener("pointerdown", (ev) => { drag = { x: ev.clientX, spin, moved: 0 }; if (ev.pointerType === "mouse") canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener("pointermove", (ev) => {
    hover = pick(ev);
    if (drag) { drag.moved = Math.max(drag.moved, Math.abs(ev.clientX - drag.x)); if (!loose) spin = drag.spin + (ev.clientX - drag.x) * 0.009; }
    canvas.style.cursor = hover >= 0 ? "pointer" : loose ? "default" : drag ? "grabbing" : "grab";
  });
  canvas.addEventListener("pointerup", (ev) => {
    const i = pick(ev), tap = drag && drag.moved < 6;
    drag = null;
    if (tap && i >= 0) location.hash = rods[i].tag.getAttribute("href");
  });
  const leave = () => { drag = null; hover = -1; mouse.set(9, 9); };
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("pointercancel", leave);
  canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());

  new ResizeObserver(resize).observe(el);
  new IntersectionObserver((es) => (seen = es.at(-1).isIntersecting)).observe(el);
  raf = requestAnimationFrame(frame);

  return {
    el,
    /** list: [{ ticker, move, text, dir }]; move is today's change as a fraction, or null */
    set(list, isLoose) {
      const key = JSON.stringify(list) + isLoose;
      if (key === this.key) return;
      this.key = key;
      while (rods.length < list.length) rods.push(makeRod());
      const max = Math.max(0.01, ...list.map((d) => Math.abs(d.move ?? 0)));
      list.forEach((d, i) => {
        const r = rods[i];
        r.power = 0.5 + ((d.move ?? 0) / max) * 0.3;
        r.tag.href = `#/s/${d.ticker}`;
        r.tag.innerHTML = `${d.logo ?? ""}<b>${d.ticker}</b><span class="${d.dir}">${d.text}</span>`;
        if (i >= count) { r.a.copy(r.ta); r.b.copy(r.ta); }
      });
      data = list; count = list.length; loose = isLoose; focus %= count;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `A bundle of ${count} glowing rods, one per stock. Taller rods rose today: ${list.map((d) => `${d.ticker} ${d.text}`).join(", ")}.`);
      layout();
    },
    pulse() { flash = 1; },
    /** Day is drawn straight onto the page; night is a lit room with bloom. */
    theme(day) {
      light = day;
      scene.background = day ? null : new Color(ROOM);
      scene.fog = day ? null : new Fog(ROOM, 12, 24);
      scene.environmentIntensity = day ? 0.95 : 0.22;
      floor.visible = key.visible = !day;
      ground.visible = sun.visible = renderer.shadowMap.enabled = day;
      for (const r of rods) for (const m of [r.strip, r.beam]) { m.material.uniforms.day.value = day ? 1 : 0; m.material.blending = day ? NormalBlending : AdditiveBlending; }
      scene.traverse((o) => { for (const m of [o.material].flat()) if (m) m.needsUpdate = true; });
      if (count && W > 1) draw();
    },
    resize,
  };
}
