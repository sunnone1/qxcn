/**
 * Core linear algebra, polynomial evaluation, extremum finding, and number formatting utilities.
 */

export const EPS = 1e-8;

export function cleanZero(v, tol = 1e-9) {
  return Math.abs(v) < tol ? 0 : v;
}

/**
 * Parse flexible engineering numbers:
 * - Standard / Vietnamese comma decimals: "12.5", "12,5"
 * - E-notation: "2e3", "2e-3", "1,5E-4"
 * - Power of 10 notation: "2x10^3", "2*10^-3", "2×10^-3", "10^-3", "2.5 x 10^4"
 * - Per-mille slope: "5‰" -> 0.005
 * Returns number or null if incomplete/invalid.
 */
export function parseSmartNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;

  // Replace Vietnamese comma decimal with dot and normalize minus sign
  s = s.replace(/,/g, '.').replace(/[−–]/g, '-').replace(/\s+/g, '');

  // Handle per-mille "5‰" and percent "2%"
  if (s.endsWith('‰')) {
    const base = Number(s.slice(0, -1));
    return Number.isFinite(base) ? base / 1000 : null;
  }
  if (s.endsWith('%')) {
    const base = Number(s.slice(0, -1));
    return Number.isFinite(base) ? base / 100 : null;
  }

  // Handle "a*10^b", "ax10^b", "a×10^b", "10^b"
  const powMatch = s.match(/^([+-]?\d*(?:\.\d+)?)?(?:[*xX×])?10\^([+-]?\d+(?:\.\d+)?)$/);
  if (powMatch) {
    const coefStr = powMatch[1];
    if (coefStr === '+' || coefStr === '-' || coefStr === '.') return null;
    const coef = coefStr === undefined || coefStr === '' ? 1 : Number(coefStr);
    const exp = Number(powMatch[2]);
    if (!Number.isFinite(coef) || !Number.isFinite(exp)) return null;
    const res = Number.isInteger(exp) ? Number(`${coef}e${exp}`) : coef * Math.pow(10, exp);
    return Number.isFinite(res) ? res : null;
  }

  // Standard number or e-notation (reject trailing e / e- / dot)
  if (/[eE][+-]?$/.test(s)) return null;
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

/**
 * Format number with Vietnamese comma decimal separator (e.g. 16,67 or 110,4 or 80).
 */
export function fmtNum(v, decimals = 2) {
  const c = cleanZero(v, 1e-7);
  if (c === 0) return '0';
  const rounded = Number(c.toFixed(decimals));
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return String(rounded).replace('.', ',');
}

/**
 * Format number for KaTeX inside math mode (escapes comma spacing cleanly or uses plain comma).
 */
export function fmtTex(v, decimals = 2) {
  return fmtNum(v, decimals);
}

const SUP_DIGITS = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
function toSup(exp) {
  return String(exp)
    .split('')
    .map((ch) => SUP_DIGITS[ch] ?? ch)
    .join('');
}

/**
 * Format small/large engineering numbers in scientific notation a × 10^k (text/SVG).
 */
export function fmtSciText(val, mantDecimals = 2, threshold = 0.05) {
  if (!Number.isFinite(val) || Math.abs(val) < 1e-12) return '0';
  const abs = Math.abs(val);
  if (abs < threshold || abs >= 10000) {
    const exp = Math.floor(Math.log10(abs));
    const mant = val / Math.pow(10, exp);
    return `${fmtNum(mant, mantDecimals)} × 10${toSup(exp)}`;
  }
  return fmtNum(val, 4);
}

/**
 * Format small/large engineering numbers in KaTeX scientific notation a \times 10^{k}.
 */
export function fmtSciTex(val, mantDecimals = 2, threshold = 0.05) {
  if (!Number.isFinite(val) || Math.abs(val) < 1e-12) return '0';
  const abs = Math.abs(val);
  if (abs < threshold || abs >= 10000) {
    const exp = Math.floor(Math.log10(abs));
    const mant = val / Math.pow(10, exp);
    return `${fmtTex(mant, mantDecimals)} \\times 10^{${exp}}`;
  }
  return fmtTex(val, 4);
}

/**
 * Gaussian elimination with partial pivoting for square system A * x = b.
 * Returns { ok: boolean, x: number[], reason?: string }.
 */
export function solveLinearSystem(A, b) {
  const n = A.length;
  if (n === 0) return { ok: true, x: [] };
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < EPS) {
      return { ok: false, x: [], reason: 'singular' };
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      if (Math.abs(factor) < 1e-15) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = cleanZero(sum / M[i][i], 1e-9);
  }
  return { ok: true, x };
}

/**
 * Evaluate polynomial coeffs [c0, c1, c2, c3] at z.
 */
export function evalPoly(poly, z) {
  let acc = 0;
  let zp = 1;
  for (let i = 0; i < poly.length; i++) {
    acc += poly[i] * zp;
    zp *= z;
  }
  return cleanZero(acc, 1e-9);
}

/**
 * Derivative of polynomial [c0, c1, c2, c3] -> [c1, 2*c2, 3*c3].
 */
export function derivPoly(poly) {
  const res = [];
  for (let i = 1; i < poly.length; i++) {
    res.push(poly[i] * i);
  }
  return res.length ? res : [0];
}

/**
 * Find all local extrema of bending moment M(z) = c0 + c1*z + c2*z^2 + c3*z^3 strictly inside (0, L).
 * Solves M'(z) = c1 + 2*c2*z + 3*c3*z^2 = 0.
 */
export function findMomentExtrema(M_poly, L) {
  const c1 = M_poly[1] || 0;
  const c2 = M_poly[2] || 0;
  const c3 = M_poly[3] || 0;
  const a = 3 * c3;
  const b = 2 * c2;
  const c = c1;

  const candidates = [];
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) {
      candidates.push(-c / b);
    }
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= -1e-9) {
      const sq = Math.sqrt(Math.max(0, disc));
      candidates.push((-b - sq) / (2 * a));
      if (sq > 1e-9) {
        candidates.push((-b + sq) / (2 * a));
      }
    }
  }

  const results = [];
  for (const z of candidates) {
    if (z > 1e-5 && z < L - 1e-5) {
      const val = evalPoly(M_poly, z);
      results.push({ z, val });
    }
  }
  results.sort((p, q) => p.z - q.z);
  return results;
}

/**
 * Format polynomial in variable vName (e.g. "z_2") into KaTeX string in descending degree order.
 */
export function polyToKaTeX(poly, varName = 'z') {
  const terms = [];
  for (let deg = poly.length - 1; deg >= 0; deg--) {
    const coef = cleanZero(poly[deg], 1e-6);
    if (coef === 0) continue;
    const absC = Math.abs(coef);
    const isFirst = terms.length === 0;
    const signStr = coef < 0 ? (isFirst ? '-' : ' - ') : (isFirst ? '' : ' + ');

    let magStr = '';
    if (deg === 0) {
      magStr = fmtTex(absC);
    } else {
      const cStr = Math.abs(absC - 1) < 1e-6 ? '' : fmtTex(absC);
      const vStr = deg === 1 ? varName : `${varName}^{${deg}}`;
      magStr = `${cStr}${vStr}`;
    }
    terms.push(signStr + magStr);
  }
  return terms.length ? terms.join('') : '0';
}
