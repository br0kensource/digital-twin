/* eslint-disable @typescript-eslint/naming-convention -- field names are the prep JSON format (snake_case, shared with prep_bundle.py) */
/*
 * Number helpers that reproduce the Python/numpy semantics of the original prep_bundle.py exactly,
 * so the TypeScript prep writes the same values (see tests/prep.test.ts).
 */

/** Python float(v) for CSV strings: null where Python would raise ValueError/TypeError. */
export function pyFloat(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  const m = /^([+-]?)(nan|inf|infinity)$/i.exec(s);
  if (!m) return null;
  if (m[2].toLowerCase() === "nan") return NaN;
  return m[1] === "-" ? -Infinity : Infinity;
}

/** numpy rint: round half to even. */
export function rint(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/**
 * Python round(x, nd) on a Python float: correctly rounded on the exact binary value, ties to even.
 * (Number.prototype.toFixed is also exact but breaks ties away from zero.)
 */
export function pyRound(x: number, nd: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const ax = Math.abs(x);
  if (ax >= 1e21) return x;
  let s = ax.toFixed(nd);
  const scaled = ax * 10 ** nd;
  if (Math.abs(scaled - Math.floor(scaled) - 0.5) < 1e-6) {
    // possible exact tie: look at the exact decimal expansion (toFixed(100) is exact for these magnitudes)
    const exact = ax.toFixed(100);
    const dot = exact.indexOf(".");
    const tail = exact.slice(dot + 1 + nd);
    if (/^50*$/.test(tail)) {
      const trunc = nd === 0 ? exact.slice(0, dot) : exact.slice(0, dot + 1 + nd);
      if (Number(trunc[trunc.length - 1]) % 2 === 0) s = trunc;
    }
  }
  const r = Number(s);
  return x < 0 ? -r : r;
}

/** numpy round(x, d) / round(np.float64, d): multiply, rint, divide. */
export function npRound(x: number, d: number): number {
  const f = 10 ** d;
  return rint(x * f) / f;
}

/** fnum: float rounded to nd places (Python round), null if not a number. */
export function fnum(v: unknown, nd = 3): number | null {
  const x = pyFloat(v);
  return x === null ? null : pyRound(x, nd);
}

/** fopt: float or null (empty string -> null), full precision. */
export function fopt(v: unknown): number | null {
  return pyFloat(v);
}

/** iopt: int(float(v)) or null. */
export function iopt(v: unknown): number | null {
  const x = pyFloat(v);
  return x === null || !Number.isFinite(x) ? null : Math.trunc(x);
}

/** MVP median rule: sorted[n >> 1]. */
export function medianUpper(vals: number[]): number | null {
  if (!vals.length) return null;
  const s = [...vals].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/** np.arange(start, stop, step) for floats, including numpy's fill rule a[i] = start + i * ((start + step) - start). */
export function arange(start: number, stop: number, step: number): Float64Array {
  const len = Math.ceil((stop - start) / step);
  if (!(len > 0)) return new Float64Array(0);
  const out = new Float64Array(len);
  out[0] = start;
  if (len > 1) {
    out[1] = start + step;
    const delta = out[1] - start;
    for (let i = 2; i < len; i++) out[i] = start + i * delta;
  }
  return out;
}

/** Python max() of a non-empty list, or null. */
export function maxOrNull(vals: number[]): number | null {
  if (!vals.length) return null;
  let m = vals[0];
  for (const v of vals) if (v > m) m = v;
  return m;
}
