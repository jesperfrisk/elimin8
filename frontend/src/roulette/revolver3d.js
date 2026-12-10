import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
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

const BARREL_END = 5.3; // muzzle of the 6½" barrel
const BORE_Y = 0.5; // barrel axis = the top chamber when the cylinder is closed
const CYLINDER_R = 0.72;
const CHAMBER_R = 0.4; // distance of each chamber from the cylinder axis
const CARD_X = 9.7;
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

  // ---- lighting: a soft studio environment for real metal reflections, a key light,
  // a lime rim, and a flash for the shot ----
  renderer.toneMapping = ACESFilmicToneMapping;
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;
  scene.add(new HemisphereLight(0xb9c8bd, 0x0b110e, 0.5));
  const key = new DirectionalLight(0xffffff, 2.6);
  key.position.set(3, 6, 7);
  scene.add(key);
  const rim = new DirectionalLight(0xc5f578, 2.0);
  rim.position.set(-6, 3, -5);
  scene.add(rim);
  const flashLight = new PointLight(0xffa66a, 0, 14, 2);
  flashLight.position.set(BARREL_END + 0.6, BORE_Y, 0.5);
  scene.add(flashLight);

  // ---- materials ----
  // Deep blued steel, a case-hardened hammer and trigger, lacquered Goncalo Alves grips.
  const steel = mat(new MeshStandardMaterial({ color: 0x343c45, metalness: 0.9, roughness: 0.27 }));
  const dark = mat(new MeshStandardMaterial({ color: 0x1b2024, metalness: 0.6, roughness: 0.45 }));
  const caseHardened = mat(new MeshStandardMaterial({ color: 0x8a7f6c, metalness: 0.9, roughness: 0.3 }));
  const lime = mat(new MeshStandardMaterial({ color: 0xc5f578, emissive: 0xc5f578, emissiveIntensity: 0.75, roughness: 0.45, toneMapped: false }));
  const wood = mat(new MeshPhysicalMaterial({ color: 0x5a2a16, roughness: 0.55, clearcoat: 0.7, clearcoatRoughness: 0.18 }));
  const brass = mat(new MeshStandardMaterial({ color: 0xd8b25f, metalness: 1, roughness: 0.25 }));
  const hole = mat(new MeshBasicMaterial({ color: 0x04070a }));
  const add = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geo(geometry), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ---- the revolver; the muzzle points along +x, the side faces +z ----
  // Modelled on a S&W Model 29 (.44 Magnum), a heavy N-frame: the frame (with its
  // window for the cylinder and the grip frame) is one extruded outline, the barrel
  // lines up with the top chamber, and thick wooden target grips wrap the grip frame.
  const extrude = (shape, depth, bevel = 0.03) =>
    new ExtrudeGeometry(shape, {
      depth,
      curveSegments: 18,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
    }).translate(0, 0, -depth / 2);
  const CYLINDER_Y = BORE_Y - CHAMBER_R; // the cylinder's axis

  const gun = new Group();
  scene.add(gun);

  const FRAME_DEPTH = 0.8;
  const FRAME_BEVEL = 0.05;
  const FRAME_FACE = FRAME_DEPTH / 2 + FRAME_BEVEL;
  const frameShape = new Shape();
  frameShape.moveTo(1.36, 1.04); // top strap, at the barrel
  frameShape.lineTo(1.36, 0.0);
  frameShape.quadraticCurveTo(1.36, -0.72, 0.9, -0.8);
  frameShape.lineTo(-0.12, -0.84); // under the cylinder to the trigger guard
  frameShape.quadraticCurveTo(-0.42, -0.86, -0.5, -1.12); // front strap of the grip
  frameShape.quadraticCurveTo(-0.6, -1.65, -0.66, -2.02); // slight waist where the fingers go
  frameShape.bezierCurveTo(-0.46, -2.3, -0.44, -2.84, -0.96, -2.96); // the rounded knob at the butt
  frameShape.bezierCurveTo(-1.48, -3.06, -1.92, -2.72, -1.8, -2.22);
  frameShape.quadraticCurveTo(-1.7, -1.4, -1.36, -0.6); // back strap
  frameShape.quadraticCurveTo(-1.16, -0.1, -1.12, 0.36); // the hump behind the hammer
  frameShape.quadraticCurveTo(-1.06, 0.86, -0.7, 1.04);
  frameShape.lineTo(1.36, 1.04);
  const cylinderWindow = new Path();
  const windowBottom = CYLINDER_Y - CYLINDER_R - 0.05;
  const windowTop = CYLINDER_Y + CYLINDER_R + 0.05;
  cylinderWindow.moveTo(-0.52, windowBottom);
  cylinderWindow.lineTo(0.92, windowBottom);
  cylinderWindow.lineTo(0.92, windowTop);
  cylinderWindow.lineTo(-0.52, windowTop);
  cylinderWindow.lineTo(-0.52, windowBottom);
  frameShape.holes.push(cylinderWindow);
  add(gun, extrude(frameShape, FRAME_DEPTH, FRAME_BEVEL), steel);

  // Thick, lacquered wooden target grips that fill the hand and end in a round butt.
  const gripPanel = new Shape();
  gripPanel.moveTo(-0.58, -1.02);
  gripPanel.quadraticCurveTo(-0.68, -1.65, -0.74, -2.02);
  gripPanel.bezierCurveTo(-0.58, -2.3, -0.58, -2.76, -0.97, -2.86);
  gripPanel.bezierCurveTo(-1.42, -2.96, -1.82, -2.66, -1.7, -2.22);
  gripPanel.quadraticCurveTo(-1.6, -1.4, -1.28, -0.74);
  gripPanel.quadraticCurveTo(-0.94, -0.66, -0.58, -1.02);
  const GRIP_DEPTH = 1.1;
  const GRIP_BEVEL = 0.12;
  add(gun, extrude(gripPanel, GRIP_DEPTH, GRIP_BEVEL), wood);
  const GRIP_FACE = GRIP_DEPTH / 2 + GRIP_BEVEL;
  for (const side of [1, -1]) {
    // a lime medallion in each grip, the side-plate screws, the yoke screw
    add(gun, new CylinderGeometry(0.11, 0.11, 0.02, 24).rotateX(Math.PI / 2), lime, -1.16, -1.45, side * (GRIP_FACE - 0.005));
    add(gun, new CylinderGeometry(0.045, 0.045, 0.02, 12).rotateX(Math.PI / 2), dark, -0.76, -0.3, side * (FRAME_FACE + 0.005));
    add(gun, new CylinderGeometry(0.045, 0.045, 0.02, 12).rotateX(Math.PI / 2), dark, 1.12, -0.42, side * (FRAME_FACE + 0.005));
    add(gun, new CylinderGeometry(0.045, 0.045, 0.02, 12).rotateX(Math.PI / 2), dark, -0.2, -1.0, side * (FRAME_FACE + 0.005));
  }
  add(gun, new BoxGeometry(0.26, 0.14, 0.08), caseHardened, -0.72, 0.36, FRAME_FACE + 0.02); // cylinder release latch

  // Model 29: a long 6½" barrel with a flat rib on top, and a SHORT ejector-rod shroud
  // underneath that stops about a third of the way along (not a full-length lug).
  const barrelLength = BARREL_END - 1.3;
  const barrelMid = (BARREL_END + 1.3) / 2;
  add(gun, new CylinderGeometry(0.27, 0.3, barrelLength, 40).rotateZ(Math.PI / 2), steel, barrelMid, BORE_Y, 0);
  add(gun, new CylinderGeometry(0.35, 0.35, 0.14, 40).rotateZ(Math.PI / 2), steel, 1.43, BORE_Y, 0); // shoulder at the frame
  add(gun, new BoxGeometry(barrelLength, 0.16, 0.26), steel, barrelMid, BORE_Y + 0.31, 0); // flat top rib
  const SHROUD_END = 2.95;
  const shroudLength = SHROUD_END - 1.3;
  const shroudMid = (SHROUD_END + 1.3) / 2;
  add(gun, new BoxGeometry(shroudLength, 0.34, 0.34), steel, shroudMid, BORE_Y - 0.22, 0); // web under the barrel
  add(gun, new CylinderGeometry(0.22, 0.22, shroudLength, 32).rotateZ(Math.PI / 2), steel, shroudMid, BORE_Y - 0.4, 0); // shroud
  add(gun, new SphereGeometry(0.22, 24, 16).scale(1.3, 1, 1), steel, SHROUD_END, BORE_Y - 0.4, 0); // its rounded nose
  add(gun, new CylinderGeometry(0.065, 0.065, 0.16, 14).rotateZ(Math.PI / 2), caseHardened, SHROUD_END + 0.32, BORE_Y - 0.4, 0); // ejector rod tip
  add(gun, new CylinderGeometry(0.13, 0.13, 0.02, 24).rotateZ(Math.PI / 2), hole, BARREL_END + 0.005, BORE_Y, 0); // bore
  add(gun, new TorusGeometry(0.2, 0.035, 10, 32).rotateY(Math.PI / 2), steel, BARREL_END - 0.01, BORE_Y, 0); // recessed crown

  // Ramp front sight at the muzzle (lime insert where the real one is red) and the
  // adjustable rear sight block on the top strap.
  const ramp = new Shape();
  ramp.moveTo(0, 0);
  ramp.lineTo(0.7, 0);
  ramp.lineTo(0.7, 0.3);
  ramp.quadraticCurveTo(0.56, 0.32, 0.46, 0.28);
  ramp.quadraticCurveTo(0.22, 0.09, 0, 0.02);
  ramp.lineTo(0, 0);
  add(gun, extrude(ramp, 0.09, 0.015), steel, BARREL_END - 0.74, BORE_Y + 0.38, 0);
  const sightInsert = add(gun, new BoxGeometry(0.22, 0.08, 0.11), lime, BARREL_END - 0.2, BORE_Y + 0.6, 0);
  sightInsert.rotation.z = 0.25;
  add(gun, new BoxGeometry(0.56, 0.12, 0.34), dark, -0.38, 1.15, 0); // rear sight base
  add(gun, new BoxGeometry(0.16, 0.13, 0.12), dark, -0.18, 1.27, 0.11); // the blade, either side of the notch
  add(gun, new BoxGeometry(0.16, 0.13, 0.12), dark, -0.18, 1.27, -0.11);

  // Round trigger guard and a wide, smooth target trigger.
  add(gun, new TorusGeometry(0.4, 0.075, 12, 32, Math.PI).rotateZ(Math.PI), steel, 0.1, -0.84, 0);
  const trigger = add(gun, new TorusGeometry(0.32, 0.065, 10, 18, 1.2), caseHardened, 0.4, -1.0, 0);
  trigger.rotation.z = Math.PI - 0.6;
  trigger.scale.z = 2.6;

  // Wide target hammer, pivoting in the rear of the frame.
  const hammerShape = new Shape();
  hammerShape.moveTo(0.1, -0.12);
  hammerShape.lineTo(0.12, 0.3);
  hammerShape.quadraticCurveTo(0.1, 0.5, -0.05, 0.56);
  hammerShape.lineTo(-0.34, 0.62); // spur
  hammerShape.quadraticCurveTo(-0.47, 0.6, -0.4, 0.5);
  hammerShape.quadraticCurveTo(-0.2, 0.42, -0.14, 0.18);
  hammerShape.lineTo(-0.12, -0.12);
  hammerShape.lineTo(0.1, -0.12);
  const hammer = new Group();
  hammer.position.set(-0.88, 0.6, 0);
  hammer.scale.set(1.2, 1.2, 1.7);
  gun.add(hammer);
  add(hammer, extrude(hammerShape, 0.16, 0.02), caseHardened);
  add(hammer, new BoxGeometry(0.3, 0.06, 0.24), caseHardened, -0.24, 0.6, 0).rotation.z = -0.12; // wide spur

  // The cylinder swings out on a crane below it, about an axis parallel to the barrel.
  // Its centre sits one chamber radius below the bore, so the top chamber fires.
  const crane = new Group();
  crane.position.set(0.2, -0.45, 0);
  gun.add(crane);
  const drum = new Group();
  drum.position.set(0, CYLINDER_Y + 0.45, 0);
  crane.add(drum);
  const spinner = new Group();
  drum.add(spinner);
  add(spinner, new CylinderGeometry(CYLINDER_R, CYLINDER_R, 1.1, 64).rotateZ(Math.PI / 2), steel);
  add(spinner, new CylinderGeometry(CYLINDER_R - 0.1, CYLINDER_R, 0.1, 64).rotateZ(-Math.PI / 2), steel, 0.6, 0, 0); // front chamfer
  add(spinner, new CylinderGeometry(CYLINDER_R - 0.07, CYLINDER_R, 0.06, 64).rotateZ(Math.PI / 2), steel, -0.58, 0, 0); // rear chamfer
  for (let i = 0; i < CHAMBERS; i += 1) {
    const flute = ((i + 0.5) * Math.PI * 2) / CHAMBERS; // flutes between the chambers
    const fluteR = CYLINDER_R - 0.11;
    add(spinner, new CapsuleGeometry(0.12, 0.5, 4, 14).rotateZ(Math.PI / 2), hole, 0.08, fluteR * Math.cos(flute), fluteR * Math.sin(flute));
    const notch = (i * Math.PI * 2) / CHAMBERS; // cylinder-stop notches, in line with the chambers
    const stop = add(spinner, new BoxGeometry(0.14, 0.03, 0.1), hole, -0.32, CYLINDER_R * Math.cos(notch), CYLINDER_R * Math.sin(notch));
    stop.rotation.x = notch;
  }
  add(spinner, new CylinderGeometry(0.17, 0.17, 0.04, 6).rotateZ(Math.PI / 2), caseHardened, -0.66, 0, 0); // extractor star
  const chamberLocal = (i) => {
    const angle = (i * Math.PI * 2) / CHAMBERS;
    return new Vector3(-0.45, CHAMBER_R * Math.cos(angle), CHAMBER_R * Math.sin(angle));
  };
  for (let i = 0; i < CHAMBERS; i += 1) {
    const { y, z } = chamberLocal(i);
    add(spinner, new CylinderGeometry(0.15, 0.15, 0.03, 24).rotateZ(Math.PI / 2), hole, -0.652, y, z);
    add(spinner, new CylinderGeometry(0.15, 0.15, 0.03, 24).rotateZ(Math.PI / 2), hole, 0.652, y, z);
    add(spinner, new TorusGeometry(0.175, 0.02, 8, 28).rotateY(Math.PI / 2), lime, -0.657, y, z);
  }

  // Rounds live in the scene root so they can fall in world space; their start and
  // end positions are computed from the cylinder, so they follow it as it moves.
  const roundGeometry = geo(new CapsuleGeometry(0.13, 0.46, 4, 14).rotateZ(Math.PI / 2));
  const rounds = Array.from({ length: CHAMBERS + 1 }, () => {
    const round = new Mesh(roundGeometry, brass);
    round.visible = false;
    scene.add(round);
    return round;
  });
  const loadedRound = rounds[CHAMBERS];

  // ---- muzzle flash ----
  const flashMaterial = mat(new MeshBasicMaterial({ color: 0xffc178, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
  const flashCone = add(scene, new ConeGeometry(0.5, 1.6, 18).rotateZ(-Math.PI / 2), flashMaterial, BARREL_END + 0.85, BORE_Y, 0);
  const flashCore = add(scene, new SphereGeometry(0.5, 16, 12), flashMaterial, BARREL_END + 0.15, BORE_Y, 0);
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
  const cardMaterial = mat(new MeshBasicMaterial({ map: cardTexture, transparent: true, toneMapped: false }));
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
    const aimPos = new Vector3(4.0, 1.8, Math.max(12, fit(7.9)));
    camera.position.copy(introPos).lerp(aimPos, blend);
    lookAt.set(0.3, 0.2, 0.2).lerp(tmpWorld.set(4.0, 0.35, 0), blend);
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
      scene.environment = null;
      environment.dispose();
      const { memory } = renderer.info;
      // three finishes freeing queued textures inside renderer.dispose(), so count afterwards.
      renderer.dispose();
      stats.lastDisposed = { geometries: memory.geometries, textures: memory.textures };
      renderer.forceContextLoss();
      stats.disposed += 1;
    },
  };
}
