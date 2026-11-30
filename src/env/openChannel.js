import { fmtNum, fmtSciTex, fmtSciText, fmtTex } from '../solver/math.js';

const G = 9.81;
const REACH_NAMES = ['AB', 'BC', 'CD'];
const NODE_NAMES = ['A', 'B', 'C', 'D'];

/**
 * Compute geometric & hydraulic properties of a trapezoidal (m > 0) or rectangular (m = 0) section at depth h.
 * Uses TLU symbols: A (wetted area), P (wetted perimeter), R = A / P, B (top width).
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
  return { h: hh, omega, A: omega, chi, P: chi, R, B, K, v, Fr, J, E, Sf };
}

/**
 * Solve critical depth hk and critical slope Sc for rectangular or trapezoidal channel.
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
      if (Math.pow(p.A, 3) / p.B < target) lo = mid;
      else hi = mid;
    }
    hk = (lo + hi) / 2;
  }
  const pk = sectionProps(hk, b, m, n, alpha, Q);
  // Direct TLU textbook formula: Sc = (n^2 * Q^2) / (A_k^2 * R_k^(4/3))
  const Sk = (n * n * Q * Q) / (pk.A * pk.A * Math.pow(pk.R, 4 / 3));
  return {
    hk,
    vk: pk.v,
    Ak: pk.A,
    Pk: pk.P,
    omegaK: pk.A,
    chiK: pk.P,
    Rk: pk.R,
    Bk: pk.B,
    Kk: pk.K,
    Sk
  };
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
  return { h0, v0: p0.v, Fr0: p0.Fr, A0: p0.A, P0: p0.P, omega0: p0.A, chi0: p0.P, R0: p0.R, K0: p0.K };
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
 * Standard Step integration along a GVF curve when an explicit numeric length maxDist is given.
 */
export function marchGvfCurve(hFrom, hTo, Q, b, m, n, S0, alpha, maxDist, hk) {
  if (Math.abs(hFrom - hTo) < 1e-4) {
    return { reached: true, distUsed: 0, hEnd: hTo };
  }
  const epsK = Math.max(0.004, hk * 0.005);
  let ha = hFrom;
  let hb = hTo;
  if (Math.abs(ha - hk) < epsK) ha = ha >= hk ? hk + epsK : Math.max(0.02, hk - epsK);
  if (Math.abs(hb - hk) < epsK) hb = hb >= hk ? hk + epsK : Math.max(0.02, hk - epsK);
  if (Math.abs(hb - ha) < 1e-4) {
    return { reached: true, distUsed: 0, hEnd: hTo };
  }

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
 * Analyze multi-reach open channel (1 to 3 reaches: AB, BC, CD) supporting:
 * - TLU notation A_k, P_k, R_k and Sc = n^2 Q^2 / (A_k^2 R_k^(4/3))
 * - Qualitative "long" (rất dài, đạt đđ) vs "short" (ngắn/hữu hạn, không đạt đđ), plus optional numeric L_j
 * - Optional per-reach width b1, b2, b3 (varWidth: true) for narrowing/widening exam questions
 * - Flexible Câu 2 jump scenario overrides ('auto' | 'jump_before' | 'jump_at_break' | 'jump_after' | 'pass_through')
 * - Gate placement ('auto' | 'reservoir' | 'gate' | 'gate_B') & downstream boundary ('uniform' | 'river' | 'custom')
 */
export function solveOpenChannel(params) {
  const Q = Math.max(0.01, Number(params.Q) || 36);
  const bBase = Math.max(0.1, Number(params.b) || 6);
  const m = Math.max(0, Number(params.m) || 0);
  const n = Math.max(0.005, Number(params.n) || 0.021);
  const alpha = Math.max(1.0, Number(params.alpha) || 1.0);
  const reachCount = Math.max(1, Math.min(3, Math.round(Number(params.reachCount) || 3)));
  const varWidth = Boolean(params.varWidth);

  const rawSlopes = [
    params.S01 !== undefined && params.S01 !== '' ? Number(params.S01) : 0.02,
    params.S02 !== undefined && params.S02 !== '' ? Number(params.S02) : 0.004,
    params.S03 !== undefined && params.S03 !== '' ? Number(params.S03) : 0.00025
  ].slice(0, reachCount);

  const reachWidths = [1, 2, 3].slice(0, reachCount).map((idx) => {
    if (!varWidth) return bBase;
    const bi = Number(params[`b${idx}`]);
    return Number.isFinite(bi) && bi > 0 ? bi : bBase;
  });
  const hasVarWidth = varWidth && reachWidths.some((w) => Math.abs(w - reachWidths[0]) > 1e-6);

  const reachLengthModes = [1, 2, 3].slice(0, reachCount).map((idx) => {
    const mode = params[`reachMode${idx}`];
    const len = Number(params[`L${idx}`]);
    if (mode === 'short') return { mode: 'short', lengthM: null };
    if (mode === 'long') return { mode: 'long', lengthM: null };
    if (mode === 'finite' && Number.isFinite(len) && len > 0) return { mode: 'finite', lengthM: len };
    if (mode === 'finite') return { mode: 'short', lengthM: null };
    if (!mode && Number.isFinite(len) && len > 0) return { mode: 'finite', lengthM: len };
    return { mode: 'normal', lengthM: null };
  });

  // Upstream boundary: 'auto' | 'reservoir' | 'gate' | 'gate_B'
  const upstreamMode = params.upstreamMode || (params.hasGate ? 'gate' : 'auto');
  const hasGateAtA = upstreamMode === 'gate' || Boolean(params.hasGate);
  const hasGateAtB = upstreamMode === 'gate_B' && reachCount >= 2;
  const hasGate = hasGateAtA || hasGateAtB;
  const hc = hasGate ? Math.max(0.02, Number(params.hc) || 0.4) : null;

  let downstreamMode = params.downstreamMode || 'uniform';
  if (params.hasTailwater && !params.downstreamMode) downstreamMode = 'custom';
  const hasTailwater = downstreamMode === 'custom';
  const hTail = hasTailwater ? Math.max(0.02, Number(params.hTail) || 2.0) : null;

  // Flexible Câu 2 jump scenario override for first steep->mild break (or overall drawing)
  const jumpScenario = params.jumpScenario || 'auto';

  const reaches = rawSlopes.map((S0, idx) => {
    const rB = reachWidths[idx];
    const critR = solveCritical(Q, rB, m, n, alpha);
    const cls = classifySlope(S0, critR.Sk);
    const norm = S0 > 1e-7 ? solveNormalDepth(Q, rB, m, n, S0, alpha) : null;
    const h0 = cls.type === 'C' ? critR.hk : norm ? norm.h0 : null;
    const h0Conj =
      h0 !== null && Math.abs(h0 - critR.hk) > 1e-4 ? solveConjugateDepth(h0, Q, rB, m, alpha, critR.hk) : h0;
    const lm = reachLengthModes[idx];
    return {
      index: idx + 1,
      name: REACH_NAMES[idx],
      startNode: NODE_NAMES[idx],
      endNode: NODE_NAMES[idx + 1],
      b: rB,
      S0,
      lengthMode: lm.mode, // 'normal' | 'long' | 'short' | 'finite'
      allowsUniform: lm.mode === 'long' || lm.mode === 'normal',
      lengthM: lm.lengthM,
      isShort: lm.mode === 'short',
      isFinite: lm.mode === 'finite',
      hk: critR.hk,
      Sk: critR.Sk,
      vk: critR.vk,
      Ak: critR.Ak,
      Pk: critR.Pk,
      Rk: critR.Rk,
      slopeType: cls.type,
      slopeName: cls.name,
      regime: cls.regime,
      h0,
      v0: norm?.v0 ?? null,
      Fr0: norm?.Fr0 ?? null,
      h0Conj
    };
  });

  // Primary reference crit (Reach 1)
  const crit = reaches[0];
  const hk = crit.hk;
  const Sk = crit.Sk;

  const reachSegments = reaches.map(() => []);
  const narration = [];
  const checks = [];
  const katexExtra = [];
  const flowChain = [];

  const pushChain = (token) => {
    if (flowChain[flowChain.length - 1] !== token) flowChain.push(token);
  };

  const TOL = 0.015;
  const r0 = reaches[0];
  const hcConj = hasGate ? solveConjugateDepth(hc, Q, hasGateAtB ? reaches[1].b : r0.b, m, alpha, hasGateAtB ? reaches[1].hk : hk) : null;

  const getEffSubcritical = (rIdx) => {
    for (let k = rIdx; k < reaches.length; k++) {
      if (reaches[k].h0 !== null && reaches[k].h0 >= reaches[k].hk) return reaches[k].h0;
    }
    return hTail ?? reaches[Math.min(rIdx, reaches.length - 1)].hk * 1.35;
  };

  let superExitDepth = null;
  let subEntryShort = null;

  // --- REACH 1 (AB) UPSTREAM ---
  if (hasGateAtA) {
    const FrC = sectionProps(hc, r0.b, m, n, alpha, Q).Fr;
    katexExtra.push(
      `\\text{• Độ sâu liên hiệp sau cống tại A (} h_c = ${fmtTex(hc, 2)}\\text{ m, } Fr_c = ${fmtTex(FrC, 2)} \\text{): } h_c'' = \\mathbf{${fmtTex(hcConj, 3)}\\text{ m}}`
    );

    if (hc < r0.hk - 1e-4) {
      if (r0.slopeType === 'M' || r0.slopeType === 'C') {
        const hTarget = r0.h0;
        const hJumpFrom = solveConjugateDepth(hTarget, Q, r0.b, m, alpha, r0.hk);
        if (hcConj < hTarget - TOL && r0.lengthMode !== 'short') {
          reachSegments[0].push({ kind: 'submerged_jump', hStart: hc, hEnd: hTarget, label: 'nước nhảy ngập' });
          reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
          pushChain('nước nhảy ngập');
          pushChain('đđ₁');
          narration.push(`Trên đoạn ${r0.name} (sau cửa cống A): h_c'' = ${fmtNum(hcConj, 3)} m < h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy ngập</b> ngay dưới cống, rồi chảy đều (đđ₁).`);
          checks.push({
            name: `Nước nhảy sau cửa cống A (${r0.name})`,
            calc: `hc'' = ${fmtNum(hcConj, 3)} m < h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: 'So sánh hc\'\' với h₀₁',
            pass: true,
            note: 'Nước nhảy ngập ngay sau cửa cống A'
          });
        } else if (Math.abs(hcConj - hTarget) <= TOL && r0.lengthMode !== 'short') {
          reachSegments[0].push({ kind: 'jump', hStart: hc, hEnd: hTarget, label: 'nước nhảy' });
          reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
          pushChain('nước nhảy');
          pushChain('đđ₁');
          narration.push(`Trên đoạn ${r0.name} (sau cửa cống A): h_c'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy tại chỗ</b> lên đđ₁.`);
          checks.push({
            name: `Nước nhảy sau cửa cống A (${r0.name})`,
            calc: `hc'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: 'hc\'\' ≈ h₀₁',
            pass: true,
            note: 'Nước nhảy tại chỗ ngay mặt cắt co hẹp'
          });
        } else {
          const cLbl = curveName(r0.slopeType, hc, hTarget, r0.hk);
          const march = r0.isFinite ? marchGvfCurve(hc, hJumpFrom, Q, r0.b, m, n, r0.S0, alpha, r0.lengthM, r0.hk) : { reached: true, distUsed: 0, hEnd: hJumpFrom };
          const jumpFits =
            r0.allowsUniform ||
            (r0.isFinite && march.reached && march.distUsed + estimateJumpLength(hJumpFrom, hTarget) <= r0.lengthM);
          if (jumpFits) {
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hJumpFrom, label: cLbl });
            reachSegments[0].push({ kind: 'jump', hStart: hJumpFrom, hEnd: hTarget, label: 'nước nhảy' });
            reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
            pushChain(cLbl);
            pushChain('nước nhảy');
            pushChain('đđ₁');
            narration.push(`Trên đoạn ${r0.name} (sau cống A): h_c'' = ${fmtNum(hcConj, 3)} m > h₀₁ = ${fmtNum(hTarget, 3)} m ⇒ <b>nước nhảy bị đẩy xa</b> theo <b>${cLbl}</b> đến ${fmtNum(hJumpFrom, 2)} m rồi nhảy lên đđ₁.`);
          } else {
            const hExitShort = r0.isShort ? Math.min(r0.hk * 0.92, (hc + hJumpFrom) * 0.5) : march.hEnd;
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hExitShort, label: cLbl });
            pushChain(cLbl);
            superExitDepth = hExitShort;
            narration.push(`Đoạn ${r0.name} ngắn/hữu hạn: đường <b>${cLbl}</b> sau cống A chưa kịp nhảy nên <b>tiếp tục chảy xiết</b> qua hết ${r0.name} (không hình thành đđ₁).`);
          }
          checks.push({
            name: `Nước nhảy sau cửa cống A (${r0.name})`,
            calc: `hc'' = ${fmtNum(hcConj, 3)} m vs h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: jumpFits ? `Đẩy xa (${cLbl} → nhảy từ ${fmtNum(hJumpFrom, 2)} m)` : `Đoạn ${r0.name} ngắn → xuyên suốt ${cLbl}`,
            pass: false,
            note: jumpFits ? 'Cần gia cố sân tiêu năng trước nước nhảy' : `Dòng xiết đi qua hết ${r0.name} sang đoạn sau`
          });
        }
      } else if (r0.slopeType === 'S') {
        if (Math.abs(hc - r0.h0) <= TOL && r0.lengthMode !== 'short') {
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('đđ₁');
          superExitDepth = r0.h0;
          narration.push(`Đoạn ${r0.name} (S₀₁ > S_c): h_c ≈ h₀₁ = ${fmtNum(r0.h0, 3)} m nên chảy đều xiết (đđ₁).`);
        } else {
          const cLbl = curveName('S', hc, r0.h0, r0.hk);
          const targetNear = r0.h0 + (hc > r0.h0 ? 1 : -1) * Math.min(0.015, Math.abs(hc - r0.h0) * 0.15);
          const march = r0.isFinite ? marchGvfCurve(hc, targetNear, Q, r0.b, m, n, r0.S0, alpha, r0.lengthM, r0.hk) : { reached: r0.allowsUniform, hEnd: (hc + r0.h0) / 2 };
          if (r0.allowsUniform || (r0.isFinite && march.reached)) {
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: r0.h0, label: cLbl });
            reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
            pushChain(cLbl);
            pushChain('đđ₁');
            superExitDepth = r0.h0;
            narration.push(`Đoạn ${r0.name} (S₀₁ > S_c): từ h_c = ${fmtNum(hc, 2)} m đi theo <b>${cLbl}</b> về đđ₁ (${fmtNum(r0.h0, 3)} m).`);
          } else {
            const hMid = r0.isShort ? (hc + r0.h0) * 0.52 : march.hEnd;
            reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hMid, label: cLbl });
            pushChain(cLbl);
            superExitDepth = hMid;
            narration.push(`Đoạn ${r0.name} ngắn/hữu hạn: từ h_c đi theo <b>${cLbl}</b> ra tới B (chưa kịp đạt h₀₁ = ${fmtNum(r0.h0, 3)} m).`);
          }
        }
      } else {
        const hSub = getEffSubcritical(0);
        const hJumpFrom = solveConjugateDepth(hSub, Q, r0.b, m, alpha, r0.hk);
        const cLbl = curveName(r0.slopeType, hc, hSub, r0.hk);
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
        const cLbl = curveName('M', hc, r0.h0, r0.hk);
        if (Math.abs(hc - r0.h0) > TOL) {
          reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: r0.h0, label: cLbl });
          pushChain(cLbl);
        }
        if (r0.allowsUniform) {
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('đđ₁');
        }
        narration.push(`Đoạn ${r0.name}: h_c ≥ h_k, dòng chảy êm đi về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      } else if (r0.slopeType === 'S') {
        const targetNear = r0.h0 + Math.min(0.015, Math.abs(r0.hk - r0.h0) * 0.15);
        const march = r0.isFinite ? marchGvfCurve(r0.hk, targetNear, Q, r0.b, m, n, r0.S0, alpha, r0.lengthM, r0.hk) : { reached: r0.allowsUniform, hEnd: (r0.hk + r0.h0) / 2 };
        if (r0.allowsUniform || (r0.isFinite && march.reached)) {
          reachSegments[0].push({ kind: 'S₂', hStart: r0.hk, hEnd: r0.h0, label: 'S₂' });
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('S₂');
          pushChain('đđ₁');
          superExitDepth = r0.h0;
        } else {
          const hMid = r0.isShort ? (r0.hk + r0.h0) * 0.52 : march.hEnd;
          reachSegments[0].push({ kind: 'S₂', hStart: r0.hk, hEnd: hMid, label: 'S₂' });
          pushChain('S₂');
          superExitDepth = hMid;
        }
        narration.push(`Đoạn ${r0.name} (dốc lớn): hạ theo <b>S₂</b> ${r0.allowsUniform ? `về đđ₁ = ${fmtNum(r0.h0, 3)} m` : `hết đoạn ${r0.name} (chưa kịp đạt h₀₁)`}.`);
      }
    }
  } else if (upstreamMode === 'reservoir') {
    if (r0.slopeType === 'S') {
      const targetNear = r0.h0 + Math.min(0.015, Math.abs(r0.hk - r0.h0) * 0.15);
      const march = r0.isFinite ? marchGvfCurve(r0.hk, targetNear, Q, r0.b, m, n, r0.S0, alpha, r0.lengthM, r0.hk) : { reached: r0.allowsUniform, hEnd: (r0.hk + r0.h0) / 2 };
      if (r0.allowsUniform || (r0.isFinite && march.reached)) {
        reachSegments[0].push({ kind: 'S₂', hStart: r0.hk, hEnd: r0.h0, label: 'S₂' });
        reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
        pushChain('S₂');
        pushChain('đđ₁');
        superExitDepth = r0.h0;
        narration.push(`Đoạn ${r0.name} từ hồ vào dốc lớn (S₀₁ > S_c): qua h_k ở đầu A, hạ theo <b>S₂</b> về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      } else {
        const hMid = r0.isShort ? (r0.hk + r0.h0) * 0.52 : march.hEnd;
        reachSegments[0].push({ kind: 'S₂', hStart: r0.hk, hEnd: hMid, label: 'S₂' });
        pushChain('S₂');
        superExitDepth = hMid;
        narration.push(`Đoạn ${r0.name} từ hồ, đoạn ${r0.name} ngắn/hữu hạn: qua h_k ở A, hạ theo <b>S₂</b> đến B (chưa kịp đạt đđ₁).`);
      }
    } else if (r0.slopeType === 'M' || r0.slopeType === 'C') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      narration.push(`Đoạn ${r0.name} từ hồ vào kênh thoải (S₀₁ < S_c): chảy ổn định theo đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
    } else {
      const hSub = getEffSubcritical(0);
      const cLbl = curveName(r0.slopeType, hSub * 1.1, hSub, r0.hk);
      reachSegments[0].push({ kind: cLbl, hStart: hSub * 1.1, hEnd: r0.hk, label: cLbl });
      pushChain(cLbl);
      narration.push(`Đoạn ${r0.name} (${r0.slopeName}): hạ theo <b>${cLbl}</b> về hạ lưu.`);
    }
  } else {
    // 'auto' or 'gate_B' — Reach AB starts natural
    if (r0.slopeType === 'M' || r0.slopeType === 'C') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      narration.push(`Đoạn ${r0.name} (S₀₁ < S_c ⇒ h₀₁ = ${fmtNum(r0.h0, 3)} m > h_k): chảy đều ở <b>đđ₁</b>.`);
    } else if (r0.slopeType === 'S') {
      reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
      pushChain('đđ₁');
      superExitDepth = r0.h0;
      narration.push(`Đoạn ${r0.name} (S₀₁ > S_c ⇒ h₀₁ = ${fmtNum(r0.h0, 3)} m < h_k): chảy đều xiết ở <b>đđ₁</b>.`);
    } else {
      const hSub = getEffSubcritical(0);
      const cLbl = curveName(r0.slopeType, hSub * 1.1, hSub, r0.hk);
      reachSegments[0].push({ kind: cLbl, hStart: hSub * 1.1, hEnd: r0.hk, label: cLbl });
      pushChain(cLbl);
      narration.push(`Đoạn ${r0.name} (${r0.slopeName}): hạ theo <b>${cLbl}</b> về hạ lưu.`);
    }
  }

  // --- JUNCTIONS j -> j+1 ---
  for (let j = 0; j < reaches.length - 1; j++) {
    const rA = reaches[j];
    const rB = reaches[j + 1];
    const brkNode = rA.endNode;
    const isSuperA = rA.slopeType === 'S' || superExitDepth !== null;
    const hExitA = superExitDepth ?? rA.h0 ?? rA.hk;
    const ddNext = `đđ${j + 2 === 2 ? '₂' : '₃'}`;

    // Special case: Gate installed right at node B (j === 0 && hasGateAtB)
    if (j === 0 && hasGateAtB) {
      const hDownB = rB.h0 ?? getEffSubcritical(1);
      const hJumpFromB = solveConjugateDepth(hDownB, Q, rB.b, m, alpha, rB.hk);
      if (rA.slopeType === 'M' && hExitA < hDownB) {
        reachSegments[0].push({ kind: 'M₁', hStart: hExitA, hEnd: Math.max(hExitA * 1.18, hDownB * 1.1), label: 'M₁' });
        pushChain('M₁');
        narration.push(`Trước cửa cống ${brkNode} trên đoạn ${rA.name}: nước dâng trước cống theo đường <b>M₁</b>.`);
      }
      if (rB.slopeType === 'S') {
        const cLbl = curveName('S', hc, rB.h0, rB.hk);
        reachSegments[1].push({ kind: cLbl, hStart: hc, hEnd: rB.h0, label: cLbl });
        if (rB.allowsUniform) {
          reachSegments[1].push({ kind: 'uniform', hStart: rB.h0, hEnd: rB.h0, label: ddNext });
          pushChain(cLbl);
          pushChain(ddNext);
          superExitDepth = rB.h0;
        } else {
          pushChain(cLbl);
          superExitDepth = (hc + rB.h0) / 2;
        }
        narration.push(`Sau cửa cống ${brkNode} sang ${rB.name} (dốc lớn): đi theo <b>${cLbl}</b> về ${ddNext}.`);
      } else if (hcConj < hDownB - TOL) {
        reachSegments[1].push({ kind: 'submerged_jump', hStart: hc, hEnd: hDownB, label: 'nước nhảy ngập' });
        reachSegments[1].push({ kind: 'uniform', hStart: hDownB, hEnd: hDownB, label: ddNext });
        pushChain('nước nhảy ngập');
        pushChain(ddNext);
        superExitDepth = null;
        narration.push(`Sau cửa cống ${brkNode} trên ${rB.name}: h_c'' = ${fmtNum(hcConj, 2)} m < h₀₂ = ${fmtNum(hDownB, 2)} m ⇒ <b>nước nhảy ngập</b> rồi về ${ddNext}.`);
      } else {
        const cLbl = curveName(rB.slopeType, hc, hDownB, rB.hk);
        reachSegments[1].push({ kind: cLbl, hStart: hc, hEnd: hJumpFromB, label: cLbl });
        reachSegments[1].push({ kind: 'jump', hStart: hJumpFromB, hEnd: hDownB, label: 'nước nhảy' });
        if (rB.allowsUniform) {
          reachSegments[1].push({ kind: 'uniform', hStart: hDownB, hEnd: hDownB, label: ddNext });
        }
        pushChain(cLbl);
        pushChain('nước nhảy');
        if (rB.allowsUniform) pushChain(ddNext);
        superExitDepth = null;
        narration.push(`Sau cửa cống ${brkNode} trên ${rB.name}: h_c'' = ${fmtNum(hcConj, 2)} m > h₀₂ = ${fmtNum(hDownB, 2)} m ⇒ đường <b>${cLbl}</b> rồi <b>nước nhảy</b> lên ${ddNext}.`);
      }
      continue;
    }

    if (!isSuperA) {
      if (rB.slopeType === 'S') {
        const cA = rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`;
        const hStartA = subEntryShort ?? rA.h0;
        const hkBridge = Math.max(rA.hk, rB.hk);
        const targetNearA = hStartA - Math.min(0.015, Math.abs(hStartA - hkBridge) * 0.15);
        const mA = rA.isFinite ? marchGvfCurve(hkBridge, targetNearA, Q, rA.b, m, n, rA.S0, alpha, rA.lengthM, rA.hk) : { reached: rA.allowsUniform, hEnd: (hStartA + hkBridge) / 2 };
        if (rA.lengthMode === 'short' || (rA.isFinite && !mA.reached)) {
          const prevEnd = reachSegments[j].length ? reachSegments[j][reachSegments[j].length - 1].hEnd : null;
          const hasUniform = reachSegments[j].some((s) => s.kind === 'uniform');
          const hTop = !hasUniform && prevEnd !== null ? prevEnd : rA.isShort ? (hStartA + hkBridge) * 0.55 : mA.hEnd;
          replaceUniformWithCurve(reachSegments[j], cA, hTop, hkBridge);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
          pushChain(cA);
          narration.push(`Đoạn ${rA.name} ngắn/hữu hạn: nước hạ liên tục theo <b>${cA}</b> về h_k tại ${brkNode} (không hình thành đđ${j + 1}).`);
        } else {
          reachSegments[j].push({ kind: cA, hStart: hStartA, hEnd: hkBridge, label: cA });
          pushChain(cA);
          narration.push(`Đổi dốc tại ${brkNode} (${rA.name} thoải → ${rB.name} dốc lớn): cuối ${rA.name} hạ theo <b>${cA}</b> về h_k tại ${brkNode}.`);
        }

        const targetNearB = rB.h0 + Math.min(0.015, Math.abs(hkBridge - rB.h0) * 0.15);
        const mB = rB.isFinite ? marchGvfCurve(hkBridge, targetNearB, Q, rB.b, m, n, rB.S0, alpha, rB.lengthM, rB.hk) : { reached: rB.allowsUniform, hEnd: (hkBridge + rB.h0) / 2 };
        if (rB.allowsUniform || (rB.isFinite && mB.reached)) {
          reachSegments[j + 1].push({ kind: 'S₂', hStart: hkBridge, hEnd: rB.h0, label: 'S₂' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: rB.h0, hEnd: rB.h0, label: ddNext });
          pushChain('S₂');
          pushChain(ddNext);
          superExitDepth = rB.h0;
          subEntryShort = null;
          narration.push(`Đoạn ${rB.name}: từ h_k hạ tiếp theo <b>S₂</b> về ${ddNext} (${fmtNum(rB.h0, 3)} m).`);
        } else {
          const hMidB = rB.isShort ? (hkBridge + rB.h0) * 0.52 : mB.hEnd;
          reachSegments[j + 1].push({ kind: 'S₂', hStart: hkBridge, hEnd: hMidB, label: 'S₂' });
          pushChain('S₂');
          superExitDepth = hMidB;
          subEntryShort = null;
          narration.push(`Đoạn ${rB.name} ngắn/hữu hạn: hạ theo <b>S₂</b> đến cuối ${rB.endNode} (chưa kịp đạt h₀${j + 2}, không có ${ddNext}).`);
        }
      } else if (rB.slopeType === 'M' || rB.slopeType === 'C') {
        const h0A = subEntryShort ?? rA.h0;
        const h0B = rB.h0;
        if (Math.abs(h0A - h0B) > TOL) {
          const cA = h0A > h0B ? (rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`) : (rA.slopeType === 'M' ? 'M₁' : `${rA.slopeType}₁`);
          const targetNearA = h0A + (h0B > h0A ? 1 : -1) * Math.min(0.015, Math.abs(h0B - h0A) * 0.15);
          const mA = rA.isFinite ? marchGvfCurve(h0B, targetNearA, Q, rA.b, m, n, rA.S0, alpha, rA.lengthM, rA.hk) : { reached: rA.allowsUniform, hEnd: (h0A + h0B) / 2 };
          if (rA.lengthMode === 'short' || (rA.isFinite && !mA.reached)) {
            const prevEnd = reachSegments[j].length ? reachSegments[j][reachSegments[j].length - 1].hEnd : null;
            const hasUniform = reachSegments[j].some((s) => s.kind === 'uniform');
            const hTop = !hasUniform && prevEnd !== null ? prevEnd : rA.isShort ? (h0A + h0B) * 0.5 : mA.hEnd;
            replaceUniformWithCurve(reachSegments[j], cA, hTop, h0B);
            if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
            pushChain(cA);
            narration.push(`Đoạn ${rA.name} ngắn/hữu hạn: đường <b>${cA}</b> kéo dài hết ${rA.name} nối sang <b>${ddNext}</b>.`);
          } else {
            reachSegments[j].push({ kind: cA, hStart: h0A, hEnd: h0B, label: cA });
            pushChain(cA);
            narration.push(`Đổi dốc tại ${brkNode} (h₀${j + 1} = ${fmtNum(h0A, 2)} m ${h0A > h0B ? '>' : '<'} h₀${j + 2} = ${fmtNum(h0B, 2)} m): cuối ${rA.name} đi theo <b>${cA}</b> nối tiếp sang <b>${ddNext}</b>.`);
          }
        }
        reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
        pushChain(ddNext);
        superExitDepth = null;
        subEntryShort = null;
      } else {
        const hSubB = getEffSubcritical(j + 1);
        reachSegments[j].push({ kind: 'M₂', hStart: rA.h0, hEnd: hSubB, label: 'M₂' });
        reachSegments[j + 1].push({ kind: `${rB.slopeType}₂`, hStart: hSubB, hEnd: rB.hk, label: `${rB.slopeType}₂` });
        pushChain('M₂');
        pushChain(`${rB.slopeType}₂`);
        superExitDepth = null;
        subEntryShort = null;
      }
    } else {
      // Supercritical exiting Reach j at hExitA into Reach j+1
      if (rB.slopeType === 'S') {
        const h0B = rB.h0;
        if (Math.abs(hExitA - h0B) > TOL) {
          const cB = hExitA > h0B ? 'S₂' : 'S₃';
          const targetNearB = h0B + (hExitA > h0B ? 1 : -1) * Math.min(0.015, Math.abs(hExitA - h0B) * 0.15);
          const mB = rB.isFinite ? marchGvfCurve(hExitA, targetNearB, Q, rB.b, m, n, rB.S0, alpha, rB.lengthM, rB.hk) : { reached: rB.allowsUniform, hEnd: (hExitA + h0B) / 2 };
          if (rB.allowsUniform || (rB.isFinite && mB.reached)) {
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: h0B, label: cB });
            reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
            pushChain(cB);
            pushChain(ddNext);
            superExitDepth = h0B;
            narration.push(`Đổi dốc tại ${brkNode} (cùng dốc lớn): sang ${rB.name} đi theo <b>${cB}</b> về ${ddNext} (${fmtNum(h0B, 3)} m).`);
          } else {
            const hMidB = rB.isShort ? (hExitA + h0B) * 0.52 : mB.hEnd;
            reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: hMidB, label: cB });
            pushChain(cB);
            superExitDepth = hMidB;
            narration.push(`Đoạn ${rB.name} ngắn/hữu hạn: theo <b>${cB}</b> đến cuối ${rB.endNode} (chưa kịp đạt h₀${j + 2}).`);
          }
        } else {
          reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
          pushChain(ddNext);
          superExitDepth = h0B;
        }
      } else {
        const hTargetB = rB.h0 ?? getEffSubcritical(j + 1);
        const hConjA = solveConjugateDepth(hExitA, Q, rA.b, m, alpha, rA.hk);
        const hJumpOnBFrom = solveConjugateDepth(hTargetB, Q, rB.b, m, alpha, rB.hk);
        const FrA = sectionProps(hExitA, rA.b, m, n, alpha, Q).Fr;
        katexExtra.push(
          `\\text{• Kiểm tra nước nhảy tại } ${brkNode}\\; (${rA.name} \\rightarrow ${rB.name}):\\; h_${rA.index} = ${fmtTex(hExitA, 3)}\\text{ m } (Fr = ${fmtTex(FrA, 2)}) \\Rightarrow h_${rA.index}'' = \\mathbf{${fmtTex(hConjA, 3)}\\text{ m}}\\text{ vs } h_{0${rB.index}} = \\mathbf{${fmtTex(hTargetB, 3)}\\text{ m}}`
        );

        // Determine actual mode (honoring Câu 2 scenario override if requested on primary break j===0)
        const applyOverride = j === 0 && jumpScenario !== 'auto';
        let resolvedCase = 'after';
        if (applyOverride) {
          resolvedCase =
            jumpScenario === 'jump_before'
              ? 'before'
              : jumpScenario === 'jump_at_break'
                ? 'at_break'
                : jumpScenario === 'pass_through'
                  ? 'pass_through'
                  : 'after';
        } else if (hConjA < hTargetB - TOL) {
          resolvedCase = 'before';
        } else if (Math.abs(hConjA - hTargetB) <= TOL) {
          resolvedCase = 'at_break';
        } else if (rB.lengthMode === 'short' && reaches.length > 2 && j === 0) {
          // If BC is qualitatively short mild, user often tests M3 -> jump or pass_through; keep M3->jump unless pass_through chosen, or if numeric finite fails
          resolvedCase = 'after';
        } else if (rB.isFinite) {
          const mB = marchGvfCurve(hExitA, hJumpOnBFrom, Q, rB.b, m, n, rB.S0, alpha, rB.lengthM, rB.hk);
          if (!mB.reached || mB.distUsed + estimateJumpLength(hJumpOnBFrom, hTargetB) > rB.lengthM) {
            resolvedCase = 'pass_through';
          }
        }

        if (resolvedCase === 'before') {
          const hJumpTop = Math.max(hConjA, rA.hk * 1.12);
          const mS1 = rA.isFinite ? marchGvfCurve(hJumpTop, hTargetB, Q, rA.b, m, n, rA.S0, alpha, rA.lengthM, rA.hk) : { reached: true, distUsed: 0, hEnd: hTargetB };
          const fitsInsideA =
            rA.lengthMode !== 'short' && (rA.allowsUniform || (rA.isFinite && mS1.distUsed + estimateJumpLength(hExitA, hJumpTop) <= rA.lengthM));
          if (fitsInsideA) {
            reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hJumpTop, label: 'nước nhảy' });
            reachSegments[j].push({ kind: 'S₁', hStart: hJumpTop, hEnd: hTargetB, label: 'S₁' });
            if (rB.allowsUniform) {
              reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
            }
            pushChain('nước nhảy');
            pushChain('S₁');
            if (rB.allowsUniform) pushChain(ddNext);
            narration.push(
              applyOverride
                ? `<b>[Kịch bản Câu 2 — Nhảy trên ${rA.name}]</b>: vẽ bước nhảy trên cuối đoạn ${rA.name} rồi dâng theo đường <b>S₁</b> lên bằng ${ddNext} <i>(điều kiện vật lý: h'' &lt; h₀${rB.index})</i>.`
                : `Đổi dốc tại ${brkNode} (${rA.name} → ${rB.name}): vì h'' = ${fmtNum(hConjA, 3)} m < h₀${rB.index} = ${fmtNum(hTargetB, 3)} m nên <b>nước nhảy bị đẩy lên đoạn ${rA.name}</b>, sau đó dâng theo đường <b>S₁</b> lên bằng ${ddNext}.`
            );
          } else {
            replaceUniformWithCurve(reachSegments[j], 'S₁', Math.max(rA.hk + 0.04, hJumpTop), hTargetB);
            if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
            pushChain('S₁');
            if (rB.allowsUniform) {
              reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
              pushChain(ddNext);
            }
            narration.push(`Đoạn ${rA.name} ngắn: nước dâng <b>S₁</b> tràn hết đoạn ${rA.name} rồi nối vào ${ddNext}.`);
          }
          checks.push({
            name: `Nước nhảy tại ${brkNode} (${rA.name} → ${rB.name})`,
            calc: `h'' = ${fmtNum(hConjA, 3)} m ${hConjA < hTargetB ? '<' : 'vs'} h₀${rB.index} = ${fmtNum(hTargetB, 3)} m`,
            limit: applyOverride ? `Kịch bản: Nhảy ở ${rA.name} + S₁` : `Nhảy ở ${rA.name} + đường S₁`,
            pass: true,
            note: applyOverride ? 'Đang hiển thị theo kịch bản tùy chọn cho Câu 2' : 'Nước hạ lưu cao hơn độ sâu liên hiệp → đẩy nhảy về thượng lưu'
          });
          superExitDepth = null;
          subEntryShort = null;
        } else if (resolvedCase === 'at_break') {
          reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hTargetB, label: 'nước nhảy' });
          if (rB.allowsUniform) {
            reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
          }
          pushChain('nước nhảy');
          if (rB.allowsUniform) pushChain(ddNext);
          narration.push(
            applyOverride
              ? `<b>[Kịch bản Câu 2 — Nhảy tại ${brkNode}]</b>: chân bước nhảy đặt ngay mặt cắt đổi dốc ${brkNode} <i>(điều kiện: h'' ≈ h₀${rB.index})</i>.`
              : `Đổi dốc tại ${brkNode}: h'' ≈ h₀${rB.index} ⇒ <b>nước nhảy tại chỗ ngay mặt cắt ${brkNode}</b>.`
          );
          checks.push({
            name: `Nước nhảy tại ${brkNode} (${rA.name} → ${rB.name})`,
            calc: `h'' = ${fmtNum(hConjA, 3)} m ≈ h₀${rB.index} = ${fmtNum(hTargetB, 3)} m`,
            limit: `Nhảy tại chỗ ở ${brkNode}`,
            pass: true,
            note: applyOverride ? 'Đang hiển thị theo kịch bản tùy chọn cho Câu 2' : `Vị trí nhảy ngay tại mặt cắt ${brkNode}`
          });
          superExitDepth = null;
          subEntryShort = null;
        } else if (resolvedCase === 'after') {
          const cB = curveName(rB.slopeType, hExitA, hTargetB, rB.hk);
          let hPreJump = hJumpOnBFrom < rB.hk ? hJumpOnBFrom : rB.hk * 0.82;
          // Ensure M3/C3 rises downstream rather than dropping below entry depth (e.g. forced Câu 2 override)
          if (hExitA < rB.hk - 0.03 && hPreJump <= hExitA + 0.02) {
            hPreJump = Math.min(rB.hk * 0.88, hExitA + (rB.hk - hExitA) * 0.45);
          }
          reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: hPreJump, label: cB });
          reachSegments[j + 1].push({ kind: 'jump', hStart: hPreJump, hEnd: hTargetB, label: 'nước nhảy' });
          pushChain(cB);
          pushChain('nước nhảy');
          if (rB.allowsUniform) {
            reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
            pushChain(ddNext);
          }
          superExitDepth = null;
          subEntryShort = null;
          narration.push(
            applyOverride
              ? `<b>[Kịch bản Câu 2 — Nhảy trên ${rB.name}]</b>: dòng xiết qua ${brkNode} đi theo <b>${cB}</b> rồi <b>nhảy trên ${rB.name}</b> ${rB.allowsUniform ? `lên ${ddNext}` : '(đoạn ngắn)'} <i>(điều kiện: h'' &gt; h₀${rB.index})</i>.`
              : `Đổi dốc tại ${brkNode}: h'' = ${fmtNum(hConjA, 3)} m > h₀${rB.index} = ${fmtNum(hTargetB, 3)} m ⇒ <b>nước nhảy nằm trên đoạn ${rB.name}</b>: qua ${brkNode} đi theo <b>${cB}</b> từ ${fmtNum(hExitA, 2)} m lên ${fmtNum(hPreJump, 2)} m rồi nhảy lên ${ddNext}.`
          );
          checks.push({
            name: `Nước nhảy tại ${brkNode} (${rA.name} → ${rB.name})`,
            calc: `h'' = ${fmtNum(hConjA, 3)} m vs h₀${rB.index} = ${fmtNum(hTargetB, 3)} m`,
            limit: applyOverride ? `Kịch bản: Nhảy ở ${rB.name} (${cB} → nhảy)` : `Đẩy sang ${rB.name} (${cB} → nhảy từ ${fmtNum(hPreJump, 2)} m)`,
            pass: applyOverride ? true : false,
            note: applyOverride ? 'Đang hiển thị theo kịch bản tùy chọn cho Câu 2' : `Bước nhảy xảy ra ở đoạn sau ${rB.name}`
          });
        } else {
          // 'pass_through': short BC carries M3 across without jumping inside BC
          const cB = curveName(rB.slopeType, hExitA, hTargetB, rB.hk);
          const hPassEnd = Math.min(rB.hk * 0.9, Math.max(hExitA * 1.1, (hExitA + hJumpOnBFrom) * 0.5));
          reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: hPassEnd, label: cB });
          pushChain(cB);
          superExitDepth = hPassEnd;
          subEntryShort = null;
          narration.push(`Đoạn ${rB.name} ngắn/hữu hạn: đường <b>${cB}</b> chưa kịp đạt độ sâu nhảy nên <b>vẫn chảy xiết xuyên qua hết ${rB.name}</b> sang đoạn kế tiếp.`);
          checks.push({
            name: `Chế độ dòng trên ${rB.name} (Ngắn / Xuyên qua)`,
            calc: `h_cuối ${rB.name} ≈ ${fmtNum(hPassEnd, 2)} m < hk`,
            limit: `Không hình thành đđ${j + 2}`,
            pass: false,
            note: `Dòng xiết đi qua hết đoạn ${rB.name} theo ${cB}`
          });
        }
      }
    }
  }

  // --- DOWNSTREAM END CONDITION ---
  const lastIdx = reaches.length - 1;
  const rLast = reaches[lastIdx];
  const h0Last = rLast.h0 ?? rLast.hk;

  if (downstreamMode === 'river') {
    if (superExitDepth !== null) {
      narration.push(`Cuối đoạn ${rLast.name} (đổ ra sông tại ${rLast.endNode}): dòng đang chảy xiết (< h_k) nên phóng thẳng ra sông.`);
    } else if (rLast.slopeType === 'M' || rLast.slopeType === 'C' || rLast.slopeType === 'H' || rLast.slopeType === 'A') {
      const mEnd = rLast.isFinite ? marchGvfCurve(rLast.hk, h0Last - Math.min(0.015, Math.abs(h0Last - rLast.hk) * 0.15), Q, rLast.b, m, n, rLast.S0, alpha, rLast.lengthM, rLast.hk) : { reached: rLast.allowsUniform, hEnd: (h0Last + rLast.hk) / 2 };
      if (rLast.lengthMode === 'short' || (rLast.isFinite && !mEnd.reached)) {
        const hTop = rLast.isShort ? (h0Last + rLast.hk) * 0.55 : mEnd.hEnd;
        replaceUniformWithCurve(reachSegments[lastIdx], 'M₂', hTop, rLast.hk);
        if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        pushChain('M₂');
        narration.push(`Cuối đoạn ${rLast.name} ngắn (đổ ra sông tại ${rLast.endNode}): đường <b>M₂</b> hạ suốt đoạn về h_k (không kịp tạo đđ).`);
      } else {
        reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd: rLast.hk, label: 'M₂' });
        pushChain('M₂');
        narration.push(`Cuối đoạn ${rLast.name} (đổ ra sông tại ${rLast.endNode}): hạ dần theo <b>M₂</b> từ h₀${lastIdx + 1} = ${fmtNum(h0Last, 2)} m xuống h_k = ${fmtNum(rLast.hk, 2)} m.`);
      }
    } else {
      narration.push(`Cuối đoạn ${rLast.name} (đổ ra sông): dòng đang chảy xiết nên tiếp tục đổ thẳng ra sông.`);
    }
  } else if (downstreamMode === 'custom' && hTail !== null) {
    if (superExitDepth !== null && hTail > rLast.hk + TOL) {
      const hConjLast = solveConjugateDepth(superExitDepth, Q, rLast.b, m, alpha, rLast.hk);
      if (hConjLast <= hTail + TOL) {
        reachSegments[lastIdx].push({ kind: 'jump', hStart: superExitDepth, hEnd: hConjLast, label: 'nước nhảy' });
        pushChain('nước nhảy');
        if (Math.abs(hConjLast - hTail) > TOL) {
          const cTail = rLast.slopeType === 'S' ? 'S₁' : 'M₁';
          reachSegments[lastIdx].push({ kind: cTail, hStart: hConjLast, hEnd: hTail, label: cTail });
          pushChain(cTail);
        }
        narration.push(`Cuối đoạn ${rLast.name}: gặp mực nước hạ lưu h_hl = ${fmtNum(hTail, 2)} m → xảy ra nước nhảy và đường dâng.`);
      }
    } else if (rLast.slopeType === 'M' && Math.abs(hTail - h0Last) > TOL) {
      if (hTail > h0Last) {
        const mEnd = rLast.isFinite ? marchGvfCurve(hTail, h0Last + 0.015, Q, rLast.b, m, n, rLast.S0, alpha, rLast.lengthM, rLast.hk) : { reached: rLast.allowsUniform, hEnd: (h0Last + hTail) / 2 };
        if (rLast.lengthMode === 'short' || (rLast.isFinite && !mEnd.reached)) {
          const hTop = rLast.isShort ? (h0Last + hTail) * 0.5 : mEnd.hEnd;
          replaceUniformWithCurve(reachSegments[lastIdx], 'M₁', hTop, hTail);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        } else {
          reachSegments[lastIdx].push({ kind: 'M₁', hStart: h0Last, hEnd: hTail, label: 'M₁' });
        }
        pushChain('M₁');
        narration.push(`Cuối đoạn ${rLast.name}: mực nước hạ lưu dâng (h_hl = ${fmtNum(hTail, 2)} m > h₀) → đường dâng <b>M₁</b>.`);
      } else {
        const hEnd = Math.max(hTail, rLast.hk);
        const mEnd = rLast.isFinite ? marchGvfCurve(hEnd, h0Last - 0.015, Q, rLast.b, m, n, rLast.S0, alpha, rLast.lengthM, rLast.hk) : { reached: rLast.allowsUniform, hEnd: (h0Last + hEnd) / 2 };
        if (rLast.lengthMode === 'short' || (rLast.isFinite && !mEnd.reached)) {
          const hTop = rLast.isShort ? (h0Last + hEnd) * 0.5 : mEnd.hEnd;
          replaceUniformWithCurve(reachSegments[lastIdx], 'M₂', hTop, hEnd);
          if (flowChain[flowChain.length - 1]?.startsWith('đđ')) flowChain.pop();
        } else {
          reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd, label: 'M₂' });
        }
        pushChain('M₂');
        narration.push(`Cuối đoạn ${rLast.name}: mực nước hạ lưu thấp (h_hl = ${fmtNum(hTail, 2)} m < h₀) → đường hạ <b>M₂</b>.`);
      }
    }
  }

  const reachChecks = reaches.map((r) => {
    const lenTxt = r.isShort ? 'Ngắn' : r.lengthMode === 'long' ? 'Rất dài' : r.isFinite ? `L=${fmtNum(r.lengthM, 0)}m` : 'Tự nhiên';
    const bTxt = hasVarWidth ? `, b=${fmtNum(r.b, 2)}m` : '';
    return {
      name: `Đoạn ${r.name} (${lenTxt}${bTxt}): S₀${r.index} = ${fmtSciText(r.S0)} vs Sc = ${fmtSciText(r.Sk)}`,
      calc: r.h0 !== null ? `h₀${r.index} = ${fmtNum(r.h0, 3)} m (${r.h0 < r.hk ? '<' : r.h0 > r.hk ? '>' : '='} hk = ${fmtNum(r.hk, 3)} m)` : 'Không tồn tại h₀',
      limit: r.slopeName,
      pass: true,
      note: r.regime === 'subcritical' ? 'Kênh thoải (M) — chảy đều êm' : r.regime === 'supercritical' ? 'Kênh dốc lớn (S) — chảy đều xiết' : 'Chế độ tới hạn / đặc biệt'
    };
  });

  const allChecks = [...reachChecks, ...checks];

  // Step-by-step KaTeX with TLU notation (A_k, P_k, R_k) and a × 10^k format
  const nStr = fmtTex(n, 3);
  const QStr = fmtTex(Q, 2);

  const hkSteps = hasVarWidth
    ? reaches.map((r) => {
        const bR = fmtTex(r.b, 2);
        return Math.abs(m) < 1e-9
          ? `\\text{1.${r.index}. Độ sâu phân giới } ${r.name}\\; (b_${r.index}=${bR}\\text{ m}):\\; h_{k${r.index}} = \\sqrt[3]{\\frac{${fmtTex(alpha, 1)} \\cdot ${QStr}^2}{9{,}81 \\cdot ${bR}^2}} = \\mathbf{${fmtTex(r.hk, 3)}\\text{ m}},\\; S_{c${r.index}} = \\mathbf{${fmtSciTex(r.Sk, 2, 0.1)}}`
          : `\\text{1.${r.index}. } ${r.name}\\; (b_${r.index}=${bR}\\text{ m}):\\; \\mathbf{h_{k${r.index}} = ${fmtTex(r.hk, 3)}\\text{ m}},\\; S_{c${r.index}} = \\mathbf{${fmtSciTex(r.Sk, 2, 0.1)}}`;
      })
    : [
        Math.abs(m) < 1e-9
          ? `\\text{1. Độ sâu phân giới } h_k:\\; h_k = \\sqrt[3]{\\frac{\\alpha Q^2}{g b^2}} = \\sqrt[3]{\\frac{${fmtTex(alpha, 1)} \\cdot ${QStr}^2}{9{,}81 \\cdot ${fmtTex(r0.b, 2)}^2}} = \\mathbf{${fmtTex(hk, 3)}\\text{ m}}`
          : `\\text{1. Độ sâu phân giới } h_k:\\; \\frac{\\alpha Q^2}{g} = \\frac{A_k^3}{B_k} \\Rightarrow \\mathbf{h_k = ${fmtTex(hk, 3)}\\text{ m}},\\; v_k = ${fmtTex(crit.vk, 2)}\\text{ m/s}`,
        `\\text{2. Độ dốc phân giới } S_c:\\; A_k = ${fmtTex(crit.Ak, 2)}\\text{ m}^2,\\; P_k = ${fmtTex(crit.Pk, 2)}\\text{ m},\\; R_k = \\frac{A_k}{P_k} = ${fmtTex(crit.Rk, 3)}\\text{ m} \\Rightarrow S_c = \\frac{n^2 Q^2}{A_k^2 R_k^{4/3}} = \\frac{${nStr}^2 \\cdot ${QStr}^2}{${fmtTex(crit.Ak, 2)}^2 \\cdot ${fmtTex(crit.Rk, 3)}^{4/3}} = \\mathbf{${fmtSciTex(Sk, 2, 0.1)}}`
      ];

  const h0Formulas = reaches.map((r) => {
    const bR = fmtTex(r.b, 2);
    const lenTag = r.isShort ? '\\; \\text{(Ngắn)}' : r.isFinite ? `\\; (L_${r.index}=${fmtTex(r.lengthM, 0)}\\text{ m})` : '';
    const stepNo = hasVarWidth ? `2.${r.index}` : `3.${r.index}`;
    if (r.h0 === null) {
      return `\\text{${stepNo}. Đoạn } ${r.name}${lenTag}\\text{ (} S_{0${r.index}}=${fmtSciTex(r.S0, 2, 0.1)} \\text{): loại } \\mathbf{${r.slopeType}}`;
    }
    const hSym = `h_{0${r.index}}`;
    const areaExpr = Math.abs(m) < 1e-9 ? `${bR}\\cdot ${hSym}` : `(${bR}+${fmtTex(m, 1)}${hSym})${hSym}`;
    const perimExpr = Math.abs(m) < 1e-9 ? `${bR}+2${hSym}` : `${bR}+2${hSym}\\sqrt{1+${fmtTex(m, 1)}^2}`;
    return `\\text{${stepNo}. Đoạn } ${r.name}${lenTag}\\text{: } ${QStr} = \\frac{${areaExpr}}{${nStr}}\\left(\\frac{${areaExpr}}{${perimExpr}}\\right)^{2/3}\\sqrt{${fmtSciTex(r.S0, 2, 0.1)}} \\Rightarrow \\mathbf{${hSym} = ${fmtTex(r.h0, 3)}\\text{ m}}\\text{ (}S_{0${r.index}} ${r.S0 > r.Sk ? '>' : '<'} S_c \\Rightarrow \\mathbf{${r.slopeType}}\\text{)}`;
  });

  const katexSteps = [...hkSteps, ...h0Formulas, ...katexExtra];

  return {
    subMode: 'open_channel',
    Q,
    b: r0.b,
    hasVarWidth,
    m,
    n,
    alpha,
    upstreamMode,
    hasGate,
    hasGateAtA,
    hasGateAtB,
    hc,
    hcConj,
    downstreamMode,
    hasTailwater,
    hTail,
    jumpScenario,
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
