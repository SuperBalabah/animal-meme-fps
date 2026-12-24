import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { addToonOutline, toonMat } from './StylizedMaterials';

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
  private readonly blimpOrbit: THREE.Group;
  private readonly dustPoints: THREE.Points;
  private skyTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.isMobileDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6db8ff');
    // Warm golden-hour atmospheric perspective haze
    this.scene.fog = new THREE.Fog('#f3c9a8', 48, 148);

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
    this.renderer.toneMappingExposure = 1.12;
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
    this.blimpOrbit = this.setupMemeBlimp();
    this.dustPoints = this.setupSunlitDust();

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
    // Vivid cool-indigo sky bounce vs warm peach rooftop bounce for strong anime figure-ground contrast
    const hemi = new THREE.HemisphereLight(0x8ec5ff, 0xd88c66, 0.86);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    // Rich golden-hour angled key sun casting bold crisp rooftop shadows
    const sun = new THREE.DirectionalLight(0xffdaa2, 2.3);
    sun.position.set(30, 28, 16);
    sun.castShadow = true;

    const shadowSize = this.isMobileDevice ? 512 : 1024;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 115;
    const extent = 30;
    sun.shadow.camera.left = -extent;
    sun.shadow.camera.right = extent;
    sun.shadow.camera.top = extent;
    sun.shadow.camera.bottom = -extent;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 2.4;
    this.scene.add(sun);

    // Vivid sky-cyan rim backlight making cel-shaded silhouettes pop dramatically!
    const rim = new THREE.DirectionalLight(0x6ee7ff, 0.86);
    rim.position.set(-26, 16, -24);
    this.scene.add(rim);

    // Matching viewmodel lights so hands & weapons share identical golden-hour cel shading
    const vmHemi = new THREE.HemisphereLight(0x9bd0ff, 0xe09872, 0.9);
    vmHemi.position.set(0, 6, 0);
    const vmSun = new THREE.DirectionalLight(0xffe0ad, 2.0);
    vmSun.position.set(5, 5, 4);
    const vmRim = new THREE.DirectionalLight(0x6ee7ff, 0.85);
    vmRim.position.set(-5, 3, -4);
    this.vmScene.add(vmHemi, vmSun, vmRim);
  }

  private setupSkyDome(): void {
    const geo = new THREE.SphereGeometry(148, 28, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#1851a8') },
        midColor: { value: new THREE.Color('#47a8ff') },
        horizonColor: { value: new THREE.Color('#ffc47a') },
        sunsetGlow: { value: new THREE.Color('#ff8b6a') },
        bottomColor: { value: new THREE.Color('#e6a994') },
        sunDir: { value: new THREE.Vector3(30, 28, 16).normalize() },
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
        uniform vec3 sunsetGlow;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = d.y;
          vec3 col;
          if (h >= 0.0) {
            vec3 warmHorizon = mix(sunsetGlow, horizonColor, smoothstep(0.0, 0.14, h));
            col = mix(warmHorizon, midColor, smoothstep(0.08, 0.34, h));
            col = mix(col, topColor, smoothstep(0.28, 0.86, h));
          } else {
            col = mix(sunsetGlow, bottomColor, pow(-h, 0.52));
          }
          float sunDot = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.78, 0.45) * pow(sunDot, 10.0) * 0.42;
          col += vec3(1.0, 0.96, 0.82) * smoothstep(0.993, 0.9975, sunDot) * 1.1;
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
    // Cel-shaded anime clouds with soft warm cream highlights & peach shadow band!
    const puffMat = toonMat('#fff8ef', { emissive: '#ffcf9e', emissiveIntensity: 0.18 });

    const clusters = 12;
    const mesh = new THREE.InstancedMesh(puffGeo, puffMat, clusters * 4);
    const dummy = new THREE.Object3D();
    let idx = 0;

    for (let i = 0; i < clusters; i++) {
      const ang = (i / clusters) * Math.PI * 2 + 0.2;
      const dist = 60 + (i % 3) * 18;
      const cx = Math.cos(ang) * dist;
      const cy = 20 + (i % 4) * 5.5;
      const cz = Math.sin(ang) * dist;
      const baseScale = 3.8 + (i % 3) * 1.5;

      const offsets = [
        [0, 0, 0, 1.2, 0.62, 0.95],
        [-1.15, -0.14, 0.1, 0.84, 0.52, 0.78],
        [1.18, -0.12, -0.1, 0.9, 0.55, 0.8],
        [0.22, 0.42, 0.05, 0.74, 0.5, 0.7],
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

  /** Playful orbiting cartoon festival blimp high in the sunset sky! */
  private setupMemeBlimp(): THREE.Group {
    const orbit = new THREE.Group();
    orbit.name = 'MemeBlimpOrbit';
    const blimp = new THREE.Group();
    blimp.position.set(52, 22, 0);
    blimp.rotation.y = Math.PI;

    const hull = new THREE.Mesh(
      new THREE.CapsuleGeometry(2.6, 6.2, 10, 18),
      toonMat('#ff6b4a')
    );
    hull.rotation.x = Math.PI / 2;
    addToonOutline(hull, 0.14);
    blimp.add(hull);

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(2.65, 2.65, 1.8, 18, 1, true),
      toonMat('#ffd43b', { side: THREE.DoubleSide })
    );
    stripe.rotation.x = Math.PI / 2;
    blimp.add(stripe);

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 3.0), toonMat('#25314f'));
    gondola.position.set(0, -3.1, 0);
    addToonOutline(gondola, 0.12);
    blimp.add(gondola);

    const finMat = toonMat('#2ec4b6', { side: THREE.DoubleSide });
    [0, Math.PI / 2, Math.PI, -Math.PI / 2].forEach((rot) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 2.4), finMat);
      fin.position.set(Math.sin(rot) * 2.5, Math.cos(rot) * 2.5, -4.4);
      fin.rotation.z = -rot;
      blimp.add(fin);
    });

    orbit.add(blimp);
    this.scene.add(orbit);
    return orbit;
  }

  /** Lazy golden afternoon dust / blossom motes drifting over the rooftop! */
  private setupSunlitDust(): THREE.Points {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 44;
      positions[i * 3 + 1] = 1 + Math.random() * 11;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    // Soft glowing circular bokeh texture so dust motes look dreamy instead of square pixels
    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 32;
    spriteCanvas.height = 32;
    const sCtx = spriteCanvas.getContext('2d')!;
    const grad = sCtx.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255,248,200,1)');
    grad.addColorStop(0.5, 'rgba(255,220,145,0.65)');
    grad.addColorStop(1, 'rgba(255,200,120,0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 32, 32);
    const spriteTex = new THREE.CanvasTexture(spriteCanvas);

    const mat = new THREE.PointsMaterial({
      color: '#fff1b8',
      map: spriteTex,
      size: 0.42,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'SunlitDust';
    this.scene.add(pts);
    return pts;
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
    this.skyTime += 0.016;
    this.cloudGroup.rotation.y += 0.00022;
    this.blimpOrbit.rotation.y += 0.0009;
    this.blimpOrbit.position.y = Math.sin(this.skyTime * 0.6) * 1.1;
    this.dustPoints.rotation.y += 0.00045;
    this.dustPoints.position.y = Math.sin(this.skyTime * 0.8) * 0.45;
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
