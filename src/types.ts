import type { ParsedGLB } from './lib/glb';

export interface LoadedModel {
  /** Unique id so every upload gets a fresh 3D viewer + code panel. */
  id: string;
  fileName: string;
  fileSize: number;
  buffer: ArrayBuffer;
  parsed: ParsedGLB;
  threeCode: string;
  isSample: boolean;
}
