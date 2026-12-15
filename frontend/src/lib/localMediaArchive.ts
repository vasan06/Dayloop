import { BlobReader, TextReader, TextWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";

export type ArchiveMediaEntry = {
  id: string; name: string; mime: string; size: number; targets: string[]; addedAt: number; folder?: string;
};
export type LocalMediaBackupManifest = { scope: string; folders: string[]; entries: ArchiveMediaEntry[] };
type OpenMedia = (entry: ArchiveMediaEntry) => ReadableStream<Uint8Array> | Promise<ReadableStream<Uint8Array>>;
const manifestPath = "dayloop-media.json";
const metadataLimit = 8 * 1024 * 1024;
const maxEntries = 20_000;
const fail = (reason = "Invalid DayLoop media archive metadata."): never => { throw new Error(reason); };
const safePart = (name: unknown, max: number): name is string =>
  typeof name === "string" && name.length > 0 && name.length <= max && name.trim() === name &&
  !/[\\/:*?"<>|. ]$/.test(name) && !/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name) &&
  !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);
const safeFolder = (name: unknown): name is string => typeof name === "string" &&
  name.split("/").length <= 5 && name.split("/").every(p => safePart(p, 60));
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const identity = (path: string) => path.normalize("NFC").toLowerCase();
const inArchive = (item: ArchiveMediaEntry) => `media/${item.id}.bin`;
const localFileName = (name:unknown):name is string => typeof name==="string"&&name.length>0&&name.length<=255&&name.trim()===name&&name!=="."&&name!==".."&&!/[\\/\u0000-\u001f\u007f]/.test(name);
const knownTargets = (values: unknown): values is string[] => Array.isArray(values) && values.length <= 100 &&
  new Set(values).size === values.length && values.every(value => typeof value === "string" && /^(note|task):[a-z0-9_-]{1,128}$/i.test(value));
const safeSize = (size: unknown): size is number => typeof size === "number" && Number.isSafeInteger(size) && size >= 0;
function validated(input: LocalMediaBackupManifest, expectedScope = input?.scope): LocalMediaBackupManifest {
  if (!input || typeof input.scope !== "string" || !/^[a-f0-9]{64}$/.test(input.scope)) return fail();
  if (input.scope !== expectedScope) return fail("This media backup belongs to a different DayLoop account.");
  if (!Array.isArray(input.folders) || input.folders.length > 500 || !input.folders.every(safeFolder) ||
      !Array.isArray(input.entries) || input.entries.length > maxEntries) return fail();
  const folders = new Set(input.folders);
  if (new Set(input.folders.map(identity)).size !== input.folders.length ||
      input.folders.some(f => parentOf(f) && !folders.has(parentOf(f)))) return fail();
  const ids = new Set<string>();
  let total = 0;
  const entries = input.entries.map(item => {
    if (!item || typeof item.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(item.id) ||
        ids.has(identity(item.id)) || !localFileName(item.name) || typeof item.mime !== "string" ||
        item.mime.length > 127 || (item.mime !== "" && !/^[a-z0-9!#$%&'*+.^_`|~-]+\/[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(item.mime)) ||
        !safeSize(item.size) || !Number.isSafeInteger(item.addedAt) || item.addedAt < 0 || item.addedAt > 8640000000000000 ||
        !knownTargets(item.targets) || (item.folder !== undefined && !folders.has(item.folder))) return fail();
    ids.add(identity(item.id));
    total += item.size;
    if (!Number.isSafeInteger(total)) return fail("Media archive exceeds the supported address space.");
    const { id, name, mime, size, addedAt, folder } = item;
    return { id, name, mime, size, addedAt, folder, targets: [...item.targets] };
  });
  return { scope: input.scope, folders: [...input.folders], entries };
}
function exactSize(source: ReadableStream<Uint8Array>, size: number) {
  let received = 0;
  return source.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > size) return fail("An original is longer than its archived size.");
      controller.enqueue(chunk);
    },
    flush() { if (received !== size) return fail("An original was interrupted or has changed size."); },
  }));
}
export async function writeMediaZip(sink: WritableStream<Uint8Array>, manifest: LocalMediaBackupManifest, open: OpenMedia) {
  const value = validated(manifest);
  const json = JSON.stringify({ version: 1, ...value });
  if (new TextEncoder().encode(json).length > metadataLimit) return fail();
  // Store original bytes; ZIP64 avoids 32-bit offsets or per-file limits.
  const zip = new ZipWriter(sink, { zip64: true, level: 0, useWebWorkers: false });
  try {
    await zip.add(manifestPath, new TextReader(json));
    for (const entry of value.entries) {
      await zip.add(inArchive(entry), exactSize(await open(entry), entry.size));
    }
    await zip.close();
  } catch (error) {
    await sink.abort(error).catch(() => {});
    throw error;
  }
}
export async function readMediaZip(file: Blob, scope: string) {
  const zip = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const all = new Map<string, Awaited<ReturnType<typeof zip.getEntries>>[number]>();
    for await (const item of zip.getEntriesGenerator()) {
      if (all.size > maxEntries || all.has(item.filename) || item.directory || item.encrypted ||
          item.compressedSize !== item.uncompressedSize) return fail("Expected an unmodified DayLoop archive with uncompressed originals.");
      all.set(item.filename, item);
    }
    const envelope = all.get(manifestPath);
    if (!envelope || envelope.directory || envelope.uncompressedSize > metadataLimit) return fail();
    const text = await envelope.getData(new TextWriter(), { checkSignature: true });
    const raw = JSON.parse(text) as LocalMediaBackupManifest & { version: number };
    if (raw?.version !== 1) return fail();
    const manifest = validated(raw, scope);
    const entries = new Map(manifest.entries.map(item => [item.id, item]));
    if (all.size !== manifest.entries.length + 1 || manifest.entries.some(entry =>
      all.get(inArchive(entry))?.uncompressedSize !== entry.size)) return fail("The backup file list does not match its metadata.");
    return {
      manifest,
      open(request: ArchiveMediaEntry): ReadableStream<Uint8Array> {
        const entry = entries.get(request.id);
        if (!entry) return fail();
        const member = all.get(inArchive(entry));
        if (!member || member.directory) return fail();
        const transfer = new TransformStream<Uint8Array, Uint8Array>();
        void member.getData(transfer.writable, { checkSignature: true }).catch(error =>
          transfer.writable.abort(error).catch(() => {}));
        return exactSize(transfer.readable, entry.size);
      },
      close: () => zip.close(),
    };
  } catch (error) { await zip.close(); throw error; }
}
// No user-entered field is interpreted as a spreadsheet formula.
export function mediaCsv(entries: ArchiveMediaEntry[]): Blob {
  const field = (data: number | string) => {
    const value = String(data);
    const safe = typeof data === "string" && (/^\s*[=+@\-]/.test(value) || /^[\t\r\n]/.test(value)) ? "'" + value : value;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  const rows = entries.map(e => [e.name, e.folder ?? "", e.mime, e.size, e.targets.join("; "), new Date(e.addedAt).toISOString()]);
  return new Blob(["Name,Folder,Media type,Size (bytes),Links,Added (UTC)\r\n", ...rows.map(row => row.map(field).join(",") + "\r\n")],
    { type: "text/csv;charset=utf-8" });
}
export async function writeMediaFolder(manifest: LocalMediaBackupManifest, open: OpenMedia,
  writeDirectory: (path: string[]) => Promise<void>,
  writeFile: (path: string[], contents: ReadableStream<Uint8Array>) => Promise<void>) {
  const data = validated(manifest);
  const paths = new Set(data.folders.map(identity));
  const plan = data.entries.map(entry => {
    if(!safePart(entry.name,255))return fail("A file name is not portable to a folder destination. Use a restore-ready ZIP.");
    const path = entry.folder ? [...entry.folder.split("/"), entry.name] : [entry.name];
    const key = identity(path.join("/"));
    if (paths.has(key)) return fail("Two items have the same folder export name. Use ZIP to preserve both originals.");
    paths.add(key);
    return { entry, path };
  });
  for (const dir of data.folders.slice().sort((a,b) => a.split("/").length - b.split("/").length)) {
    await writeDirectory(dir.split("/"));
  }
  for (const {entry,path} of plan) await writeFile(path, exactSize(await open(entry), entry.size));
}
