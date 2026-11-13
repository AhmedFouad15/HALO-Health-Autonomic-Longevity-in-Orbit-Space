import { AnatomicalZoneId } from '../types/halo';

export type AtlasSystemId =
  | 'skeletal'
  | 'muscular'
  | 'arterial'
  | 'venous'
  | 'nervous'
  | 'digestive'
  | 'respiratory'
  | 'urinary'
  | 'reproductive'
  | 'lymphatic'
  | 'endocrine'
  | 'integumentary'
  | 'connective'
  | 'sensory'
  | 'cardiac';

export type AtlasLayerMode = 'hologram' | 'organs' | 'muscular';

export interface AtlasPart {
  id: string;
  name: string;
  conceptId: string;
  system: AtlasSystemId;
  chunk: number;
  positions: number;
  normals: number;
  indices: number;
  vertexCount: number;
  indexCount: number;
  bounds: [[number, number, number], [number, number, number]];
}

export interface AtlasChunkMeta {
  url: string;
  bytes: number;
  gzip?: string;
  gzipBytes?: number;
}

export interface AtlasManifest {
  version: string;
  parts: AtlasPart[];
  chunks: AtlasChunkMeta[];
  triangles: number;
}

export const ZONE_ORDER: AnatomicalZoneId[] = [
  'cranial_ocular',      // 0
  'cervical_spine',      // 1
  'cardiopulmonary',     // 2
  'abdominal_metabolic', // 3
  'lumbar_pelvis',       // 4
  'upper_limbs',         // 5
  'lower_limbs',         // 6
];

export const ZONE_INDEX_MAP: Record<AnatomicalZoneId, number> = {
  cranial_ocular: 0,
  cervical_spine: 1,
  cardiopulmonary: 2,
  abdominal_metabolic: 3,
  lumbar_pelvis: 4,
  upper_limbs: 5,
  lower_limbs: 6,
};

/**
 * Calm pastel-clinical color palette per anatomical system,
 * tuned for clear differentiation inside HALO's #222840 orbital bay.
 */
export const SYSTEM_COLORS: Record<AtlasSystemId, string> = {
  integumentary: '#88C8E8',
  skeletal: '#E6E0D0',
  muscular: '#C4776E',
  cardiac: '#F28B82',
  respiratory: '#D8A2B0',
  digestive: '#D4A37D',
  nervous: '#E8C56E',
  sensory: '#A6D8E0',
  arterial: '#DC7264',
  venous: '#6B99C2',
  urinary: '#C48A6D',
  lymphatic: '#8EB594',
  endocrine: '#D1A5A0',
  reproductive: '#C2A39E',
  connective: '#AEC7BE',
};

export function isSystemVisibleInMode(system: AtlasSystemId, mode: AtlasLayerMode): boolean {
  if (mode === 'hologram') {
    return system !== 'muscular';
  }
  if (mode === 'muscular') {
    return (
      system === 'muscular' ||
      system === 'skeletal' ||
      system === 'connective' ||
      system === 'sensory' ||
      system === 'integumentary'
    );
  }
  // 'organs': internal organs, neuro-vascular, and ghosted skeleton
  return system !== 'muscular';
}

/**
 * Maps any 3D point in human-atlas meter coordinates (feet at y=0, height ~1.73m)
 * to one of HALO's 7 anatomical diagnostic zones.
 */
export function classifyPointToZoneIndex(x: number, y: number, _z: number): number {
  const ax = Math.abs(x);

  // 0: Cranial & Ocular (head, brain, eyes, jaw)
  if (y >= 1.515) return 0;

  // 5: Upper Limbs & Shoulders (deltoids, arms, forearms, hands)
  if (y >= 1.25 && y <= 1.47 && ax >= 0.168) return 5;
  if (y >= 0.64 && y < 1.25 && ax >= 0.172) return 5;

  // 1: Cervical & Upper Spine (neck, C1-C7, collar)
  if (y >= 1.405) return 1;

  // 2: Thoracic & Cardiopulmonary (heart, lungs, sternum, ribcage)
  if (y >= 1.185) return 2;

  // 3: Abdominal & Metabolic Core (stomach, liver, kidneys, GI)
  if (y >= 1.015) return 3;

  // 4: Lumbar Spine & Pelvis (hip bones, sacrum, lower lumbar)
  if (y >= 0.83) return 4;

  // 6: Lower Limbs & Soleus (thighs, knees, calves, feet)
  return 6;
}

export function classifyPointToZoneId(x: number, y: number, z: number): AnatomicalZoneId {
  return ZONE_ORDER[classifyPointToZoneIndex(x, y, z)];
}

/**
 * Module-level promise caches so switching astronauts or toggling between
 * Astronaut Workspace and Command Center Live 3D Mirror is instant.
 */
let manifestPromise: Promise<AtlasManifest> | null = null;
const chunkBufferCache = new Map<number, Promise<ArrayBuffer>>();

export function loadAtlasManifest(): Promise<AtlasManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('/models/atlas.json').then(async (res) => {
      if (!res.ok) {
        manifestPromise = null;
        throw new Error('Failed to load human-atlas manifest.');
      }
      return (await res.json()) as AtlasManifest;
    });
  }
  return manifestPromise;
}

async function decodeModelResponse(
  response: Response,
  expectedBytes: number,
  compressed: boolean
): Promise<ArrayBuffer> {
  if (!response.ok) {
    throw new Error('An anatomy chunk could not be loaded.');
  }
  const payload = await response.arrayBuffer();
  const signature = new Uint8Array(payload, 0, Math.min(2, payload.byteLength));
  const isGzipStream = compressed && signature[0] === 0x1f && signature[1] === 0x8b;
  const buffer = isGzipStream
    ? await new Response(new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : payload;

  if (buffer.byteLength !== expectedBytes) {
    throw new Error('An anatomy file was incomplete. Please reload the viewer.');
  }
  return buffer;
}

export function loadAtlasChunkBuffer(
  chunkIndex: number,
  meta: AtlasChunkMeta
): Promise<ArrayBuffer> {
  const existing = chunkBufferCache.get(chunkIndex);
  if (existing) return existing;

  const compressed = Boolean(meta.gzip) && typeof DecompressionStream !== 'undefined';
  const targetUrl = compressed && meta.gzip ? meta.gzip : meta.url;

  const promise = fetch(targetUrl)
    .then((res) => decodeModelResponse(res, meta.bytes, compressed))
    .catch((err) => {
      chunkBufferCache.delete(chunkIndex);
      throw err;
    });

  chunkBufferCache.set(chunkIndex, promise);
  return promise;
}
