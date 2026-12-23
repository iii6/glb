/**
 * GLB (binary glTF 2.0) parser.
 *
 * Layout of a GLB file:
 *   Header  : magic "glTF" (uint32) | version (uint32) | total length (uint32)
 *   Chunks  : chunk length (uint32) | chunk type (uint32) | payload (padded to 4 bytes)
 *
 * The first chunk must be JSON; the optional second chunk is BIN.
 */

export const GLB_MAGIC = 0x46546c67; // "glTF" read as little-endian
export const GLB_MAGIC_TEXT = 'glTF';
export const GLB_HEADER_LENGTH = 12;
export const GLB_CHUNK_HEADER_LENGTH = 8;
export const CHUNK_TYPE_JSON = 0x4e4f534a; // "JSON"
export const CHUNK_TYPE_BIN = 0x004e4942; // "BIN\0"
export const SUPPORTED_GLB_VERSION = 2;

export type GLBErrorCode =
  | 'TOO_SMALL'
  | 'BAD_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'TRUNCATED'
  | 'BAD_LENGTH'
  | 'BAD_CHUNK'
  | 'MISSING_JSON'
  | 'BAD_JSON'
  | 'UNSUPPORTED_GLTF';

export class GLBParseError extends Error {
  readonly code: GLBErrorCode;

  constructor(code: GLBErrorCode, message: string) {
    super(message);
    this.name = 'GLBParseError';
    this.code = code;
  }
}

export interface GLTFAsset {
  version?: string;
  minVersion?: string;
  generator?: string;
  copyright?: string;
  extras?: unknown;
  extensions?: Record<string, unknown>;
}

export interface GLTFScene {
  name?: string;
  nodes?: number[];
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFNode {
  name?: string;
  mesh?: number;
  camera?: number;
  skin?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  weights?: number[];
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFPrimitive {
  attributes?: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  targets?: Array<Record<string, number>>;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFMesh {
  name?: string;
  primitives?: GLTFPrimitive[];
  weights?: number[];
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFMaterial {
  name?: string;
  alphaMode?: string;
  doubleSided?: boolean;
  pbrMetallicRoughness?: Record<string, unknown>;
  normalTexture?: Record<string, unknown>;
  occlusionTexture?: Record<string, unknown>;
  emissiveTexture?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFTexture {
  name?: string;
  source?: number;
  sampler?: number;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFImage {
  name?: string;
  uri?: string;
  mimeType?: string;
  bufferView?: number;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFAccessor {
  name?: string;
  bufferView?: number;
  byteOffset?: number;
  componentType?: number;
  normalized?: boolean;
  count?: number;
  type?: string;
  max?: number[];
  min?: number[];
  sparse?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFBufferView {
  name?: string;
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFBuffer {
  name?: string;
  byteLength: number;
  uri?: string;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFAnimation {
  name?: string;
  channels?: Array<Record<string, unknown>>;
  samplers?: Array<Record<string, unknown>>;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFSkin {
  name?: string;
  joints?: number[];
  skeleton?: number;
  inverseBindMatrices?: number;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFCamera {
  name?: string;
  type?: string;
  extensions?: Record<string, unknown>;
  extras?: unknown;
}

export interface GLTFDocument {
  asset?: GLTFAsset;
  scene?: number;
  scenes?: GLTFScene[];
  nodes?: GLTFNode[];
  meshes?: GLTFMesh[];
  materials?: GLTFMaterial[];
  textures?: GLTFTexture[];
  images?: GLTFImage[];
  samplers?: Array<Record<string, unknown>>;
  accessors?: GLTFAccessor[];
  bufferViews?: GLTFBufferView[];
  buffers?: GLTFBuffer[];
  animations?: GLTFAnimation[];
  skins?: GLTFSkin[];
  cameras?: GLTFCamera[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  extensions?: Record<string, unknown>;
  extras?: unknown;
  [key: string]: unknown;
}

export type GLBChunkKind = 'json' | 'bin' | 'unknown';

export interface GLBChunk {
  /** Position of the chunk in the file (0 = JSON, 1 = BIN, ...). */
  index: number;
  kind: GLBChunkKind;
  type: number;
  typeHex: string;
  typeLabel: string;
  /** Byte offset of the chunk header. */
  offset: number;
  /** Byte offset of the chunk payload. */
  dataOffset: number;
  /** Payload size in bytes (without the 8-byte chunk header). */
  byteLength: number;
}

export interface GLTFStats {
  scenes: number;
  nodes: number;
  meshes: number;
  primitives: number;
  triangles: number;
  vertices: number;
  materials: number;
  textures: number;
  images: number;
  animations: number;
  skins: number;
  cameras: number;
  accessors: number;
  bufferViews: number;
  buffers: number;
}

export interface ParsedGLB {
  version: number;
  declaredLength: number;
  actualLength: number;
  header: {
    magic: number;
    version: number;
    length: number;
  };
  chunks: GLBChunk[];
  jsonChunk: GLBChunk;
  binChunk: GLBChunk | null;
  json: GLTFDocument;
  /** Pretty-printed glTF JSON (2-space indentation, trailing newline). */
  jsonText: string;
  jsonByteLength: number;
  binByteLength: number;
  stats: GLTFStats;
  warnings: string[];
}

const utf8Decoder = new TextDecoder('utf-8');

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = -1;
  do {
    value /= 1024;
    unitIndex += 1;
  } while (value >= 1024 && unitIndex < units.length - 1);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${units[unitIndex]}`;
}

export function formatHex(value: number, width = 4): string {
  const safe = Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  return `0x${safe.toString(16).toUpperCase().padStart(width, '0')}`;
}

function hex8(value: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function describeChunkType(type: number): { kind: GLBChunkKind; label: string } {
  if (type === CHUNK_TYPE_JSON) return { kind: 'json', label: 'JSON' };
  if (type === CHUNK_TYPE_BIN) return { kind: 'bin', label: 'BIN' };
  const bytes = [type & 0xff, (type >>> 8) & 0xff, (type >>> 16) & 0xff, (type >>> 24) & 0xff];
  const printable = bytes.every((b) => b >= 0x20 && b <= 0x7e);
  const label = printable ? String.fromCharCode(...bytes).trim() : 'UNKNOWN';
  return { kind: 'unknown', label };
}

function accessorCount(json: GLTFDocument, accessorIndex: number | undefined): number {
  if (accessorIndex === undefined || accessorIndex === null) return 0;
  const accessor = json.accessors?.[accessorIndex];
  const count = accessor?.count;
  return typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/**
 * Walks the glTF document and collects the numbers shown in the inspector.
 * Triangle counts follow drawing modes (TRIANGLES / STRIP / FAN).
 */
export function computeStats(json: GLTFDocument): GLTFStats {
  let primitives = 0;
  let triangles = 0;
  let vertices = 0;

  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      primitives += 1;
      const positionCount = accessorCount(json, primitive.attributes?.POSITION);
      vertices += positionCount;

      const mode = primitive.mode ?? 4; // 4 = TRIANGLES
      const drawCount =
        primitive.indices !== undefined ? accessorCount(json, primitive.indices) : positionCount;

      if (mode === 4) {
        triangles += Math.floor(drawCount / 3);
      } else if (mode === 5 || mode === 6) {
        // TRIANGLE_STRIP / TRIANGLE_FAN
        triangles += Math.max(0, drawCount - 2);
      }
    }
  }

  return {
    scenes: json.scenes?.length ?? 0,
    nodes: json.nodes?.length ?? 0,
    meshes: json.meshes?.length ?? 0,
    primitives,
    triangles,
    vertices,
    materials: json.materials?.length ?? 0,
    textures: json.textures?.length ?? 0,
    images: json.images?.length ?? 0,
    animations: json.animations?.length ?? 0,
    skins: json.skins?.length ?? 0,
    cameras: json.cameras?.length ?? 0,
    accessors: json.accessors?.length ?? 0,
    bufferViews: json.bufferViews?.length ?? 0,
    buffers: json.buffers?.length ?? 0,
  };
}

/**
 * Parses and validates a GLB 2.0 file. Throws GLBParseError with a
 * human-readable (Chinese) message when the container is invalid.
 */
export function parseGLB(input: ArrayBuffer | Uint8Array): ParsedGLB {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const actualLength = bytes.byteLength;

  if (actualLength < GLB_HEADER_LENGTH) {
    throw new GLBParseError(
      'TOO_SMALL',
      `文件过小（${actualLength} 字节），不足 12 字节的 GLB 文件头。`,
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const declaredLength = view.getUint32(8, true);

  if (magic !== GLB_MAGIC) {
    throw new GLBParseError(
      'BAD_MAGIC',
      `文件魔数不匹配（读到 ${hex8(magic)}，期望 ${hex8(GLB_MAGIC)} / "glTF"），这不是一个 GLB 文件。`,
    );
  }

  if (version !== SUPPORTED_GLB_VERSION) {
    throw new GLBParseError(
      'UNSUPPORTED_VERSION',
      `不支持的 GLB 容器版本 ${version}，当前解析器仅支持 glTF 2.0（GLB v2）。`,
    );
  }

  if (declaredLength < GLB_HEADER_LENGTH) {
    throw new GLBParseError(
      'BAD_LENGTH',
      `文件头声明的总长度无效（${declaredLength} 字节），应不小于 12 字节。`,
    );
  }

  if (declaredLength > actualLength) {
    throw new GLBParseError(
      'TRUNCATED',
      `文件被截断：文件头声明长度为 ${formatBytes(declaredLength)}，但实际只有 ${formatBytes(actualLength)}。`,
    );
  }

  const warnings: string[] = [];
  if (declaredLength < actualLength) {
    warnings.push(
      `文件头声明长度为 ${formatBytes(declaredLength)}，实际为 ${formatBytes(actualLength)}，已忽略末尾 ${formatBytes(actualLength - declaredLength)} 的多余数据。`,
    );
  }

  const chunks: GLBChunk[] = [];
  let jsonChunk: GLBChunk | null = null;
  let binChunk: GLBChunk | null = null;
  let offset = GLB_HEADER_LENGTH;
  let chunkIndex = 0;

  while (offset < declaredLength) {
    if (offset + GLB_CHUNK_HEADER_LENGTH > declaredLength) {
      throw new GLBParseError(
        'TRUNCATED',
        `分块 #${chunkIndex} 的文件头不完整：偏移 ${formatHex(offset)} 处只剩 ${declaredLength - offset} 字节。`,
      );
    }

    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataOffset = offset + GLB_CHUNK_HEADER_LENGTH;
    const chunkEnd = dataOffset + chunkLength;

    if (chunkEnd > declaredLength) {
      throw new GLBParseError(
        'TRUNCATED',
        `分块 #${chunkIndex} 越界：声明 ${formatBytes(chunkLength)}，但文件在偏移 ${formatHex(declaredLength)} 处结束。`,
      );
    }

    const { kind, label } = describeChunkType(chunkType);
    const chunk: GLBChunk = {
      index: chunkIndex,
      kind,
      type: chunkType,
      typeHex: hex8(chunkType),
      typeLabel: label,
      offset,
      dataOffset,
      byteLength: chunkLength,
    };

    if (chunkIndex === 0 && kind !== 'json') {
      throw new GLBParseError(
        'BAD_CHUNK',
        `GLB 的第一个分块必须是 JSON，但读到的是 ${label}（${chunk.typeHex}）。`,
      );
    }

    if (kind === 'json') {
      if (jsonChunk) {
        throw new GLBParseError('BAD_CHUNK', '文件中出现了多个 JSON 分块，GLB 规范只允许一个。');
      }
      jsonChunk = chunk;
    } else if (kind === 'bin') {
      if (binChunk) {
        warnings.push(`文件中包含多个 BIN 分块，仅使用第一个（偏移 ${formatHex(binChunk.offset)}）。`);
      } else {
        binChunk = chunk;
      }
    } else {
      warnings.push(`发现未知分块 #${chunkIndex}（类型 ${chunk.typeHex}，${formatBytes(chunkLength)}），已跳过。`);
    }

    if (dataOffset % 4 !== 0 || chunkLength % 4 !== 0) {
      warnings.push(`分块 #${chunkIndex}（${label}）未按 4 字节对齐，部分加载器可能无法读取。`);
    }

    chunks.push(chunk);
    offset = chunkEnd;
    chunkIndex += 1;
  }

  if (!jsonChunk) {
    throw new GLBParseError('MISSING_JSON', 'GLB 文件中缺少 JSON 分块，无法读取模型描述。');
  }

  const jsonBytes = bytes.subarray(jsonChunk.dataOffset, jsonChunk.dataOffset + jsonChunk.byteLength);
  const jsonSource = utf8Decoder.decode(jsonBytes).replace(/\0+$/g, '');

  let json: unknown;
  try {
    json = JSON.parse(jsonSource);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new GLBParseError('BAD_JSON', `JSON 分块解析失败：${detail}`);
  }

  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new GLBParseError('BAD_JSON', 'JSON 分块的根节点不是一个对象。');
  }

  const doc = json as GLTFDocument;
  const assetVersion = doc.asset?.version;

  if (typeof assetVersion !== 'string' || assetVersion.length === 0) {
    throw new GLBParseError('BAD_JSON', 'glTF JSON 缺少必需的 asset.version 字段。');
  }

  if (!/^2(\.|$)/.test(assetVersion)) {
    throw new GLBParseError(
      'UNSUPPORTED_GLTF',
      `不支持的 glTF 版本 "${assetVersion}"，当前解析器仅支持 glTF 2.0。`,
    );
  }

  const firstBuffer = doc.buffers?.[0];
  if (firstBuffer && firstBuffer.uri === undefined && !binChunk) {
    warnings.push('模型声明了内部二进制缓冲区（buffers[0] 无 uri），但文件中没有 BIN 分块。');
  }

  if (firstBuffer && binChunk && binChunk.byteLength < firstBuffer.byteLength) {
    warnings.push(
      `BIN 分块只有 ${formatBytes(binChunk.byteLength)}，小于 buffers[0].byteLength 声明的 ${formatBytes(firstBuffer.byteLength)}。`,
    );
  }

  if (doc.buffers) {
    doc.buffers.forEach((buffer, index) => {
      if (index > 0 && buffer.uri === undefined) {
        warnings.push(`buffers[${index}] 没有 uri，只有 buffers[0] 能直接映射到 BIN 分块。`);
      }
    });
  }

  const jsonText = `${JSON.stringify(doc, null, 2)}\n`;

  return {
    version,
    declaredLength,
    actualLength,
    header: { magic, version, length: declaredLength },
    chunks,
    jsonChunk,
    binChunk,
    json: doc,
    jsonText,
    jsonByteLength: jsonChunk.byteLength,
    binByteLength: binChunk?.byteLength ?? 0,
    stats: computeStats(doc),
    warnings,
  };
}

export function getDefaultSceneName(parsed: ParsedGLB): string {
  const { json } = parsed;
  const sceneIndex = typeof json.scene === 'number' ? json.scene : 0;
  return json.scenes?.[sceneIndex]?.name || `Scene ${sceneIndex}`;
}

export function getSceneRootNames(parsed: ParsedGLB): string[] {
  const { json } = parsed;
  const sceneIndex = typeof json.scene === 'number' ? json.scene : 0;
  const roots = json.scenes?.[sceneIndex]?.nodes ?? [];
  return roots
    .map((nodeIndex) => {
      const node = json.nodes?.[nodeIndex];
      return node?.name || `node_${nodeIndex}`;
    })
    .slice(0, 8);
}

/**
 * Human-readable structural report used by the Overview tab (copy / download).
 */
export function formatReport(parsed: ParsedGLB, fileName: string): string {
  const { json, stats, chunks } = parsed;
  const sceneIndex = typeof json.scene === 'number' ? json.scene : 0;
  const lines: string[] = [];
  const pad = (label: string, width = 12) => label + ' '.repeat(Math.max(1, width - label.length));

  lines.push('GLB STRUCTURE REPORT');
  lines.push('='.repeat(60));
  lines.push(`${pad('文件')}${fileName}`);
  lines.push(`${pad('文件大小')}${formatBytes(parsed.actualLength)} (${formatNumber(parsed.actualLength)} 字节)`);
  lines.push(`${pad('容器版本')}GLB v${parsed.version} / binary glTF ${json.asset?.version ?? '2.0'}`);
  lines.push(`${pad('生成器')}${json.asset?.generator ?? '未声明'}`);
  lines.push(`${pad('校验结果')}${parsed.warnings.length === 0 ? '通过，无警告' : `通过，${parsed.warnings.length} 条提示`}`);
  lines.push('');
  lines.push('BINARY LAYOUT');
  lines.push('-'.repeat(60));
  lines.push(`${pad('HEADER', 10)}${pad('offset ' + formatHex(0), 16)}${formatBytes(12)}`);
  lines.push(`${' '.repeat(10)}magic ${hex8(parsed.header.magic)} ("glTF") · version ${parsed.header.version} · length ${formatNumber(parsed.header.length)}`);
  for (const chunk of chunks) {
    const name = chunk.kind === 'json' ? 'JSON' : chunk.kind === 'bin' ? 'BIN' : 'UNKNOWN';
    const share = parsed.actualLength > 0 ? ((chunk.byteLength / parsed.actualLength) * 100).toFixed(2) : '0.00';
    lines.push(`${pad(name, 10)}${pad('offset ' + formatHex(chunk.offset), 16)}${formatBytes(chunk.byteLength)} (${share}%)`);
    lines.push(`${' '.repeat(10)}type ${chunk.typeHex} · payload @ ${formatHex(chunk.dataOffset)} · ${formatNumber(chunk.byteLength)} 字节`);
  }
  lines.push('');
  lines.push('GLTF SUMMARY');
  lines.push('-'.repeat(60));
  lines.push(`${pad('场景')}${stats.scenes}（默认 scene = ${sceneIndex}，名称：${getDefaultSceneName(parsed)}）`);
  lines.push(`${pad('节点')}${stats.nodes}`);
  lines.push(`${pad('网格')}${stats.meshes} 个定义 / ${stats.primitives} 个图元`);
  lines.push(`${pad('三角面')}${formatNumber(stats.triangles)}`);
  lines.push(`${pad('顶点')}${formatNumber(stats.vertices)}`);
  lines.push(`${pad('材质')}${stats.materials}`);
  lines.push(`${pad('纹理 / 图像')}${stats.textures} / ${stats.images}`);
  lines.push(`${pad('动画')}${stats.animations}`);
  lines.push(`${pad('皮肤')}${stats.skins}`);
  lines.push(`${pad('访问器')}${stats.accessors}`);
  lines.push(`${pad('缓冲区视图')}${stats.bufferViews}`);
  lines.push(`${pad('缓冲区')}${stats.buffers}`);
  lines.push(`${pad('已用扩展')}${json.extensionsUsed?.length ? json.extensionsUsed.join(', ') : '无'}`);
  lines.push(`${pad('必需扩展')}${json.extensionsRequired?.length ? json.extensionsRequired.join(', ') : '无'}`);
  lines.push('');

  if (parsed.warnings.length > 0) {
    lines.push('WARNINGS');
    lines.push('-'.repeat(60));
    parsed.warnings.forEach((warning, index) => lines.push(`${index + 1}. ${warning}`));
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}
