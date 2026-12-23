import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  ChevronDown,
  Crosshair,
  Cuboid,
  Grid3X3,
  Maximize2,
  Minimize2,
  MousePointer2,
  Pause,
  Play,
  RefreshCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { formatNumber } from '../lib/glb';
import type { LoadedModel } from '../types';

interface ModelViewerProps {
  model: LoadedModel;
  /** glTF primitive keys (`"meshIndex:primitiveIndex"`) to spotlight. */
  highlightKeys?: Set<string>;
  highlightLabel?: string | null;
  onClearHighlight?: () => void;
}

type ViewerStatus = 'loading' | 'ready' | 'error';

interface ClipInfo {
  name: string;
  duration: number;
}

/* -------------------------------------------------------------------------- */
/* Code → 3D part highlighting                                                */
/* -------------------------------------------------------------------------- */

const HIGHLIGHT_COLOR = 0xc9f26b;
const DIM_FACTOR = 0.22;
const EMPTY_HIGHLIGHT_KEYS = new Set<string>();

type MaterialSlot = THREE.Material | THREE.Material[];
type PulsingMaterial = THREE.Material & { emissive: THREE.Color; emissiveIntensity: number };

interface MeshEntry {
  mesh: THREE.Mesh;
  key: string;
  original: MaterialSlot;
}

interface HighlightOverlay {
  parent: THREE.Object3D;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

interface HighlightState {
  entries: MeshEntry[];
  overlays: HighlightOverlay[];
  cloneMaterials: THREE.Material[];
  pulseMaterials: PulsingMaterial[];
  pulseOverlays: THREE.MeshBasicMaterial[];
  targetMeshes: THREE.Mesh[];
  active: boolean;
  matched: number;
}

function createHighlightState(entries: MeshEntry[]): HighlightState {
  return {
    entries,
    overlays: [],
    cloneMaterials: [],
    pulseMaterials: [],
    pulseOverlays: [],
    targetMeshes: [],
    active: false,
    matched: 0,
  };
}

function clearHighlightState(state: HighlightState): void {
  for (const entry of state.entries) entry.mesh.material = entry.original;
  for (const overlay of state.overlays) {
    overlay.parent.remove(overlay.mesh);
    overlay.material.dispose();
  }
  for (const material of state.cloneMaterials) material.dispose();
  state.overlays = [];
  state.cloneMaterials = [];
  state.pulseMaterials = [];
  state.pulseOverlays = [];
  state.targetMeshes = [];
  state.active = false;
  state.matched = 0;
}

function cloneMaterialForHighlight(source: THREE.Material, target: boolean, state: HighlightState): THREE.Material {
  const clone = source.clone();
  state.cloneMaterials.push(clone);
  const tintable = clone as THREE.Material & {
    color?: THREE.Color;
    emissive?: THREE.Color;
    emissiveIntensity?: number;
    envMapIntensity?: number;
  };

  if (target) {
    if (tintable.emissive && tintable.emissive.isColor) {
      tintable.emissive.setHex(HIGHLIGHT_COLOR);
      tintable.emissiveIntensity = 0.9;
      state.pulseMaterials.push(tintable as unknown as PulsingMaterial);
    }
  } else {
    // Push untouched parts into the background so the selected part pops.
    if (tintable.color?.isColor) tintable.color.multiplyScalar(DIM_FACTOR);
    if (tintable.emissive?.isColor) tintable.emissive.multiplyScalar(0.15);
    if (typeof tintable.envMapIntensity === 'number') tintable.envMapIntensity *= 0.55;
  }

  return clone;
}

function applyHighlight(state: HighlightState, keys: Set<string>, wireframeEnabled: boolean): number {
  clearHighlightState(state);
  if (keys.size === 0) return 0;

  const targets = state.entries.filter((entry) => keys.has(entry.key));
  if (targets.length === 0) return 0;
  const targetSet = new Set(targets);

  for (const entry of state.entries) {
    const target = targetSet.has(entry);
    entry.mesh.material = Array.isArray(entry.original)
      ? entry.original.map((material) => cloneMaterialForHighlight(material, target, state))
      : cloneMaterialForHighlight(entry.original, target, state);

    if (!target) continue;
    state.targetMeshes.push(entry.mesh);

    // A light wireframe shell makes the silhouette readable even for unlit materials.
    const skinned = entry.mesh as THREE.Mesh & { isSkinnedMesh?: boolean };
    const hasMorphs = (entry.mesh.morphTargetInfluences?.length ?? 0) > 0;
    if (wireframeEnabled || skinned.isSkinnedMesh || hasMorphs) continue;

    const overlayMaterial = new THREE.MeshBasicMaterial({
      color: HIGHLIGHT_COLOR,
      wireframe: true,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const overlay = new THREE.Mesh(entry.mesh.geometry, overlayMaterial);
    overlay.name = 'glb-highlight-overlay';
    overlay.renderOrder = 10;
    overlay.castShadow = false;
    overlay.receiveShadow = false;
    overlay.frustumCulled = entry.mesh.frustumCulled;
    overlay.raycast = () => {};
    entry.mesh.add(overlay);
    state.overlays.push({ parent: entry.mesh, mesh: overlay, material: overlayMaterial });
    state.pulseOverlays.push(overlayMaterial);
  }

  state.active = true;
  state.matched = targets.length;
  return targets.length;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function applyWireframe(root: THREE.Object3D | null, enabled: boolean): void {
  if (!root) return;
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      const candidate = material as THREE.Material & { wireframe?: boolean };
      if (typeof candidate.wireframe !== 'boolean') continue;
      if (material.userData.originalWireframe === undefined) {
        material.userData.originalWireframe = candidate.wireframe;
      }
      candidate.wireframe = enabled ? true : Boolean(material.userData.originalWireframe);
    }
  });
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh & {
      isSkinnedMesh?: boolean;
      skeleton?: { dispose?: () => void };
    };
    if (mesh.geometry) mesh.geometry.dispose();
    const materials = mesh.material
      ? Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material]
      : [];
    for (const material of materials) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) {
          (value as THREE.Texture).dispose();
        }
      }
      material.dispose();
    }
    if (mesh.isSkinnedMesh && mesh.skeleton?.dispose) mesh.skeleton.dispose();
  });
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return 'GLTFLoader 返回了未知错误，模型可能使用了不支持的 glTF 扩展。';
}

/**
 * Finds the smallest camera distance along `viewDir` that keeps every corner
 * of the bounding box inside `fill` (fraction of the viewport half-extent).
 */
function computeFitDistance(
  box: THREE.Box3,
  center: THREE.Vector3,
  viewDir: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
  fill = 0.78,
): number {
  const forward = viewDir.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanH = tanV * Math.max(camera.aspect, 0.2);
  const corner = new THREE.Vector3();
  let distance = 0;

  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).sub(center);
        const towardCamera = corner.dot(forward);
        distance = Math.max(
          distance,
          towardCamera + Math.abs(corner.dot(right)) / (tanH * fill),
          towardCamera + Math.abs(corner.dot(up)) / (tanV * fill),
        );
      }
    }
  }

  return Number.isFinite(distance) && distance > 0 ? distance : 1;
}

function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

interface ToolButtonProps {
  tip: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
}

function ToolButton({ tip, onClick, children, active, disabled }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`tool-btn ${active ? 'is-active' : ''}`}
      onClick={onClick}
      data-tip={tip}
      aria-label={tip}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function ModelViewer({
  model,
  highlightKeys = EMPTY_HIGHLIGHT_KEYS,
  highlightLabel = null,
  onClearHighlight,
}: ModelViewerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [status, setStatus] = useState<ViewerStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEmpty, setIsEmpty] = useState(false);

  const [autoRotate, setAutoRotate] = useState(() => !prefersReducedMotion());
  const [wireframe, setWireframe] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [clips, setClips] = useState<ClipInfo[]>([]);
  const [activeClip, setActiveClip] = useState(0);
  const [isPlaying, setIsPlaying] = useState(() => !prefersReducedMotion());
  const [progress, setProgress] = useState(0);
  const [highlightedCount, setHighlightedCount] = useState(0);

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const modelRef = useRef<THREE.Object3D | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef<THREE.AnimationAction[]>([]);
  const activeClipRef = useRef(0);
  const playingRef = useRef(isPlaying);
  const wireframeRef = useRef(wireframe);
  const showGridRef = useRef(showGrid);
  const autoRotateRef = useRef(autoRotate);
  const highlightStateRef = useRef<HighlightState | null>(null);
  const highlightKeysRef = useRef(highlightKeys);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const floorRef = useRef<THREE.Mesh | null>(null);
  const initialViewRef = useRef<{ position: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  // ---------------------------------------------------------------------------
  // Three.js scene lifecycle (the component is keyed per uploaded model).
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let envTexture: THREE.Texture | null = null;
    let grid: THREE.GridHelper | null = null;
    let floor: THREE.Mesh | null = null;
    let modelRoot: THREE.Object3D | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let actions: THREE.AnimationAction[] = [];
    let dracoLoader: DRACOLoader | null = null;
    let ktx2Loader: KTX2Loader | null = null;
    let resizeObserver: ResizeObserver | null = null;

    setStatus('loading');
    setErrorMessage(null);
    setIsEmpty(false);

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setStatus('error');
      setErrorMessage('当前浏览器无法创建 WebGL 上下文。请确认已开启硬件加速，或更换现代浏览器后重试。');
      return;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = renderer.domElement;
    canvas.className = 'viewer-canvas';
    canvas.setAttribute('aria-label', '可交互的 3D 模型预览画布');
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.01, 1000);
    cameraRef.current = camera;

    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 0.85;
    controls.panSpeed = 0.8;
    controls.screenSpacePanning = true;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.35;
    controlsRef.current = controls;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envTexture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    scene.environment = envTexture;
    scene.environmentIntensity = 0.9;

    const hemiLight = new THREE.HemisphereLight(0xdce8ff, 0x15171b, 0.38);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.00015;
    scene.add(keyLight, keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x93b8ff, 1.2);
    scene.add(rimLight, rimLight.target);

    const fillLight = new THREE.DirectionalLight(0xffe8d2, 0.4);
    scene.add(fillLight, fillLight.target);

    resizeObserver = new ResizeObserver(() => {
      if (!renderer) return;
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (nextWidth < 2 || nextHeight < 2) return;
      renderer.setSize(nextWidth, nextHeight);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
    });
    resizeObserver.observe(container);

    const baseUrl = import.meta.env.BASE_URL;

    try {
      dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath(`${baseUrl}vendor/draco/`);

      ktx2Loader = new KTX2Loader();
      ktx2Loader.setTranscoderPath(`${baseUrl}vendor/basis/`);
      ktx2Loader.detectSupport(renderer);

      const loader = new GLTFLoader();
      loader.setDRACOLoader(dracoLoader);
      loader.setKTX2Loader(ktx2Loader);
      loader.setMeshoptDecoder(MeshoptDecoder);

      loader.parse(
        model.buffer,
        '',
        (gltf) => {
          if (cancelled || !renderer || !controls) {
            disposeObject3D(gltf.scene);
            return;
          }

          const root = gltf.scene;
          modelRoot = root;
          modelRef.current = root;

          let meshCount = 0;
          const meshEntries: MeshEntry[] = [];
          root.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              meshCount += 1;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              // Double-sided thin geometry such as visors / planes reads better slightly lit.
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const material of materials) {
                if (material && (material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                  material.shadowSide = THREE.FrontSide;
                }
              }

              // GLTFLoader records which glTF mesh / primitive each Mesh came from.
              const association = gltf.parser.associations.get(mesh);
              if (association && typeof association.meshes === 'number') {
                meshEntries.push({
                  mesh,
                  key: `${association.meshes}:${association.primitives ?? 0}`,
                  original: mesh.material,
                });
              }
            }
          });

          const highlightState = createHighlightState(meshEntries);
          highlightStateRef.current = highlightState;

          scene.add(root);
          root.updateMatrixWorld(true);

          const box = new THREE.Box3().setFromObject(root);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          let maxDim = Math.max(size.x, size.y, size.z);
          if (!Number.isFinite(maxDim) || maxDim <= 0) {
            maxDim = 1;
            center.set(0, 0, 0);
            box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
          }
          const floorY = box.min.y - maxDim * 0.012;

          // Ground grid and a transparent plane that only catches shadows.
          grid = new THREE.GridHelper(maxDim * 26, 52, 0x5a6678, 0x2b333f);
          const gridMaterial = grid.material as THREE.LineBasicMaterial;
          gridMaterial.transparent = true;
          gridMaterial.opacity = 0.42;
          gridMaterial.depthWrite = false;
          grid.position.y = floorY;
          grid.visible = showGridRef.current;
          grid.renderOrder = 1;
          scene.add(grid);
          gridRef.current = grid;

          floor = new THREE.Mesh(
            new THREE.PlaneGeometry(maxDim * 26, maxDim * 26),
            new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32 }),
          );
          floor.rotation.x = -Math.PI / 2;
          floor.position.set(center.x, floorY - maxDim * 0.0015, center.z);
          floor.receiveShadow = true;
          floor.visible = showGridRef.current;
          scene.add(floor);
          floorRef.current = floor;

          // Frame the camera so the projected bounding box fits with a margin.
          const viewDir = new THREE.Vector3(1.0, 0.52, 1.35).normalize();
          const distance = computeFitDistance(box, center, viewDir, camera, 0.66);

          camera.near = Math.max(distance / 120, 0.001);
          camera.far = distance * 30;
          camera.position.copy(center).addScaledVector(viewDir, distance);
          camera.updateProjectionMatrix();

          controls.target.copy(center);
          controls.minDistance = maxDim * 0.08;
          controls.maxDistance = distance * 6;
          controls.autoRotate = autoRotateRef.current;
          controls.update();

          initialViewRef.current = {
            position: camera.position.clone(),
            target: center.clone(),
          };

          scene.fog = new THREE.Fog(0x0c0f13, distance * 1.6, distance * 4.8);

          keyLight.position
            .copy(center)
            .add(new THREE.Vector3(maxDim * 1.4, maxDim * 2.4, maxDim * 1.7));
          keyLight.target.position.copy(center);
          keyLight.shadow.camera.left = -maxDim * 1.4;
          keyLight.shadow.camera.right = maxDim * 1.4;
          keyLight.shadow.camera.top = maxDim * 1.4;
          keyLight.shadow.camera.bottom = -maxDim * 1.4;
          keyLight.shadow.camera.near = 0.01;
          keyLight.shadow.camera.far = maxDim * 8;
          keyLight.shadow.normalBias = maxDim * 0.012;
          keyLight.shadow.camera.updateProjectionMatrix();

          rimLight.position
            .copy(center)
            .add(new THREE.Vector3(-maxDim * 2.0, maxDim * 1.0, -maxDim * 1.6));
          rimLight.target.position.copy(center);

          fillLight.position
            .copy(center)
            .add(new THREE.Vector3(-maxDim * 1.5, maxDim * 0.4, maxDim * 1.8));
          fillLight.target.position.copy(center);

          if (wireframeRef.current) applyWireframe(root, true);

          // Animations.
          if (gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(root);
            actions = gltf.animations.map((clip) => mixer!.clipAction(clip));
            mixerRef.current = mixer;
            actionsRef.current = actions;
            activeClipRef.current = 0;
            const first = actions[0];
            if (first) {
              first.reset().play();
              first.paused = !playingRef.current;
            }
            setClips(
              gltf.animations.map((clip, index) => ({
                name: clip.name || `动画 ${index + 1}`,
                duration: clip.duration,
              })),
            );
            setActiveClip(0);
            setProgress(0);
          }

          setIsEmpty(meshCount === 0);
          setHighlightedCount(
            applyHighlight(highlightState, highlightKeysRef.current, wireframeRef.current),
          );

          let previousTime = performance.now();
          let elapsed = 0;
          let lastProgressPush = 0;

          const tick = () => {
            if (!renderer) return;
            const now = performance.now();
            const delta = Math.min(Math.max((now - previousTime) / 1000, 0), 0.1);
            previousTime = now;
            elapsed += delta;

            if (mixerRef.current) {
              mixerRef.current.update(playingRef.current ? delta : 0);
            }
            controls?.update(delta);

            const highlight = highlightStateRef.current;
            if (highlight?.active) {
              const wave = 0.5 + 0.5 * Math.sin(elapsed * 4.4 - Math.PI / 2);
              for (const material of highlight.pulseMaterials) {
                material.emissiveIntensity = 0.74 + wave * 0.56;
              }
              for (const material of highlight.pulseOverlays) {
                material.opacity = 0.22 + wave * 0.2;
              }
            }

            renderer.render(scene, camera);

            if (elapsed - lastProgressPush > 0.08) {
              lastProgressPush = elapsed;
              const action = actionsRef.current[activeClipRef.current];
              if (action) {
                const duration = action.getClip().duration || 1;
                const next = Math.min(Math.max((action.time % duration) / duration, 0), 1);
                setProgress((previous) => (Math.abs(previous - next) > 0.002 ? next : previous));
              }
            }
          };

          // Draw the first frame before lifting the loading curtain.
          renderer.render(scene, camera);
          renderer.setAnimationLoop(tick);
          setStatus('ready');
        },
        (error) => {
          if (cancelled) return;
          console.error('[GLB LAB] GLTFLoader failed to parse the model:', error);
          setErrorMessage(extractErrorMessage(error));
          setStatus('error');
        },
      );
    } catch (error) {
      if (!cancelled) {
        console.error('[GLB LAB] Failed to initialise the viewer:', error);
        setErrorMessage(extractErrorMessage(error));
        setStatus('error');
      }
    }

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      renderer?.setAnimationLoop(null);
      controls?.dispose();
      mixer?.stopAllAction();
      if (mixer && modelRoot) mixer.uncacheRoot(modelRoot);
      if (highlightStateRef.current) clearHighlightState(highlightStateRef.current);
      highlightStateRef.current = null;
      if (modelRoot) disposeObject3D(modelRoot);
      if (grid) {
        grid.geometry.dispose();
        (grid.material as THREE.Material).dispose();
      }
      if (floor) {
        floor.geometry.dispose();
        (floor.material as THREE.Material).dispose();
      }
      envTexture?.dispose();
      dracoLoader?.dispose();
      ktx2Loader?.dispose();
      if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
        if (renderer.domElement.parentElement === container) {
          container.removeChild(renderer.domElement);
        }
      }

      controlsRef.current = null;
      cameraRef.current = null;
      modelRef.current = null;
      mixerRef.current = null;
      actionsRef.current = [];
      gridRef.current = null;
      floorRef.current = null;
      initialViewRef.current = null;
    };
    // The component is keyed by model id, so this effect runs once per upload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // Keep imperative Three.js objects in sync with the UI toggles.
  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    wireframeRef.current = wireframe;
    const state = highlightStateRef.current;
    if (state) clearHighlightState(state);
    applyWireframe(modelRef.current, wireframe);
    if (state) {
      setHighlightedCount(applyHighlight(state, highlightKeysRef.current, wireframe));
    }
  }, [wireframe]);

  useEffect(() => {
    highlightKeysRef.current = highlightKeys;
    const state = highlightStateRef.current;
    if (!state) return;
    setHighlightedCount(applyHighlight(state, highlightKeys, wireframeRef.current));
  }, [highlightKeys]);

  useEffect(() => {
    showGridRef.current = showGrid;
    if (gridRef.current) gridRef.current.visible = showGrid;
    if (floorRef.current) floorRef.current.visible = showGrid;
  }, [showGrid]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === panelRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const resetView = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const view = initialViewRef.current;
    if (!camera || !controls || !view) return;
    camera.position.copy(view.position);
    controls.target.copy(view.target);
    controls.update();
  }, []);

  // Frames the selected part using the current viewing direction.
  const focusHighlight = useCallback(() => {
    const state = highlightStateRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!state || !state.active || state.targetMeshes.length === 0 || !camera || !controls) return;

    const box = new THREE.Box3();
    let hasBox = false;
    for (const mesh of state.targetMeshes) {
      const partBox = new THREE.Box3().setFromObject(mesh);
      if (partBox.isEmpty()) continue;
      box.union(partBox);
      hasBox = true;
    }
    if (!hasBox) return;

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
    const viewDir = camera.position.clone().sub(controls.target);
    if (viewDir.lengthSq() < 1e-10) viewDir.set(1.0, 0.52, 1.35);
    viewDir.normalize();

    const distance = computeFitDistance(box, center, viewDir, camera, 0.52);
    camera.near = Math.min(camera.near, Math.max(distance / 120, 0.0001));
    camera.far = Math.max(camera.far, distance * 30);
    camera.position.copy(center).addScaledVector(viewDir, distance);
    camera.updateProjectionMatrix();

    controls.target.copy(center);
    controls.minDistance = Math.min(controls.minDistance, maxDim * 0.08);
    controls.maxDistance = Math.max(controls.maxDistance, distance * 6);
    controls.update();
  }, []);

  const handleSelectClip = useCallback((index: number) => {
    const action = actionsRef.current[index];
    if (!action) return;
    const previous = actionsRef.current[activeClipRef.current];
    if (previous && previous !== action) previous.stop();

    action.reset();
    action.play();
    action.paused = !playingRef.current;

    activeClipRef.current = index;
    setActiveClip(index);
    setProgress(0);
  }, []);

  const handleTogglePlay = useCallback(() => {
    const action = actionsRef.current[activeClipRef.current];
    if (!action) return;
    const next = !playingRef.current;
    playingRef.current = next;
    action.paused = !next;
    setIsPlaying(next);
  }, []);

  const handleSeek = useCallback((value: number) => {
    const action = actionsRef.current[activeClipRef.current];
    if (!action) return;
    const duration = action.getClip().duration || 0;
    action.time = Math.min(Math.max(value, 0), 0.9999) * duration;
    mixerRef.current?.update(0);
    setProgress(value);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (document.fullscreenElement === panel) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (panel.requestFullscreen) {
      void panel.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const stats = model.parsed.stats;
  const ready = status === 'ready';
  const currentClipInfo = clips[activeClip];
  const activeDuration = currentClipInfo?.duration ?? 0;

  const statItems = [
    { label: '网格', value: formatNumber(stats.meshes), title: `${stats.meshes} 个网格定义 / ${stats.primitives} 个图元` },
    { label: '三角面', value: formatNumber(stats.triangles), title: `${stats.triangles} 个三角面` },
    { label: '顶点', value: formatNumber(stats.vertices), title: `${stats.vertices} 个顶点` },
    { label: '材质', value: formatNumber(stats.materials), title: `${stats.materials} 个材质` },
  ];

  return (
    <div className={`viewer-panel ${isFullscreen ? 'is-fullscreen' : ''}`} ref={panelRef}>
      <div className={`viewer-stage ${clips.length > 0 ? 'has-anim' : ''}`}>
        <div className="viewer-canvas-wrap" ref={containerRef} />

        {status === 'loading' && (
          <div className="viewer-overlay viewer-loading" role="status" aria-live="polite">
            <div className="loading-orbit" aria-hidden="true">
              <Cuboid size={26} strokeWidth={1.3} />
            </div>
            <p className="overlay-title">正在构建 3D 场景</p>
            <p className="overlay-sub">上传纹理、编译着色器并应用环境光照…</p>
          </div>
        )}

        {status === 'error' && (
          <div className="viewer-overlay viewer-error" role="alert">
            <div className="viewer-error-card">
              <span className="viewer-error-icon" aria-hidden="true">
                <AlertTriangle size={22} />
              </span>
              <p className="overlay-title">3D 预览失败</p>
              <p className="overlay-sub">
                Three.js 无法渲染这个模型，但右侧的解析结果仍然可用。
              </p>
              {errorMessage && <code className="viewer-error-detail">{errorMessage}</code>}
              <p className="viewer-error-hint">
                请检查文件是否完整，或尝试更换模型。若使用了特殊扩展，可在「文件概览」中查看扩展列表。
              </p>
            </div>
          </div>
        )}

        {ready && isEmpty && (
          <div className="viewer-empty-note" role="status">
            <Cuboid size={18} />
            这个 GLB 文件中没有可渲染的网格几何体
          </div>
        )}

        {ready && (
          <>
            {highlightedCount > 0 && highlightLabel && (
              <div className="viewer-focus-badge" role="status" aria-live="polite">
                <span className="focus-badge-dot" aria-hidden="true" />
                <span className="focus-badge-copy">
                  <span className="focus-badge-kicker">已高亮</span>
                  <span className="focus-badge-label" title={highlightLabel}>
                    {highlightLabel}
                  </span>
                </span>
                <span className="focus-badge-count">{highlightedCount} 个网格</span>
                <button
                  type="button"
                  className="focus-badge-btn"
                  onClick={focusHighlight}
                  title="将镜头聚焦到该部件"
                >
                  <Crosshair size={13} strokeWidth={2} />
                  <span>聚焦</span>
                </button>
                <button
                  type="button"
                  className="focus-badge-close"
                  onClick={onClearHighlight}
                  title="清除高亮（Esc）"
                  aria-label="清除高亮"
                >
                  <X size={14} strokeWidth={2.2} />
                </button>
              </div>
            )}

            <div className="viewer-topline">
              <div className="viewer-tag" title={model.fileName}>
                <span className="live-dot" aria-hidden="true" />
                <span className="viewer-tag-label">3D VIEWPORT</span>
                <span className="viewer-tag-sep" aria-hidden="true" />
                <span className="viewer-tag-name">{model.fileName}</span>
              </div>

              <div className="viewer-toolbar" role="toolbar" aria-label="视图控制">
                <ToolButton
                  tip={autoRotate ? '暂停自动旋转' : '开启自动旋转'}
                  active={autoRotate}
                  onClick={() => setAutoRotate((value) => !value)}
                >
                  <RotateCw size={16} strokeWidth={1.9} />
                </ToolButton>
                <ToolButton
                  tip={wireframe ? '关闭线框模式' : '开启线框模式'}
                  active={wireframe}
                  onClick={() => setWireframe((value) => !value)}
                >
                  <Cuboid size={16} strokeWidth={1.9} />
                </ToolButton>
                <ToolButton
                  tip={showGrid ? '隐藏地面网格' : '显示地面网格'}
                  active={showGrid}
                  onClick={() => setShowGrid((value) => !value)}
                >
                  <Grid3X3 size={16} strokeWidth={1.9} />
                </ToolButton>
                <span className="toolbar-divider" aria-hidden="true" />
                <ToolButton tip="重置视角" onClick={resetView}>
                  <RefreshCcw size={15} strokeWidth={1.9} />
                </ToolButton>
                <ToolButton
                  tip={isFullscreen ? '退出全屏' : '全屏查看'}
                  onClick={toggleFullscreen}
                >
                  {isFullscreen ? (
                    <Minimize2 size={16} strokeWidth={1.9} />
                  ) : (
                    <Maximize2 size={16} strokeWidth={1.9} />
                  )}
                </ToolButton>
              </div>
            </div>

            {clips.length > 0 && (
              <div className="anim-bar" role="group" aria-label="动画控制">
                <button
                  type="button"
                  className="anim-play"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? '暂停动画' : '播放动画'}
                  title={isPlaying ? '暂停动画' : '播放动画'}
                >
                  {isPlaying ? (
                    <Pause size={13} fill="currentColor" strokeWidth={0} />
                  ) : (
                    <Play size={13} fill="currentColor" strokeWidth={0} />
                  )}
                </button>
                <span className="anim-label">ANIM</span>
                <div className="anim-select-wrap">
                  <select
                    className="anim-select"
                    value={activeClip}
                    onChange={(event) => handleSelectClip(Number(event.target.value))}
                    aria-label="选择动画片段"
                  >
                    {clips.map((clip, index) => (
                      <option key={`${clip.name}-${index}`} value={index}>
                        {clip.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} aria-hidden="true" />
                </div>
                <input
                  className="anim-range"
                  type="range"
                  min={0}
                  max={1000}
                  step={1}
                  value={Math.round(progress * 1000)}
                  onChange={(event) => handleSeek(Number(event.target.value) / 1000)}
                  aria-label="动画进度"
                />
                <span className="anim-time">
                  {formatClock(progress * activeDuration)} / {formatClock(activeDuration)}
                </span>
              </div>
            )}

            <div className="viewer-bottomline">
              <div className="stats-bar" aria-label="模型统计">
                {statItems.map((item) => (
                  <div className="stat" key={item.label} title={item.title}>
                    <span className="stat-label">{item.label}</span>
                    <span className="stat-value">{item.value}</span>
                  </div>
                ))}
              </div>
              <div className="viewer-hint" aria-hidden="true">
                <MousePointer2 size={13} strokeWidth={1.9} />
                <span>左键旋转</span>
                <i />
                <span>滚轮缩放</span>
                <i />
                <span>右键平移</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
