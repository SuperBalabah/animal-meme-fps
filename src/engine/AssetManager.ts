import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface LoadedCharacterGLB {
  root: THREE.Group;
  rightHandAnchor: THREE.Object3D;
  hasBoneAnchor: boolean;
  mixer: THREE.AnimationMixer | null;
  playClip: (state: 'idle' | 'run' | 'jump') => void;
  update: (dt: number) => void;
  setFlash: (active: boolean) => void;
  dispose: () => void;
}

interface ManifestData {
  available?: string[];
}

interface ColorTune {
  /** Perceptual sRGB gamma lift (< 1 lifts dark muddy midtones). */
  gamma: number;
  /** Saturation multiplier around perceptual luminance. */
  sat: number;
  /** Gentle contrast around midpoint 0.52 (in sRGB). */
  contrast: number;
  /** Extra additive brightness lift (in sRGB, keeps blacks clean without crushing). */
  lift: number;
}

const DEFAULT_COLOR_TUNE: ColorTune = { gamma: 1.14, sat: 1.55, contrast: 1.28, lift: -0.02 };

// Per-character vertex color calibration in perceptual sRGB space:
// Deepens baked-grey midtones into crisp blacks/whites and boosts saturation so raw
// image-to-3D scans pop like vibrant Nintendo/vinyl figures under our 2.3x sunset key light!
const CHARACTER_COLOR_TUNES: Record<string, ColorTune> = {
  sheep: { gamma: 1.04, sat: 1.42, contrast: 1.30, lift: -0.01 },
  capybara: { gamma: 1.12, sat: 1.58, contrast: 1.26, lift: -0.02 },
  panda: { gamma: 1.22, sat: 1.32, contrast: 1.48, lift: -0.03 },
  rb_bangs: { gamma: 1.14, sat: 1.78, contrast: 1.30, lift: -0.01 },
  leather_ceo: { gamma: 1.26, sat: 1.58, contrast: 1.40, lift: -0.02 },
};

function linearToSRGB(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function sRGBToLinear(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/**
 * Enhances raw image-to-3D COLOR_0 vertex colors in perceptual sRGB space so they look
 * clean, saturated, and bright under stylized cel-shading instead of muddy/grey.
 */
function enhanceVertexColorAttribute(geo: THREE.BufferGeometry, charId: string): void {
  const attr = geo.getAttribute('color');
  if (!attr || attr.itemSize < 3 || geo.userData.__vcEnhanced) return;

  const tune = CHARACTER_COLOR_TUNES[charId] ?? DEFAULT_COLOR_TUNE;
  const count = attr.count;
  const out = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    let r = linearToSRGB(attr.getX(i));
    let g = linearToSRGB(attr.getY(i));
    let b = linearToSRGB(attr.getZ(i));

    // Gentle gamma lift to open muddy baked-AO midtones while keeping dark accents rich.
    r = Math.pow(r, tune.gamma) + tune.lift;
    g = Math.pow(g, tune.gamma) + tune.lift;
    b = Math.pow(b, tune.gamma) + tune.lift;

    // Gentle contrast around midtone.
    r = (r - 0.5) * tune.contrast + 0.5;
    g = (g - 0.5) * tune.contrast + 0.5;
    b = (b - 0.5) * tune.contrast + 0.5;

    // Saturation boost around Rec.709 perceptual luminance, tapered gently in deep shadows
    // to prevent rainbow chroma noise on dark hair / black leather!
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const shadowFade = Math.max(0, Math.min(1, (lum - 0.08) / 0.18));
    const effSat = 0.88 + (tune.sat - 0.88) * shadowFade;
    r = lum + (r - lum) * effSat;
    g = lum + (g - lum) * effSat;
    b = lum + (b - lum) * effSat;

    // Soft highlight clamp & back to linear for Three.js shader pipeline.
    out[i * 3] = sRGBToLinear(Math.max(0, Math.min(1, r)));
    out[i * 3 + 1] = sRGBToLinear(Math.max(0, Math.min(1, g)));
    out[i * 3 + 2] = sRGBToLinear(Math.max(0, Math.min(1, b)));
  }

  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
  geo.userData.__vcEnhanced = true;
}

let sharedSoftToonRamp: THREE.DataTexture | null = null;
function getSoftVertexToonRamp(): THREE.DataTexture {
  if (sharedSoftToonRamp) return sharedSoftToonRamp;
  // Crisp balanced 4-step cel-shading ramp matched to rooftop key/hemi light ratio!
  const data = new Uint8Array([
    118, 118, 118, 255,
    170, 170, 170, 255,
    218, 218, 218, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedSoftToonRamp = tex;
  return tex;
}

/**
 * Hot-swap GLB asset loader (supports local Draco `public/draco/`, Meshopt,
 * vertex-colored meshes with perceptual sRGB lift + bright-floor cel shading,
 * missing normals auto-compute, static bouncy fallback locomotion, and Mixamo clips).
 */
export class AssetManager {
  private readonly loader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly gltfCache = new Map<string, GLTF>();
  private availableIds: Set<string> | null = null;
  private manifestPromise: Promise<Set<string>> | null = null;
  private readonly baseUrl: string;

  constructor() {
    this.baseUrl = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(`${this.baseUrl}draco/`);
    this.loader = new GLTFLoader();
    this.loader.setDRACOLoader(this.dracoLoader);
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  public async loadManifest(): Promise<Set<string>> {
    if (this.availableIds) return this.availableIds;
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = (async () => {
      try {
        const res = await fetch(`${this.baseUrl}assets/models/manifest.json`, { cache: 'no-cache' });
        if (!res.ok) {
          this.availableIds = new Set();
          return this.availableIds;
        }
        const data = (await res.json()) as ManifestData;
        this.availableIds = new Set(Array.isArray(data.available) ? data.available : []);
        return this.availableIds;
      } catch {
        this.availableIds = new Set();
        return this.availableIds;
      }
    })();

    return this.manifestPromise;
  }

  public async hasModel(id: string): Promise<boolean> {
    const set = await this.loadManifest();
    return set.has(id);
  }

  private async fetchGLTF(id: string): Promise<GLTF | null> {
    const cached = this.gltfCache.get(id);
    if (cached) return cached;
    if (!(await this.hasModel(id))) return null;

    const url = `${this.baseUrl}assets/models/${encodeURIComponent(id)}.glb`;
    try {
      const gltf = await this.loader.loadAsync(url);
      this.gltfCache.set(id, gltf);
      return gltf;
    } catch {
      return null;
    }
  }

  /**
   * Loads `public/assets/models/<id>.glb`, normalizes height to `targetHeight` (1.7m),
   * aligns feet pivot to `y = 0`, enables vertexColors & computes missing normals,
   * locates right-hand bone (or fallback anchor), and wires Mixamo or bouncy static idle/run/jump!
   */
  public async tryInstantiateCharacter(
    id: string,
    targetHeight = 1.7,
    rotationOffsetY = 0
  ): Promise<LoadedCharacterGLB | null> {
    const gltf = await this.fetchGLTF(id);
    if (!gltf) return null;

    const cloned = SkeletonUtils.clone(gltf.scene);
    const wrapper = new THREE.Group();
    wrapper.name = `GLB_${id}`;

    if (Math.abs(rotationOffsetY) > 1e-4) {
      cloned.rotation.y = rotationOffsetY;
      cloned.updateMatrixWorld(true);
    }

    const box = new THREE.Box3().setFromObject(cloned);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    const scaledWidth = size.x * scale;
    const scaledDepth = size.z * scale;
    cloned.scale.multiplyScalar(scale);
    cloned.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    let handBone: THREE.Object3D | null = null;
    const flashMats: Array<THREE.MeshStandardMaterial | THREE.MeshToonMaterial> = [];
    const ownedMats: THREE.Material[] = [];
    const toonRamp = getSoftVertexToonRamp();

    cloned.traverse((obj) => {
      if (!handBone && /mixamorig:?righthand|righthand|hand_r|r_hand|wrist_r|weapon_r/i.test(obj.name)) {
        handBone = obj;
      }
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;

      m.castShadow = true;
      m.receiveShadow = true;

      // Ensure missing normals are computed cleanly for vertex-colored raw scans
      if (m.geometry && !m.geometry.getAttribute('normal')) {
        m.geometry.computeVertexNormals();
      }
      const hasVertexColors = Boolean(m.geometry?.getAttribute('color'));
      if (hasVertexColors && m.geometry) {
        enhanceVertexColorAttribute(m.geometry, id);
      }

      const origMats = Array.isArray(m.material) ? m.material : [m.material];
      const nextMats = origMats.map((mat) => {
        // For raw vertex-colored scans (no texture map), use bright-floor MeshToonMaterial
        // so baked AO never double-darkens under PBR shadows and silhouettes match our rooftop style!
        const hasTexture =
          mat instanceof THREE.MeshStandardMaterial && Boolean(mat.map);
        if (hasVertexColors && !hasTexture) {
          const toon = new THREE.MeshToonMaterial({
            color: '#d4d4d4',
            vertexColors: true,
            gradientMap: toonRamp,
          });
          flashMats.push(toon);
          ownedMats.push(toon);
          return toon;
        }
        if (mat instanceof THREE.MeshStandardMaterial) {
          // Clone material so hit-flash emissive doesn't flash every clone of the same character!
          const clonedMat = mat.clone();
          if (hasVertexColors) {
            clonedMat.vertexColors = true;
            clonedMat.roughness = 0.78;
            clonedMat.metalness = 0.02;
            clonedMat.envMapIntensity = 0.42;
          }
          clonedMat.needsUpdate = true;
          flashMats.push(clonedMat);
          ownedMats.push(clonedMat);
          return clonedMat;
        }
        const fallback = new THREE.MeshToonMaterial({
          color: '#ffffff',
          vertexColors: hasVertexColors,
          gradientMap: toonRamp,
        });
        flashMats.push(fallback);
        ownedMats.push(fallback);
        return fallback;
      });
      m.material = Array.isArray(m.material) ? nextMats : nextMats[0];
    });
    wrapper.add(cloned);

    let rightHandAnchor: THREE.Object3D;
    let hasBoneAnchor = false;
    if (handBone) {
      rightHandAnchor = handBone;
      hasBoneAnchor = true;
    } else {
      const fallback = new THREE.Group();
      fallback.name = 'GLB_RightHandFallback';
      // Character faces +Z, so character's right side is -X.
      // Mount gun cleanly in front of right hand/waist to avoid torso clipping.
      fallback.position.set(
        -Math.max(0.42, scaledWidth * 0.34),
        targetHeight * 0.43,
        Math.max(0.32, scaledDepth * 0.28)
      );
      wrapper.add(fallback);
      rightHandAnchor = fallback;
    }

    // Wire Mixamo Idle / Run / Jump clips OR fallback playful static toy bounce!
    let mixer: THREE.AnimationMixer | null = null;
    const actions: Partial<Record<'idle' | 'run' | 'jump', THREE.AnimationAction>> = {};
    let currentState: 'idle' | 'run' | 'jump' = 'idle';
    let bounceTime = Math.random() * Math.PI * 2;
    const baseClonedY = cloned.position.y;

    if (gltf.animations.length > 0) {
      mixer = new THREE.AnimationMixer(cloned);
      const findClip = (keywords: string[]) =>
        gltf.animations.find((clip) =>
          keywords.some((kw) => clip.name.toLowerCase().includes(kw))
        );
      const idleClip = findClip(['idle', 'stand', 'breath']) ?? gltf.animations[0];
      const runClip = findClip(['run', 'jog', 'walk', 'sprint']);
      const jumpClip = findClip(['jump', 'hop', 'air']);

      if (idleClip) actions.idle = mixer.clipAction(idleClip);
      if (runClip) actions.run = mixer.clipAction(runClip);
      if (jumpClip) actions.jump = mixer.clipAction(jumpClip);
      actions.idle?.reset().play();
    }

    const playClip = (state: 'idle' | 'run' | 'jump') => {
      if (currentState === state) return;
      if (mixer) {
        const next = actions[state] ?? actions.idle;
        const prev = actions[currentState];
        if (next && next !== prev) {
          prev?.fadeOut(0.16);
          next.reset().fadeIn(0.16).play();
        }
      }
      currentState = state;
    };

    return {
      root: wrapper,
      rightHandAnchor,
      hasBoneAnchor,
      mixer,
      playClip,
      update: (dt: number) => {
        if (mixer) {
          mixer.update(dt);
          return;
        }
        // Subtle lively vinyl-toy bob & waddle for static unrigged GLB models
        bounceTime += dt;
        if (currentState === 'run') {
          cloned.position.y = baseClonedY + Math.abs(Math.sin(bounceTime * 12)) * 0.085;
          cloned.rotation.z = Math.sin(bounceTime * 12) * 0.075;
        } else if (currentState === 'jump') {
          cloned.position.y = baseClonedY + 0.05;
          cloned.rotation.z = 0;
        } else {
          cloned.position.y = baseClonedY + Math.sin(bounceTime * 2.4) * 0.018;
          cloned.rotation.z = Math.sin(bounceTime * 1.4) * 0.018;
        }
      },
      setFlash: (active: boolean) => {
        flashMats.forEach((m) => {
          m.emissive.setHex(active ? 0xff4433 : 0x000000);
          m.emissiveIntensity = active ? 0.55 : 0;
        });
      },
      dispose: () => {
        mixer?.stopAllAction();
        ownedMats.forEach((m) => m.dispose());
      },
    };
  }

  public dispose(): void {
    this.dracoLoader.dispose();
    this.gltfCache.clear();
  }
}
