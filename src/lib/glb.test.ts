import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  CHUNK_TYPE_BIN,
  CHUNK_TYPE_JSON,
  GLBParseError,
  formatBytes,
  formatReport,
  getSceneRootNames,
  parseGLB,
  type GLTFDocument,
} from './glb';
import { generateThreeCode, safeFileBase, stripGlbExtension } from './codegen';

const SAMPLE_PATH = join(process.cwd(), 'public', 'models', 'DamagedHelmet.glb');

/** Builds a spec-compliant GLB from a JSON document (and optional BIN payload). */
function buildGlb(
  json: unknown,
  options: {
    bin?: Uint8Array;
    version?: number;
    magic?: number;
    declaredLength?: number;
    rawJson?: string;
    extraChunk?: { type: number; data: Uint8Array };
  } = {},
): Uint8Array {
  const encoder = new TextEncoder();
  const jsonBytes =
    options.rawJson !== undefined
      ? encoder.encode(options.rawJson)
      : encoder.encode(JSON.stringify(json));
  const paddedJsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const jsonChunk = new Uint8Array(paddedJsonLength).fill(0x20);
  jsonChunk.set(jsonBytes);

  const chunks: Array<{ type: number; data: Uint8Array }> = [
    { type: CHUNK_TYPE_JSON, data: jsonChunk },
  ];

  if (options.bin) {
    const paddedLength = Math.ceil(options.bin.length / 4) * 4;
    const binChunk = new Uint8Array(paddedLength);
    binChunk.set(options.bin);
    chunks.push({ type: CHUNK_TYPE_BIN, data: binChunk });
  }

  if (options.extraChunk) {
    chunks.push(options.extraChunk);
  }

  const totalLength =
    12 + chunks.reduce((sum, chunk) => sum + 8 + chunk.data.length, 0);
  const bytes = new Uint8Array(totalLength);
  const view = new DataView(bytes.buffer);

  view.setUint32(0, options.magic ?? 0x46546c67, true);
  view.setUint32(4, options.version ?? 2, true);
  view.setUint32(8, options.declaredLength ?? totalLength, true);

  let offset = 12;
  for (const chunk of chunks) {
    view.setUint32(offset, chunk.data.length, true);
    view.setUint32(offset + 4, chunk.type, true);
    bytes.set(chunk.data, offset + 8);
    offset += 8 + chunk.data.length;
  }

  return bytes;
}

function expectParseError(input: Uint8Array | ArrayBuffer, code: string): GLBParseError {
  try {
    parseGLB(input);
  } catch (error) {
    expect(error).toBeInstanceOf(GLBParseError);
    expect((error as GLBParseError).code).toBe(code);
    return error as GLBParseError;
  }
  throw new Error(`Expected parse to fail with ${code}`);
}

function minimalDoc(overrides: Partial<GLTFDocument> = {}): GLTFDocument {
  return {
    asset: { version: '2.0', generator: 'unit-test' },
    scene: 0,
    scenes: [{ name: 'TestScene', nodes: [0] }],
    nodes: [{ name: 'Root', mesh: 0 }],
    meshes: [
      {
        name: 'Triangle',
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
            material: 0,
            mode: 4,
          },
        ],
      },
    ],
    materials: [{ name: 'Mat', pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0.25, 1] } }],
    buffers: [{ byteLength: 36 }],
    ...overrides,
  };
}

describe('parseGLB · real sample (DamagedHelmet.glb)', () => {
  const sample = readFileSync(SAMPLE_PATH);
  const parsed = parseGLB(new Uint8Array(sample));

  it('reads the header and chunk layout', () => {
    expect(parsed.version).toBe(2);
    expect(parsed.declaredLength).toBe(sample.byteLength);
    expect(parsed.actualLength).toBe(sample.byteLength);
    expect(parsed.chunks).toHaveLength(2);
    expect(parsed.chunks[0].kind).toBe('json');
    expect(parsed.chunks[0].offset).toBe(12);
    expect(parsed.chunks[1].kind).toBe('bin');
    expect(parsed.chunks[1].offset).toBe(12 + 8 + parsed.jsonByteLength);
  });

  it('decodes the JSON document and computes stats', () => {
    expect(parsed.json.asset?.version).toBe('2.0');
    expect(parsed.jsonText).toContain('"asset"');
    expect(parsed.stats.meshes).toBe(1);
    expect(parsed.stats.materials).toBe(1);
    expect(parsed.stats.triangles).toBe(15_452);
    expect(parsed.stats.vertices).toBe(14_556);
    expect(parsed.stats.primitives).toBe(1);
    expect(parsed.stats.animations).toBe(0);
    const scene = parsed.json.scenes?.[parsed.json.scene ?? 0];
    expect(scene?.nodes?.length).toBe(1);
    expect(getSceneRootNames(parsed)).toHaveLength(1);
  });

  it('accounts for every byte exactly once', () => {
    const total = parsed.chunks.reduce(
      (sum, chunk) => sum + 8 + chunk.byteLength,
      12,
    );
    expect(total).toBe(parsed.declaredLength);
    expect(parsed.binByteLength).toBe(parsed.binChunk?.byteLength);
    expect(parsed.binChunk?.byteLength).toBe(parsed.json.buffers?.[0].byteLength);
    expect(parsed.warnings).toEqual([]);
  });

  it('builds a readable structure report', () => {
    const report = formatReport(parsed, 'DamagedHelmet.glb');
    expect(report).toContain('DamagedHelmet.glb');
    expect(report).toContain('glTF 2.0');
    expect(report).toContain(formatBytes(sample.byteLength));
  });
});

describe('parseGLB · synthetic fixtures', () => {
  it('parses a minimal glTF and picks up BIN chunk', () => {
    const bin = new Uint8Array(36).fill(1);
    const parsed = parseGLB(buildGlb(minimalDoc(), { bin }));

    expect(parsed.binChunk?.byteLength).toBe(36);
    expect(parsed.stats.meshes).toBe(1);
    expect(parsed.stats.materials).toBe(1);
    expect(parsed.warnings).toEqual([]);
  });

  it('rejects input shorter than the 12-byte header', () => {
    expectParseError(new Uint8Array([0x67, 0x6c, 0x54]), 'TOO_SMALL');
  });

  it('rejects files with the wrong magic number', () => {
    const error = expectParseError(
      buildGlb(minimalDoc(), { magic: 0x12345678 }),
      'BAD_MAGIC',
    );
    expect(error.message).toContain('glTF');
  });

  it('rejects unsupported container versions', () => {
    expectParseError(buildGlb(minimalDoc(), { version: 1 }), 'UNSUPPORTED_VERSION');
    expectParseError(buildGlb(minimalDoc(), { version: 3 }), 'UNSUPPORTED_VERSION');
  });

  it('rejects a declared length that is smaller than the header', () => {
    expectParseError(buildGlb(minimalDoc(), { declaredLength: 4 }), 'BAD_LENGTH');
  });

  it('rejects truncated files', () => {
    const full = buildGlb(minimalDoc(), { bin: new Uint8Array(36) });
    expectParseError(full.slice(0, full.length - 8), 'TRUNCATED');
  });

  it('rejects a chunk whose payload runs past the declared length', () => {
    const bytes = buildGlb(minimalDoc());
    const view = new DataView(bytes.buffer);
    view.setUint32(12, bytes.length, true); // JSON chunk length too large
    expectParseError(bytes, 'TRUNCATED');
  });

  it('rejects a file whose first chunk is not JSON', () => {
    const bytes = buildGlb(minimalDoc());
    const view = new DataView(bytes.buffer);
    view.setUint32(16, CHUNK_TYPE_BIN, true);
    expectParseError(bytes, 'BAD_CHUNK');
  });

  it('rejects files with no chunks at all', () => {
    const bytes = new Uint8Array(12);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, 12, true);
    expectParseError(bytes, 'MISSING_JSON');
  });

  it('rejects malformed JSON', () => {
    expectParseError(buildGlb(null, { rawJson: '{"asset": {' }), 'BAD_JSON');
  });

  it('rejects JSON roots that are not objects', () => {
    expectParseError(buildGlb(null, { rawJson: '[1, 2, 3]' }), 'BAD_JSON');
    expectParseError(buildGlb(null, { rawJson: '"hello"' }), 'BAD_JSON');
  });

  it('rejects a missing asset.version', () => {
    expectParseError(buildGlb({ scenes: [] }), 'BAD_JSON');
  });

  it('rejects glTF 1.x documents', () => {
    expectParseError(
      buildGlb({ asset: { version: '1.0' }, scenes: [] }),
      'UNSUPPORTED_GLTF',
    );
  });

  it('warns about trailing bytes after the declared length', () => {
    const base = buildGlb(minimalDoc());
    const extended = new Uint8Array(base.length + 8);
    extended.set(base);
    const parsed = parseGLB(extended);
    expect(parsed.declaredLength).toBe(base.length);
    expect(parsed.actualLength).toBe(base.length + 8);
    expect(parsed.warnings.some((w) => w.includes('多余数据'))).toBe(true);
  });

  it('warns about unknown chunks and skipped extra BIN chunks', () => {
    const parsed = parseGLB(
      buildGlb(minimalDoc(), {
        bin: new Uint8Array(36),
        extraChunk: { type: 0x4f464e49, data: new Uint8Array(8) }, // "INFO"
      }),
    );
    expect(parsed.chunks).toHaveLength(3);
    expect(parsed.chunks[2].kind).toBe('unknown');
    expect(parsed.warnings.some((w) => w.includes('未知分块'))).toBe(true);
  });

  it('warns when the BIN chunk is smaller than buffers[0].byteLength', () => {
    const parsed = parseGLB(buildGlb(minimalDoc(), { bin: new Uint8Array(8) }));
    expect(parsed.warnings.some((w) => w.includes('BIN 分块只有'))).toBe(true);
  });

  it('warns when an internal buffer has no BIN chunk', () => {
    const parsed = parseGLB(buildGlb(minimalDoc()));
    expect(parsed.warnings.some((w) => w.includes('没有 BIN 分块'))).toBe(true);
  });

  it('warns about unaligned chunk payloads', () => {
    const bytes = buildGlb(minimalDoc());
    // JSON chunk is padded to 4 bytes; craft an unaligned extra chunk after patching length.
    const jsonLen = new DataView(bytes.buffer).getUint32(12, true);
    const extra = new Uint8Array(6);
    const merged = new Uint8Array(bytes.length + 8 + extra.length);
    merged.set(bytes);
    const view = new DataView(merged.buffer);
    view.setUint32(8, merged.length, true);
    view.setUint32(bytes.length, extra.length, true);
    view.setUint32(bytes.length + 4, 0x4f464e49, true);
    merged.set(extra, bytes.length + 8);
    expect(jsonLen % 4).toBe(0);

    const parsed = parseGLB(merged);
    expect(parsed.warnings.some((w) => w.includes('4 字节对齐'))).toBe(true);
  });

  it('counts triangles across primitives and modes', () => {
    const doc = minimalDoc({
      meshes: [
        {
          name: 'Mixed',
          primitives: [
            { attributes: {}, indices: 0, mode: 4 }, // TRIANGLES
            { attributes: {}, indices: 1, mode: 5 }, // TRIANGLE_STRIP
            { attributes: {}, indices: 2, mode: 6 }, // TRIANGLE_FAN
            { attributes: {}, indices: 3, mode: 1 }, // LINES
          ],
        },
      ],
      accessors: [
        { componentType: 5123, count: 36, type: 'SCALAR' },
        { componentType: 5123, count: 9, type: 'SCALAR' },
        { componentType: 5123, count: 5, type: 'SCALAR' },
        { componentType: 5123, count: 12, type: 'SCALAR' },
      ],
    });
    const parsed = parseGLB(buildGlb(doc));
    // 12 + 7 + 3 + 0 triangles
    expect(parsed.stats.triangles).toBe(22);
  });
});

describe('formatting helpers', () => {
  it('formats byte sizes and numbers', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.00 KB');
    expect(formatBytes(15_452)).toBe('15.1 KB');
    expect(formatBytes(1024 * 1024 * 3.5)).toBe('3.50 MB');
    expect(formatBytes(3_773_916)).toBe('3.60 MB');
  });
});

describe('generateThreeCode', () => {
  const sample = parseGLB(new Uint8Array(readFileSync(SAMPLE_PATH)));

  it('generates syntactically valid ES module code for the sample', () => {
    const code = generateThreeCode(sample, 'DamagedHelmet.glb');
    expect(code).toContain("from 'three'");
    expect(code).toContain('GLTFLoader');
    expect(code).toContain('const MODEL_URL = "./DamagedHelmet.glb";');
    expect(code).toContain('frameModel(model)');
    expect(code).not.toContain('DRACOLoader');
    expect(code).not.toContain('KTX2Loader');
    expect(code).not.toContain('MeshoptDecoder');

    expectCodeIsValidModule(code);
  });

  it('adds optional loaders only when extensions require them', () => {
    const doc = minimalDoc({
      extensionsUsed: [
        'KHR_draco_mesh_compression',
        'KHR_texture_basisu',
        'EXT_meshopt_compression',
      ],
      extensionsRequired: ['KHR_draco_mesh_compression'],
      animations: [{ name: 'Walk', channels: [], samplers: [] }],
    });
    const parsed = parseGLB(buildGlb(doc));
    const code = generateThreeCode(parsed, 'weird "name" / model.glb');

    expect(code).toContain('DRACOLoader');
    expect(code).toContain('KTX2Loader');
    expect(code).toContain('MeshoptDecoder');
    expect(code).toContain('Walk');
    expect(code).toContain('const MODEL_URL = "./weird \\"name\\" / model.glb";');

    expectCodeIsValidModule(code);
  });

  it('sanitizes download base names', () => {
    expect(stripGlbExtension('DamagedHelmet.GLB')).toBe('DamagedHelmet');
    expect(safeFileBase('a/b:c*?.glb')).toBe('a_b_c__');
    expect(safeFileBase('...')).toBe('model');
  });
});

function expectCodeIsValidModule(code: string): void {
  const dir = mkdtempSync(join(tmpdir(), 'glb-lab-codegen-'));
  const file = join(dir, 'scene.mjs');
  try {
    writeFileSync(file, code, 'utf8');
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
