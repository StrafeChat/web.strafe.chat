/**
 * Writes a ZIP archive in the browser, one entry at a time, without compressing: what goes in
 * is short text and files that are compressed already. No ZIP64, so an archive holds under
 * 4 GB and 65,535 entries; `fits` says whether one more would.
 */

const MAX_BYTES = 0xfffffffe;
const MAX_ENTRIES = 0xfffe;

let table: Uint32Array | undefined;

export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** One path segment out of a file name somebody chose: no folders, nothing Windows refuses. */
export function safeEntryName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069/\\:*?"<>|]/g, '_');
  const chars = [...clean];
  const short = chars.length > 120 ? [...chars.slice(0, 80), ...chars.slice(-40)].join('') : clean;
  return short.replace(/^[. ]+|[. ]+$/g, '') || 'file';
}

export class ZipWriter {
  private parts: BlobPart[] = [];
  private directory: BlobPart[] = [];
  private offset = 0;
  private directorySize = 0;
  private count = 0;

  /** Is there room for one more entry of `size` bytes? */
  fits(size: number): boolean {
    return this.count < MAX_ENTRIES && this.offset + this.directorySize + size + 4096 < MAX_BYTES;
  }

  async add(path: string, content: Blob | string, at = new Date()): Promise<void> {
    const blob = typeof content === 'string' ? new Blob([content]) : content;
    if (!this.fits(blob.size)) throw new Error('zip full');
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const name = new TextEncoder().encode(path);
    const time = (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1);
    const date = (Math.max(0, at.getFullYear() - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate();
    // The 26 bytes the local header and the directory have in common.
    const common = (view: DataView, p: number) => {
      view.setUint16(p, 20, true); // version needed
      view.setUint16(p + 2, 0x0800, true); // names are UTF-8
      view.setUint16(p + 4, 0, true); // stored
      view.setUint16(p + 6, time, true);
      view.setUint16(p + 8, date, true);
      view.setUint32(p + 10, crc, true);
      view.setUint32(p + 14, blob.size, true);
      view.setUint32(p + 18, blob.size, true);
      view.setUint16(p + 22, name.length, true);
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    common(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    common(central, 6);
    central.setUint32(42, this.offset, true);
    this.parts.push(local.buffer as ArrayBuffer, name, blob);
    this.directory.push(central.buffer as ArrayBuffer, name);
    this.offset += 30 + name.length + blob.size;
    this.directorySize += 46 + name.length;
    this.count++;
  }

  finish(): Blob {
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.count, true);
    end.setUint16(10, this.count, true);
    end.setUint32(12, this.directorySize, true);
    end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...this.directory, end.buffer as ArrayBuffer], { type: 'application/zip' });
  }
}
