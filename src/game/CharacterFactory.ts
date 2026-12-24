import * as THREE from 'three';
import { CharacterId, getCharacterById } from '../data/characters';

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

function clayMat(color: string, roughness = 0.78, metalness = 0.04): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function createNameplateSprite(label: string, accent: string): {
  sprite: THREE.Sprite;
  updateHp: (hp: number, maxHp: number) => void;
  dispose: () => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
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

    ctx.clearRect(0, 0, 256, 72);
    // Pill label background
    ctx.fillStyle = 'rgba(20, 26, 38, 0.78)';
    ctx.beginPath();
    ctx.roundRect(16, 4, 224, 38, 12);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 23);

    // HP bar
    ctx.fillStyle = 'rgba(18, 22, 30, 0.8)';
    ctx.beginPath();
    ctx.roundRect(36, 48, 184, 14, 7);
    ctx.fill();

    ctx.fillStyle = ratio > 0.5 ? '#2ec4b6' : ratio > 0.25 ? '#ffd43b' : '#ff5a5f';
    if (ratio > 0.01) {
      ctx.beginPath();
      ctx.roundRect(39, 51, Math.max(6, 178 * ratio), 8, 4);
      ctx.fill();
    }
    texture.needsUpdate = true;
  };

  updateHp(100, 100);

  const mat = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.5, 0.42, 1);
  sprite.position.set(0, 2.08, 0);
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

function addEyesAndBrows(
  head: THREE.Group,
  style: 'angry' | 'deadpan' | 'tired' | 'emo' | 'smile',
  zFront = 0.27
): void {
  const dark = clayMat('#191d24', 0.45);
  const white = clayMat('#ffffff', 0.5);

  const addEye = (x: number, y: number, sleepy: boolean) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), white);
    eye.position.set(x, y, zFront);
    head.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), dark);
    pupil.position.set(x, y - (sleepy ? 0.012 : 0), zFront + 0.032);
    head.add(pupil);
    if (sleepy) {
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.045, 0.06), clayMat('#7c5636'));
      lid.position.set(x, y + 0.035, zFront + 0.025);
      head.add(lid);
    }
  };

  if (style === 'deadpan') {
    addEye(-0.11, 0.03, true);
    addEye(0.11, 0.03, true);
  } else {
    addEye(-0.11, 0.02, false);
    addEye(0.11, 0.02, false);
  }

  if (style === 'angry') {
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.032, 0.04), dark);
    browL.position.set(-0.11, 0.11, zFront + 0.03);
    browL.rotation.z = -0.32;
    const browR = browL.clone();
    browR.position.x = 0.11;
    browR.rotation.z = 0.32;
    head.add(browL, browR);
  } else if (style === 'emo') {
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.028, 0.03), dark);
    browL.position.set(-0.11, 0.11, zFront + 0.03);
    browL.rotation.z = 0.28;
    const browR = browL.clone();
    browR.position.x = 0.11;
    browR.rotation.z = -0.28;
    head.add(browL, browR);
  } else if (style === 'smile') {
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.015, 6, 12, Math.PI), dark);
    mouth.position.set(0, -0.075, zFront + 0.035);
    mouth.rotation.z = Math.PI;
    head.add(mouth);
  }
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
  head.position.set(0, 1.32, 0);
  bodyPivot.add(head);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.42, 0.96, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.42, 0.96, 0);
  bodyPivot.add(leftArm, rightArm);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.17, 0.44, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.17, 0.44, 0);
  bodyPivot.add(leftLeg, rightLeg);

  const bodyMat = clayMat(cfg.bodyColor);
  const handMat = clayMat(cfg.handColor);
  const sleeveMat = clayMat(cfg.sleeveColor);
  const accentMat = clayMat(cfg.accentColor);
  const darkMat = clayMat('#22262e');

  // Shared toy torso & limbs silhouette (total height ≈ 1.7m)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.34, 6, 12), bodyMat);
  torso.position.set(0, 0.78, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  const makeLeg = (g: THREE.Group, colorMat: THREE.Material) => {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.24, 5, 8), colorMat);
    leg.position.set(0, -0.22, 0);
    leg.castShadow = true;
    g.add(leg);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.25), darkMat);
    foot.position.set(0, -0.39, 0.04);
    foot.castShadow = true;
    g.add(foot);
  };
  const legMat =
    charId === 'leather_ceo'
      ? clayMat('#272b33')
      : charId === 'rb_bangs'
      ? clayMat('#2e3a59')
      : charId === 'panda'
      ? darkMat
      : charId === 'capybara'
      ? bodyMat
      : clayMat('#4a5043');
  makeLeg(leftLeg, legMat);
  makeLeg(rightLeg, legMat);

  const makeArm = (g: THREE.Group) => {
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.2, 5, 8), sleeveMat);
    sleeve.position.set(0, -0.15, 0);
    sleeve.castShadow = true;
    g.add(sleeve);
    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 8), handMat);
    paw.position.set(0, -0.33, 0.02);
    paw.castShadow = true;
    g.add(paw);
  };
  makeArm(leftArm);
  makeArm(rightArm);

  // Character-specific recognizable silhouettes & props
  if (charId === 'sheep') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10), bodyMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    // Fluffy wool tufts around body & crown
    const tuftGeo = new THREE.SphereGeometry(0.17, 8, 8);
    const tuftCoords: Array<[number, number, number]> = [
      [-0.22, 0.9, 0.12],
      [0.22, 0.9, 0.12],
      [0, 0.85, -0.22],
      [-0.18, 0.68, -0.18],
      [0.18, 0.68, -0.18],
    ];
    tuftCoords.forEach(([x, y, z]) => {
      const tuft = new THREE.Mesh(tuftGeo, bodyMat);
      tuft.position.set(x, y, z);
      tuft.castShadow = true;
      bodyPivot.add(tuft);
    });
    const hairPuff = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), bodyMat);
    hairPuff.position.set(0, 0.27, 0.02);
    head.add(hairPuff);

    // Olive green tactical bandana
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.075, 8, 16), accentMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 1.07, 0);
    bodyPivot.add(scarf);
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 6), accentMat);
    knot.position.set(0, 0.98, 0.3);
    knot.rotation.x = 0.55;
    bodyPivot.add(knot);

    // Little curved sheep horns
    const hornMat = clayMat('#d8c49b', 0.68);
    [-1, 1].forEach((side) => {
      const horn = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.042, 6, 12, Math.PI * 1.25), hornMat);
      horn.position.set(side * 0.25, 0.18, -0.02);
      horn.rotation.y = side * (Math.PI / 2);
      horn.rotation.z = side > 0 ? -0.4 : 0.4;
      head.add(horn);
    });

    // Cute cream muzzle face
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), clayMat('#eddcc4'));
    face.scale.set(1.05, 0.92, 0.62);
    face.position.set(0, -0.02, 0.2);
    head.add(face);
    addEyesAndBrows(head, 'angry', 0.27);
  } else if (charId === 'capybara') {
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.44, 0.56), bodyMat);
    headMesh.castShadow = true;
    head.add(headMesh);
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.26), clayMat('#875d39'));
    snout.position.set(0, -0.06, 0.28);
    snout.castShadow = true;
    head.add(snout);

    // Cute small rounded ears
    [-0.22, 0.22].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), clayMat('#7c5332'));
      ear.position.set(x, 0.23, -0.08);
      head.add(ear);
    });

    // Iconic folded white bath towel on head!
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.26), clayMat('#fafbfd', 0.9));
    towel.position.set(0, 0.28, 0.02);
    towel.castShadow = true;
    head.add(towel);
    const towelFold = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.24), clayMat('#dce9f2', 0.9));
    towelFold.position.set(0, 0.34, 0.02);
    head.add(towelFold);

    addEyesAndBrows(head, 'deadpan', 0.26);
  } else if (charId === 'panda') {
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), bodyMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    // Round black ears
    [-0.24, 0.24].forEach((x) => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), darkMat);
      ear.position.set(x, 0.25, 0);
      ear.castShadow = true;
      head.add(ear);
    });

    // Signature black eye patches
    [-0.12, 0.12].forEach((x) => {
      const patch = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 8), darkMat);
      patch.scale.set(1.1, 0.9, 0.45);
      patch.position.set(x, 0.03, 0.26);
      patch.rotation.z = x < 0 ? 0.22 : -0.22;
      head.add(patch);
    });

    // Black tactical chest harness & teal waist pouch
    const chestBand = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.22, 0.52), darkMat);
    chestBand.position.set(0, 0.92, 0);
    bodyPivot.add(chestBand);
    const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.16), accentMat);
    pouch.position.set(0.12, 0.58, 0.27);
    bodyPivot.add(pouch);

    addEyesAndBrows(head, 'tired', 0.29);
  } else if (charId === 'rb_bangs') {
    // Retro burgundy stage shirt torso
    torso.material = sleeveMat;
    const collarL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.08), clayMat('#faf0e6'));
    collarL.position.set(-0.1, 1.07, 0.24);
    collarL.rotation.z = -0.35;
    const collarR = collarL.clone();
    collarR.position.x = 0.1;
    collarR.rotation.z = 0.35;
    bodyPivot.add(collarL, collarR);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10), bodyMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    // Hair base
    const hairMat = clayMat('#1a181c', 0.65);
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.305, 10, 8), hairMat);
    hairBack.position.set(0, 0.06, -0.04);
    head.add(hairBack);

    // EXAGGERATED signature swooping diagonal bangs covering one eye!
    const bangsMain = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.26), hairMat);
    bangsMain.position.set(0.08, 0.16, 0.19);
    bangsMain.rotation.z = -0.46;
    bangsMain.rotation.y = 0.18;
    bangsMain.castShadow = true;
    head.add(bangsMain);

    const bangsSweep = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.48, 6), hairMat);
    bangsSweep.position.set(0.2, 0.04, 0.24);
    bangsSweep.rotation.z = -2.2;
    bangsSweep.rotation.x = 0.28;
    head.add(bangsSweep);

    addEyesAndBrows(head, 'emo', 0.265);
  } else {
    // leather_ceo: iconic matte-black zipped leather jacket + silver-gray hair + glasses
    const jacketZip = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.56, 0.04),
      clayMat('#cfd6df', 0.32, 0.78)
    );
    jacketZip.position.set(0, 0.78, 0.28);
    bodyPivot.add(jacketZip);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 6, 14), darkMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.07, 0);
    bodyPivot.add(collar);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10), handMat);
    headMesh.castShadow = true;
    head.add(headMesh);

    // Silver-gray neat short hair
    const silverHair = new THREE.Mesh(
      new THREE.SphereGeometry(0.305, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      clayMat('#b8bec7', 0.62)
    );
    silverHair.position.set(0, 0.03, -0.02);
    head.add(silverHair);

    // Thin-rimmed rectangular glasses
    const frameMat = clayMat('#2c323b', 0.3, 0.8);
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#d8eeff',
      transparent: true,
      opacity: 0.32,
      roughness: 0.15,
    });
    [-0.11, 0.11].forEach((x) => {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.025), frameMat);
      frame.position.set(x, 0.02, 0.295);
      head.add(frame);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.072, 0.03), lensMat);
      lens.position.set(x, 0.02, 0.298);
      head.add(lens);
    });
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.025), frameMat);
    bridge.position.set(0, 0.03, 0.296);
    head.add(bridge);

    addEyesAndBrows(head, 'smile', 0.26);
  }

  // Nameplate + HP bar overhead
  const tag = showHudTag ? createNameplateSprite(displayName ?? cfg.name, cfg.accentColor) : null;
  if (tag) root.add(tag.sprite);

  const flashMaterials: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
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
    updateHealthBar: (hp, maxHp) => {
      tag?.updateHp(hp, maxHp);
    },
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
      // Right arm holds forward as aiming arm (+Z forward)
      rightArm.rotation.x = -1.32 - swing * 0.08;
      bodyPivot.position.y = Math.abs(Math.sin(animTime * 11 + phaseSeed)) * 0.055 * moveFactor;
      head.rotation.z = Math.sin(animTime * 2.2 + phaseSeed) * 0.04;
    },
    dispose: () => {
      tag?.dispose();
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((obj) => {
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

  const handMat = clayMat(cfg.handColor, 0.76);
  const sleeveMat = clayMat(cfg.sleeveColor, 0.72);
  const accentMat = clayMat(cfg.accentColor, 0.55);

  const makeSide = (isRight: boolean): THREE.Group => {
    const g = new THREE.Group();
    const sign = isRight ? 1 : -1;

    // Forearm sleeve
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.34, 10), sleeveMat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.set(0, 0, 0.14);
    g.add(sleeve);

    // Character cuff detail
    if (charId === 'leather_ceo') {
      const zip = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.02, 0.16),
        clayMat('#d6dce5', 0.3, 0.85)
      );
      zip.position.set(sign * 0.055, 0.03, 0.08);
      g.add(zip);
    } else if (charId === 'rb_bangs') {
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 6, 12), clayMat('#faf0e6'));
      cuff.position.set(0, 0, -0.02);
      g.add(cuff);
    } else if (charId === 'sheep') {
      const wool = new THREE.Mesh(new THREE.SphereGeometry(0.088, 8, 8), handMat);
      wool.position.set(0, 0.01, 0.0);
      g.add(wool);
    } else if (charId === 'panda') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 6, 12), accentMat);
      band.position.set(0, 0, 0.04);
      g.add(band);
    }

    // Toy rounded hand/paw
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), handMat);
    hand.scale.set(1.05, 0.88, 1.18);
    hand.position.set(0, -0.005, -0.06);
    g.add(hand);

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
