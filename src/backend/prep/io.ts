/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/* File readers/writers for the survey bundle: CSV (Python csv.DictReader rules), JSON, JSON lines,
 * binary little-endian PLY and .npy (structured arrays). Only what the bundle uses. */
import * as fs from "node:fs";

export type CsvRow = Record<string, string | null>;

/** Parse CSV text like Python's csv.reader (excel dialect): quoted fields, "" escapes, \r\n / \n / \r line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let state: "start" | "plain" | "quoted" | "quoteInQuoted" = "start";
  let inRow = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (state === "quoted") {
      if (c === "\"") state = "quoteInQuoted";
      else field += c;
      continue;
    }
    if (state === "quoteInQuoted") {
      if (c === "\"") {
        field += "\"";
        state = "quoted";
        continue;
      }
      state = "plain";
    }
    if (c === "\r" || c === "\n") {
      if (inRow) {
        row.push(field);
        rows.push(row);
      } else {
        rows.push([]);
      }
      row = [];
      field = "";
      state = "start";
      inRow = false;
      if (c === "\r" && text[i + 1] === "\n") i++;
      continue;
    }
    inRow = true;
    if (c === ",") {
      row.push(field);
      field = "";
      state = "start";
    } else if (c === "\"" && state === "start") {
      state = "quoted";
    } else {
      field += c;
      state = "plain";
    }
  }
  if (inRow) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** csv.DictReader: first row is the header, blank rows skipped, missing values null, extra values under "null". */
export function readCsv(file: string): CsvRow[] {
  const rows = parseCsv(fs.readFileSync(file, "utf8"));
  if (!rows.length) return [];
  const header = rows[0];
  const out: CsvRow[] = [];
  for (const r of rows.slice(1)) {
    if (!r.length) continue;
    const o: CsvRow = {};
    header.forEach((k, i) => { o[k] = i < r.length ? r[i] : null; });
    if (r.length > header.length) (o as Record<string, unknown>).null = r.slice(header.length);
    out.push(o);
  }
  return out;
}

export function readJson<T = any>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

export function readJsonl<T = any>(file: string): T[] {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as T);
}

/** Compact JSON, like json.dumps(obj, separators=(",", ":"), ensure_ascii=False). */
export function writeJson(file: string, obj: unknown): void {
  fs.writeFileSync(file, JSON.stringify(obj), "utf8");
}

export const isFile = (p: string) => fs.existsSync(p) && fs.statSync(p).isFile();

// ---------------------------------------------------------------- binary arrays
export type NumArray = Float32Array | Float64Array | Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array;
type NumCtor = new (n: number) => NumArray;
interface ScalarType { size: number; ctor: NumCtor; get: (dv: DataView, off: number) => number }

const T = (size: number, ctor: NumCtor, get: (dv: DataView, off: number) => number): ScalarType => ({ size, ctor, get });
const F4 = T(4, Float32Array, (dv, o) => dv.getFloat32(o, true));
const F8 = T(8, Float64Array, (dv, o) => dv.getFloat64(o, true));
const U1 = T(1, Uint8Array, (dv, o) => dv.getUint8(o));
const I1 = T(1, Int8Array, (dv, o) => dv.getInt8(o));
const U2 = T(2, Uint16Array, (dv, o) => dv.getUint16(o, true));
const I2 = T(2, Int16Array, (dv, o) => dv.getInt16(o, true));
const U4 = T(4, Uint32Array, (dv, o) => dv.getUint32(o, true));
const I4 = T(4, Int32Array, (dv, o) => dv.getInt32(o, true));

const PLY_TYPES: Record<string, ScalarType> = {
  float: F4, float32: F4, double: F8, float64: F8, uchar: U1, uint8: U1, char: I1, int8: I1,
  ushort: U2, uint16: U2, short: I2, int16: I2, uint: U4, uint32: U4, int: I4, int32: I4,
};
const RENAME: Record<string, string> = {
  red: "r", green: "g", blue: "b", class: "cls", room_idx: "room", asset_idx: "asset", scan_id: "scan",
};

interface Field { name: string; type: ScalarType; offset: number }

function extract(buf: Buffer, start: number, fields: Field[], recSize: number, keep: readonly string[], what: string) {
  const bytes = buf.length - start;
  if (bytes % recSize !== 0) throw new Error(`${what}: data size ${bytes} is not a multiple of the record size ${recSize}`);
  const n = bytes / recSize;
  const dv = new DataView(buf.buffer, buf.byteOffset + start, bytes);
  const cols: Record<string, NumArray> = {};
  for (const k of keep) {
    const f = fields.find((x) => x.name === k);
    if (!f) continue;
    const a = new f.type.ctor(n);
    for (let i = 0, o = f.offset; i < n; i++, o += recSize) a[i] = f.type.get(dv, o);
    cols[k] = a;
  }
  return { n, cols };
}

/** Binary little-endian PLY vertex reader: the record layout comes from the header; only `keep` columns are returned. */
export function readPly(file: string, keep: readonly string[]): { n: number; cols: Record<string, NumArray> } {
  const buf = fs.readFileSync(file);
  const fields: Field[] = [];
  let pos = 0, recSize = 0;
  for (;;) {
    const nl = buf.indexOf(0x0a, pos);
    if (nl < 0) throw new Error(`bad PLY header in ${file}`);
    const parts = buf.subarray(pos, nl).toString("latin1").split(/\s+/).filter(Boolean);
    pos = nl + 1;
    if (parts[0] === "property" && parts.length === 3) {
      const type = PLY_TYPES[parts[1]];
      if (!type) throw new Error(`unsupported PLY property type ${parts[1]} in ${file}`);
      fields.push({ name: RENAME[parts[2]] ?? parts[2], type, offset: recSize });
      recSize += type.size;
    }
    if (parts[0] === "end_header") break;
  }
  return extract(buf, pos, fields, recSize, keep, file);
}

const NPY_TYPES: Record<string, ScalarType> = {
  "|u1": U1, "|b1": U1, "|i1": I1, "<u2": U2, "<i2": I2, "<u4": U4, "<i4": I4, "<f4": F4, "<f8": F8,
};

/** .npy reader for structured arrays (np.save of a record array): returns each field as a C-order flat array. */
export function readNpy(file: string): { shape: number[]; fields: Record<string, NumArray> } {
  const buf = fs.readFileSync(file);
  if (buf.subarray(0, 6).toString("latin1") !== "\x93NUMPY") throw new Error(`${file} is not a .npy file`);
  const major = buf[6];
  const hlen = major === 1 ? buf.readUInt16LE(8) : buf.readUInt32LE(8);
  const start = (major === 1 ? 10 : 12) + hlen;
  const header = buf.subarray(major === 1 ? 10 : 12, start).toString("latin1");
  // the header is a Python dict literal; turn it into JSON
  const json = header.trim()
    .replace(/'/g, "\"").replace(/\(/g, "[").replace(/\)/g, "]")
    .replace(/\bTrue\b/g, "true").replace(/\bFalse\b/g, "false")
    .replace(/,\s*([\]}])/g, "$1");
  const h = JSON.parse(json) as { descr: string | [string, string][]; fortran_order: boolean; shape: number[] };
  const descr: [string, string][] = typeof h.descr === "string" ? [["", h.descr]] : h.descr;
  const fields: Field[] = [];
  let recSize = 0;
  for (const [name, t] of descr) {
    const type = NPY_TYPES[t];
    if (!type) throw new Error(`unsupported .npy dtype ${t} in ${file}`);
    fields.push({ name, type, offset: recSize });
    recSize += type.size;
  }
  const { n, cols } = extract(buf, start, fields, recSize, fields.map((f) => f.name), file);
  if (n !== h.shape.reduce((a, b) => a * b, 1)) throw new Error(`${file}: shape ${h.shape} does not match ${n} records`);
  if (h.fortran_order && h.shape.length === 2) {
    const [H, W] = h.shape;
    for (const k of Object.keys(cols)) {
      const src = cols[k], dst = new (src.constructor as NumCtor)(n);
      for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) dst[i * W + j] = src[j * H + i];
      cols[k] = dst;
    }
  }
  return { shape: h.shape, fields: cols };
}
