import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface SceneStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
}

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly vmScene: THREE.Scene;
  public readonly vmCamera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isMobileDevice: boolean;
  private readonly resizeObserver: ResizeObserver;
  private readonly handleResizeBound: () => void;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly cloudGroup: THREE.Group;

  constructor(canvas: HTMLCanvasElement) {
    this.isMobileDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#80c7ff');
    this.scene.fog = new THREE.Fog('#dff0ff', 44, 138);

    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    this.camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 230);
    this.camera.rotation.order = 'YXZ';

    // Dedicated viewmodel render pass -> eliminates weapon/hand clipping into walls & crates!
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(75, width / height, 0.05, 12);
    this.vmCamera.rotation.order = 'YXZ';

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobileDevice,
      powerPreference: 'high-performance',
    });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Procedural PMREM studio/sky environment map -> rich vinyl, leather & chrome highlights
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;
    this.vmScene.environment = this.envRT.texture;
    this.vmScene.environmentIntensity = 0.55;

    this.applyPixelRatio();
    this.renderer.setSize(width, height, false);

    this.setupLights();
    this.setupSkyDome();
    this.cloudGroup = this.setupStylizedClouds();

    this.handleResizeBound = () => this.resize();
    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('orientationchange', this.handleResizeBound);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(document.documentElement);
  }

  private applyPixelRatio(): void {
    const cap = this.isMobileDevice ? 1.5 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(dpr);
  }

  private setupLights(): void {
    // Cool sky top bounce + warm apricot rooftop floor bounce
    const hemi = new THREE.HemisphereLight(0xcfeaff, 0xf2cca4, 0.92);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    // Warm golden-afternoon key sun with silky soft shadows
    const sun = new THREE.DirectionalLight(0xfff1d6, 1.85);
    sun.position.set(26, 36, 18);
    sun.castShadow = true;

    const shadowSize = this.isMobileDevice ? 512 : 1024;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 110;
    const extent = 29;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 2.8;
    this.scene.add(sun);

    // Cool sky back rim light so cartoon silhouettes pop dramatically off the rooftop
    const rim = new THREE.DirectionalLight(0x9bc8ff, 0.62);
    rim.position.set(-24, 18, -22);
    this.scene.add(rim);

    // Matching viewmodel lights so hands & weapons share identical shading in vmScene
    const vmHemi = new THREE.HemisphereLight(0xcfeaff, 0xf2cca4, 0.92);
    vmHemi.position.set(0, 6, 0);
    const vmSun = new THREE.DirectionalLight(0xfff1d6, 1.65);
    vmSun.position.set(4, 6, 5);
    const vmRim = new THREE.DirectionalLight(0x9bc8ff, 0.65);
    vmRim.position.set(-5, 3, -4);
    this.vmScene.add(vmHemi, vmSun, vmRim);
  }

  private setupSkyDome(): void {
    const geo = new THREE.SphereGeometry(148, 24, 14);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#2f8be6') },
        midColor: { value: new THREE.Color('#83c8ff') },
        horizonColor: { value: new THREE.Color('#fff2df') },
        bottomColor: { value: new THREE.Color('#f7dcc2') },
        sunDir: { value: new THREE.Vector3(26, 36, 18).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = d.y;
          vec3 col;
          if (h >= 0.0) {
            col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
            col = mix(col, topColor, smoothstep(0.24, 0.85, h));
          } else {
            col = mix(horizonColor, bottomColor, pow(-h, 0.55));
          }
          float sunDot = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.78) * pow(sunDot, 16.0) * 0.28;
          col += vec3(1.0, 0.98, 0.90) * smoothstep(0.996, 0.9985, sunDot) * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(geo, mat);
    dome.name = 'SkyDome';
    dome.frustumCulled = false;
    this.scene.add(dome);
  }

  private setupStylizedClouds(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'Clouds';
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);
    const puffMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.95,
      metalness: 0,
      emissive: '#fff6ea',
      emissiveIntensity: 0.22,
    });

    const clusters = 10;
    const mesh = new THREE.InstancedMesh(puffGeo, puffMat, clusters * 4);
    const dummy = new THREE.Object3D();
    let idx = 0;

    for (let i = 0; i < clusters; i++) {
      const ang = (i / clusters) * Math.PI * 2 + 0.2;
      const dist = 58 + (i % 3) * 18;
      const cx = Math.cos(ang) * dist;
      const cy = 22 + (i % 4) * 5;
      const cz = Math.sin(ang) * dist;
      const baseScale = 3.6 + (i % 3) * 1.4;

      const offsets = [
        [0, 0, 0, 1.15, 0.65, 0.95],
        [-1.1, -0.15, 0.1, 0.82, 0.56, 0.78],
        [1.15, -0.12, -0.1, 0.88, 0.58, 0.8],
        [0.25, 0.42, 0.05, 0.72, 0.52, 0.7],
      ];
      for (const [ox, oy, oz, sx, sy, sz] of offsets) {
        dummy.position.set(cx + ox * baseScale, cy + oy * baseScale, cz + oz * baseScale);
        dummy.rotation.set(0, ang, 0);
        dummy.scale.set(sx * baseScale, sy * baseScale, sz * baseScale);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    this.scene.add(group);
    return group;
  }

  public resize(): void {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = width / height;
    this.vmCamera.updateProjectionMatrix();
    this.applyPixelRatio();
    this.renderer.setSize(width, height, false);
  }

  public render(): void {
    this.cloudGroup.rotation.y += 0.00018;
    if (Math.abs(this.vmCamera.fov - this.camera.fov) > 0.01) {
      this.vmCamera.fov = this.camera.fov;
      this.vmCamera.updateProjectionMatrix();
    }
    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.vmScene, this.vmCamera);
  }

  public getStats(): SceneStats {
    const info = this.renderer.info;
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      pixelRatio: this.renderer.getPixelRatio(),
    };
  }

  public disposeObjectTree(root: THREE.Object3D): void {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => materials.add(m));
        } else {
          materials.add(mesh.material);
        }
      }
    });

    materials.forEach((mat) => {
      for (const value of Object.values(mat)) {
        if (value && typeof value === 'object' && 'isTexture' in value) {
          (value as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    });

    geometries.forEach((geo) => geo.dispose());
  }

  public dispose(): void {
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('orientationchange', this.handleResizeBound);
    this.resizeObserver.disconnect();
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.disposeObjectTree(this.vmScene);
    this.disposeObjectTree(this.scene);
    this.renderer.dispose();
  }
}
