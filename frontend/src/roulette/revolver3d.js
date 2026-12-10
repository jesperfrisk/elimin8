import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  CHAMBERS,
  INTRO_END,
  LOADED_CHAMBER,
  aimState,
  bangState,
  clamp01,
  clickState,
  ease,
  easeOut,
  introState,
  phaseDuration,
} from "./revolverTiming";
import { CARD_H, CARD_W, drawTargetCard, loadCardImage } from "./targetCard";

// The 3D revolver scene, built from primitives (no downloaded model): dark steel
// with lime accents to match the live board. This module is the only place that
// imports three.js, and it is only ever loaded through a dynamic import, so the
// main bundle does not carry it. Everything it creates is released by dispose().

/** Live counters, read by tests: every created scene must be disposed. */
export const stats = { created: 0, disposed: 0, lastDisposed: null };
if (import.meta.env.DEV && typeof window !== "undefined") window.__revolverStats = stats;

const CARD_X = 8.6;
const FOV = 36;
const HOVER = new Vector3(-3, 1.3, 1.3);
const DROP_FALL = 6;

export function createRevolver(canvas, { reduced = false, onLost } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const geometries = [];
  const materials = [];
  const textures = [];
  const track = (list, item) => {
    list.push(item);
    return item;
  };
  const geo = (g) => track(geometries, g);
  const mat = (m) => track(materials, m);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.1, 120);

  // ---- lights: soft sky, a cool key, a lime rim and a flash for the shot ----
  scene.add(new HemisphereLight(0xb9c8bd, 0x0b110e, 1.1));
  const key = new DirectionalLight(0xffffff, 3.2);
  key.position.set(3, 6, 7);
  scene.add(key);
  const rim = new DirectionalLight(0xc5f578, 2.4);
  rim.position.set(-6, 3, -5);
  scene.add(rim);
  const flashLight = new PointLight(0xffa66a, 0, 14, 2);
  flashLight.position.set(5.3, 0.9, 0.5);
  scene.add(flashLight);

  // ---- materials ----
  const steel = mat(new MeshStandardMaterial({ color: 0x5a646c, metalness: 0.55, roughness: 0.4 }));
  const dark = mat(new MeshStandardMaterial({ color: 0x2a3237, metalness: 0.35, roughness: 0.55 }));
  const lime = mat(new MeshStandardMaterial({ color: 0xc5f578, emissive: 0xc5f578, emissiveIntensity: 0.75, roughness: 0.45 }));
  const brass = mat(new MeshStandardMaterial({ color: 0xd8b25f, metalness: 0.8, roughness: 0.32 }));
  const hole = mat(new MeshBasicMaterial({ color: 0x04070a }));
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geo(geometry), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ---- the revolver; the muzzle points along +x ----
  const gun = new Group();
  scene.add(gun);
  add(gun, new BoxGeometry(0.65, 1.3, 0.7), steel, -0.78, 0.35, 0); // rear of the frame
  add(gun, new BoxGeometry(0.65, 1.0, 0.7), steel, 1.18, 0.2, 0); // front of the frame
  add(gun, new BoxGeometry(2.6, 0.3, 0.7), steel, 0.2, 0.82, 0); // top strap
  add(gun, new BoxGeometry(1.4, 0.3, 0.7), steel, 0.2, -0.55, 0); // under the cylinder
  const barrel = add(gun, new CylinderGeometry(0.24, 0.24, 3.4, 28).rotateZ(Math.PI / 2), steel, 3.1, 0.82, 0);
  barrel.name = "barrel";
  add(gun, new TorusGeometry(0.25, 0.035, 8, 28).rotateY(Math.PI / 2), lime, 4.8, 0.82, 0); // muzzle ring
  add(gun, new BoxGeometry(3.0, 0.04, 0.1), lime, 3.1, 1.07, 0); // lime stripe on the rib
  add(gun, new BoxGeometry(0.12, 0.18, 0.08), dark, 4.5, 1.14, 0); // front sight
  const grip = add(gun, new BoxGeometry(0.85, 2.0, 0.66), dark, -1.2, -0.95, 0);
  grip.rotation.z = -0.3;
  add(gun, new TorusGeometry(0.42, 0.05, 8, 24, Math.PI).rotateZ(Math.PI), steel, -0.15, -0.4, 0); // trigger guard
  add(gun, new BoxGeometry(0.1, 0.34, 0.12), dark, -0.2, -0.28, 0).rotation.z = 0.3; // trigger
  const hammer = new Group();
  hammer.position.set(-1.0, 0.95, 0);
  gun.add(hammer);
  add(hammer, new BoxGeometry(0.26, 0.6, 0.2), dark, -0.04, 0.28, 0);
  add(hammer, new BoxGeometry(0.34, 0.1, 0.22), lime, -0.1, 0.6, 0); // spur

  // The cylinder swings out on a crane below it, about an axis parallel to the barrel.
  const crane = new Group();
  crane.position.set(0.2, -0.45, 0);
  gun.add(crane);
  const drum = new Group();
  drum.position.set(0, 0.55, 0);
  crane.add(drum);
  const spinner = new Group();
  drum.add(spinner);
  add(spinner, new CylinderGeometry(0.6, 0.6, 1.3, 44).rotateZ(Math.PI / 2), steel);
  const chamberLocal = (i) => {
    const angle = (i * Math.PI * 2) / CHAMBERS;
    return new Vector3(-0.45, 0.34 * Math.cos(angle), 0.34 * Math.sin(angle));
  };
  for (let i = 0; i < CHAMBERS; i += 1) {
    const { y, z } = chamberLocal(i);
    add(spinner, new CylinderGeometry(0.13, 0.13, 0.03, 20).rotateZ(Math.PI / 2), hole, -0.652, y, z);
    add(spinner, new CylinderGeometry(0.13, 0.13, 0.03, 20).rotateZ(Math.PI / 2), hole, 0.652, y, z);
    add(spinner, new TorusGeometry(0.155, 0.018, 8, 24).rotateY(Math.PI / 2), lime, -0.657, y, z);
  }

  // Rounds live in the scene root so they can fall in world space; their start and
  // end positions are computed from the cylinder, so they follow it as it moves.
  const roundGeometry = geo(new CapsuleGeometry(0.11, 0.42, 4, 12).rotateZ(Math.PI / 2));
  const rounds = Array.from({ length: CHAMBERS + 1 }, () => {
    const round = new Mesh(roundGeometry, brass);
    round.visible = false;
    scene.add(round);
    return round;
  });
  const loadedRound = rounds[CHAMBERS];

  // ---- muzzle flash ----
  const flashMaterial = mat(new MeshBasicMaterial({ color: 0xffc178, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
  const flashCone = add(scene, new ConeGeometry(0.5, 1.6, 18).rotateZ(-Math.PI / 2), flashMaterial, 5.7, 0.82, 0);
  const flashCore = add(scene, new SphereGeometry(0.5, 16, 12), flashMaterial, 4.95, 0.82, 0);
  flashCone.visible = false;
  flashCore.visible = false;

  // ---- the target card ----
  const cardCanvas = document.createElement("canvas");
  cardCanvas.width = CARD_W;
  cardCanvas.height = CARD_H;
  const cardContext = cardCanvas.getContext("2d");
  const cardTexture = track(textures, new CanvasTexture(cardCanvas));
  cardTexture.colorSpace = SRGBColorSpace;
  cardTexture.anisotropy = 4;
  const cardMaterial = mat(new MeshBasicMaterial({ map: cardTexture, transparent: true }));
  const card = add(scene, new PlaneGeometry(2.6, 3.4), cardMaterial, CARD_X, 0.9, 0);
  card.rotation.y = 0.15;
  card.visible = false;

  // ---- state ----
  let phase = "intro";
  let phaseStart = performance.now();
  let lastFrame = phaseStart;
  let spinAngle = INTRO_END.spin;
  let target = null;
  let image = null;
  let marked = false;
  let dirty = true;
  let frames = 0;
  let raf = 0;
  let disposed = false;
  let motionReduced = reduced;
  let flashValue = 0;
  let hammerValue = 0;
  let cameraBlend = 0;
  let swingValue = 0;
  let aspect = 16 / 9;

  const redrawCard = () => {
    drawTargetCard(cardContext, { target, image, marked });
    cardTexture.needsUpdate = true;
    dirty = true;
  };
  redrawCard();

  const tmpQuat = new Quaternion();
  const tmpAxis = new Vector3();
  const tmpWorld = new Vector3();
  const tmpFront = new Vector3();
  const tmpHover = new Vector3();
  const lookAt = new Vector3();
  const chamberWorld = (i, out) => spinner.localToWorld(out.copy(chamberLocal(i)));

  function placeRounds(intro) {
    spinner.getWorldQuaternion(tmpQuat);
    tmpAxis.set(-1, 0, 0).applyQuaternion(tmpQuat); // world direction out of the back of the cylinder
    for (let i = 0; i < CHAMBERS; i += 1) {
      const d = intro.drop[i];
      const round = rounds[i];
      round.visible = d < 1;
      if (d >= 1) continue;
      const slide = Math.min(d / 0.4, 1);
      const fall = d > 0.4 ? Math.pow((d - 0.4) / 0.6, 2) * DROP_FALL : 0;
      chamberWorld(i, tmpWorld).addScaledVector(tmpAxis, slide * 1.4);
      tmpWorld.y -= fall;
      round.position.copy(tmpWorld);
      round.quaternion.copy(tmpQuat);
      round.scale.setScalar(1 - clamp01((d - 0.75) / 0.25));
    }
    loadedRound.visible = intro.loadShown;
    if (intro.loadShown) {
      chamberWorld(LOADED_CHAMBER, tmpWorld);
      tmpFront.copy(tmpWorld).addScaledVector(tmpAxis, 1.2);
      tmpHover.copy(HOVER);
      if (intro.load < 0.6) loadedRound.position.copy(tmpHover).lerp(tmpFront, ease(intro.load / 0.6));
      else loadedRound.position.copy(tmpFront).lerp(tmpWorld, ease((intro.load - 0.6) / 0.4));
      loadedRound.quaternion.copy(tmpQuat);
    }
  }

  function placeCamera(blend) {
    const tan = Math.tan((FOV * Math.PI) / 360);
    const fit = (half) => half / (tan * Math.min(aspect, 2.2));
    const introScale = Math.max(1, 1.5 / aspect);
    const introPos = new Vector3(-3.4, 2.2, 4.4).multiplyScalar(introScale);
    const aimPos = new Vector3(3.4, 1.8, Math.max(11, fit(7.2)));
    camera.position.copy(introPos).lerp(aimPos, blend);
    lookAt.set(0.3, 0.2, 0.2).lerp(tmpWorld.set(3.4, 0.7, 0), blend);
    camera.lookAt(lookAt);
  }

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    const t = Math.max(0, now - phaseStart);
    let intro = INTRO_END;
    let aim = { appear: 0, camera: 0, spinSpeed: 0 };
    let shot = { hammer: 0, flash: 0, kick: 0, shake: 0, marked: false };
    if (phase === "intro") {
      intro = motionReduced ? INTRO_END : introState(t);
      spinAngle = intro.spin;
    } else if (phase === "aim") {
      aim = aimState(t, motionReduced);
      spinAngle += aim.spinSpeed * dt;
    } else {
      aim = { appear: 1, camera: 1, spinSpeed: 0 };
      shot = phase === "click" ? clickState(t, motionReduced) : bangState(t, motionReduced);
    }
    // Reduced motion draws one still frame per phase and then stops rendering.
    const settled = motionReduced && t > phaseDuration(phase, true) + 50;
    if (settled && !dirty) return;

    crane.rotation.x = intro.swing * 1.25;
    spinner.rotation.x = spinAngle;
    hammer.rotation.z = 0.75 * (1 - shot.hammer);
    gun.position.x = -shot.kick * 0.3;
    gun.rotation.z = 0.05 * aim.camera + shot.kick * 0.28;
    scene.updateMatrixWorld(true);
    placeRounds(intro);

    card.visible = aim.appear > 0.001;
    cardMaterial.opacity = aim.appear;
    card.scale.setScalar(0.6 + 0.4 * aim.appear);
    card.rotation.z = shot.shake * 0.12;
    card.position.x = CARD_X + (shot.marked ? 0.25 * easeOut(clamp01((t - 60) / 300)) : 0);
    if (shot.marked !== marked) {
      marked = shot.marked;
      redrawCard();
    }

    const flashing = shot.flash > 0.01;
    flashCone.visible = flashing;
    flashCore.visible = flashing;
    flashMaterial.opacity = shot.flash;
    flashCone.scale.setScalar(0.6 + shot.flash);
    flashLight.intensity = shot.flash * 90;

    placeCamera(aim.camera);
    swingValue = intro.swing;
    flashValue = shot.flash;
    hammerValue = shot.hammer;
    cameraBlend = aim.camera;
    renderer.render(scene, camera);
    dirty = false;
    frames += 1;
  }

  const onContextLost = (event) => {
    event.preventDefault();
    onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  resize();
  raf = requestAnimationFrame(frame);
  stats.created += 1;

  return {
    setPhase(next) {
      phase = next;
      phaseStart = performance.now();
      if (next !== "bang" && marked) {
        marked = false;
        redrawCard();
      }
      dirty = true;
    },
    setTarget(next) {
      target = next;
      image = null;
      marked = false;
      redrawCard();
      const url = next?.photoUrl;
      if (url) {
        loadCardImage(url).then((loaded) => {
          if (!disposed && target === next && loaded) {
            image = loaded;
            redrawCard();
          }
        });
      }
    },
    setReduced(value) {
      motionReduced = value;
      dirty = true;
    },
    resize,
    /** For tests and the preview page. */
    getState: () => ({
      phase,
      reduced: motionReduced,
      spinAngle,
      swing: swingValue,
      flash: flashValue,
      hammer: hammerValue,
      camera: cameraBlend,
      marked,
      frames,
      canvas: { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight },
    }),
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      const { memory } = renderer.info;
      // three finishes freeing queued textures inside renderer.dispose(), so count afterwards.
      renderer.dispose();
      stats.lastDisposed = { geometries: memory.geometries, textures: memory.textures };
      renderer.forceContextLoss();
      stats.disposed += 1;
    },
  };
}
