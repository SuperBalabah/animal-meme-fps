import * as THREE from 'three';
import { CharacterId, getCharacterById } from '../data/characters';
import {
  addToonOutline,
  disposeOwnedMaterialTextures,
  getFaceDecalTexture,
  getFootShadowTexture,
  toonMat,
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

function createNameplateSprite(
  label: string,
  accent: string,
  isTeamColored = false
): {
  sprite: THREE.Sprite;
  updateHp: (hp: number, maxHp: number) => void;
  dispose: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 276;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  let lastHp = -1;
  const updateHp = (hp: number, maxHp: number) => {
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const bucket = Math.round(ratio * 100);
    if (bucket === lastHp) return;
    lastHp = bucket;

    ctx.clearRect(0, 0, 276, 72);
    // Bold team-tinted pill background for instant 0.1s friend-vs-foe readability!
    ctx.fillStyle = isTeamColored ? accent : 'rgba(20, 24, 38, 0.9)';
    ctx.beginPath();
    ctx.roundRect(14, 4, 248, 38, 19);
    ctx.fill();
    ctx.strokeStyle = isTeamColored ? '#ffffff' : accent;
    ctx.lineWidth = isTeamColored ? 4 : 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 21px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 4;
    ctx.fillText(label, 138, 23);
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(14, 18, 28, 0.92)';
    ctx.beginPath();
    ctx.roundRect(40, 48, 196, 15, 8);
    ctx.fill();

    ctx.fillStyle = isTeamColored
      ? accent
      : ratio > 0.5
      ? '#2ec4b6'
      : ratio > 0.25
      ? '#ffd43b'
      : '#ff5a5f';
    if (ratio > 0.01) {
      ctx.beginPath();
      ctx.roundRect(43, 51, Math.max(8, 190 * ratio), 9, 5);
      ctx.fill();
    }
    texture.needsUpdate = true;
  };

  updateHp(100, 100);

  const mat = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.56, 0.41, 1);
  sprite.position.set(0, 2.18, 0);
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

/** Curved front decal sticker holding each character's shared cached cartoon expression. */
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
  const tex = getFaceDecalTexture(charId);
  const decalMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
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

/** Draws a crisp thin-rimmed glasses frame (4 slender bars + glassy transparent lens -> eyes stay fully visible!). */
function addExecutiveGlasses(head: THREE.Group, zFront: number): void {
  const frameMat = toonMat('#232938');
  const lensMat = new THREE.MeshStandardMaterial({
    color: '#c9e9ff',
    transparent: true,
    opacity: 0.22,
    roughness: 0.08,
    metalness: 0.35,
  });
  const w = 0.145;
  const h = 0.095;
  const t = 0.014;
  const d = 0.018;

  [-0.105, 0.105].forEach((cx) => {
    const g = new THREE.Group();
    g.position.set(cx, 0.032, zFront);
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), frameMat);
    top.position.y = h / 2;
    const bot = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), frameMat);
    bot.position.y = -h / 2;
    const left = new THREE.Mesh(new THREE.BoxGeometry(t, h + t, d), frameMat);
    left.position.x = -w / 2;
    const right = new THREE.Mesh(new THREE.BoxGeometry(t, h + t, d), frameMat);
    right.position.x = w / 2;
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(w - t, h - t), lensMat);
    lens.position.z = 0.002;
    g.add(top, bot, left, right, lens);
    head.add(g);
  });
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.068, t, d), frameMat);
  bridge.position.set(0, 0.04, zFront);
  head.add(bridge);
  // Subtle temple arms hugging head sides
  [-1, 1].forEach((side) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.18), frameMat);
    arm.position.set(side * 0.18, 0.036, zFront - 0.09);
    head.add(arm);
  });
}

export function buildCharacterRig(
  charId: CharacterId,
  displayName?: string,
  showHudTag = true,
  tagAccentOverride?: string
): CharacterRig {
  const cfg = getCharacterById(charId);
  const root = new THREE.Group();
  root.name = `Char_${charId}`;

  // Grounding contact shadow disc right under the character's sneakers!
  const footShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.54, 20),
    new THREE.MeshBasicMaterial({
      map: getFootShadowTexture(),
      transparent: true,
      depthWrite: false,
    })
  );
  footShadow.rotation.x = -Math.PI / 2;
  footShadow.position.y = 0.022;
  root.add(footShadow);

  // Instant friend-or-foe glowing ground ring when team color is assigned!
  if (tagAccentOverride) {
    const teamRing = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.66, 28),
      new THREE.MeshBasicMaterial({
        color: tagAccentOverride,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    teamRing.rotation.x = -Math.PI / 2;
    teamRing.position.y = 0.032;
    root.add(teamRing);
  }

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Brawl Stars / Vinyl Designer Toy proportions: bigger expressive head, tucked-in sturdy limbs!
  const head = new THREE.Group();
  head.position.set(0, 1.28, 0);
  bodyPivot.add(head);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.33, 0.88, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.33, 0.88, 0);
  bodyPivot.add(leftArm, rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.145, 0.4, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.145, 0.4, 0);
  bodyPivot.add(leftLeg, rightLeg);

  const bodyMat =
    charId === 'leather_ceo'
      ? toyMat(cfg.bodyColor, { roughness: 0.34, metalness: 0.24 })
      : toonMat(cfg.bodyColor);
  const handMat = toonMat(cfg.handColor);
  const sleeveMat =
    charId === 'leather_ceo'
      ? toyMat(cfg.sleeveColor, { roughness: 0.34, metalness: 0.24 })
      : toonMat(cfg.sleeveColor);
  const accentMat = toonMat(cfg.accentColor);
  const darkMat = toonMat('#1f2433');
  const shoeSoleMat = toonMat('#fff8ee');

  // Tapered sculpted torso silhouette (distinct waist & shoulders instead of bland bean capsule!)
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.31, 0.56, 18),
    charId === 'rb_bangs' ? sleeveMat : bodyMat
  );
  torso.position.set(0, 0.69, 0);
  torso.scale.set(1.06, 1.0, 0.88);
  torso.castShadow = true;
  torso.receiveShadow = true;
  addToonOutline(torso, 0.015);
  bodyPivot.add(torso);

  // Smooth rounded shoulder cap
  const shoulders = new THREE.Mesh(
    new THREE.SphereGeometry(0.245, 16, 10),
    charId === 'rb_bangs' ? sleeveMat : bodyMat
  );
  shoulders.position.set(0, 0.94, 0);
  shoulders.scale.set(1.12, 0.55, 0.9);
  shoulders.castShadow = true;
  addToonOutline(shoulders, 0.014);
  bodyPivot.add(shoulders);

  // Cute chunky sneakers with accent stripe & cream sole
  const legMat =
    charId === 'leather_ceo'
      ? toonMat('#252b38')
      : charId === 'rb_bangs'
      ? toonMat('#283c63')
      : charId === 'panda'
      ? darkMat
      : charId === 'capybara'
      ? bodyMat
      : toonMat('#4a5c3d');

  const shoeUpperMat =
    charId === 'sheep'
      ? toonMat('#3d4c32')
      : charId === 'rb_bangs'
      ? toonMat('#7a2434')
      : darkMat;

  const makeLeg = (g: THREE.Group) => {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.16, 8, 12), legMat);
    leg.position.set(0, -0.17, 0);
    leg.castShadow = true;
    addToonOutline(leg, 0.012);
    g.add(leg);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.098, 0.11, 8, 12), shoeUpperMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.33, 0.06);
    shoe.scale.set(1.04, 1.0, 0.84);
    shoe.castShadow = true;
    addToonOutline(shoe, 0.012);
    g.add(shoe);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.045, 0.275), shoeSoleMat);
    sole.position.set(0, -0.39, 0.055);
    g.add(sole);
  };
  makeLeg(leftLeg);
  makeLeg(rightLeg);

  const makeArm = (g: THREE.Group, isRight: boolean) => {
    // Rounded shoulder ball seated solidly inside torso -> ZERO floating gap!
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), sleeveMat);
    joint.position.set(isRight ? -0.02 : 0.02, 0.0, 0);
    g.add(joint);

    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.17, 8, 12), sleeveMat);
    sleeve.position.set(0, -0.14, 0);
    sleeve.castShadow = true;
    addToonOutline(sleeve, 0.012);
    g.add(sleeve);

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), handMat);
    paw.position.set(0, -0.3, 0.02);
    paw.castShadow = true;
    addToonOutline(paw, 0.011);
    g.add(paw);
  };
  makeArm(leftArm, false);
  makeArm(rightArm, true);

  // Character-specific high-appeal vinyl toy sculpts!
  if (charId === 'sheep') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.365, 20, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 0.017);
    head.add(headMesh);

    // Rich fluffy cloud-wool sweater puffs hugging the whole body!
    const tuftGeo = new THREE.SphereGeometry(0.185, 12, 10);
    const tuftCoords: Array<[number, number, number, number]> = [
      [-0.22, 0.84, 0.12, 0.96], [0.22, 0.84, 0.12, 0.96], [0, 0.8, -0.22, 1.1],
      [-0.2, 0.62, -0.16, 0.94], [0.2, 0.62, -0.16, 0.94], [0, 0.56, 0.14, 0.95],
      [0, 0.58, -0.22, 0.98],
    ];
    tuftCoords.forEach(([x, y, z, s]) => {
      const tuft = new THREE.Mesh(tuftGeo, bodyMat);
      tuft.position.set(x, y, z);
      tuft.scale.setScalar(s);
      tuft.castShadow = true;
      addToonOutline(tuft, 0.013);
      bodyPivot.add(tuft);
    });

    // Cute fluffy sheep crown hair
    [
      [0, 0.34, 0.02, 1.08], [-0.16, 0.28, 0.08, 0.78], [0.16, 0.28, 0.08, 0.78],
      [-0.08, 0.32, -0.16, 0.8], [0.08, 0.32, -0.16, 0.8],
    ].forEach(([x, y, z, s]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), bodyMat);
      puff.position.set(x, y, z);
      puff.scale.setScalar(s);
      addToonOutline(puff, 0.013);
      head.add(puff);
    });

    // Droopy cute sheep ears + olive tactical bandana
    [-1, 1].forEach((side) => {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.12, 6, 8), toonMat('#f2dcc0'));
      ear.position.set(side * 0.38, 0.02, 0.02);
      ear.rotation.z = side * 1.15;
      addToonOutline(ear, 0.011);
      head.add(ear);
    });

    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.085, 10, 20), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.99, 0);
    addToonOutline(scarf, 0.013);
    bodyPivot.add(scarf);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 8), accentMat);
    knot.position.set(0, 0.87, 0.32);
    knot.rotation.x = 0.55;
    addToonOutline(knot, 0.011);
    bodyPivot.add(knot);

    const hornMat = toonMat('#e5c38b');
    [-1, 1].forEach((side) => {
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.052, 8, 16, Math.PI * 1.35), hornMat);
      horn.position.set(side * 0.3, 0.19, -0.02);
      horn.rotation.y = side * (Math.PI / 2);
      horn.rotation.z = side > 0 ? -0.35 : 0.35;
      addToonOutline(horn, 0.011);
      head.add(horn);
    });

    const faceBase = new THREE.Mesh(new THREE.SphereGeometry(0.265, 18, 14), toonMat('#f5e1c3'));
    faceBase.scale.set(1.06, 0.92, 0.62);
    faceBase.position.set(0, -0.01, 0.22);
    head.add(faceBase);
    addFaceDecal(head, 'sheep', 0.267, 0.22, -0.01, 1.06, 0.92, 0.63);
  } else if (charId === 'capybara') {
    // Cozy cream/sky-blue onsen wrap belt around waist instead of mismatched single white arm!
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.278, 0.298, 0.16, 18), toonMat('#f7fbff'));
    sash.position.set(0, 0.58, 0);
    sash.scale.set(1.05, 1.0, 0.9);
    addToonOutline(sash, 0.012);
    bodyPivot.add(sash);
    const sashBand = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.295, 0.055, 18), toonMat('#7fb3d5'));
    sashBand.position.set(0, 0.58, 0);
    sashBand.scale.set(1.055, 1.0, 0.905);
    bodyPivot.add(sashBand);

    // Wide adorable rounded loaf capybara head
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.365, 20, 14), bodyMat);
    headMesh.scale.set(1.08, 0.92, 1.12);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 0.017);
    head.add(headMesh);

    // Rounded darker snout + crisp nostrils & straight calm mouth directly on the snout front!
    const snoutMat = toonMat('#7f5633');
    const snout = new THREE.Mesh(new THREE.CapsuleGeometry(0.155, 0.18, 10, 14), snoutMat);
    snout.rotation.z = Math.PI / 2;
    snout.position.set(0, -0.1, 0.31);
    snout.scale.set(0.84, 1.0, 0.78);
    addToonOutline(snout, 0.012);
    head.add(snout);

    const nostrilMat = toonMat('#2c1c12');
    [-0.068, 0.068].forEach((nx) => {
      const nos = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), nostrilMat);
      nos.scale.set(0.8, 1.15, 0.6);
      nos.position.set(nx, -0.065, 0.425);
      head.add(nos);
    });
    const calmMouth = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.02), nostrilMat);
    calmMouth.position.set(0, -0.145, 0.415);
    head.add(calmMouth);

    [-0.25, 0.25].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), toonMat('#734c2b'));
      ear.position.set(x, 0.25, -0.1);
      addToonOutline(ear, 0.011);
      head.add(ear);
    });

    // Iconic folded white-blue onsen towel + glossy bright yuzu citrus + double leaf!
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.29), toonMat('#ffffff'));
    towel.position.set(0, 0.34, 0.02);
    towel.castShadow = true;
    addToonOutline(towel, 0.012);
    head.add(towel);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.036, 0.3), toonMat('#7fb3d5'));
    stripe.position.set(0, 0.34, 0.02);
    head.add(stripe);
    const yuzu = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), toonMat('#ffaa00'));
    yuzu.scale.set(1.1, 0.86, 1.1);
    yuzu.position.set(0, 0.49, 0.02);
    addToonOutline(yuzu, 0.011);
    head.add(yuzu);
    [-1, 1].forEach((side) => {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.1, 6), toonMat('#38b000'));
      leaf.position.set(side * 0.055, 0.59, 0.02);
      leaf.rotation.z = -side * 0.9;
      head.add(leaf);
    });

    addFaceDecal(head, 'capybara', 0.369, 0.03, 0.04, 1.08, 0.92, 1.12);
  } else if (charId === 'panda') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.375, 20, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 0.017);
    head.add(headMesh);

    [-0.27, 0.27].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), darkMat);
      ear.position.set(x, 0.28, -0.02);
      ear.castShadow = true;
      addToonOutline(ear, 0.013);
      head.add(ear);
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), toonMat('#ffb5c2'));
      inner.position.set(x, 0.28, 0.065);
      head.add(inner);
    });

    // Cozy chubby black upper sweater yoke + sculpted curved mint tactical waist bag with silver buckle!
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.248, 0.29, 0.24, 18), darkMat);
    chest.position.set(0, 0.87, 0);
    chest.scale.set(1.07, 1.0, 0.89);
    bodyPivot.add(chest);

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.032, 6, 20), accentMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.set(0, 0.56, 0);
    belt.scale.set(1.05, 0.92, 1.0);
    bodyPivot.add(belt);

    const pouch = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 8, 10), accentMat);
    pouch.rotation.z = Math.PI / 2;
    pouch.position.set(0.08, 0.55, 0.265);
    addToonOutline(pouch, 0.011);
    bodyPivot.add(pouch);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.03), toonMat('#e2e8f0'));
    buckle.position.set(0.08, 0.55, 0.345);
    bodyPivot.add(buckle);

    addFaceDecal(head, 'panda', 0.378, 0, 0, 1.0, 1.0, 1.0);
  } else if (charId === 'rb_bangs') {
    // Crisp stage shirt waist belt + white inner tee + collar + gold buttons
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.295, 0.08, 18), darkMat);
    belt.position.set(0, 0.48, 0);
    belt.scale.set(1.05, 1.0, 0.89);
    bodyPivot.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.04), toonMat('#ffd43b'));
    buckle.position.set(0, 0.48, 0.27);
    bodyPivot.add(buckle);

    const innerTee = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.08), toonMat('#fff8f0'));
    innerTee.position.set(0, 0.92, 0.23);
    bodyPivot.add(innerTee);

    const collarL = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.08), toonMat('#fff8f0'));
    collarL.position.set(-0.11, 0.99, 0.22);
    collarL.rotation.z = -0.4;
    const collarR = collarL.clone();
    collarR.position.x = 0.11;
    collarR.rotation.z = 0.4;
    bodyPivot.add(collarL, collarR);
    [0.78, 0.64].forEach((by) => {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), toonMat('#ffd43b'));
      btn.position.set(0, by, 0.268);
      bodyPivot.add(btn);
    });

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), bodyMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 0.016);
    head.add(headMesh);

    const hairMat = toonMat('#1a1826');
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 12), hairMat);
    hairBack.position.set(0, 0.06, -0.04);
    addToonOutline(hairBack, 0.015);
    head.add(hairBack);

    // Layered sweeping R&B diagonal bangs!
    const bangsMain = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.46, 8, 12), hairMat);
    bangsMain.position.set(0.08, 0.17, 0.24);
    bangsMain.rotation.z = 1.12;
    bangsMain.rotation.y = 0.12;
    bangsMain.castShadow = true;
    addToonOutline(bangsMain, 0.013);
    head.add(bangsMain);

    const bangsSweep = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.5, 10), hairMat);
    bangsSweep.position.set(0.24, 0.04, 0.25);
    bangsSweep.rotation.z = -2.28;
    bangsSweep.rotation.x = 0.26;
    addToonOutline(bangsSweep, 0.013);
    head.add(bangsSweep);

    // Side lock curling back
    const lock = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 8), hairMat);
    lock.position.set(-0.29, 0.06, 0.12);
    lock.rotation.z = 2.6;
    head.add(lock);

    addFaceDecal(head, 'rb_bangs', 0.343, 0, 0, 1.0, 1.0, 1.0);
  } else {
    // leather_ceo: sharp black biker jacket + metallic zips + glowing green AI pin + CLEAN thin-rimmed glasses!
    const metalMat = toyMat('#e2e8f0', { roughness: 0.2, metalness: 0.9, bump: false });
    const jacketZip = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.52, 0.04), metalMat);
    jacketZip.position.set(0, 0.69, 0.265);
    bodyPivot.add(jacketZip);
    const pocketZip = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.025, 0.03), metalMat);
    pocketZip.position.set(-0.13, 0.68, 0.258);
    pocketZip.rotation.z = 0.28;
    bodyPivot.add(pocketZip);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.068, 8, 18), darkMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.98, 0);
    addToonOutline(collar, 0.013);
    bodyPivot.add(collar);
    // Iconic glowing emerald green chip lapel pin
    const pin = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.085, 0.028),
      toonMat('#76ff03', { emissive: '#76b900', emissiveIntensity: 0.55 })
    );
    pin.position.set(0.145, 0.82, 0.255);
    bodyPivot.add(pin);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 14), handMat);
    headMesh.castShadow = true;
    addToonOutline(headMesh, 0.016);
    head.add(headMesh);

    // Swept silver executive hair
    const silverHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.358, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      toonMat('#c6cdd6')
    );
    silverHair.position.set(0, 0.038, -0.02);
    addToonOutline(silverHair, 0.014);
    head.add(silverHair);

    // Hair tuft swept slightly up front for signature silhouette
    const tuft = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.24, 8, 10), toonMat('#d0d6df'));
    tuft.rotation.z = Math.PI / 2 - 0.16;
    tuft.position.set(0.04, 0.28, 0.15);
    addToonOutline(tuft, 0.011);
    head.add(tuft);

    addFaceDecal(head, 'leather_ceo', 0.343, 0, 0, 1.0, 1.0, 1.0);
    addExecutiveGlasses(head, 0.342);
  }

  const tag = showHudTag
    ? createNameplateSprite(displayName ?? cfg.name, tagAccentOverride ?? cfg.accentColor, Boolean(tagAccentOverride))
    : null;
  if (tag) root.add(tag.sprite);

  const flashMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshToonMaterial> = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.userData.isOutline) return;
    if (
      mesh.material &&
      (mesh.material instanceof THREE.MeshStandardMaterial || mesh.material instanceof THREE.MeshToonMaterial)
    ) {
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
      // Clean straight-ahead aiming posture for 3rd-person weapons!
      rightArm.rotation.x = -Math.PI / 2 - swing * 0.05;
      bodyPivot.position.y = Math.abs(Math.sin(animTime * 11 + phaseSeed)) * 0.06 * moveFactor;
      head.rotation.z = Math.sin(animTime * 2.2 + phaseSeed) * 0.04;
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
      mats.forEach((m) => {
        disposeOwnedMaterialTextures(m);
        if (!m.userData?.shared) m.dispose();
      });
      geos.forEach((g) => g.dispose());
    },
  };
}

export function buildFirstPersonHands(charId: CharacterId): FirstPersonHandsRig {
  const cfg = getCharacterById(charId);
  const root = new THREE.Group();
  root.name = `FPHands_${charId}`;

  const handMat = toonMat(cfg.handColor);
  const sleeveMat =
    charId === 'leather_ceo'
      ? toyMat(cfg.sleeveColor, { roughness: 0.34, metalness: 0.24 })
      : toonMat(cfg.sleeveColor);
  const accentMat = toonMat(cfg.accentColor);

  const makeSide = (isRight: boolean): THREE.Group => {
    const g = new THREE.Group();
    const sign = isRight ? 1 : -1;

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.34, 14), sleeveMat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);
    addToonOutline(sleeve, 0.008);
    g.add(sleeve);

    if (charId === 'leather_ceo') {
      const zip = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, 0.022, 0.17),
        toyMat('#e2e8f0', { roughness: 0.2, metalness: 0.9, bump: false })
      );
      zip.position.set(sign * 0.056, 0.032, 0.08);
      g.add(zip);
    } else if (charId === 'rb_bangs') {
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.017, 8, 16), toonMat('#fff8f0'));
      cuff.position.set(0, 0, -0.02);
      addToonOutline(cuff, 0.007);
      g.add(cuff);
    } else if (charId === 'sheep') {
      const wool = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), handMat);
      wool.position.set(0, 0.01, 0.0);
      addToonOutline(wool, 0.008);
      g.add(wool);
    } else if (charId === 'capybara') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.018, 8, 16), toonMat('#ffffff'));
      band.position.set(0, 0, -0.01);
      addToonOutline(band, 0.007);
      g.add(band);
    } else if (charId === 'panda') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.014, 8, 16), accentMat);
      band.position.set(0, 0, 0.04);
      g.add(band);
    }

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), handMat);
    palm.scale.set(1.05, 0.88, 1.18);
    palm.position.set(0, -0.005, -0.06);
    addToonOutline(palm, 0.008);
    g.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.045, 6, 8), handMat);
    thumb.position.set(-sign * 0.062, 0.028, -0.07);
    thumb.rotation.z = sign * 0.55;
    addToonOutline(thumb, 0.006);
    g.add(thumb);

    return g;
  };

  const rightHand = makeSide(true);
  rightHand.position.set(0.31, -0.34, -0.2);
  rightHand.rotation.x = 0.14;

  const leftHand = makeSide(false);
  leftHand.position.set(-0.22, -0.3, -0.44);
  leftHand.rotation.y = 0.28;

  root.add(rightHand, leftHand);
  return { root, leftHand, rightHand };
}
