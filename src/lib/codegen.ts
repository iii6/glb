import { formatNumber, type ParsedGLB } from './glb';

/** "DamagedHelmet.glb" -> "DamagedHelmet" */
export function stripGlbExtension(fileName: string): string {
  return fileName.replace(/\.glb$/i, '');
}

/** Makes a base name safe to use as a download name on every OS. */
export function safeFileBase(fileName: string): string {
  const base = stripGlbExtension(fileName)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim();
  return base || 'model';
}

function commentSafe(text: string): string {
  return text.replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ');
}

function joinList(items: string[]): string {
  return items.length > 0 ? items.join('、') : '无';
}

/**
 * Generates a standalone, runnable Three.js example for the parsed model.
 * Optional loaders are added only when the model actually needs them.
 */
export function generateThreeCode(parsed: ParsedGLB, fileName: string): string {
  const { json, stats } = parsed;
  const extensions = new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])]);
  const needsDraco = extensions.has('KHR_draco_mesh_compression');
  const needsKtx2 = extensions.has('KHR_texture_basisu');
  const needsMeshopt = extensions.has('EXT_meshopt_compression');

  const animationNames = (json.animations ?? [])
    .map((animation, index) => animation.name || `clip_${index}`)
    .slice(0, 6);

  const imports: string[] = [
    "import * as THREE from 'three';",
    "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';",
    "import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';",
    "import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';",
  ];
  if (needsDraco) imports.push("import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';");
  if (needsKtx2) imports.push("import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';");
  if (needsMeshopt) {
    imports.push("import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';");
  }

  const loaderSetup: string[] = ['const loader = new GLTFLoader();'];
  if (needsDraco) {
    loaderSetup.push(
      '',
      '// 模型使用了 Draco 网格压缩',
      'const dracoLoader = new DRACOLoader();',
      "dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');",
      'loader.setDRACOLoader(dracoLoader);',
    );
  }
  if (needsKtx2) {
    loaderSetup.push(
      '',
      '// 模型使用了 KTX2 / Basis 压缩纹理',
      'const ktx2Loader = new KTX2Loader();',
      "ktx2Loader.setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/libs/basis/');",
      'ktx2Loader.detectSupport(renderer);',
      'loader.setKTX2Loader(ktx2Loader);',
    );
  }
  if (needsMeshopt) {
    loaderSetup.push(
      '',
      '// 模型使用了 Meshopt 压缩',
      'loader.setMeshoptDecoder(MeshoptDecoder);',
    );
  }

  const animationComment =
    stats.animations > 0
      ? `    // 播放解析出的第一段动画（共 ${stats.animations} 段）`
      : '    // 此模型不包含动画片段，下方逻辑会在检测到动画时自动启用';

  const lines: string[] = [
    '/**',
    ' * GLB LAB · Three.js 场景代码',
    ` * 源文件: ${commentSafe(fileName)} (${stats.meshes} 个网格 / ${formatNumber(stats.triangles)} 个三角面 / ${stats.materials} 个材质)`,
    ` * 动画: ${animationNames.length > 0 ? commentSafe(animationNames.join(', ')) : '无'} · 扩展: ${commentSafe(joinList([...extensions]))}`,
    ' *',
    ' * 用法: 将本文件与 GLB 模型放在同一目录，安装 three 后通过本地 HTTP 服务打开页面。',
    ' *   npm install three && npx vite',
    ' */',
    '',
    ...imports,
    '',
    `const MODEL_URL = ${JSON.stringify(`./${fileName}`)};`,
    '',
    '// ---------- 渲染器 ----------',
    'document.body.style.margin = "0";',
    'document.body.style.overflow = "hidden";',
    '',
    'const renderer = new THREE.WebGLRenderer({ antialias: true });',
    'renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));',
    'renderer.setSize(window.innerWidth, window.innerHeight);',
    'renderer.outputColorSpace = THREE.SRGBColorSpace;',
    'renderer.toneMapping = THREE.ACESFilmicToneMapping;',
    'renderer.toneMappingExposure = 1.02;',
    'renderer.shadowMap.enabled = true;',
    'renderer.shadowMap.type = THREE.PCFShadowMap;',
    'document.body.appendChild(renderer.domElement);',
    '',
    '// ---------- 场景与相机 ----------',
    'const scene = new THREE.Scene();',
    'scene.background = new THREE.Color(0x0d1014);',
    '',
    'const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.01, 1000);',
    'const controls = new OrbitControls(camera, renderer.domElement);',
    'controls.enableDamping = true;',
    'controls.dampingFactor = 0.07;',
    'controls.autoRotate = true;',
    'controls.autoRotateSpeed = 1.35;',
    '',
    '// ---------- 环境光照 ----------',
    'const pmrem = new THREE.PMREMGenerator(renderer);',
    'scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;',
    'scene.environmentIntensity = 0.9;',
    'pmrem.dispose();',
    '',
    'const hemiLight = new THREE.HemisphereLight(0xdce8ff, 0x15171b, 0.38);',
    'scene.add(hemiLight);',
    '',
    'const keyLight = new THREE.DirectionalLight(0xffffff, 2.4);',
    'keyLight.castShadow = true;',
    'keyLight.shadow.mapSize.set(2048, 2048);',
    'keyLight.shadow.bias = -0.00015;',
    'scene.add(keyLight, keyLight.target);',
    '',
    'const rimLight = new THREE.DirectionalLight(0x93b8ff, 1.2);',
    'scene.add(rimLight, rimLight.target);',
    '',
    'const fillLight = new THREE.DirectionalLight(0xffe8d2, 0.4);',
    'scene.add(fillLight, fillLight.target);',
    '',
    '// ---------- 地面网格与阴影承接面 ----------',
    'const grid = new THREE.GridHelper(10, 20, 0x5a6678, 0x2b333f);',
    'grid.material.transparent = true;',
    'grid.material.opacity = 0.42;',
    'grid.material.depthWrite = false;',
    'scene.add(grid);',
    '',
    'const shadowPlane = new THREE.Mesh(',
    '  new THREE.PlaneGeometry(10, 10),',
    '  new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32 })',
    ');',
    'shadowPlane.rotation.x = -Math.PI / 2;',
    'shadowPlane.receiveShadow = true;',
    'scene.add(shadowPlane);',
    '',
    '// ---------- 加载模型 ----------',
    ...loaderSetup,
    '',
    'let mixer = null;',
    'let previousTime = performance.now();',
    '',
    'loader.load(',
    '  MODEL_URL,',
    '  (gltf) => {',
    '    const model = gltf.scene;',
    '    model.traverse((object) => {',
    '      if (object.isMesh) {',
    '        object.castShadow = true;',
    '        object.receiveShadow = true;',
    '      }',
    '    });',
    '',
    '    scene.add(model);',
    '    frameModel(model);',
    '',
    animationComment,
    '    if (gltf.animations.length > 0) {',
    '      mixer = new THREE.AnimationMixer(model);',
    '      mixer.clipAction(gltf.animations[0]).play();',
    '    }',
    '  },',
    '  undefined,',
    '  (error) => console.error("模型加载失败:", error)',
    ');',
    '',
    '// ---------- 根据投影包围盒自动取景 ----------',
    'function frameModel(model) {',
    '  const box = new THREE.Box3().setFromObject(model);',
    '  const size = box.getSize(new THREE.Vector3());',
    '  const center = box.getCenter(new THREE.Vector3());',
    '  const maxSize = Math.max(size.x, size.y, size.z) || 1;',
    '',
    '  // 沿观察方向投影 8 个包围盒角点，求出带边距的最小相机距离',
    '  const viewDir = new THREE.Vector3(1, 0.52, 1.35).normalize();',
    '  const forward = viewDir.clone().negate();',
    '  const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();',
    '  const up = new THREE.Vector3().crossVectors(right, forward).normalize();',
    '  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));',
    '  const tanH = tanV * Math.max(camera.aspect, 0.2);',
    '  const fill = 0.7;',
    '  const corner = new THREE.Vector3();',
    '  let distance = 0;',
    '',
    '  for (const x of [box.min.x, box.max.x]) {',
    '    for (const y of [box.min.y, box.max.y]) {',
    '      for (const z of [box.min.z, box.max.z]) {',
    '        corner.set(x, y, z).sub(center);',
    '        const towardCamera = corner.dot(forward);',
    '        distance = Math.max(',
    '          distance,',
    '          towardCamera + Math.abs(corner.dot(right)) / (tanH * fill),',
    '          towardCamera + Math.abs(corner.dot(up)) / (tanV * fill)',
    '        );',
    '      }',
    '    }',
    '  }',
    '',
    '  camera.near = Math.max(distance / 120, 0.001);',
    '  camera.far = distance * 30;',
    '  camera.position.copy(center).addScaledVector(viewDir, distance);',
    '  camera.updateProjectionMatrix();',
    '',
    '  controls.target.copy(center);',
    '  controls.minDistance = maxSize * 0.08;',
    '  controls.maxDistance = distance * 6;',
    '  controls.update();',
    '',
    '  // 让灯光、网格与阴影贴合模型尺寸',
    '  keyLight.position.copy(center).add(new THREE.Vector3(maxSize * 1.4, maxSize * 2.4, maxSize * 1.7));',
    '  keyLight.target.position.copy(center);',
    '  keyLight.shadow.camera.left = -maxSize * 1.4;',
    '  keyLight.shadow.camera.right = maxSize * 1.4;',
    '  keyLight.shadow.camera.top = maxSize * 1.4;',
    '  keyLight.shadow.camera.bottom = -maxSize * 1.4;',
    '  keyLight.shadow.camera.near = 0.01;',
    '  keyLight.shadow.camera.far = maxSize * 8;',
    '  keyLight.shadow.normalBias = maxSize * 0.012;',
    '  keyLight.shadow.camera.updateProjectionMatrix();',
    '',
    '  rimLight.position.copy(center).add(new THREE.Vector3(-maxSize * 2, maxSize, -maxSize * 1.6));',
    '  rimLight.target.position.copy(center);',
    '  fillLight.position.copy(center).add(new THREE.Vector3(-maxSize * 1.5, maxSize * 0.4, maxSize * 1.8));',
    '  fillLight.target.position.copy(center);',
    '',
    '  grid.position.set(center.x, box.min.y, center.z);',
    '  grid.scale.setScalar(maxSize / 2);',
    '  shadowPlane.position.set(center.x, box.min.y - maxSize * 0.0015, center.z);',
    '  shadowPlane.scale.setScalar(maxSize * 2.6);',
    '}',
    '',
    '// ---------- 渲染循环 ----------',
    'renderer.setAnimationLoop(() => {',
    '  const now = performance.now();',
    '  const delta = Math.min(Math.max((now - previousTime) / 1000, 0), 0.1);',
    '  previousTime = now;',
    '',
    '  if (mixer) mixer.update(delta);',
    '  controls.update(delta);',
    '  renderer.render(scene, camera);',
    '});',
    '',
    'window.addEventListener("resize", () => {',
    '  camera.aspect = window.innerWidth / window.innerHeight;',
    '  camera.updateProjectionMatrix();',
    '  renderer.setSize(window.innerWidth, window.innerHeight);',
    '});',
    '',
  ];

  return lines.join('\n');
}
