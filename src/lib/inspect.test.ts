import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGLB, type GLTFDocument } from './glb';
import {
  buildJsonLineIndex,
  resolveInspectPrimitiveKeys,
  type InspectTarget,
  type InspectTargetType,
  type JsonLineIndex,
} from './inspect';

const SAMPLE_PATH = join(process.cwd(), 'public', 'models', 'DamagedHelmet.glb');

function lineNumberContaining(lines: string[], needle: string, occurrence = 0): number {
  let seen = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].includes(needle)) continue;
    if (seen === occurrence) return i + 1;
    seen += 1;
  }
  throw new Error(`Line containing ${JSON.stringify(needle)} (#${occurrence}) not found`);
}

function targetAt(index: JsonLineIndex, line: number): InspectTarget {
  const target = index.lines[line];
  if (!target) throw new Error(`Expected line ${line} to be inspectable`);
  return target;
}

function sortedKeys(doc: GLTFDocument, target: InspectTarget): string[] {
  return [...resolveInspectPrimitiveKeys(doc, target)].sort();
}

function makeTarget(type: InspectTargetType, index: number, primitiveIndex?: number): InspectTarget {
  return {
    key: primitiveIndex === undefined ? `${type}:${index}` : `${type}:${index}:${primitiveIndex}`,
    type,
    index,
    ...(primitiveIndex === undefined ? {} : { primitiveIndex }),
    label: `${type} #${index}`,
    entryPath: [],
    startLine: 1,
    endLine: 1,
    sourceLine: 1,
  };
}

/** A compact multi-part scene covering nodes, primitives, materials, textures, skins and animations. */
function buildMultiPartDoc(): { doc: GLTFDocument; jsonText: string; lines: string[] } {
  const doc: GLTFDocument = {
    asset: { version: '2.0', generator: 'inspect.test' },
    scene: 0,
    scenes: [{ name: 'Main', nodes: [0, 3] }],
    nodes: [
      { name: 'Root', children: [1, 3, 4] },
      { name: 'Body', mesh: 0, children: [2] },
      { name: 'Head', mesh: 1, skin: 0 },
      { name: 'CameraHolder', camera: 0 },
      { name: 'Bone', translation: [0, 1, 0] },
    ],
    meshes: [
      {
        name: 'BodyMesh',
        primitives: [
          { attributes: { POSITION: 0 }, indices: 1, material: 0 },
          { attributes: { POSITION: 2 }, material: 1 },
        ],
      },
      { name: 'HeadMesh', primitives: [{ attributes: { POSITION: 3 }, material: 2 }] },
      { name: 'UnusedMesh', primitives: [{ attributes: { POSITION: 4 }, material: 3 }] },
    ],
    materials: [
      { name: 'Paint', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      { name: 'Glass' },
      { name: 'Skin' },
      { name: 'Unused' },
    ],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ name: 'Albedo', bufferView: 4, mimeType: 'image/png' }],
    samplers: [{ magFilter: 9729 }],
    cameras: [{ name: 'MainCam', type: 'perspective' }],
    skins: [{ name: 'HeadSkin', joints: [4] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 3, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 5, componentType: 5126, count: 3, type: 'VEC3' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
      { buffer: 0, byteOffset: 44, byteLength: 36 },
      { buffer: 0, byteOffset: 80, byteLength: 36 },
      { buffer: 0, byteOffset: 116, byteLength: 16 },
      { buffer: 0, byteOffset: 132, byteLength: 36 },
    ],
    buffers: [{ byteLength: 168 }],
    animations: [
      {
        name: 'Idle',
        channels: [{ target: { node: 4, path: 'translation' } }],
        samplers: [{ input: 0, output: 1 }],
      },
    ],
  };

  const jsonText = `${JSON.stringify(doc, null, 2)}\n`;
  return { doc, jsonText, lines: jsonText.replace(/\n$/, '').split('\n') };
}

describe('buildJsonLineIndex · real sample (DamagedHelmet.glb)', () => {
  const parsed = parseGLB(new Uint8Array(readFileSync(SAMPLE_PATH)));
  const index = buildJsonLineIndex(parsed.json, parsed.jsonText);
  const lines = parsed.jsonText.replace(/\n$/, '').split('\n');

  it('covers every line of the pretty-printed JSON', () => {
    expect(index.lineCount).toBe(lines.length);
    expect(index.lines.length).toBe(lines.length + 1);
  });

  it('maps the material entry and its nested properties to material #0', () => {
    const nameLine = lineNumberContaining(lines, '"name": "Material_MR"');
    const target = targetAt(index, nameLine);
    expect(target.type).toBe('material');
    expect(target.index).toBe(0);
    expect(target.key).toBe('material:0');
    expect(target.label).toBe('材质 #0 · Material_MR');
    expect(target.sourceLine).toBe(target.startLine);
    expect(target.startLine).toBeLessThan(nameLine);

    // Every line of the material object maps to the same entry.
    for (let line = target.startLine; line <= target.endLine; line += 1) {
      expect(index.lines[line]?.key).toBe('material:0');
    }
    expect(lines[target.startLine - 1].trim()).toBe('{');
    expect(lines[target.endLine - 1].trim()).toMatch(/^\},?$/);
  });

  it('maps mesh / primitive entries, preferring the deepest entry', () => {
    const primitivesLine = lineNumberContaining(lines, '"primitives": [');
    expect(targetAt(index, primitivesLine)).toMatchObject({ type: 'mesh', index: 0, key: 'mesh:0' });

    const materialRefLine = lineNumberContaining(lines, '"material": 0');
    const primitive = targetAt(index, materialRefLine);
    expect(primitive).toMatchObject({
      type: 'primitive',
      index: 0,
      primitiveIndex: 0,
      key: 'primitive:0:0',
    });
    expect(primitive.label).toBe('网格 #0 · mesh_helmet_LP_13930damagedHelmet / 图元 #0');

    expect(targetAt(index, lineNumberContaining(lines, '"name": "node_damagedHelmet_-6514"'))).toMatchObject({
      type: 'node',
      index: 0,
      key: 'node:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"name": "mesh_helmet_LP_13930damagedHelmet"'))).toMatchObject({
      type: 'mesh',
      index: 0,
      key: 'mesh:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"source": 0'))).toMatchObject({
      type: 'texture',
      index: 0,
      key: 'texture:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"mimeType": "image/jpeg"'))).toMatchObject({
      type: 'image',
      index: 0,
      key: 'image:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"byteLength": 92712'))).toMatchObject({
      type: 'bufferView',
      index: 0,
      key: 'bufferView:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"byteLength": 3771740'))).toMatchObject({
      type: 'buffer',
      index: 0,
      key: 'buffer:0',
    });
  });

  it('resolves every sample entry to the single helmet primitive', () => {
    const targets = [
      targetAt(index, lineNumberContaining(lines, '"name": "node_damagedHelmet_-6514"')),
      targetAt(index, lineNumberContaining(lines, '"name": "mesh_helmet_LP_13930damagedHelmet"')),
      targetAt(index, lineNumberContaining(lines, '"material": 0')),
      targetAt(index, lineNumberContaining(lines, '"name": "Material_MR"')),
      targetAt(index, lineNumberContaining(lines, '"source": 0')),
      targetAt(index, lineNumberContaining(lines, '"mimeType": "image/jpeg"')),
      targetAt(index, lineNumberContaining(lines, '"byteLength": 92712')),
      targetAt(index, lineNumberContaining(lines, '"byteLength": 3771740')),
    ];
    for (const target of targets) {
      expect(sortedKeys(parsed.json, target)).toEqual(['0:0']);
    }
  });

  it('leaves non-entry lines (asset, root braces) unmapped', () => {
    expect(index.lines[lineNumberContaining(lines, '"asset": {')]).toBeNull();
    expect(index.lines[lineNumberContaining(lines, '"generator":')]).toBeNull();
    expect(index.lines[lines.length]).toBeNull();
  });
});

describe('buildJsonLineIndex · synthetic multi-part glTF', () => {
  const { doc, jsonText, lines } = buildMultiPartDoc();
  const index = buildJsonLineIndex(doc, jsonText);

  it('keeps the synthetic document consistent with the real indexer', () => {
    expect(index.lineCount).toBe(lines.length);
    expect(targetAt(index, lineNumberContaining(lines, '"name": "Paint"'))).toMatchObject({
      type: 'material',
      index: 0,
      key: 'material:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"name": "Glass"'))).toMatchObject({
      type: 'material',
      index: 1,
      key: 'material:1',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"name": "UnusedMesh"'))).toMatchObject({
      type: 'mesh',
      index: 2,
      key: 'mesh:2',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"baseColorTexture"'))).toMatchObject({
      type: 'material',
      index: 0,
      key: 'material:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"POSITION": 2'))).toMatchObject({
      type: 'primitive',
      index: 0,
      primitiveIndex: 1,
      key: 'primitive:0:1',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"target": {'))).toMatchObject({
      type: 'animation',
      index: 0,
      key: 'animation:0',
    });
    expect(targetAt(index, lineNumberContaining(lines, '"name": "Albedo"'))).toMatchObject({
      type: 'image',
      index: 0,
      key: 'image:0',
    });
  });

  it('resolves scene and node targets through the node hierarchy', () => {
    expect(sortedKeys(doc, makeTarget('scene', 0))).toEqual(['0:0', '0:1', '1:0']);
    expect(sortedKeys(doc, makeTarget('node', 0))).toEqual(['0:0', '0:1', '1:0']);
    expect(sortedKeys(doc, makeTarget('node', 1))).toEqual(['0:0', '0:1', '1:0']);
    expect(sortedKeys(doc, makeTarget('node', 2))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('node', 3))).toEqual([]);
  });

  it('resolves meshes, primitives and materials', () => {
    expect(sortedKeys(doc, makeTarget('mesh', 0))).toEqual(['0:0', '0:1']);
    expect(sortedKeys(doc, makeTarget('mesh', 1))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('mesh', 2))).toEqual(['2:0']);
    expect(sortedKeys(doc, makeTarget('primitive', 0, 1))).toEqual(['0:1']);
    expect(sortedKeys(doc, makeTarget('primitive', 1, 0))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('material', 0))).toEqual(['0:0']);
    expect(sortedKeys(doc, makeTarget('material', 1))).toEqual(['0:1']);
    expect(sortedKeys(doc, makeTarget('material', 2))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('material', 3))).toEqual(['2:0']);
  });

  it('resolves accessors, bufferViews, buffers and textures', () => {
    expect(sortedKeys(doc, makeTarget('accessor', 0))).toEqual(['0:0']);
    expect(sortedKeys(doc, makeTarget('accessor', 2))).toEqual(['0:1']);
    expect(sortedKeys(doc, makeTarget('accessor', 3))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('bufferView', 1))).toEqual(['0:0']);
    expect(sortedKeys(doc, makeTarget('bufferView', 3))).toEqual(['1:0']);

    // Buffer 0 backs every mesh accessor plus the material texture.
    expect(sortedKeys(doc, makeTarget('buffer', 0))).toEqual(['0:0', '0:1', '1:0', '2:0']);
    expect(sortedKeys(doc, makeTarget('texture', 0))).toEqual(['0:0']);
    expect(sortedKeys(doc, makeTarget('image', 0))).toEqual(['0:0']);
    expect(sortedKeys(doc, makeTarget('sampler', 0))).toEqual(['0:0']);
    // Image bufferView 4 is only referenced through texture #0.
    expect(sortedKeys(doc, makeTarget('bufferView', 4))).toEqual(['0:0']);
  });

  it('resolves skins and animations to the affected parts (via skeleton joints)', () => {
    expect(sortedKeys(doc, makeTarget('skin', 0))).toEqual(['1:0']);
    // Animation drives Bone #4, a joint of Head's skin; it is not Head's ancestor,
    // so resolving through the skin is what finds the skinned mesh.
    expect(sortedKeys(doc, makeTarget('animation', 0))).toEqual(['1:0']);
    expect(sortedKeys(doc, makeTarget('camera', 0))).toEqual([]);
  });

  it('ignores out-of-range targets safely', () => {
    expect(sortedKeys(doc, makeTarget('material', 99))).toEqual([]);
    expect(sortedKeys(doc, makeTarget('node', 99))).toEqual([]);
    expect(sortedKeys(doc, makeTarget('primitive', 0, 99))).toEqual([]);
    expect(sortedKeys(doc, makeTarget('animation', 5))).toEqual([]);
  });

  it('maps every inspectable line to its own entry span', () => {
    for (let line = 1; line <= index.lineCount; line += 1) {
      const target = index.lines[line];
      if (!target) continue;
      expect(target.startLine).toBeLessThanOrEqual(line);
      expect(target.endLine).toBeGreaterThanOrEqual(line);
      expect(target.key.length).toBeGreaterThan(0);
    }
  });
});

describe('buildJsonLineIndex · resilience', () => {
  it('returns an empty index when JSON text cannot be scanned', () => {
    const index = buildJsonLineIndex({}, '{\n  "broken": [\n');
    expect(index.lineCount).toBe(2);
    expect(index.lines.every((line) => line === null)).toBe(true);
  });
});
