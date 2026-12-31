import { gunzipSync, gzipSync } from "node:zlib";
import type { FplChipCode } from "../../src/lib/profile";
import type { CohortStratumMeta } from "../../src/server/services/live-rank";

/**
 * Compact Structure-of-Arrays (SoA) Binary Cohort Format (`DFC1`).
 *
 * Stores 250,000 real FPL squads in ~10.5 MB of flat L1-cache-friendly
 * TypedArrays (~2.8 MB gzipped on Cloudflare R2) — or all 12,000,000 managers
 * in ~504 MB RAM with ZERO per-squad JS object overhead.
 *
 * Layout per squad (42 bytes unpacked in RAM):
 *  - `elements` (Uint16Array, 15 * 2 = 30 B): exact pick order (0..10 XI, 11..14 bench)
 *  - `baseScore` (Int16Array, 2 B): `preGwTotal - hitCost`
 *  - `officialTableTotal` (Int16Array, 2 B): League 314 table score at snapshot time
 *  - `preGwRank` (Uint32Array, 4 B): official pre-GW overall rank
 *  - `metaFlags` (Uint16Array, 2 B): bits 0..3 capSlot, bits 4..7 viceSlot, bits 8..10 chipCode
 *  - `stratumIndex` (Uint16Array, 2 B): stratum bucket index
 */

const MAGIC = Buffer.from("DFC1", "ascii");
const FORMAT_VERSION = 2;

export type ChipBitCode = 0 | 1 | 2 | 3 | 4;

export function encodeChipCode(chip: FplChipCode | null): ChipBitCode {
  switch (chip) {
    case "wildcard":
      return 1;
    case "freehit":
      return 2;
    case "bboost":
      return 3;
    case "3xc":
      return 4;
    default:
      return 0;
  }
}

export function decodeChipCode(code: number): FplChipCode | null {
  switch (code) {
    case 1:
      return "wildcard";
    case 2:
      return "freehit";
    case 3:
      return "bboost";
    case 4:
      return "3xc";
    default:
      return null;
  }
}

export function packMetaFlags(
  capSlot: number,
  viceSlot: number,
  chip: FplChipCode | null
): number {
  const c = Math.max(0, Math.min(14, capSlot)) & 0x0f;
  const v = Math.max(0, Math.min(14, viceSlot)) & 0x0f;
  const ch = encodeChipCode(chip) & 0x07;
  return c | (v << 4) | (ch << 8);
}

export type SoaCohortHeader = {
  version: number;
  gameweekId: number;
  totalManagers: number;
  nightlyBatchApplied: boolean;
  top10kExact: boolean;
  builtAt: string;
  count: number;
  strata: CohortStratumMeta[];
};

export type SoaCohort = {
  header: SoaCohortHeader;
  /** Length = `count * 15` (exact FPL pick positions 1..15). */
  elements: Uint16Array;
  /** Length = `count` (`preGwTotal - hitCost`). */
  baseScore: Int16Array;
  /** Length = `count` (League 314 score at cohort snapshot time). */
  officialTableTotal: Int16Array;
  /** Length = `count`. */
  preGwRank: Uint32Array;
  /** Length = `count`. */
  metaFlags: Uint16Array;
  /** Length = `count`. */
  stratumIndex: Uint16Array;
  /** Length = `count` (transfer hit cost in points, 0..255). */
  hitCost: Uint8Array;
  /** Length = `count` (official FPL manager entry ID; 0 in legacy v1 cohorts). */
  entryId: Uint32Array;
};

export function allocateSoaCohort(
  header: Omit<SoaCohortHeader, "version">
): SoaCohort {
  const n = Math.max(0, Math.trunc(header.count));
  return {
    header: { ...header, version: FORMAT_VERSION, count: n },
    elements: new Uint16Array(n * 15),
    baseScore: new Int16Array(n),
    officialTableTotal: new Int16Array(n),
    preGwRank: new Uint32Array(n),
    metaFlags: new Uint16Array(n),
    stratumIndex: new Uint16Array(n),
    hitCost: new Uint8Array(n),
    entryId: new Uint32Array(n),
  };
}

function viewToBuffer(view: ArrayBufferView): Buffer {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}

export function encodeBinaryCohort(cohort: SoaCohort): Buffer {
  const headerJson = Buffer.from(JSON.stringify(cohort.header), "utf8");
  const headerLenBuf = Buffer.allocUnsafe(4);
  headerLenBuf.writeUInt32LE(headerJson.byteLength, 0);

  const raw = Buffer.concat([
    MAGIC,
    headerLenBuf,
    headerJson,
    viewToBuffer(cohort.elements),
    viewToBuffer(cohort.baseScore),
    viewToBuffer(cohort.officialTableTotal),
    viewToBuffer(cohort.preGwRank),
    viewToBuffer(cohort.metaFlags),
    viewToBuffer(cohort.stratumIndex),
    viewToBuffer(cohort.hitCost),
    viewToBuffer(cohort.entryId),
  ]);

  return gzipSync(raw, { level: 6 });
}

export function decodeBinaryCohort(compressed: Buffer): SoaCohort {
  const raw = gunzipSync(compressed);
  if (raw.byteLength < 8 || !raw.subarray(0, 4).equals(MAGIC)) {
    throw new Error("Invalid binary cohort header magic");
  }

  const headerLen = raw.readUInt32LE(4);
  const headerEnd = 8 + headerLen;
  if (headerEnd > raw.byteLength) {
    throw new Error("Truncated binary cohort metadata");
  }

  const header = JSON.parse(
    raw.subarray(8, headerEnd).toString("utf8")
  ) as SoaCohortHeader;
  if (header.version !== 1 && header.version !== FORMAT_VERSION) {
    throw new Error(`Unsupported binary cohort version: ${header.version}`);
  }

  const n = header.count;
  let offset = headerEnd;

  const takeBytes = (byteLen: number): ArrayBuffer => {
    if (offset + byteLen > raw.byteLength) {
      throw new Error("Truncated binary cohort payload");
    }
    const copy = new Uint8Array(byteLen);
    copy.set(raw.subarray(offset, offset + byteLen));
    offset += byteLen;
    return copy.buffer;
  };

  const elements = new Uint16Array(takeBytes(n * 15 * 2));
  const baseScore = new Int16Array(takeBytes(n * 2));
  const officialTableTotal = new Int16Array(takeBytes(n * 2));
  const preGwRank = new Uint32Array(takeBytes(n * 4));
  const metaFlags = new Uint16Array(takeBytes(n * 2));
  const stratumIndex = new Uint16Array(takeBytes(n * 2));
  const hitCost = new Uint8Array(takeBytes(n));
  const entryId =
    header.version >= 2 && offset + n * 4 <= raw.byteLength
      ? new Uint32Array(takeBytes(n * 4))
      : new Uint32Array(n);

  return {
    header,
    elements,
    baseScore,
    officialTableTotal,
    preGwRank,
    metaFlags,
    stratumIndex,
    hitCost,
    entryId,
  };
}
