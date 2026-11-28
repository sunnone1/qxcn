import { fmtNum, fmtSciTex, fmtSciText, fmtTex } from '../solver/math.js';

const G = 9.81;

/**
 * Compute geometric & hydraulic properties of a trapezoidal (m > 0) or rectangular (m = 0) section at depth h.
 */
export function sectionProps(h, b, m = 0, n = 0.015, alpha = 1.0, Q = 0) {
  const hh = Math.max(1e-5, h);
  const omega = (b + m * hh) * hh;
  const chi = b + 2 * hh * Math.sqrt(1 + m * m);
  const R = omega / chi;
  const B = b + 2 * m * hh;
  const K = (1 / n) * omega * Math.pow(R, 2 / 3);
  const v = Q > 0 ? Q / omega : 0;
  const hAvg = omega / B;
  const Fr = Q > 0 ? v / Math.sqrt(G * hAvg) : 0;
  const omegaYc = (b * hh * hh) / 2 + (m * hh * hh * hh) / 3;
  const J = (alpha * Q * Q) / (G * omega) + omegaYc;
  const E = hh + (alpha * v * v) / (2 * G);
  const Sf = K > 1e-12 ? (Q / K) * (Q / K) : 1e9;
  return { h: hh, omega, chi, R, B, K, v, Fr, J, E, Sf };
}

/**
 * Solve critical depth hk and critical slope Sc (= Sk) for rectangular or trapezoidal channel.
 */
export function solveCritical(Q, b, m = 0, n = 0.015, alpha = 1.0) {
  const target = (alpha * Q * Q) / G;
  let hk;
  if (Math.abs(m) < 1e-9) {
    hk = Math.cbrt(target / (b * b));
  } else {
    let lo = 1e-5;
    let hi = 50;
    for (let k = 0; k < 70; k++) {
      const mid = (lo + hi) / 2;
      const p = sectionProps(mid, b, m, n, alpha, Q);
      if (Math.pow(p.omega, 3) / p.B < target) lo = mid;
      else hi = mid;
    }
    hk = (lo + hi) / 2;
  }
  const pk = sectionProps(hk, b, m, n, alpha, Q);
  // Direct TLU textbook formula: Sc = (n^2 * Q^2) / (omega_k^2 * R_k^(4/3)) = (Q / K_k)^2
  const Sk = (n * n * Q * Q) / (pk.omega * pk.omega * Math.pow(pk.R, 4 / 3));
  return { hk, vk: pk.v, omegaK: pk.omega, chiK: pk.chi, Rk: pk.R, Bk: pk.B, Kk: pk.K, Sk };
}

/**
 * Solve normal depth h0 for slope S0 > 0 using Manning's equation Q = K(h0) * sqrt(S0).
 */
export function solveNormalDepth(Q, b, m = 0, n = 0.015, S0 = 0.001, alpha = 1.0) {
  if (!(S0 > 1e-7)) return null;
  const targetK = Q / Math.sqrt(S0);
  let lo = 1e-5;
  let hi = 80;
  for (let k = 0; k < 70; k++) {
    const mid = (lo + hi) / 2;
    const p = sectionProps(mid, b, m, n, alpha, Q);
    if (p.K < targetK) lo = mid;
    else hi = mid;
  }
  const h0 = (lo + hi) / 2;
  const p0 = sectionProps(h0, b, m, n, alpha, Q);
  return { h0, v0: p0.v, Fr0: p0.Fr, omega0: p0.omega, chi0: p0.chi, R0: p0.R, K0: p0.K };
}

/**
 * Solve conjugate depth h'' for given depth hKnown.
 */
export function solveConjugateDepth(hKnown, Q, b, m = 0, alpha = 1.0, hk = null) {
  const critHk = hk ?? solveCritical(Q, b, m, 0.015, alpha).hk;
  if (Math.abs(hKnown - critHk) < 1e-5) return critHk;

  if (Math.abs(m) < 1e-9 && Math.abs(alpha - 1.0) < 1e-6) {
    const Fr = Q / (b * hKnown * Math.sqrt(G * hKnown));
    return (hKnown / 2) * (Math.sqrt(1 + 8 * Fr * Fr) - 1);
  }

  const targetJ = sectionProps(hKnown, b, m, 0.015, alpha, Q).J;
  if (hKnown < critHk) {
    let lo = critHk;
    let hi = 100;
    for (let k = 0; k < 70; k++) {
      const mid = (lo + hi) / 2;
      if (sectionProps(mid, b, m, 0.015, alpha, Q).J < targetJ) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
  let lo = 1e-5;
  let hi = critHk;
  for (let k = 0; k < 70; k++) {
    const mid = (lo + hi) / 2;
    if (sectionProps(mid, b, m, 0.015, alpha, Q).J > targetJ) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Standard Step integration along a GVF curve from hFrom toward hTo within maxDist (null = infinite/long).
 * Returns { reached, distUsed, hEnd }.
 */
export function marchGvfCurve(hFrom, hTo, Q, b, m, n, S0, alpha, maxDist, hk) {
  if (Math.abs(hFrom - hTo) < 1e-4) {
    return { reached: true, distUsed: 0, hEnd: hTo };
  }
  // Avoid crossing exact hk singularity inside one regime
  const epsK = Math.max(0.004, hk * 0.005);
  let ha = hFrom;
  let hb = hTo;
  if (Math.abs(ha - hk) < epsK) ha = ha >= hk ? hk + epsK : Math.max(0.02, hk - epsK);
  if (Math.abs(hb - hk) < epsK) hb = hb >= hk ? hk + epsK : Math.max(0.02, hk - epsK);
  if (Math.abs(hb - ha) < 1e-4) {
    return { reached: true, distUsed: 0, hEnd: hTo };
  }

  // Clamp asymptotic approach to within 1.5% or 1.5 cm of h0
  const steps = 32;
  let distAcc = 0;
  let prevP = sectionProps(ha, b, m, n, alpha, Q);
  for (let i = 1; i <= steps; i++) {
    const hCur = ha + ((hb - ha) * i) / steps;
    const curP = sectionProps(hCur, b, m, n, alpha, Q);
    const dE = curP.E - prevP.E;
    const sfAvg = 0.5 * (prevP.Sf + curP.Sf);
    const denom = S0 - sfAvg;
    const segDx = Math.abs(denom) > 1e-7 ? Math.abs(dE / denom) : 250;
    const clampedDx = Math.min(segDx, 600);
    if (maxDist !== null && distAcc + clampedDx >= maxDist) {
      const frac = Math.max(0, Math.min(1, (maxDist - distAcc) / Math.max(1e-6, clampedDx)));
      const hInterp = prevP.h + (hCur - prevP.h) * frac;
      return { reached: false, distUsed: maxDist, hEnd: hInterp };
    }
    distAcc += clampedDx;
    prevP = curP;
  }
  return { reached: true, distUsed: distAcc, hEnd: hTo };
}

function estimateJumpLength(h1, h2) {
  return 5.5 * Math.abs(h2 - h1);
}

function classifySlope(S0, Sk) {
  if (S0 < -1e-7) return { type: 'A', name: 'Dốc nghịch (A)', regime: 'none' };
  if (Math.abs(S0) <= 1e-7) return { type: 'H', name: 'Nằm ngang (H)', regime: 'none' };
  const rel = Math.abs(S0 - Sk) / Math.max(Sk, 1e-9);
  if (rel < 0.005) return { type: 'C', name: 'Phân giới (C)', regime: 'critical' };
  if (S0 < Sk) return { type: 'M', name: 'Dốc thoải (M)', regime: 'subcritical' };
  return { type: 'S', name: 'Dốc lớn (S)', regime: 'supercritical' };
}

function curveName(slopeType, h, h0, hk) {
  if (slopeType === 'M') {
    if (h > h0) return 'M₁';
    if (h > hk) return 'M₂';
    return 'M₃';
  }
  if (slopeType === 'S') {
    if (h > hk) return 'S₁';
    if (h > h0) return 'S₂';
    return 'S₃';
  }
  if (slopeType === 'C') return h > hk ? 'C₁' : 'C₃';
  if (slopeType === 'H') return h > hk ? 'H₂' : 'H₃';
  return h > hk ? 'A₂' : 'A₃';
}

function replaceUniformWithCurve(segs, curveKind, hStart, hEnd) {
  const uIdx = segs.findIndex((s) => s.kind === 'uniform');
  if (uIdx >= 0) {
    segs.splice(uIdx, 1, { kind: curveKind, hStart, hEnd, label: curveKind });
    return true;
  }
  segs.push({ kind: curveKind, hStart, hEnd, label: curveKind });
  return false;
}

/**
 * Analyze multi-reach open channel (1 to 3 reaches) supporting both very-long ("rất dài")
 * and finite-length (L1..L3 in m) reaches, upstream boundary ('auto' | 'gate' | 'reservoir'),
 * and downstream boundary ('uniform' | 'river' | 'custom').
 */
export function solveOpenChannel(params) {
  const Q = Math.max(0.01, Number(params.Q) || 36);
  const b = Math.max(0.1, Number(params.b) || 6);
  const m = Math.max(0, Number(params.m) || 0);
  const n = Math.max(0.005, Number(params.n) || 0.021);
  const alpha = Math.max(1.0, Number(params.alpha) || 1.0);
  const reachCount = Math.max(1, Math.min(3, Math.round(Number(params.reachCount) || 3)));

  const rawSlopes = [
    params.S01 !== undefined && params.S01 !== '' ? Number(params.S01) : 0.02,
    params.S02 !== undefined && params.S02 !== '' ? Number(params.S02) : 0.004,
    params.S03 !== undefined && params.S03 !== '' ? Number(params.S03) : 0.00025
  ].slice(0, reachCount);

  const reachLengths = [1, 2, 3].slice(0, reachCount).map((idx) => {
    const mode = params[`reachMode${idx}`];
    const len = Number(params[`L${idx}`]);
    if (mode === 'finite' && Number.isFinite(len) && len > 0) return len;
    if (!mode && Number.isFinite(len) && len > 0) return len;
    return null; // null => rất dài (đạt chảy đều đđ)
  });

  // Upstream boundary: 'auto' | 'gate' | 'reservoir' (keep hasGate backward compatible)
  const upstreamMode = params.upstreamMode || (params.hasGate ? 'gate' : 'auto');
  const hasGate = upstreamMode === 'gate' || Boolean(params.hasGate);
  const hc = hasGate ? Math.max(0.02, Number(params.hc) || 0.4) : null;

  let downstreamMode = params.downstreamMode || 'uniform';
  if (params.hasTailwater && !params.downstreamMode) downstreamMode = 'custom';
  const hasTailwater = downstreamMode === 'custom';
  const hTail = hasTailwater ? Math.max(0.02, Number(params.hTail) || 2.0) : null;

  const crit = solveCritical(Q, b, m, n, alpha);
  const hk = crit.hk;
  const Sk = crit.Sk;

  const reaches = rawSlopes.map((S0, idx) => {
    const cls = classifySlope(S0, Sk);
    const norm = S0 > 1e-7 ? solveNormalDepth(Q, b, m, n, S0, alpha) : null;
    const h0 = cls.type === 'C' ? hk : norm ? norm.h0 : null;
    const h0Conj = h0 !== null && Math.abs(h0 - hk) > 1e-4 ? solveConjugateDepth(h0, Q, b, m, alpha, hk) : h0;
    return {
      index: idx + 1,
      S0,
      lengthM: reachLengths[idx],
      isFinite: reachLengths[idx] !== null,
      slopeType: cls.type,
      slopeName: cls.name,
      regime: cls.regime,
      h0,
      v0: norm?.v0 ?? null,
      Fr0: norm?.Fr0 ?? null,
      h0Conj
    };
  });

  const reachSegments = reaches.map(() => []);
  const narration = [];
  const checks = [];
  const katexExtra = [];
  const flowChain = [];

  const pushChain = (token) => {
    if (flowChain[flowChain.length - 1] !== token) flowChain.push(token);
  };

  const TOL = 0.015;
  const hcConj = hasGate ? solveConjugateDepth(hc, Q, b, m, alpha, hk) : null;

  const getEffSubcritical = (rIdx) => {
    for (let k = rIdx; k < reaches.length; k++) {
      if (reaches[k].h0 !== null && reaches[k].h0 >= hk) return reaches[k].h0;
    }
    return hTail ?? hk * 1.35;
  };

  let superExitDepth = null;
  let subEntryShort = null; // If finite reach doesn't start at h0
  const r0 = reaches[0];

  // --- REACH 1 UPSTREAM ---
  if (hasGate) {
    const FrC = sectionProps(hc, b, m, n, alpha, Q).Fr;
    katexExtra.push(
      `\\text{• Độ sâu liên hiệp sau cống (} h_c = ${fmtTex(hc, 2)}\\text{ m, } Fr_c = ${fmtTex(FrC, 2)} \\text{): } h_c'' = \\mathbf{${fmtTex(hcConj, 3)}\\text{ m}}`
    );

    if (hc < hk - 1e-4) {
      if (r0.slopeType === 'M' || r0.slopeType === 'C') {
        const hTarget = r0.h0;
        const hJumpFrom = solveConjugateDepth(hTarget, Q, b, m, alpha, hk);
        if (hcConj < hTarget - TOL) {
          reachSegments[0].push({ kind: 'submerged_jump', hStart: hc, hEnd: hTarget, label: 'nước nhảy ngập' });
          reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
          pushChain('nước nhảy ngập');
          pushChain('đđ₁');
          narration.push(`Sau cửa cống (Đoạn 1): h_c'' = ${fmtNum(hcConj, 3)} m < h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy ngập</b> ngay dưới cống, rồi chảy đều (đđ₁).`);
          checks.push({
            name: 'Nước nhảy sau cửa cống (Đoạn 1)',
            calc: `hc'' = ${fmtNum(hcConj, 3)} m < h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: 'So sánh hc\'\' với h₀₁',
            pass: true,
            note: 'Nước nhảy ngập ngay sau cửa cống'
          });
        } else if (Math.abs(hcConj - hTarget) <= TOL) {
          reachSegments[0].push({ kind: 'jump', hStart: hc, hEnd: hTarget, label: 'nước nhảy' });
          reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
          pushChain('nước nhảy');
          pushChain('đđ₁');
          narration.push(`Sau cửa cống (Đoạn 1): h_c'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy tại chỗ</b> lên đđ₁.`);
          checks.push({
            name: 'Nước nhảy sau cửa cống (Đoạn 1)',
            calc: `hc'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: 'hc\'\' ≈ h₀₁',
            pass: true,
            note: 'Nước nhảy tại chỗ ngay mặt cắt co hẹp'
          });
        } else {
          const cLbl = curveName(r0.slopeType, hc, hTarget, hk);
          const march = marchGvfCurve(hc, hJumpFrom, Q, b, m, n, r0.S0, alpha, r0.lengthM, hk);
          const jumpFits = march.reached && (r0.lengthM === null || march.distUsed + estimateJumpLength(hJumpFrom, hTarget) <= r0.lengthM);
          if (jumpFits) {
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hJumpFrom, label: cLbl });
            reachSegments[0].push({ kind: 'jump', hStart: hJumpFrom, hEnd: hTarget, label: 'nước nhảy' });
            reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
            pushChain(cLbl);
            pushChain('nước nhảy');
            pushChain('đđ₁');
            narration.push(`Sau cửa cống (Đoạn 1): h_c'' = ${fmtNum(hcConj, 3)} m > h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy bị đẩy xa</b> theo <b>${cLbl}</b> (${fmtNum(march.distUsed, 1)} m) đến ${fmtNum(hJumpFrom, 2)} m rồi nhảy lên đđ₁.`);
          } else {
            // Short finite reach: M3 does NOT jump inside Reach 1!
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: march.hEnd, label: cLbl });
            pushChain(cLbl);
            superExitDepth = march.hEnd;
            narration.push(`Đoạn 1 hữu hạn (L₁ = ${fmtNum(r0.lengthM, 1)} m): đường <b>${cLbl}</b> sau cống chưa kịp đạt độ sâu nhảy nên <b>vẫn chảy xiết</b> ra cuối Đoạn 1 (h = ${fmtNum(march.hEnd, 3)} m), không tạo đđ₁.`);
          }
          checks.push({
            name: 'Nước nhảy sau cửa cống (Đoạn 1)',
            calc: `hc'' = ${fmtNum(hcConj, 3)} m > h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: jumpFits ? `Đẩy xa (${cLbl} ≈ ${fmtNum(march.distUsed, 1)} m)` : `Đoạn 1 ngắn (L₁=${fmtNum(r0.lengthM, 0)}m) → xuyên suốt ${cLbl}`,
            pass: false,
            note: jumpFits ? 'Cần gia cố sân tiêu năng trước nước nhảy' : 'Dòng xiết đi qua hết Đoạn 1 sang Đoạn 2'
          });
        }
      } else if (r0.slopeType === 'S') {
        if (Math.abs(hc - r0.h0) <= TOL) {
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('đđ₁');
          superExitDepth = r0.h0;
          narration.push(`Đoạn 1 (S₀₁ > S_c): h_c ≈ h₀₁ = ${fmtNum(r0.h0, 3)} m nên chảy đều xiết (đđ₁).`);
        } else {
          const cLbl = curveName('S', hc, r0.h0, hk);
          const targetNear = r0.h0 + (hc > r0.h0 ? 1 : -1) * Math.min(0.015, Math.abs(hc - r0.h0) * 0.15);
          const march = marchGvfCurve(hc, targetNear, Q, b, m, n, r0.S0, alpha, r0.lengthM, hk);
          if (march.reached) {
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: r0.h0, label: cLbl });
            reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
            pushChain(cLbl);
            pushChain('đđ₁');
            superExitDepth = r0.h0;
            narration.push(`Đoạn 1 (S₀₁ > S_c): từ h_c = ${fmtNum(hc, 2)} m đi theo <b>${cLbl}</b> về đđ₁ (${fmtNum(r0.h0, 3)} m).`);
          } else {
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: march.hEnd, label: cLbl });
            pushChain(cLbl);
            superExitDepth = march.hEnd;
            narration.push(`Đoạn 1 hữu hạn (L₁ = ${fmtNum(r0.lengthM, 1)} m): từ h_c = ${fmtNum(hc, 2)} m đi theo <b>${cLbl}</b> đến h = ${fmtNum(march.hEnd, 3)} m (chưa kịp đạt h₀₁ = ${fmtNum(r0.h0, 3)} m).`);
          }
        }
      } else {
        const hSub = getEffSubcritical(0);
        const hJumpFrom = solveConjugateDepth(hSub, Q, b, m, alpha, hk);
        const cLbl = curveName(r0.slopeType, hc, hSub, hk);
        if (hcConj > hSub + TOL) {
          reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hJumpFrom, label: cLbl });
          reachSegments[0].push({ kind: 'jump', hStart: hJumpFrom, hEnd: hSub, label: 'nước nhảy' });
          pushChain(cLbl);
          pushChain('nước nhảy');
        } else {
          reachSegments[0].push({ kind: 'submerged_jump', hStart: hc, hEnd: hSub, label: 'nước nhảy ngập' });
          pushChain('nước nhảy ngập');
        }
      }
    } else {
      if (r0.slopeType === 'M') {
        const cLbl = curveName('M', hc, r0.h0, hk);
        if (Math.abs(hc - r0.h0) > TOL) {
          reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: r0.h0, label: cLbl });
          pushChain(cLbl);
        }
        reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
        pushChain('đđ₁');
        narration.push(`Đoạn 1: h_c ≥ h_k, dòng chảy êm đi về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      } else if (r0.slopeType === 'S') {
        const targetNear = r0.h0 + Math.min(0.015, Math.abs(hk - r0.h0) * 0.15);
        const march = marchGvfCurve(hk, targetNear, Q, b, m, n, r0.S0, alpha, r0.lengthM, hk);
        if (march.reached) {
          reachSegments[0].push({ kind: 'S₂', hStart: hk, hEnd: r0.h0, label: 'S₂' });
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('S₂');
          pushChain('đđ₁');
          superExitDepth = r0.h0;
        } else {
          reachSegments[0].push({ kind: 'S₂', hStart: hk, hEnd: march.hEnd, label: 'S₂' });
          pushChain('S₂');
          superExitDepth = march.hEnd;
        }
        narration.push(`Đoạn 1 (dốc lớn): hạ theo <b>S₂</b> ${march.reached ? `về đđ₁ = ${fmtNum(r0.h0, 3)} m` : `đến h = ${fmtNum(march.hEnd, 3)} m (chưa tới h₀₁ vì L₁ ngắn)`}.`);
      }
    }
  } else if (upstreamMode === 'reservoir') {
    if (r0.slopeType === 'S') {
      const targetNear = r0.h0 + Math.min(0.015, Math.abs(hk - r0.h0) * 0.15);
      const march = marchGvfCurve(hk, targetNear, Q, b, m, n, r0.S0, alpha, r0.lengthM, hk);
      if (march.reached) {
        reachSegments[0].push({ kind: 'S₂', hStart: hk, hEnd: r0.h0, label: 'S₂' });
        reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
        pushChain('S₂');
        pushChain('đđ₁');
        superExitDepth = r0.h0;
        narration.push(`Đoạn 1 từ hồ vào dốc lớn (S₀₁ > S_c): nước qua h_k ở đầu kênh, hạ theo <b>S₂</b> về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      } else {
        reachSegments[0].push({ kind: 'S₂', hStart: hk, hEnd: march.hEnd, label: 'S₂' });
        pushChain('S₂');
        superExitDepth = march.hEnd;
        narration.push(`Đoạn 1 từ hồ, L₁ = ${fmtNum(r0.lengthM, 1)} m (ngắn): nước qua h_k, hạ theo <b>S₂</b> đến h = ${fmtNum(march.hEnd, 3)} m (chưa kịp đạt h₀₁ = ${fmtNum(r0.h0, 3)} m).`);
      }
    } else if (r0.slopeType === 'M' || r0.slopeType === 'C') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      narration.push(`Đoạn 1 từ hồ vào kênh thoải (S₀₁ < S_c): chảy ổn định theo đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
    } else {
      const hSub = getEffSubcritical(0);
      const cLbl = curveName(r0.slopeType, hSub * 1.1, hSub, hk);
      reachSegments[0].push({ kind: cLbl, hStart: hSub * 1.1, hEnd: hk, label: cLbl });
      pushChain(cLbl);
      narration.push(`Đoạn 1 (${r0.slopeName}): hạ theo <b>${cLbl}</b> về hạ lưu.`);
    }
  } else {
    // 'auto' — natural flow from upstream reach
    if (r0.slopeType === 'M' || r0.slopeType === 'C') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      narration.push(`Đoạn 1 (S₀₁ < S_c ⇒ h₀₁ = ${fmtNum(r0.h0, 3)} m > h_k): chảy đều ở <b>đđ₁</b>.`);
    } else if (r0.slopeType === 'S') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      superExitDepth = r0.h0;
      narration.push(`Đoạn 1 (S₀₁ > S_c ⇒ h₀₁ = ${fmtNum(r0.h0, 3)} m < h_k): chảy đều xiết ở <b>đđ₁</b>.`);
    } else {
      const hSub = getEffSubcritical(0);
      const cLbl = curveName(r0.slopeType, hSub * 1.1, hSub, hk);
      reachSegments[0].push({ kind: cLbl, hStart: hSub * 1.1, hEnd: hk, label: cLbl });
      pushChain(cLbl);
      narration.push(`Đoạn 1 (${r0.slopeName}): hạ theo <b>${cLbl}</b> về hạ lưu.`);
    }
  }

  // --- JUNCTIONS j -> j+1 ---
  for (let j = 0; j < reaches.length - 1; j++) {
    const rA = reaches[j];
    const rB = reaches[j + 1];
    const isSuperA = rA.slopeType === 'S' || superExitDepth !== null;
    const hExitA = superExitDepth ?? rA.h0 ?? hk;
    const ddNext = `đđ${j + 2 === 2 ? '₂' : '₃'}`;

    if (!isSuperA) {
      if (rB.slopeType === 'S') {
        const cA = rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`;
        const hStartA = subEntryShort ?? rA.h0;
        const targetNearA = hStartA - Math.min(0.015, Math.abs(hStartA - hk) * 0.15);
        const mA = marchGvfCurve(hk, targetNearA, Q, b, m, n, rA.S0, alpha, rA.lengthM, hk);
        if (rA.lengthM !== null && !mA.reached) {
          replaceUniformWithCurve(reachSegments[j], cA, mA.hEnd, hk);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
          pushChain(cA);
          narration.push(`Đoạn ${j + 1} hữu hạn (L${j + 1} = ${fmtNum(rA.lengthM, 1)} m): nước hạ liên tục theo <b>${cA}</b> về h_k = ${fmtNum(hk, 3)} m (không kịp chảy đều đđ${j + 1}).`);
        } else {
          reachSegments[j].push({ kind: cA, hStart: hStartA, hEnd: hk, label: cA });
          pushChain(cA);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2} (từ thoải sang dốc lớn): cuối Đoạn ${j + 1} hạ theo <b>${cA}</b> về mặt cắt phân giới h_k = ${fmtNum(hk, 3)} m.`);
        }

        // Into Steep Reach B
        const targetNearB = rB.h0 + Math.min(0.015, Math.abs(hk - rB.h0) * 0.15);
        const mB = marchGvfCurve(hk, targetNearB, Q, b, m, n, rB.S0, alpha, rB.lengthM, hk);
        if (mB.reached) {
          reachSegments[j + 1].push({ kind: 'S₂', hStart: hk, hEnd: rB.h0, label: 'S₂' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: rB.h0, hEnd: rB.h0, label: ddNext });
          pushChain('S₂');
          pushChain(ddNext);
          superExitDepth = rB.h0;
          subEntryShort = null;
          narration.push(`Đầu Đoạn ${j + 2}: từ h_k hạ tiếp theo <b>S₂</b> về ${ddNext} (${fmtNum(rB.h0, 3)} m).`);
        } else {
          reachSegments[j + 1].push({ kind: 'S₂', hStart: hk, hEnd: mB.hEnd, label: 'S₂' });
          pushChain('S₂');
          superExitDepth = mB.hEnd;
          subEntryShort = null;
          narration.push(`Đoạn ${j + 2} hữu hạn (L${j + 2} = ${fmtNum(rB.lengthM, 1)} m): hạ theo <b>S₂</b> đến h = ${fmtNum(mB.hEnd, 3)} m (chưa kịp đạt h₀${j + 2} = ${fmtNum(rB.h0, 3)} m).`);
        }
      } else if (rB.slopeType === 'M' || rB.slopeType === 'C') {
        const h0A = subEntryShort ?? rA.h0;
        const h0B = rB.h0;
        if (Math.abs(h0A - h0B) > TOL) {
          const cA = h0A > h0B ? (rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`) : (rA.slopeType === 'M' ? 'M₁' : `${rA.slopeType}₁`);
          const targetNearA = h0A + (h0B > h0A ? 1 : -1) * Math.min(0.015, Math.abs(h0B - h0A) * 0.15);
          const mA = marchGvfCurve(h0B, targetNearA, Q, b, m, n, rA.S0, alpha, rA.lengthM, hk);
          if (rA.lengthM !== null && !mA.reached) {
            replaceUniformWithCurve(reachSegments[j], cA, mA.hEnd, h0B);
            if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
            pushChain(cA);
            narration.push(`Đoạn ${j + 1} hữu hạn (L${j + 1} = ${fmtNum(rA.lengthM, 1)} m): đường <b>${cA}</b> kéo dài hết Đoạn ${j + 1} nối sang <b>${ddNext}</b>.`);
          } else {
            reachSegments[j].push({ kind: cA, hStart: h0A, hEnd: h0B, label: cA });
            pushChain(cA);
            narration.push(`Đổi dốc ${j + 1} → ${j + 2} (S₀${j + 1} ${rA.S0 > rB.S0 ? '>' : '<'} S₀${j + 2} ⇒ h₀${j + 1} = ${fmtNum(h0A, 2)} m ${h0A > h0B ? '>' : '<'} h₀${j + 2} = ${fmtNum(h0B, 2)} m): cuối Đoạn ${j + 1} theo <b>${cA}</b> nối tiếp sang <b>${ddNext}</b>.`);
          }
        }
        reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
        pushChain(ddNext);
        superExitDepth = null;
        subEntryShort = null;
      } else {
        const hSubB = getEffSubcritical(j + 1);
        reachSegments[j].push({ kind: 'M₂', hStart: rA.h0, hEnd: hSubB, label: 'M₂' });
        reachSegments[j + 1].push({ kind: `${rB.slopeType}₂`, hStart: hSubB, hEnd: hk, label: `${rB.slopeType}₂` });
        pushChain('M₂');
        pushChain(`${rB.slopeType}₂`);
        superExitDepth = null;
        subEntryShort = null;
      }
    } else {
      // Supercritical exiting Reach j at hExitA
      if (rB.slopeType === 'S') {
        const h0B = rB.h0;
        if (Math.abs(hExitA - h0B) > TOL) {
          const cB = hExitA > h0B ? 'S₂' : 'S₃';
          const targetNearB = h0B + (hExitA > h0B ? 1 : -1) * Math.min(0.015, Math.abs(hExitA - h0B) * 0.15);
          const mB = marchGvfCurve(hExitA, targetNearB, Q, b, m, n, rB.S0, alpha, rB.lengthM, hk);
          if (mB.reached) {
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: h0B, label: cB });
            reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
            pushChain(cB);
            pushChain(ddNext);
            superExitDepth = h0B;
            narration.push(`Đổi dốc ${j + 1} → ${j + 2} (cùng dốc lớn): đi theo <b>${cB}</b> về ${ddNext} (${fmtNum(h0B, 3)} m).`);
          } else {
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: mB.hEnd, label: cB });
            pushChain(cB);
            superExitDepth = mB.hEnd;
            narration.push(`Đoạn ${j + 2} hữu hạn (L${j + 2} = ${fmtNum(rB.lengthM, 1)} m): theo <b>${cB}</b> đến h = ${fmtNum(mB.hEnd, 3)} m (chưa kịp đạt h₀${j + 2}).`);
          }
        } else {
          reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
          pushChain(ddNext);
          superExitDepth = h0B;
        }
      } else {
        const hTargetB = rB.h0 ?? getEffSubcritical(j + 1);
        const hConjA = solveConjugateDepth(hExitA, Q, b, m, alpha, hk);
        const hJumpOnBFrom = solveConjugateDepth(hTargetB, Q, b, m, alpha, hk);
        const FrA = sectionProps(hExitA, b, m, n, alpha, Q).Fr;
        katexExtra.push(
          `\\text{• Kiểm tra nước nhảy đổi dốc } ${j + 1} \\rightarrow ${j + 2}\\; (h_{\\text{cuối }${j + 1}}=${fmtTex(hExitA, 3)}\\text{ m},\\; Fr=${fmtTex(FrA, 2)}):\\; h_{${j + 1}}'' = \\mathbf{${fmtTex(hConjA, 3)}\\text{ m}}\\; \\text{vs}\\; h_{0${j + 2}} = \\mathbf{${fmtTex(hTargetB, 3)}\\text{ m}}`
        );

        if (hConjA < hTargetB - TOL) {
          // Pushed jump upstream onto Reach j (S1)
          const mS1 = marchGvfCurve(hConjA, hTargetB, Q, b, m, n, rA.S0, alpha, rA.lengthM, hk);
          const lJump = estimateJumpLength(hExitA, hConjA);
          const fitsInsideA = rA.lengthM === null || mS1.distUsed + lJump <= rA.lengthM;
          if (fitsInsideA) {
            reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hConjA, label: 'nước nhảy' });
            reachSegments[j].push({ kind: 'S₁', hStart: hConjA, hEnd: hTargetB, label: 'S₁' });
            reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
            pushChain('nước nhảy');
            pushChain('S₁');
            pushChain(ddNext);
            narration.push(`Đổi dốc ${j + 1} → ${j + 2}: vì h'' = ${fmtNum(hConjA, 3)} m < h₀${j + 2} = ${fmtNum(hTargetB, 3)} m nên <b>nước nhảy bị đẩy lên Đoạn ${j + 1}</b>, dâng theo đường <b>S₁</b> lên bằng ${ddNext}.`);
          } else {
            // Very short steep Reach j: S1 fills the entire Reach j!
            replaceUniformWithCurve(reachSegments[j], 'S₁', Math.max(hk + 0.03, mS1.hEnd), hTargetB);
            if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
            pushChain('S₁');
            reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
            pushChain(ddNext);
            narration.push(`Đoạn ${j + 1} hữu hạn rất ngắn (L${j + 1} = ${fmtNum(rA.lengthM, 1)} m) & h'' = ${fmtNum(hConjA, 2)} m < h₀${j + 2}: nước dâng <b>S₁</b> tràn hết lên đầu Đoạn ${j + 1} (ngập về thượng lưu) rồi nối vào ${ddNext}.`);
          }
          checks.push({
            name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
            calc: `h'' = ${fmtNum(hConjA, 3)} m < h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
            limit: fitsInsideA ? `Nhảy ở Đoạn ${j + 1} + S₁` : `Đoạn ${j + 1} ngắn → S₁ tràn về đầu đoạn`,
            pass: true,
            note: `Nước hạ lưu cao hơn độ sâu liên hiệp → đẩy nhảy về phía thượng lưu`
          });
          superExitDepth = null;
          subEntryShort = null;
        } else if (Math.abs(hConjA - hTargetB) <= TOL) {
          reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hTargetB, label: 'nước nhảy' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
          pushChain('nước nhảy');
          pushChain(ddNext);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2}: h'' ≈ h₀${j + 2} ⇒ <b>nước nhảy tại chỗ ngay mặt cắt đổi dốc</b>.`);
          checks.push({
            name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
            calc: `h'' ≈ h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
            limit: 'Nhảy tại chỗ đổi dốc',
            pass: true,
            note: 'Vị trí nhảy ngay tại mặt cắt thay đổi độ dốc'
          });
          superExitDepth = null;
          subEntryShort = null;
        } else {
          // Swept-out onto Reach j+1 (M3 -> jump -> dd) UNLESS Reach j+1 is too short!
          const cB = curveName(rB.slopeType, hExitA, hTargetB, hk);
          const mB = marchGvfCurve(hExitA, hJumpOnBFrom, Q, b, m, n, rB.S0, alpha, rB.lengthM, hk);
          const jumpFitsB = mB.reached && (rB.lengthM === null || mB.distUsed + estimateJumpLength(hJumpOnBFrom, hTargetB) <= rB.lengthM);
          if (jumpFitsB) {
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: hJumpOnBFrom, label: cB });
            reachSegments[j + 1].push({ kind: 'jump', hStart: hJumpOnBFrom, hEnd: hTargetB, label: 'nước nhảy' });
            reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
            pushChain(cB);
            pushChain('nước nhảy');
            pushChain(ddNext);
            superExitDepth = null;
            subEntryShort = null;
            narration.push(`Đổi dốc ${j + 1} → ${j + 2}: h'' = ${fmtNum(hConjA, 3)} m > h₀${j + 2} = ${fmtNum(hTargetB, 3)} m ⇒ <b>nước nhảy sang Đoạn ${j + 2}</b>: qua đổi dốc đi theo <b>${cB}</b> (${rB.isFinite ? fmtNum(mB.distUsed, 1) + ' m, ' : ''}từ ${fmtNum(hExitA, 2)} m lên ${fmtNum(hJumpOnBFrom, 2)} m) rồi nhảy lên ${ddNext}.`);
            checks.push({
              name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
              calc: `h'' = ${fmtNum(hConjA, 3)} m > h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
              limit: `Nhảy trên Đoạn ${j + 2} (${cB} → nhảy từ ${fmtNum(hJumpOnBFrom, 2)}m)`,
              pass: false,
              note: `Nước nhảy bị đẩy sang đoạn hạ lưu ${j + 2}`
            });
          } else {
            // Finite short mild Reach j+1: flow remains M3 through the entire Reach j+1!
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: mB.hEnd, label: cB });
            pushChain(cB);
            superExitDepth = mB.hEnd;
            subEntryShort = null;
            narration.push(`Đoạn ${j + 2} hữu hạn ngắn (L${j + 2} = ${fmtNum(rB.lengthM, 1)} m): đường <b>${cB}</b> chưa kịp đạt độ sâu nhảy ${fmtNum(hJumpOnBFrom, 2)} m nên <b>vẫn chảy xiết</b> ra cuối Đoạn ${j + 2} (h = ${fmtNum(mB.hEnd, 3)} m), không tạo đđ${j + 2}.`);
            checks.push({
              name: `Chế độ dòng trên Đoạn ${j + 2} (ngắn L=${fmtNum(rB.lengthM, 0)}m)`,
              calc: `h_cuối = ${fmtNum(mB.hEnd, 3)} m < h₁ = ${fmtNum(hJumpOnBFrom, 3)} m`,
              limit: `Cần L ≥ ${fmtNum(mB.distUsed, 1)} m để nhảy`,
              pass: false,
              note: `Không xảy ra nước nhảy trên Đoạn ${j + 2}, dòng xiết tiếp tục sang đoạn sau`
            });
          }
        }
      }
    }
  }

  // --- DOWNSTREAM END CONDITION ---
  const lastIdx = reaches.length - 1;
  const rLast = reaches[lastIdx];
  const h0Last = rLast.h0 ?? hk;

  if (downstreamMode === 'river') {
    if (superExitDepth !== null) {
      narration.push(`Cuối Đoạn ${lastIdx + 1} (đổ ra sông): dòng đang chảy xiết (h = ${fmtNum(superExitDepth, 2)} m < h_k) nên phóng thẳng ra sông.`);
    } else if (rLast.slopeType === 'M' || rLast.slopeType === 'C' || rLast.slopeType === 'H' || rLast.slopeType === 'A') {
      const mEnd = marchGvfCurve(hk, h0Last - Math.min(0.015, Math.abs(h0Last - hk) * 0.15), Q, b, m, n, rLast.S0, alpha, rLast.lengthM, hk);
      if (rLast.lengthM !== null && !mEnd.reached) {
        replaceUniformWithCurve(reachSegments[lastIdx], 'M₂', mEnd.hEnd, hk);
        if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        pushChain('M₂');
        narration.push(`Cuối Đoạn ${lastIdx + 1} hữu hạn (L${lastIdx + 1} = ${fmtNum(rLast.lengthM, 1)} m, đổ ra sông): đường <b>M₂</b> hạ suốt đoạn về h_k = ${fmtNum(hk, 2)} m (không kịp tạo đđ).`);
      } else {
        reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd: hk, label: 'M₂' });
        pushChain('M₂');
        narration.push(`Cuối Đoạn ${lastIdx + 1} (đổ ra sông / cửa xả thấp): hạ dần theo <b>M₂</b> từ h₀${lastIdx + 1} = ${fmtNum(h0Last, 2)} m xuống h_k = ${fmtNum(hk, 2)} m.`);
      }
    } else {
      narration.push(`Cuối Đoạn ${lastIdx + 1} (đổ ra sông): dòng đang chảy xiết nên tiếp tục đổ thẳng ra sông.`);
    }
  } else if (downstreamMode === 'custom' && hTail !== null) {
    if (superExitDepth !== null && hTail > hk + TOL) {
      const hConjLast = solveConjugateDepth(superExitDepth, Q, b, m, alpha, hk);
      if (hConjLast <= hTail + TOL) {
        reachSegments[lastIdx].push({ kind: 'jump', hStart: superExitDepth, hEnd: hConjLast, label: 'nước nhảy' });
        pushChain('nước nhảy');
        if (Math.abs(hConjLast - hTail) > TOL) {
          const cTail = rLast.slopeType === 'S' ? 'S₁' : 'M₁';
          reachSegments[lastIdx].push({ kind: cTail, hStart: hConjLast, hEnd: hTail, label: cTail });
          pushChain(cTail);
        }
        narration.push(`Cuối Đoạn ${lastIdx + 1}: gặp mực nước hạ lưu h_hl = ${fmtNum(hTail, 2)} m → xảy ra nước nhảy và đường dâng.`);
      }
    } else if (rLast.slopeType === 'M' && Math.abs(hTail - h0Last) > TOL) {
      if (hTail > h0Last) {
        const mEnd = marchGvfCurve(hTail, h0Last + 0.015, Q, b, m, n, rLast.S0, alpha, rLast.lengthM, hk);
        if (rLast.lengthM !== null && !mEnd.reached) {
          replaceUniformWithCurve(reachSegments[lastIdx], 'M₁', mEnd.hEnd, hTail);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        } else {
          reachSegments[lastIdx].push({ kind: 'M₁', hStart: h0Last, hEnd: hTail, label: 'M₁' });
        }
        pushChain('M₁');
        narration.push(`Cuối Đoạn ${lastIdx + 1}: mực nước hạ lưu dâng (h_hl = ${fmtNum(hTail, 2)} m > h₀) → đường dâng <b>M₁</b>.`);
      } else {
        const hEnd = Math.max(hTail, hk);
        const mEnd = marchGvfCurve(hEnd, h0Last - 0.015, Q, b, m, n, rLast.S0, alpha, rLast.lengthM, hk);
        if (rLast.lengthM !== null && !mEnd.reached) {
          replaceUniformWithCurve(reachSegments[lastIdx], 'M₂', mEnd.hEnd, hEnd);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        } else {
          reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd, label: 'M₂' });
        }
        pushChain('M₂');
        narration.push(`Cuối Đoạn ${lastIdx + 1}: mực nước hạ lưu thấp (h_hl = ${fmtNum(hTail, 2)} m < h₀) → đường hạ <b>M₂</b>.`);
      }
    }
  }

  const reachChecks = reaches.map((r) => ({
    name: `Đoạn ${r.index}${r.isFinite ? ` (L=${fmtNum(r.lengthM, 0)}m)` : ' (Rất dài)'}: S₀${r.index} = ${fmtSciText(r.S0)} vs Sc = ${fmtSciText(Sk)}`,
    calc: r.h0 !== null ? `h₀${r.index} = ${fmtNum(r.h0, 3)} m (${r.h0 < hk ? '<' : r.h0 > hk ? '>' : '='} hk = ${fmtNum(hk, 3)} m)` : 'Không tồn tại h₀',
    limit: r.slopeName,
    pass: true,
    note: r.regime === 'subcritical' ? 'Kênh thoải (M) — chảy đều êm' : r.regime === 'supercritical' ? 'Kênh dốc lớn (S) — chảy đều xiết' : 'Chế độ tới hạn / đặc biệt'
  }));

  const allChecks = [...reachChecks, ...checks];

  // Step-by-step KaTeX showing explicit textbook formula for Sc and a×10^k format!
  const bStr = fmtTex(b, 2);
  const nStr = fmtTex(n, 3);
  const QStr = fmtTex(Q, 2);

  const hkFormula =
    Math.abs(m) < 1e-9
      ? `\\text{1. Độ sâu phân giới } h_k:\\; h_k = \\sqrt[3]{\\frac{\\alpha Q^2}{g b^2}} = \\sqrt[3]{\\frac{${fmtTex(alpha, 1)} \\cdot ${QStr}^2}{9{,}81 \\cdot ${bStr}^2}} = \\mathbf{${fmtTex(hk, 3)}\\text{ m}}`
      : `\\text{1. Độ sâu phân giới } h_k:\\; \\frac{\\alpha Q^2}{g} = \\frac{\\omega_k^3}{B_k} \\Rightarrow \\mathbf{h_k = ${fmtTex(hk, 3)}\\text{ m}},\\; v_k = ${fmtTex(crit.vk, 2)}\\text{ m/s}`;

  const skFormula = `\\text{2. Độ dốc phân giới } S_c:\\; \\omega_k = ${fmtTex(crit.omegaK, 2)}\\text{ m}^2,\\; R_k = \\frac{\\omega_k}{\\chi_k} = ${fmtTex(crit.Rk, 3)}\\text{ m} \\Rightarrow S_c = \\frac{n^2 Q^2}{\\omega_k^2 R_k^{4/3}} = \\frac{${nStr}^2 \\cdot ${QStr}^2}{${fmtTex(crit.omegaK, 2)}^2 \\cdot ${fmtTex(crit.Rk, 3)}^{4/3}} = \\mathbf{${fmtSciTex(Sk, 2, 0.1)}}`;

  const h0Formulas = reaches.map((r) => {
    const lenTag = r.isFinite ? `\\; (L_${r.index}=${fmtTex(r.lengthM, 0)}\\text{ m})` : '';
    if (r.h0 === null) {
      return `\\text{3.${r.index}. Đoạn ${r.index} (} S_{0${r.index}}=${fmtSciTex(r.S0, 2, 0.1)}${lenTag ? ', ' + lenTag : ''} \\text{): loại } \\mathbf{${r.slopeType}}`;
    }
    const hSym = `h_{0${r.index}}`;
    const areaExpr = Math.abs(m) < 1e-9 ? `${bStr}\\cdot ${hSym}` : `(${bStr}+${fmtTex(m, 1)}${hSym})${hSym}`;
    const chiExpr = Math.abs(m) < 1e-9 ? `${bStr}+2${hSym}` : `${bStr}+2${hSym}\\sqrt{1+${fmtTex(m, 1)}^2}`;
    return `\\text{3.${r.index}. Đoạn ${r.index}}${lenTag}\\text{: } ${QStr} = \\frac{${areaExpr}}{${nStr}}\\left(\\frac{${areaExpr}}{${chiExpr}}\\right)^{2/3}\\sqrt{${fmtSciTex(r.S0, 2, 0.1)}} \\Rightarrow \\mathbf{${hSym} = ${fmtTex(r.h0, 3)}\\text{ m}}\\text{ (}S_{0${r.index}} ${r.S0 > Sk ? '>' : '<'} S_c \\Rightarrow \\mathbf{${r.slopeType}}\\text{)}`;
  });

  const katexSteps = [hkFormula, skFormula, ...h0Formulas, ...katexExtra];

  return {
    subMode: 'open_channel',
    Q,
    b,
    m,
    n,
    alpha,
    upstreamMode,
    hasGate,
    hc,
    hcConj,
    downstreamMode,
    hasTailwater,
    hTail,
    hk,
    Sk,
    vk: crit.vk,
    reaches,
    reachSegments,
    flowChain,
    narration,
    checks: allChecks,
    allPass: allChecks.every((c) => c.pass),
    katexSteps
  };
}
