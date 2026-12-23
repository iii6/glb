import type { GLTFDocument } from './glb';

/**
 * Maps pretty-printed glTF JSON entries (and clicks on them) to model parts,
 * and resolves those parts to the glTF primitives loaded into the 3D viewer.
 */

export type JsonPath = Array<string | number>;

export type InspectTargetType =
  | 'scene'
  | 'node'
  | 'mesh'
  | 'primitive'
  | 'material'
  | 'accessor'
  | 'bufferView'
  | 'buffer'
  | 'texture'
  | 'image'
  | 'sampler'
  | 'animation'
  | 'skin'
  | 'camera';

export interface InspectTarget {
  /** Stable semantic id, e.g. `material:2` or `primitive:0:1`. */
  key: string;
  type: InspectTargetType;
  /** Collection index; for `primitive` this is the mesh index. */
  index: number;
  /** Only set for `primitive` targets. */
  primitiveIndex?: number;
  /** Human readable name, e.g. `材质 #2 · Paint`. */
  label: string;
  /** JSON entry that owns the target, e.g. `["materials", 2]`. */
  entryPath: JsonPath;
  /** 1-based inclusive line span of the JSON entry in `jsonText`. */
  startLine: number;
  endLine: number;
  /** Line the user actually clicked (may be nested inside the entry). */
  sourceLine: number;
}

export interface JsonLineIndex {
  lineCount: number;
  /** 1-based lookup: entry `i` is the target for line `i`, or null when not inspectable. */
  lines: Array<InspectTarget | null>;
}

interface ContainerSpan {
  path: JsonPath;
  startLine: number;
  endLine: number;
}

type TargetBase = Omit<InspectTarget, 'startLine' | 'endLine' | 'sourceLine'>;

const TYPE_LABELS: Record<InspectTargetType, string> = {
  scene: '场景',
  node: '节点',
  mesh: '网格',
  primitive: '图元',
  material: '材质',
  accessor: '访问器',
  bufferView: '缓冲区视图',
  buffer: '缓冲区',
  texture: '纹理',
  image: '图像',
  sampler: '采样器',
  animation: '动画',
  skin: '蒙皮',
  camera: '相机',
};

export function primitiveKey(meshIndex: number, primitiveIndex: number): string {
  return `${meshIndex}:${primitiveIndex}`;
}

function pathKey(path: JsonPath): string {
  return JSON.stringify(path);
}

/* -------------------------------------------------------------------------- */
/* Scanning the pretty-printed JSON text into container spans                 */
/* -------------------------------------------------------------------------- */

function scanJsonContainers(text: string): ContainerSpan[] {
  const spans: ContainerSpan[] = [];
  let pos = 0;
  let line = 1;
  const len = text.length;

  const skipWhitespace = () => {
    while (pos < len) {
      const ch = text.charCodeAt(pos);
      if (ch === 10) {
        line += 1;
        pos += 1;
      } else if (ch === 32 || ch === 13 || ch === 9) {
        pos += 1;
      } else {
        break;
      }
    }
  };

  const readString = (): string => {
    pos += 1; // opening quote
    let value = '';
    while (pos < len) {
      const ch = text[pos];
      if (ch === '\\') {
        value += text[pos + 1] ?? '';
        pos += 2;
        continue;
      }
      if (ch === '"') {
        pos += 1;
        return value;
      }
      if (ch === '\n') line += 1;
      value += ch;
      pos += 1;
    }
    throw new Error('Unterminated JSON string');
  };

  const parseValue = (path: JsonPath): void => {
    skipWhitespace();
    const ch = text[pos];

    if (ch === '{') {
      const startLine = line;
      pos += 1;
      skipWhitespace();
      if (text[pos] === '}') {
        pos += 1;
        spans.push({ path, startLine, endLine: line });
        return;
      }
      for (;;) {
        skipWhitespace();
        if (text[pos] !== '"') throw new Error('Expected JSON key');
        const key = readString();
        skipWhitespace();
        if (text[pos] !== ':') throw new Error('Expected ":"');
        pos += 1;
        parseValue([...path, key]);
        skipWhitespace();
        const next = text[pos];
        if (next === ',') {
          pos += 1;
          continue;
        }
        if (next === '}') {
          pos += 1;
          spans.push({ path, startLine, endLine: line });
          return;
        }
        throw new Error('Expected "," or "}"');
      }
    }

    if (ch === '[') {
      const startLine = line;
      pos += 1;
      skipWhitespace();
      if (text[pos] === ']') {
        pos += 1;
        spans.push({ path, startLine, endLine: line });
        return;
      }
      let index = 0;
      for (;;) {
        parseValue([...path, index]);
        index += 1;
        skipWhitespace();
        const next = text[pos];
        if (next === ',') {
          pos += 1;
          continue;
        }
        if (next === ']') {
          pos += 1;
          spans.push({ path, startLine, endLine: line });
          return;
        }
        throw new Error('Expected "," or "]"');
      }
    }

    if (ch === '"') {
      readString();
      return;
    }

    // Number, boolean or null.
    while (pos < len) {
      const code = text.charCodeAt(pos);
      if (code === 44 || code === 93 || code === 125 || code === 32 || code === 10 || code === 13 || code === 9) {
        break;
      }
      pos += 1;
    }
  };

  parseValue([]);
  return spans;
}

/* -------------------------------------------------------------------------- */
/* Resolving a JSON path to an inspectable entry                              */
/* -------------------------------------------------------------------------- */

function hasIndex(collection: unknown, index: number): boolean {
  return Array.isArray(collection) && Number.isInteger(index) && index >= 0 && index < collection.length;
}

function entryLabel(type: InspectTargetType, index: number, name?: string): string {
  return `${TYPE_LABELS[type]} #${index}${name ? ` · ${name}` : ''}`;
}

function resolveEntryAtPath(doc: GLTFDocument, path: JsonPath): TargetBase | null {
  const collection = path[0];
  const index = path[1];
  if (typeof collection !== 'string' || typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
    return null;
  }

  const push = (
    type: InspectTargetType,
    entryPath: JsonPath,
    label: string,
    extra?: { keySuffix?: string; primitiveIndex?: number },
  ): TargetBase => ({
    key: extra?.keySuffix ? `${type}:${extra.keySuffix}` : `${type}:${index}`,
    type,
    index,
    ...(extra?.primitiveIndex !== undefined ? { primitiveIndex: extra.primitiveIndex } : {}),
    label,
    entryPath,
  });

  switch (collection) {
    case 'scenes': {
      if (!hasIndex(doc.scenes, index)) return null;
      const item = doc.scenes![index];
      return push('scene', ['scenes', index], entryLabel('scene', index, item.name));
    }
    case 'nodes': {
      if (!hasIndex(doc.nodes, index)) return null;
      const item = doc.nodes![index];
      return push('node', ['nodes', index], entryLabel('node', index, item.name));
    }
    case 'meshes': {
      if (!hasIndex(doc.meshes, index)) return null;
      const mesh = doc.meshes![index];
      const primitiveIndex = path[3];
      if (path[2] === 'primitives' && typeof primitiveIndex === 'number') {
        if (!hasIndex(mesh.primitives, primitiveIndex)) return null;
        const meshPart = `网格 #${index}${mesh.name ? ` · ${mesh.name}` : ''}`;
        return push(
          'primitive',
          ['meshes', index, 'primitives', primitiveIndex],
          `${meshPart} / 图元 #${primitiveIndex}`,
          { keySuffix: `${index}:${primitiveIndex}`, primitiveIndex },
        );
      }
      return push('mesh', ['meshes', index], entryLabel('mesh', index, mesh.name));
    }
    case 'materials': {
      if (!hasIndex(doc.materials, index)) return null;
      const item = doc.materials![index];
      return push('material', ['materials', index], entryLabel('material', index, item.name));
    }
    case 'accessors': {
      if (!hasIndex(doc.accessors, index)) return null;
      const item = doc.accessors![index];
      return push('accessor', ['accessors', index], entryLabel('accessor', index, item.name));
    }
    case 'bufferViews': {
      if (!hasIndex(doc.bufferViews, index)) return null;
      const item = doc.bufferViews![index];
      return push('bufferView', ['bufferViews', index], entryLabel('bufferView', index, item.name));
    }
    case 'buffers': {
      if (!hasIndex(doc.buffers, index)) return null;
      const item = doc.buffers![index];
      return push('buffer', ['buffers', index], entryLabel('buffer', index, item.name));
    }
    case 'textures': {
      if (!hasIndex(doc.textures, index)) return null;
      const item = doc.textures![index];
      return push('texture', ['textures', index], entryLabel('texture', index, item.name));
    }
    case 'images': {
      if (!hasIndex(doc.images, index)) return null;
      const item = doc.images![index];
      return push('image', ['images', index], entryLabel('image', index, item.name));
    }
    case 'samplers': {
      if (!hasIndex(doc.samplers, index)) return null;
      return push('sampler', ['samplers', index], entryLabel('sampler', index));
    }
    case 'animations': {
      if (!hasIndex(doc.animations, index)) return null;
      const item = doc.animations![index];
      return push('animation', ['animations', index], entryLabel('animation', index, item.name));
    }
    case 'skins': {
      if (!hasIndex(doc.skins, index)) return null;
      const item = doc.skins![index];
      return push('skin', ['skins', index], entryLabel('skin', index, item.name));
    }
    case 'cameras': {
      if (!hasIndex(doc.cameras, index)) return null;
      const item = doc.cameras![index];
      return push('camera', ['cameras', index], entryLabel('camera', index, item.name));
    }
    default:
      return null;
  }
}

/**
 * Builds a line-to-target lookup for the pretty-printed JSON document.
 * Nested properties inherit the nearest inspectable parent entry, so clicking
 * `materials[2].pbrMetallicRoughness.baseColorFactor` selects material #2.
 */
export function buildJsonLineIndex(doc: GLTFDocument, jsonText: string): JsonLineIndex {
  const source = jsonText.endsWith('\n') ? jsonText.slice(0, -1) : jsonText;
  const lineCount = source.length === 0 ? 0 : source.split('\n').length;
  const lines: Array<InspectTarget | null> = new Array(lineCount + 1).fill(null);

  let spans: ContainerSpan[];
  try {
    spans = scanJsonContainers(source);
  } catch {
    return { lineCount, lines };
  }

  const spanByPath = new Map<string, ContainerSpan>();
  for (const span of spans) spanByPath.set(pathKey(span.path), span);

  const resolved = spans
    .map((span) => {
      const base = resolveEntryAtPath(doc, span.path);
      if (!base) return null;
      const entrySpan = spanByPath.get(pathKey(base.entryPath)) ?? span;
      return { depth: span.path.length, base, containerSpan: span, entrySpan };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (resolved.length === 0) return { lineCount, lines };

  // Shallower containers are written first so deeper (more specific) entries
  // overwrite them, e.g. a primitive wins over its parent mesh.
  resolved.sort((a, b) => a.depth - b.depth);

  for (const item of resolved) {
    const target: InspectTarget = {
      ...item.base,
      startLine: item.entrySpan.startLine,
      endLine: item.entrySpan.endLine,
      sourceLine: item.containerSpan.startLine,
    };
    for (let line = item.containerSpan.startLine; line <= item.containerSpan.endLine; line += 1) {
      lines[line] = target;
    }
  }

  return { lineCount, lines };
}

/* -------------------------------------------------------------------------- */
/* Resolving targets to loaded primitives                                     */
/* -------------------------------------------------------------------------- */

interface PrimitiveDescriptor {
  key: string;
  meshIndex: number;
  primitiveIndex: number;
  materialIndex: number | null;
  accessorIndices: Set<number>;
  bufferViewIndices: Set<number>;
  bufferIndices: Set<number>;
  textureIndices: Set<number>;
  imageIndices: Set<number>;
  samplerIndices: Set<number>;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textureImageIndex(texture: unknown): number | null {
  const record = recordOf(texture);
  if (!record) return null;
  if (typeof record.source === 'number') return record.source;
  const extensions = recordOf(record.extensions);
  if (extensions) {
    for (const value of Object.values(extensions)) {
      const nested = recordOf(value);
      if (nested && typeof nested.source === 'number') return nested.source;
    }
  }
  return null;
}

/** Recursively gathers texture indices referenced by a material (incl. extensions). */
function collectMaterialTextures(material: unknown, depth = 0, out = new Set<number>()): Set<number> {
  if (depth > 7) return out;
  const record = recordOf(material);
  if (!record) return out;
  for (const [key, value] of Object.entries(record)) {
    const nested = recordOf(value);
    if (nested) {
      if (/texture/i.test(key) && typeof nested.index === 'number') out.add(nested.index);
      collectMaterialTextures(nested, depth + 1, out);
    }
  }
  return out;
}

function accessorBufferViews(doc: GLTFDocument, accessorIndex: number): number[] {
  const accessor = doc.accessors?.[accessorIndex];
  if (!accessor) return [];
  const result: number[] = [];
  if (typeof accessor.bufferView === 'number') result.push(accessor.bufferView);
  const sparse = recordOf(accessor.sparse);
  if (sparse) {
    for (const part of ['indices', 'values']) {
      const nested = recordOf(sparse[part]);
      if (nested && typeof nested.bufferView === 'number') result.push(nested.bufferView);
    }
  }
  return result;
}

function describePrimitives(doc: GLTFDocument): PrimitiveDescriptor[] {
  const descriptors: PrimitiveDescriptor[] = [];
  const meshList = doc.meshes ?? [];

  const addTexture = (
    textureIndex: number,
    sets: {
      textureIndices: Set<number>;
      imageIndices: Set<number>;
      samplerIndices: Set<number>;
      bufferViewIndices: Set<number>;
      bufferIndices: Set<number>;
    },
  ) => {
    const texture = doc.textures?.[textureIndex];
    if (!texture) return;
    sets.textureIndices.add(textureIndex);
    if (typeof texture.sampler === 'number') sets.samplerIndices.add(texture.sampler);
    const imageIndex = textureImageIndex(texture);
    if (imageIndex === null) return;
    sets.imageIndices.add(imageIndex);
    const image = doc.images?.[imageIndex];
    if (image && typeof image.bufferView === 'number') {
      sets.bufferViewIndices.add(image.bufferView);
      const bufferView = doc.bufferViews?.[image.bufferView];
      if (bufferView && typeof bufferView.buffer === 'number') sets.bufferIndices.add(bufferView.buffer);
    }
  };

  for (let meshIndex = 0; meshIndex < meshList.length; meshIndex += 1) {
    const primitives = meshList[meshIndex]?.primitives ?? [];
    for (let primitiveIndex = 0; primitiveIndex < primitives.length; primitiveIndex += 1) {
      const primitive = primitives[primitiveIndex];
      const accessorIndices = new Set<number>();
      for (const accessor of Object.values(primitive.attributes ?? {})) {
        if (typeof accessor === 'number') accessorIndices.add(accessor);
      }
      if (typeof primitive.indices === 'number') accessorIndices.add(primitive.indices);
      for (const targetSet of primitive.targets ?? []) {
        for (const accessor of Object.values(targetSet)) {
          if (typeof accessor === 'number') accessorIndices.add(accessor);
        }
      }

      const bufferViewIndices = new Set<number>();
      const bufferIndices = new Set<number>();
      for (const accessorIndex of accessorIndices) {
        for (const bufferViewIndex of accessorBufferViews(doc, accessorIndex)) {
          bufferViewIndices.add(bufferViewIndex);
          const bufferView = doc.bufferViews?.[bufferViewIndex];
          if (bufferView && typeof bufferView.buffer === 'number') bufferIndices.add(bufferView.buffer);
        }
      }

      const textureIndices = new Set<number>();
      const imageIndices = new Set<number>();
      const samplerIndices = new Set<number>();
      const materialIndex = typeof primitive.material === 'number' ? primitive.material : null;
      if (materialIndex !== null) {
        const sets = { textureIndices, imageIndices, samplerIndices, bufferViewIndices, bufferIndices };
        for (const textureIndex of collectMaterialTextures(doc.materials?.[materialIndex])) {
          addTexture(textureIndex, sets);
        }
      }

      descriptors.push({
        key: primitiveKey(meshIndex, primitiveIndex),
        meshIndex,
        primitiveIndex,
        materialIndex,
        accessorIndices,
        bufferViewIndices,
        bufferIndices,
        textureIndices,
        imageIndices,
        samplerIndices,
      });
    }
  }

  return descriptors;
}

function buildNodeGraph(doc: GLTFDocument): { children: Map<number, number[]>; parent: Map<number, number> } {
  const children = new Map<number, number[]>();
  const parent = new Map<number, number>();
  const nodes = doc.nodes ?? [];
  nodes.forEach((node, index) => {
    for (const child of node.children ?? []) {
      if (!Number.isInteger(child) || child < 0 || child >= nodes.length) continue;
      const list = children.get(index) ?? [];
      list.push(child);
      children.set(index, list);
      if (!parent.has(child)) parent.set(child, index);
    }
  });
  return { children, parent };
}

function descendantsOf(roots: Iterable<number>, children: Map<number, number[]>): Set<number> {
  const result = new Set<number>();
  const stack = [...roots];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (result.has(current)) continue;
    result.add(current);
    for (const child of children.get(current) ?? []) stack.push(child);
  }
  return result;
}

/**
 * Resolves an inspected glTF entry to the set of primitive keys
 * (`"meshIndex:primitiveIndex"`) that should be highlighted in the viewer.
 */
export function resolveInspectPrimitiveKeys(doc: GLTFDocument, target: InspectTarget): Set<string> {
  const descriptors = describePrimitives(doc);
  const byKey = new Map(descriptors.map((descriptor) => [descriptor.key, descriptor]));
  const { children, parent } = buildNodeGraph(doc);
  const nodes = doc.nodes ?? [];
  const result = new Set<string>();

  const addPrimitivesOfMesh = (meshIndex: number) => {
    for (const descriptor of descriptors) {
      if (descriptor.meshIndex === meshIndex) result.add(descriptor.key);
    }
  };
  const addPrimitivesOfNodes = (nodeIndices: Iterable<number>) => {
    for (const nodeIndex of nodeIndices) {
      const meshIndex = nodes[nodeIndex]?.mesh;
      if (typeof meshIndex === 'number') addPrimitivesOfMesh(meshIndex);
    }
  };

  switch (target.type) {
    case 'scene': {
      const roots = doc.scenes?.[target.index]?.nodes ?? [];
      addPrimitivesOfNodes(descendantsOf(roots.filter((n) => hasIndex(nodes, n)), children));
      break;
    }
    case 'node': {
      if (!hasIndex(nodes, target.index)) break;
      addPrimitivesOfNodes(descendantsOf([target.index], children));
      break;
    }
    case 'mesh': {
      addPrimitivesOfMesh(target.index);
      break;
    }
    case 'primitive': {
      if (target.primitiveIndex === undefined) break;
      const key = primitiveKey(target.index, target.primitiveIndex);
      if (byKey.has(key)) result.add(key);
      break;
    }
    case 'material': {
      for (const descriptor of descriptors) {
        if (descriptor.materialIndex === target.index) result.add(descriptor.key);
      }
      break;
    }
    case 'accessor': {
      for (const descriptor of descriptors) {
        if (descriptor.accessorIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'bufferView': {
      for (const descriptor of descriptors) {
        if (descriptor.bufferViewIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'buffer': {
      for (const descriptor of descriptors) {
        if (descriptor.bufferIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'texture': {
      for (const descriptor of descriptors) {
        if (descriptor.textureIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'image': {
      for (const descriptor of descriptors) {
        if (descriptor.imageIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'sampler': {
      for (const descriptor of descriptors) {
        if (descriptor.samplerIndices.has(target.index)) result.add(descriptor.key);
      }
      break;
    }
    case 'skin': {
      const skinnedNodes = nodes
        .map((node, index) => (node.skin === target.index ? index : -1))
        .filter((index) => index >= 0);
      addPrimitivesOfNodes(descendantsOf(skinnedNodes, children));
      break;
    }
    case 'animation': {
      const animation = doc.animations?.[target.index];
      const driven = new Set<number>();
      for (const channel of animation?.channels ?? []) {
        const channelRecord = recordOf(channel);
        const channelTarget = recordOf(channelRecord?.target);
        const nodeIndex = channelTarget?.node;
        if (typeof nodeIndex !== 'number' || !hasIndex(nodes, nodeIndex)) continue;
        // Include ancestors so a parent mesh is highlighted when a child joint animates.
        let current: number | undefined = nodeIndex;
        const guard = new Set<number>();
        while (current !== undefined && !guard.has(current)) {
          guard.add(current);
          driven.add(current);
          current = parent.get(current);
        }
      }
      // Skinned meshes are driven through skeleton joints that are usually not
      // their ancestors (e.g. a mesh node next to the joint hierarchy root).
      const skinnedNodes: number[] = [];
      nodes.forEach((node, index) => {
        if (typeof node.skin !== 'number') return;
        const joints = doc.skins?.[node.skin]?.joints ?? [];
        if (joints.some((joint) => driven.has(joint))) skinnedNodes.push(index);
      });
      addPrimitivesOfNodes([...driven, ...skinnedNodes]);
      break;
    }
    case 'camera':
    default:
      break;
  }

  return result;
}
