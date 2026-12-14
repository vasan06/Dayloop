export type LocalMediaBackupItem = { name: string; mime: string; targets: string[]; blob: Blob };
type Entry = Omit<LocalMediaBackupItem, "blob"> & { size: number };

const magic = "DLMB";
const version = 1;
const prefixSize = 8;
const headerLimit = 512 * 1024;
const maxFile = 25 * 1024 * 1024;
const maxTotal = 100 * 1024 * 1024;
const maxFiles = 100;
export const LOCAL_MEDIA_BACKUP_MIME = "application/vnd.dayloop.media-backup";
export const LOCAL_MEDIA_BACKUP_MAX_BYTES = prefixSize + headerLimit + maxTotal;

function invalid(message = "This is not a valid DayLoop media backup."): never { throw new Error(message); }
function validScope(scope: unknown): scope is string {
  return typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope);
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function entry(value: unknown): Entry {
  if (!record(value) || Object.keys(value).length !== 4) return invalid();
  const { name, mime, targets, size } = value;
  if (typeof name !== "string" || name.length < 1 || name.length > 255 || name.trim().length === 0 ||
      /[/\\\u0000-\u001f\u007f]/.test(name) || name === "." || name === ".." ||
      typeof mime !== "string" || mime.length > 127 ||
      (mime !== "" && !/^[a-z0-9!#$%&'*+.^_`|~-]+\/[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(mime)) ||
      !Array.isArray(targets) || targets.length > 100 ||
      !targets.every((target) => typeof target === "string" && /^(note|task):[A-Za-z0-9_-]{1,128}$/.test(target)) ||
      new Set(targets).size !== targets.length ||
      typeof size !== "number" || !Number.isSafeInteger(size) || size < 0 || size > maxFile) return invalid();
  return { name, mime, targets: [...targets], size };
}
function totalSize(entries: Entry[]): number {
  const total = entries.reduce((sum, item) => sum + item.size, 0);
  if (total > maxTotal) return invalid("The media backup exceeds 100 MiB.");
  return total;
}

// Envelope: four ASCII magic bytes, a big-endian u32 JSON header length, then the
// UTF-8 header and file contents concatenated in manifest order.
export function encodeLocalMediaBackup(scope: string, items: LocalMediaBackupItem[]): Blob {
  if (!validScope(scope) || !Array.isArray(items) || items.length > maxFiles) return invalid();
  const entries = Array.from(items, (item) => {
    if (!(item?.blob instanceof Blob)) return invalid();
    return entry({ name: item.name, mime: item.mime, targets: item.targets, size: item.blob.size });
  });
  totalSize(entries);
  const header = new TextEncoder().encode(JSON.stringify({ version, scope, entries }));
  if (header.length > headerLimit) return invalid();
  const prefix = new Uint8Array(prefixSize);
  prefix.set(new TextEncoder().encode(magic));
  new DataView(prefix.buffer).setUint32(4, header.length);
  return new Blob([prefix, header, ...items.map(item => item.blob)], { type: LOCAL_MEDIA_BACKUP_MIME });
}

export async function decodeLocalMediaBackup(scope: string, backup: Blob): Promise<LocalMediaBackupItem[]> {
  if (!validScope(scope) || !(backup instanceof Blob) || backup.size < prefixSize ||
      backup.size > LOCAL_MEDIA_BACKUP_MAX_BYTES) return invalid();
  const prefix = await backup.slice(0, prefixSize).arrayBuffer();
  if (new TextDecoder().decode(prefix.slice(0, 4)) !== magic) return invalid();
  const headerSize = new DataView(prefix).getUint32(4);
  const start = prefixSize + headerSize;
  if (!headerSize || headerSize > headerLimit || start > backup.size) return invalid();
  let manifest: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await backup.slice(prefixSize, start).arrayBuffer());
    manifest = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (!record(manifest) || Object.keys(manifest).length !== 3 || manifest.version !== version ||
      !validScope(manifest.scope) || !Array.isArray(manifest.entries) || manifest.entries.length > maxFiles) return invalid();
  if (manifest.scope !== scope) return invalid("This media backup belongs to a different DayLoop account.");
  const entries = manifest.entries.map(entry);
  if (start + totalSize(entries) !== backup.size) return invalid("The media backup is truncated or contains unexpected data.");
  let offset = start;
  return entries.map(({ name, mime, targets, size }) => {
    const blob = backup.slice(offset, offset + size, mime);
    offset += size;
    return { name, mime, targets, blob };
  });
}
