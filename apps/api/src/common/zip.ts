import { crc32, deflateRawSync } from 'node:zlib';

/**
 * A minimal ZIP writer (PKZIP 2.0, UTF-8 names, no ZIP64): entries are written one after the
 * other to `write` as they are added, so a large export is never held in memory at once.
 * Opens in Windows Explorer, macOS Finder and every unzip tool.
 */
export class ZipWriter {
  private offset = 0;
  private readonly central: Buffer[] = [];
  private readonly names = new Set<string>();

  constructor(private readonly write: (chunk: Buffer) => Promise<void>) {}

  /** `compress: false` for data that is already compressed (audio). */
  async add(name: string, data: Buffer | string, compress = true) {
    const raw = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const path = this.unique(name);
    const nameBuf = Buffer.from(path, 'utf8');
    const packed = compress ? deflateRawSync(raw, { level: 6 }) : raw;
    const method = compress ? 8 : 0;
    const crc = crc32(raw) >>> 0;
    const { time, date } = dosTime(new Date());
    if (this.offset + packed.length > 0xffff_fff0)
      throw new Error('Archive trop volumineuse (4 Go au plus).');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4); // version made by
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBuf.length, 28);
    entry.writeUInt32LE(this.offset, 42);
    this.central.push(entry, nameBuf);

    await this.write(Buffer.concat([local, nameBuf]));
    await this.write(packed);
    this.offset += local.length + nameBuf.length + packed.length;
  }

  async finish() {
    const dir = Buffer.concat(this.central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    const count = this.central.length / 2;
    end.writeUInt16LE(count, 8);
    end.writeUInt16LE(count, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(this.offset, 16);
    await this.write(Buffer.concat([dir, end]));
  }

  private unique(name: string) {
    let path = name;
    for (let n = 2; this.names.has(path.toLowerCase()); n++) {
      const dot = name.lastIndexOf('.');
      path =
        dot > name.lastIndexOf('/')
          ? `${name.slice(0, dot)} (${n})${name.slice(dot)}`
          : `${name} (${n})`;
    }
    this.names.add(path.toLowerCase());
    return path;
  }
}

export function safeName(text: string, fallback = 'sans-titre') {
  const s = text
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are invalid in file names
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 80)
    .trim();
  return s || fallback;
}

function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date:
      ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}
