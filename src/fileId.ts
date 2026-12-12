/**
 * Helpers for the 16-byte `fileId` header field of format version 7
 * (`docs/RMGR_SPEC.md` §3.1): an RFC 4122 version-4 UUID stored as its 16 raw
 * bytes in canonical (hex string) order.
 */

/** Width of the header's `fileId` field, in bytes. */
export const FILE_ID_WIDTH = 16;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates a new random RFC 4122 version-4 UUID as a canonical lowercase
 * hyphenated string (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`), using
 * `crypto.getRandomValues` (Node 22+ and browsers). Use it for a new
 * recording, or when upgrading a version 6 file that has no id.
 */
export function generateFileId(): string {
  const bytes = new Uint8Array(FILE_ID_WIDTH);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  return formatFileId(bytes);
}

/** Formats 16 raw bytes as a canonical lowercase hyphenated UUID string. */
export function formatFileId(bytes: Uint8Array): string {
  if (bytes.byteLength !== FILE_ID_WIDTH) {
    throw new Error(
      `a fileId is ${FILE_ID_WIDTH} bytes, got ${bytes.byteLength}`,
    );
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return (
    `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-` +
    `${hex.slice(16, 20)}-${hex.slice(20)}`
  );
}

/**
 * Converts a hyphenated UUID string (any case) to its 16 raw bytes. Throws if
 * the string is not a well-formed UUID.
 */
export function fileIdToBytes(fileId: string): Uint8Array {
  if (!UUID_PATTERN.test(fileId)) {
    throw new Error(
      `invalid fileId ${JSON.stringify(fileId)}: expected a hyphenated UUID like "123e4567-e89b-42d3-a456-426614174000"`,
    );
  }
  const hex = fileId.replace(/-/g, "");
  const bytes = new Uint8Array(FILE_ID_WIDTH);
  for (let i = 0; i < FILE_ID_WIDTH; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}
