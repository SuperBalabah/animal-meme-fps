import * as THREE from 'three';
import { CharacterId, getCharacterById } from '../data/characters';
import {
  addToonOutline,
  createFaceDecalTexture,
  toyMat,
} from '../engine/StylizedMaterials';

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  updateHealthBar: (hp: number, maxHp: number) => void;
  setFlash: (active: boolean) => void;
  animate: (dt: number, hSpeed: number, phaseSeed: number) => void;
  dispose: () => void;
}

export interface FirstPersonHandsRig {
  root: THREE.Group;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
}

function createNameplateSprite(label: string, accent: string): {
  sprite: THREE.Sprite;
  updateHp: (hp: number, maxHp: number) => void;
  dispose: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 76;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastHp = -1;
  const updateHp = (hp: number, maxHp: number) => {
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const bucket = Math.round(ratio * 100);
    if (bucket === lastHp) return;
    lastHp = bucket;

    ctx.clearRect(0, 0, 256, 76);
    ctx.fillStyle = 'rgba(24, 28, 42, 0.86)';
    ctx.beginPath();
    ctx.roundRect(14, 4, 228, 40, 20);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 24);

    ctx.fillStyle = 'rgba(18, 22, 32, 0.85)';
    ctx.beginPath();
    ctx.roundRect(36, 50, 184, 15, 8);
    ctx.fill();

    ctx.fillStyle = ratio > 0.5 ? '#2ec4b6' : ratio > 0.25 ? '#ffd43b' : '#ff5a5f';
    if (ratio > 0.01) {
      ctx.beginPath();
      ctx.roundRect(39, 53, Math.max(8, 178 * ratio), 9, 5);
      ctx.fill();
    }
    texture.needsUpdate = true;
  };

  updateHp(100, 100);

  const mat = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.56, 0.46, 1);
  sprite.position.set(0, 2.16, 0);
  sprite.renderOrder = 5;

  return {
    sprite,
    updateHp,
    dispose: () => {
      texture.dispose();
      mat.dispose();
    },
  };
}

/** Curved front decal sticker holding each character's crisp cartoon face texture! */
function addFaceDecal(
  head: THREE.Group,
  charId: CharacterId,
  radius: number,
  zOffset = 0,
  yOffset = 0,
  scaleX = 1.0,
  scaleY = 1.0,
  scaleZ = 1.0
): void {
  const tex = createFaceDecalTexture(charId);
  const decalMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  // phi centered at +PI/2 faces +Z directly in Three.js SphereGeometry (u=0..1 left->right).
  const patchGeo = new THREE.SphereGeometry(
    radius + 0.01,
    18,
    14,
    Math.PI * 0.23,
    Math.PI * 0.54,
    Math.PI * 0.24,
    Math.PI * 0.52
  );
  const patch = new THREE.Mesh(patchGeo, decalMat);
  patch.position.set(0, yOffset, zOffset);
  patch.scale.set(scaleX, scaleY, scaleZ);
  head.add(patch);
}

export function buildCharacterRig(
  charId: CharacterId,
  displayName?: string,
  showHudTag = true
): CharacterRig {
  const cfg = getCharacterById(charId);
  const root = new THREE.Group();
  root.name = `Char_${charId}`;

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const head = new THREE.Group();
  head.position.set(0, 1.34, 0);
  bodyPivot.add(head);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.41, 0.94, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.41, 0.94, 0);
  bodyPivot.add(leftArm, rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.17, 0.44, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.17, 0.44, 0);
  bodyPivot.add(leftLeg, rightLeg);

  const bodyMat = toyMat(cfg.bodyColor, { roughness: charId === 'leather_ceo' ? 0.36 : 0.62, metalness: charId === 'leather_ceo' ? 0.16 : 0.04 });
  const handMat = toyMat(cfg.handColor, { roughness: 0.64 });
  const sleeveMat = toyMat(cfg.sleeveColor, { roughness: charId === 'leather_ceo' ? 0.36 : 0.65, metalness: charId === 'leather_ceo' ? 0.16 : 0.04 });
  const accentMat = toyMat(cfg.accentColor, { roughness: 0.52 });
  const darkMat = toyMat('#21252e', { roughness: 0.58 });
  const shoeSoleMat = toyMat('#f6f3ee', { roughness: 0.72 });

  // Soft chibi vinyl-toy torso (slightly pear-shaped & cozy!)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.29, 0.32, 10, 18), bodyMat);
  torso.position.set(0, 0.76, 0);
  torso.scale.set(1.04, 1.0, 0.92);
  torso.castShadow = true;
  torso.receiveShadow = true;
  addToonOutline(torso, 1.045);
  bodyPivot.add(torso);

  // Cute chunky rounded toy sneakers with cream sole rims
  const legMat =
    charId === 'leather_ceo'
      ? toyMat('#252a33', { roughness: 0.58 })
      : charId === 'rb_bangs'
      ? toyMat('#2c3c5c', { roughness: 0.7 })
      : charId === 'panda'
      ? darkMat
      : charId === 'capybara'
      ? bodyMat
      : toyMat('#4d5742', { roughness: 0.75 });

  const makeLeg = (g: THREE.Group) => {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 8, 12), legMat);
    leg.position.set(0, -0.2, 0);
    leg.castShadow = true;
    addToonOutline(leg, 1.055);
    g.add(leg);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.1, 8, 12), darkMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.37, 0.055);
    shoe.scale.set(1.02, 1.0, 0.85);
    shoe.castShadow = true;
    addToonOutline(shoe, 1.055);
    g.add(shoe);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.04, 0.26), shoeSoleMat);
    sole.position.set(0, -0.43, 0.05);
    g.add(sole);
  };
  makeLeg(leftLeg);
  makeLeg(rightLeg);

  const makeArm = (g: THREE.Group) => {
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.19, 8, 12), sleeveMat);
    sleeve.position.set(0, -0.14, 0);
    sleeve.castShadow = true;
    addToonOutline(sleeve, 1.055);
    g.add(sleeve);

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), handMat);
    paw.position.set(0, -0.32, 0.02);
    paw.castShadow = true;
    addToonOutline(paw, 1.055);
    g.add(paw);
  };
  makeArm(leftArm);
  makeArm(rightArm);

  // Character-specific designer vinyl-toy sculpts!
  if (charId === 'sheep') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 1.04);
    head.add(headMesh);

    // Rich fluffy cloud-wool collar tufts
    const tuftGeo = new THREE.SphereGeometry(0.17, 12, 10);
    const tuftCoords: Array<[number, number, number, number]> = [
      [-0.22, 0.9, 0.14, 1.0], [0.22, 0.9, 0.14, 1.0], [0, 0.88, -0.22, 1.15],
      [-0.2, 0.66, -0.18, 0.95], [0.2, 0.66, -0.18, 0.95], [0, 0.62, -0.22, 1.0],
    ];
    tuftCoords.forEach(([x, y, z, s]) => {
      const tuft = new THREE.Mesh(tuftGeo, bodyMat);
      tuft.position.set(x, y, z);
      tuft.scale.setScalar(s);
      tuft.castShadow = true;
      addToonOutline(tuft, 1.05);
      bodyPivot.add(tuft);
    });

    // Cute fluffy crown puff on head
    [
      [0, 0.29, 0.02, 1.05], [-0.14, 0.25, 0.06, 0.72], [0.14, 0.25, 0.06, 0.72],
    ].forEach(([x, y, z, s]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), bodyMat);
      puff.position.set(x, y, z);
      puff.scale.setScalar(s);
      addToonOutline(puff, 1.05);
      head.add(puff);
    });

    // Olive tactical bandana with knot
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.08, 10, 20), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 1.06, 0);
    addToonOutline(scarf, 1.06);
    bodyPivot.add(scarf);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 8), accentMat);
    knot.position.set(0, 0.96, 0.31);
    knot.rotation.x = 0.6;
    addToonOutline(knot, 1.06);
    bodyPivot.add(knot);

    // Cream spiral sheep horns
    const hornMat = toyMat('#e3c99b', { roughness: 0.56 });
    [-1, 1].forEach((side) => {
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.048, 8, 16, Math.PI * 1.3), hornMat);
      horn.position.set(side * 0.27, 0.17, -0.02);
      horn.rotation.y = side * (Math.PI / 2);
      horn.rotation.z = side > 0 ? -0.4 : 0.4;
      addToonOutline(horn, 1.07);
      head.add(horn);
    });

    // Warm cream face patch + crisp decal hugging exact ellipsoid scale
    const faceBase = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), toyMat('#f2e2ca', { roughness: 0.66 }));
    faceBase.scale.set(1.06, 0.92, 0.62);
    faceBase.position.set(0, -0.01, 0.195);
    head.add(faceBase);
    addFaceDecal(head, 'sheep', 0.232, 0.195, -0.01, 1.06, 0.92, 0.63);
  } else if (charId === 'capybara') {
    // Smooth rounded loaf capybara head (no more boxy cube!)
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), bodyMat);
    headMesh.scale.set(1.05, 0.92, 1.15);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 1.042);
    head.add(headMesh);

    const snout = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.18, 10, 14), toyMat('#855b38', { roughness: 0.65 }));
    snout.rotation.z = Math.PI / 2;
    snout.position.set(0, -0.06, 0.27);
    snout.scale.set(0.88, 1.0, 0.85);
    addToonOutline(snout, 1.045);
    head.add(snout);

    [-0.22, 0.22].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), toyMat('#784f2f', { roughness: 0.68 }));
      ear.position.set(x, 0.22, -0.1);
      addToonOutline(ear, 1.06);
      head.add(ear);
    });

    // Folded white bath towel with cute blue stripe + TINY YUZU ORANGE ON TOP!
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.26), toyMat('#fbfcfe', { roughness: 0.88 }));
    towel.position.set(0, 0.3, 0.02);
    towel.castShadow = true;
    addToonOutline(towel, 1.06);
    head.add(towel);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.032, 0.27), toyMat('#7fb3d5', { roughness: 0.72 }));
    stripe.position.set(0, 0.3, 0.02);
    head.add(stripe);
    const yuzu = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), toyMat('#ffb703', { roughness: 0.45 }));
    yuzu.scale.set(1.08, 0.88, 1.08);
    yuzu.position.set(0, 0.43, 0.02);
    addToonOutline(yuzu, 1.07);
    head.add(yuzu);
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.08, 6), toyMat('#52b788', { roughness: 0.6 }));
    leaf.position.set(0.05, 0.52, 0.02);
    leaf.rotation.z = -0.8;
    head.add(leaf);

    addFaceDecal(head, 'capybara', 0.324, 0.03, 0.0, 1.05, 0.92, 1.18);
  } else if (charId === 'panda') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.335, 18, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 1.04);
    head.add(headMesh);

    [-0.25, 0.25].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), darkMat);
      ear.position.set(x, 0.25, -0.02);
      ear.castShadow = true;
      addToonOutline(ear, 1.06);
      head.add(ear);
    });

    // Dark chest fur harness + mint crossbody tactical pouch!
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.22, 16), darkMat);
    chest.position.set(0, 0.92, 0);
    bodyPivot.add(chest);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.032, 6, 18), accentMat);
    strap.position.set(0, 0.78, 0);
    strap.rotation.set(0.45, 0.2, 0.8);
    bodyPivot.add(strap);
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.16), accentMat);
    pouch.position.set(0.12, 0.59, 0.28);
    addToonOutline(pouch, 1.07);
    bodyPivot.add(pouch);

    addFaceDecal(head, 'panda', 0.338, 0, 0, 1.0, 1.0, 1.0);
  } else if (charId === 'rb_bangs') {
    // Retro burgundy stage shirt torso with collar & crisp buttons
    torso.material = sleeveMat;
    const collarL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.08), toyMat('#faf0e6', { roughness: 0.7 }));
    collarL.position.set(-0.1, 1.07, 0.24);
    collarL.rotation.z = -0.38;
    const collarR = collarL.clone();
    collarR.position.x = 0.1;
    collarR.rotation.z = 0.38;
    bodyPivot.add(collarL, collarR);
    [0.88, 0.72].forEach((by) => {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), toyMat('#ffd43b', { roughness: 0.3, metalness: 0.65 }));
      btn.position.set(0, by, 0.27);
      bodyPivot.add(btn);
    });

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.305, 18, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 1.04);
    head.add(headMesh);

    const hairMat = toyMat('#1a1820', { roughness: 0.42, metalness: 0.12 });
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.322, 16, 12), hairMat);
    hairBack.position.set(0, 0.06, -0.04);
    addToonOutline(hairBack, 1.04);
    head.add(hairBack);

    // Signature glossy oversized diagonal bangs covering the left eye!
    const bangsMain = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 8, 12), hairMat);
    bangsMain.position.set(0.08, 0.16, 0.22);
    bangsMain.rotation.z = 1.12;
    bangsMain.rotation.y = 0.14;
    bangsMain.castShadow = true;
    addToonOutline(bangsMain, 1.055);
    head.add(bangsMain);

    const bangsSweep = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.46, 8), hairMat);
    bangsSweep.position.set(0.21, 0.03, 0.24);
    bangsSweep.rotation.z = -2.28;
    bangsSweep.rotation.x = 0.28;
    addToonOutline(bangsSweep, 1.06);
    head.add(bangsSweep);

    addFaceDecal(head, 'rb_bangs', 0.308, 0, 0, 1.0, 1.0, 1.0);
  } else {
    // leather_ceo: iconic satin-sheen black biker leather jacket + silver hair + glasses + green pin!
    const metalMat = toyMat('#dce2ea', { roughness: 0.22, metalness: 0.88, bump: false });
    const jacketZip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.56, 0.04), metalMat);
    jacketZip.position.set(0, 0.77, 0.275);
    bodyPivot.add(jacketZip);
    const pocketZip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.024, 0.03), metalMat);
    pocketZip.position.set(-0.14, 0.74, 0.265);
    pocketZip.rotation.z = 0.28;
    bodyPivot.add(pocketZip);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.068, 8, 18), darkMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.06, 0);
    addToonOutline(collar, 1.05);
    bodyPivot.add(collar);
    // Tiny iconic green chip lapel pin
    const pin = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.025), accentMat);
    pin.position.set(0.14, 0.88, 0.27);
    bodyPivot.add(pin);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.305, 18, 14), handMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 1.04);
    head.add(headMesh);

    // Swept silver-gray executive hair
    const silverHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.322, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      toyMat('#bec5cf', { roughness: 0.48 })
    );
    silverHair.position.set(0, 0.035, -0.02);
    addToonOutline(silverHair, 1.04);
    head.add(silverHair);

    // Crisp modern rectangular glasses with subtle sky sheen
    const frameMat = toyMat('#252a34', { roughness: 0.28, metalness: 0.85, bump: false });
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#d8f0ff',
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.25,
    });
    [-0.11, 0.11].forEach((x) => {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.024), frameMat);
      frame.position.set(x, 0.02, 0.305);
      head.add(frame);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.072, 0.028), lensMat);
      lens.position.set(x, 0.02, 0.308);
      head.add(lens);
    });
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.024), frameMat);
    bridge.position.set(0, 0.03, 0.306);
    head.add(bridge);

    addFaceDecal(head, 'leather_ceo', 0.308, 0, 0, 1.0, 1.0, 1.0);
  }

  // Nameplate + HP bar overhead
  const tag = showHudTag ? createNameplateSprite(displayName ?? cfg.name, cfg.accentColor) : null;
  if (tag) root.add(tag.sprite);

  const flashMaterials: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.userData.isOutline) return;
    if (mesh.material && mesh.material instanceof THREE.MeshStandardMaterial) {
      flashMaterials.push(mesh.material);
    }
  });
  let isFlashing = false;
  let animTime = 0;

  return {
    root,
    bodyPivot,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    updateHealthBar: (hp, maxHp) => tag?.updateHp(hp, maxHp),
    setFlash: (active) => {
      if (isFlashing === active) return;
      isFlashing = active;
      flashMaterials.forEach((m) => {
        m.emissive.setHex(active ? 0xff4433 : 0x000000);
        m.emissiveIntensity = active ? 0.55 : 0;
      });
    },
    animate: (dt, hSpeed, phaseSeed) => {
      animTime += dt;
      const moveFactor = Math.min(1, hSpeed / 6);
      const swing = Math.sin(animTime * 11 + phaseSeed) * 0.65 * moveFactor;
      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;
      leftArm.rotation.x = -swing * 0.7;
      rightArm.rotation.x = -1.32 - swing * 0.08;
      bodyPivot.position.y = Math.abs(Math.sin(animTime * 11 + phaseSeed)) * 0.06 * moveFactor;
      head.rotation.z = Math.sin(animTime * 2.2 + phaseSeed) * 0.045;
    },
    dispose: () => {
      tag?.dispose();
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((obj) => {
        if (obj.userData.isOutline) return;
        const m = obj as THREE.Mesh;
        if (m.geometry) geos.add(m.geometry);
        if (m.material && m.material instanceof THREE.Material) mats.add(m.material);
      });
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export function buildFirstPersonHands(charId: CharacterId): FirstPersonHandsRig {
  const cfg = getCharacterById(charId);
  const root = new THREE.Group();
  root.name = `FPHands_${charId}`;

  const handMat = toyMat(cfg.handColor, { roughness: 0.6 });
  const sleeveMat = toyMat(cfg.sleeveColor, {
    roughness: charId === 'leather_ceo' ? 0.36 : 0.64,
    metalness: charId === 'leather_ceo' ? 0.16 : 0.04,
  });
  const accentMat = toyMat(cfg.accentColor, { roughness: 0.48 });

  const makeSide = (isRight: boolean): THREE.Group => {
    const g = new THREE.Group();
    const sign = isRight ? 1 : -1;

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.34, 14), sleeveMat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);
    addToonOutline(sleeve, 1.055);
    g.add(sleeve);

    if (charId === 'leather_ceo') {
      const zip = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.022, 0.17),
        toyMat('#e2e8f0', { roughness: 0.22, metalness: 0.88, bump: false })
      );
      zip.position.set(sign * 0.056, 0.032, 0.08);
      g.add(zip);
    } else if (charId === 'rb_bangs') {
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.017, 8, 16), toyMat('#faf0e6'));
      cuff.position.set(0, 0, -0.02);
      addToonOutline(cuff, 1.06);
      g.add(cuff);
    } else if (charId === 'sheep') {
      const wool = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), handMat);
      wool.position.set(0, 0.01, 0.0);
      addToonOutline(wool, 1.055);
      g.add(wool);
    } else if (charId === 'capybara') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.018, 8, 16), toyMat('#ffffff', { roughness: 0.9 }));
      band.position.set(0, 0, -0.01);
      addToonOutline(band, 1.06);
      g.add(band);
    } else if (charId === 'panda') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.014, 8, 16), accentMat);
      band.position.set(0, 0, 0.04);
      g.add(band);
    }

    // Rounded toy mitten palm + distinct cute thumb!
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), handMat);
    palm.scale.set(1.05, 0.88, 1.18);
    palm.position.set(0, -0.005, -0.06);
    addToonOutline(palm, 1.06);
    g.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.045, 6, 8), handMat);
    thumb.position.set(-sign * 0.062, 0.028, -0.07);
    thumb.rotation.z = sign * 0.55;
    addToonOutline(thumb, 1.08);
    g.add(thumb);

    return g;
  };

  const rightHand = makeSide(true);
  rightHand.position.set(0.28, -0.25, -0.35);

  const leftHand = makeSide(false);
  leftHand.position.set(-0.22, -0.28, -0.45);
  leftHand.rotation.y = 0.25;

  root.add(rightHand, leftHand);
  return { root, leftHand, rightHand };
}
