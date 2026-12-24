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

/**
 * Hot-swap GLB asset loader (supports Draco + Meshopt + Mixamo Idle/Run/Jump clips).
 * Reads `public/assets/models/manifest.json` first to prevent 404 console spam when
 * procedural toy models are active.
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
    // Self-hosted Draco decoder under `public/draco/` -> works fully offline & without CDN dependency!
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
   * Attempts to load `public/assets/models/<id>.glb`, normalizes height to `targetHeight` (default 1.7m),
   * aligns pivot to feet center (`y = 0`), enables shadows, and wires Idle/Run/Jump AnimationMixer.
   * Returns `null` if unavailable so caller seamlessly stays on procedural models.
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

    // Measure and normalize height + feet-at-y=0 pivot + optional per-character face-forward offset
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
    cloned.scale.multiplyScalar(scale);
    cloned.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);

    let handBone: THREE.Object3D | null = null;
    const stdMats: THREE.MeshStandardMaterial[] = [];
    cloned.traverse((obj) => {
      if (!handBone && /mixamorig:?righthand|righthand|hand_r|r_hand|wrist_r|weapon_r/i.test(obj.name)) {
        handBone = obj;
      }
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mat) => {
          if (mat instanceof THREE.MeshStandardMaterial) stdMats.push(mat);
        });
      }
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
      fallback.position.set(0.36, targetHeight * 0.56, 0.22);
      wrapper.add(fallback);
      rightHandAnchor = fallback;
    }

    // Wire Mixamo-compatible Idle / Run / Jump clips
    let mixer: THREE.AnimationMixer | null = null;
    const actions: Partial<Record<'idle' | 'run' | 'jump', THREE.AnimationAction>> = {};
    let currentState: 'idle' | 'run' | 'jump' | null = null;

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
    }

    const playClip = (state: 'idle' | 'run' | 'jump') => {
      if (!mixer || currentState === state) return;
      const next = actions[state] ?? actions.idle;
      if (!next) return;
      const prev = currentState ? actions[currentState] : null;
      if (prev && prev !== next) prev.fadeOut(0.16);
      next.reset().fadeIn(0.16).play();
      currentState = state;
    };

    playClip('idle');

    return {
      root: wrapper,
      rightHandAnchor,
      hasBoneAnchor,
      mixer,
      playClip,
      update: (dt: number) => mixer?.update(dt),
      setFlash: (active: boolean) => {
        stdMats.forEach((m) => {
          m.emissive.setHex(active ? 0xff4433 : 0x000000);
          m.emissiveIntensity = active ? 0.5 : 0;
        });
      },
      dispose: () => {
        mixer?.stopAllAction();
      },
    };
  }

  public dispose(): void {
    this.dracoLoader.dispose();
    this.gltfCache.clear();
  }
}
