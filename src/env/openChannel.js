import { fmtNum, fmtTex } from '../solver/math.js';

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
  return { h: hh, omega, chi, R, B, K, v, Fr, J };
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
  const Sk = Math.pow(Q / pk.K, 2);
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

/** Format scientific number cleanly in KaTeX (e.g. 2,5 \times 10^{-4} when small). */
function fmtSlopeTex(val) {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  if (abs < 0.001) {
    const exp = Math.floor(Math.log10(abs));
    const mant = val / Math.pow(10, exp);
    return `${fmtTex(mant, 2)} \\times 10^{${exp}}`;
  }
  return fmtTex(val, 5);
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

/**
 * Analyze multi-reach open channel (1 to 3 reaches) with explicit step-by-step TLU method,
 * arrow chain summary (đđ₁ → M₃ → nước nhảy → ...), and downstream boundary ('uniform' | 'river' | 'custom').
 */
export function solveOpenChannel(params) {
  const Q = Math.max(0.05, Number(params.Q) || 36);
  const b = Math.max(0.2, Number(params.b) || 6);
  const m = Math.max(0, Number(params.m) || 0);
  const n = Math.max(0.008, Number(params.n) || 0.021);
  const alpha = Math.max(1.0, Number(params.alpha) || 1.0);
  const reachCount = Math.max(1, Math.min(3, Math.round(Number(params.reachCount) || 3)));

  const rawSlopes = [
    params.S01 !== undefined && params.S01 !== '' ? Number(params.S01) : 0.02,
    params.S02 !== undefined && params.S02 !== '' ? Number(params.S02) : 0.004,
    params.S03 !== undefined && params.S03 !== '' ? Number(params.S03) : 0.00025
  ].slice(0, reachCount);

  const hasGate = Boolean(params.hasGate);
  const hc = hasGate ? Math.max(0.05, Number(params.hc) || 0.4) : null;

  // Backward compatible downstreamMode: 'uniform' | 'river' | 'custom'
  let downstreamMode = params.downstreamMode || 'uniform';
  if (params.hasTailwater && !params.downstreamMode) downstreamMode = 'custom';
  const hasTailwater = downstreamMode === 'custom';
  const hTail = hasTailwater ? Math.max(0.05, Number(params.hTail) || 2.0) : null;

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
  const flowChain = []; // e.g. ['đđ₁', 'M₃', 'nước nhảy', 'đđ₂', 'M₁', 'đđ₃', 'M₂']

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
  const r0 = reaches[0];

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
          narration.push(`Sau cửa cống (Đoạn 1): vì h_c'' = ${fmtNum(hcConj, 3)} m < h₀₁ = ${fmtNum(hTarget, 3)} m nên xảy ra <b>nước nhảy ngập</b> ngay dưới cống, sau đó chảy đều (đđ₁).`);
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
          narration.push(`Sau cửa cống (Đoạn 1): h_c'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m nên xảy ra <b>nước nhảy tại chỗ</b> lên đđ₁.`);
          checks.push({
            name: 'Nước nhảy sau cửa cống (Đoạn 1)',
            calc: `hc'' ≈ h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: 'hc\'\' ≈ h₀₁',
            pass: true,
            note: 'Nước nhảy tại chỗ ngay mặt cắt co hẹp'
          });
        } else {
          const cLbl = curveName(r0.slopeType, hc, hTarget, hk);
          reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: hJumpFrom, label: cLbl });
          reachSegments[0].push({ kind: 'jump', hStart: hJumpFrom, hEnd: hTarget, label: 'nước nhảy' });
          reachSegments[0].push({ kind: 'uniform', hStart: hTarget, hEnd: hTarget, label: 'đđ₁' });
          pushChain(cLbl);
          pushChain('nước nhảy');
          pushChain('đđ₁');
          narration.push(`Sau cửa cống (Đoạn 1): vì h_c'' = ${fmtNum(hcConj, 3)} m > h₀₁ = ${fmtNum(hTarget, 3)} m nên <b>nước nhảy bị đẩy xa</b>: từ h_c tăng theo <b>${cLbl}</b> đến h₁ = ${fmtNum(hJumpFrom, 3)} m rồi nhảy lên đđ₁ (${fmtNum(hTarget, 3)} m).`);
          checks.push({
            name: 'Nước nhảy sau cửa cống (Đoạn 1)',
            calc: `hc'' = ${fmtNum(hcConj, 3)} m > h₀₁ = ${fmtNum(hTarget, 3)} m`,
            limit: `Đẩy xa (${cLbl} → nhảy từ h₁=${fmtNum(hJumpFrom, 2)}m)`,
            pass: false,
            note: 'Cần gia cố sân tiêu năng đoạn M₃ trước nước nhảy'
          });
        }
      } else if (r0.slopeType === 'S') {
        if (Math.abs(hc - r0.h0) <= TOL) {
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain('đđ₁');
          narration.push(`Trên Đoạn 1 (S₀₁ > S_c): h_c ≈ h₀₁ = ${fmtNum(r0.h0, 3)} m nên chảy đều xiết (đđ₁).`);
        } else {
          const cLbl = curveName('S', hc, r0.h0, hk);
          reachSegments[0].push({ kind: cLbl, hStart: hc, hEnd: r0.h0, label: cLbl });
          reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
          pushChain(cLbl);
          pushChain('đđ₁');
          narration.push(`Trên Đoạn 1 (S₀₁ > S_c): từ h_c = ${fmtNum(hc, 2)} m đi theo đường <b>${cLbl}</b> về dòng đều xiết đđ₁ (${fmtNum(r0.h0, 3)} m).`);
        }
        superExitDepth = r0.h0;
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
        narration.push(`Trên Đoạn 1: h_c ≥ h_k, dòng chảy êm đi về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      } else if (r0.slopeType === 'S') {
        reachSegments[0].push({ kind: 'S₂', hStart: hk, hEnd: r0.h0, label: 'S₂' });
        reachSegments[0].push({ kind: 'uniform', hStart: r0.h0, hEnd: r0.h0, label: 'đđ₁' });
        pushChain('S₂');
        pushChain('đđ₁');
        superExitDepth = r0.h0;
        narration.push(`Trên Đoạn 1 (dốc lớn): hạ theo <b>S₂</b> về đđ₁ = ${fmtNum(r0.h0, 3)} m.`);
      }
    }
  } else {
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

  for (let j = 0; j < reaches.length - 1; j++) {
    const rA = reaches[j];
    const rB = reaches[j + 1];
    const isSuperA = rA.slopeType === 'S' || superExitDepth !== null;
    const hExitA = superExitDepth ?? rA.h0 ?? hk;
    const ddNext = `đđ${j + 2 === 2 ? '₂' : '₃'}`;

    if (!isSuperA) {
      if (rB.slopeType === 'S') {
        const cA = rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`;
        reachSegments[j].push({ kind: cA, hStart: rA.h0, hEnd: hk, label: cA });
        reachSegments[j + 1].push({ kind: 'S₂', hStart: hk, hEnd: rB.h0, label: 'S₂' });
        reachSegments[j + 1].push({ kind: 'uniform', hStart: rB.h0, hEnd: rB.h0, label: ddNext });
        pushChain(cA);
        pushChain('S₂');
        pushChain(ddNext);
        superExitDepth = rB.h0;
        narration.push(`Đổi dốc ${j + 1} → ${j + 2} (từ thoải sang dốc lớn): qua mặt cắt phân giới h_k = ${fmtNum(hk, 3)} m — cuối Đoạn ${j + 1} hạ theo <b>${cA}</b> về h_k, sang Đoạn ${j + 2} hạ tiếp theo <b>S₂</b> về ${ddNext} (${fmtNum(rB.h0, 3)} m).`);
      } else if (rB.slopeType === 'M' || rB.slopeType === 'C') {
        const h0A = rA.h0;
        const h0B = rB.h0;
        if (Math.abs(h0A - h0B) > TOL) {
          const cA = h0A > h0B ? (rA.slopeType === 'M' ? 'M₂' : `${rA.slopeType}₂`) : (rA.slopeType === 'M' ? 'M₁' : `${rA.slopeType}₁`);
          reachSegments[j].push({ kind: cA, hStart: h0A, hEnd: h0B, label: cA });
          pushChain(cA);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2} (S₀${j + 1} ${rA.S0 > rB.S0 ? '>' : '<'} S₀${j + 2} ⇒ h₀${j + 1} = ${fmtNum(h0A, 2)} m ${h0A > h0B ? '>' : '<'} h₀${j + 2} = ${fmtNum(h0B, 2)} m): cuối Đoạn ${j + 1} nước ${h0A > h0B ? 'hạ' : 'dâng'} theo <b>${cA}</b> nối tiếp sang <b>${ddNext}</b>.`);
        }
        reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
        pushChain(ddNext);
        superExitDepth = null;
      } else {
        const hSubB = getEffSubcritical(j + 1);
        reachSegments[j].push({ kind: 'M₂', hStart: rA.h0, hEnd: hSubB, label: 'M₂' });
        reachSegments[j + 1].push({ kind: `${rB.slopeType}₂`, hStart: hSubB, hEnd: hk, label: `${rB.slopeType}₂` });
        pushChain('M₂');
        pushChain(`${rB.slopeType}₂`);
        superExitDepth = null;
      }
    } else {
      if (rB.slopeType === 'S') {
        const h0B = rB.h0;
        if (Math.abs(hExitA - h0B) > TOL) {
          const cB = hExitA > h0B ? 'S₂' : 'S₃';
          reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: h0B, label: cB });
          pushChain(cB);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2} (cùng dốc lớn): dòng xiết sang Đoạn ${j + 2} đi theo <b>${cB}</b> về ${ddNext} (${fmtNum(h0B, 3)} m).`);
        }
        reachSegments[j + 1].push({ kind: 'uniform', hStart: h0B, hEnd: h0B, label: ddNext });
        pushChain(ddNext);
        superExitDepth = h0B;
      } else {
        const hTargetB = rB.h0 ?? getEffSubcritical(j + 1);
        const hConjA = solveConjugateDepth(hExitA, Q, b, m, alpha, hk);
        const hJumpOnBFrom = solveConjugateDepth(hTargetB, Q, b, m, alpha, hk);
        const FrA = sectionProps(hExitA, b, m, n, alpha, Q).Fr;
        katexExtra.push(
          `\\text{• Kiểm tra nước nhảy đổi dốc } ${j + 1} \\rightarrow ${j + 2}\\; (h_{0${j + 1}}=${fmtTex(hExitA, 3)}\\text{ m},\\; Fr=${fmtTex(FrA, 2)}):\\; h_{0${j + 1}}'' = \\mathbf{${fmtTex(hConjA, 3)}\\text{ m}}\\; \\text{vs}\\; h_{0${j + 2}} = \\mathbf{${fmtTex(hTargetB, 3)}\\text{ m}}`
        );

        if (hConjA < hTargetB - TOL) {
          reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hConjA, label: 'nước nhảy' });
          reachSegments[j].push({ kind: 'S₁', hStart: hConjA, hEnd: hTargetB, label: 'S₁' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
          pushChain('nước nhảy');
          pushChain('S₁');
          pushChain(ddNext);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2}: vì h₀${j + 1}'' = ${fmtNum(hConjA, 3)} m < h₀${j + 2} = ${fmtNum(hTargetB, 3)} m nên <b>nước nhảy bị đẩy ngược lên cuối Đoạn ${j + 1}</b>, sau đó dâng theo đường <b>S₁</b> lên bằng ${ddNext}.`);
          checks.push({
            name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
            calc: `h₀${j + 1}'' = ${fmtNum(hConjA, 3)} m < h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
            limit: `Nhảy cuối Đoạn ${j + 1} + đường S₁`,
            pass: true,
            note: `Nước nhảy nằm trên đoạn dốc lớn ${j + 1}`
          });
        } else if (Math.abs(hConjA - hTargetB) <= TOL) {
          reachSegments[j].push({ kind: 'jump', hStart: hExitA, hEnd: hTargetB, label: 'nước nhảy' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
          pushChain('nước nhảy');
          pushChain(ddNext);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2}: h₀${j + 1}'' ≈ h₀${j + 2} nên xảy ra <b>nước nhảy tại chỗ ngay mặt cắt đổi dốc</b>.`);
          checks.push({
            name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
            calc: `h₀${j + 1}'' ≈ h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
            limit: 'Nhảy tại chỗ đổi dốc',
            pass: true,
            note: 'Vị trí nhảy ngay tại mặt cắt thay đổi độ dốc'
          });
        } else {
          const cB = curveName(rB.slopeType, hExitA, hTargetB, hk);
          reachSegments[j + 1].push({ kind: cB, hStart: hExitA, hEnd: hJumpOnBFrom, label: cB });
          reachSegments[j + 1].push({ kind: 'jump', hStart: hJumpOnBFrom, hEnd: hTargetB, label: 'nước nhảy' });
          reachSegments[j + 1].push({ kind: 'uniform', hStart: hTargetB, hEnd: hTargetB, label: ddNext });
          pushChain(cB);
          pushChain('nước nhảy');
          pushChain(ddNext);
          narration.push(`Đổi dốc ${j + 1} → ${j + 2}: vì h₀${j + 1}'' = ${fmtNum(hConjA, 3)} m > h₀${j + 2} = ${fmtNum(hTargetB, 3)} m nên <b>nước nhảy bị đẩy sang Đoạn ${j + 2}</b>: qua đổi dốc đi theo <b>${cB}</b> từ ${fmtNum(hExitA, 2)} m lên ${fmtNum(hJumpOnBFrom, 2)} m rồi <b>nhảy lên ${ddNext}</b> (${fmtNum(hTargetB, 2)} m).`);
          checks.push({
            name: `Nước nhảy tại đổi dốc ${j + 1} → ${j + 2}`,
            calc: `h₀${j + 1}'' = ${fmtNum(hConjA, 3)} m > h₀${j + 2} = ${fmtNum(hTargetB, 3)} m`,
            limit: `Đẩy sang Đoạn ${j + 2} (${cB} → nhảy từ ${fmtNum(hJumpOnBFrom, 2)}m)`,
            pass: false,
            note: `Nước nhảy bị đẩy sang đoạn hạ lưu ${j + 2}`
          });
        }
        superExitDepth = null;
      }
    }
  }

  // Downstream end condition: 'river' (đổ ra sông -> M2), 'custom' (h_hl), or 'uniform'
  const lastIdx = reaches.length - 1;
  const rLast = reaches[lastIdx];
  const h0Last = rLast.h0 ?? hk;

  if (downstreamMode === 'river') {
    if (rLast.slopeType === 'M' || rLast.slopeType === 'C' || rLast.slopeType === 'H' || rLast.slopeType === 'A') {
      reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd: hk, label: 'M₂' });
      pushChain('M₂');
      narration.push(`Cuối Đoạn ${lastIdx + 1} (đổ ra sông / cửa xả thấp): đường mặt nước hạ dần theo <b>M₂</b> từ h₀${lastIdx + 1} = ${fmtNum(h0Last, 2)} m xuống h_k = ${fmtNum(hk, 2)} m.`);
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
          reachSegments[lastIdx].push({ kind: 'S₁', hStart: hConjLast, hEnd: hTail, label: 'S₁' });
          pushChain('S₁');
        }
        narration.push(`Cuối Đoạn ${lastIdx + 1}: gặp mực nước hạ lưu h_hl = ${fmtNum(hTail, 2)} m → xảy ra nước nhảy và đường dâng <b>S₁</b>.`);
      }
    } else if (rLast.slopeType === 'M' && Math.abs(hTail - h0Last) > TOL) {
      if (hTail > h0Last) {
        reachSegments[lastIdx].push({ kind: 'M₁', hStart: h0Last, hEnd: hTail, label: 'M₁' });
        pushChain('M₁');
        narration.push(`Cuối Đoạn ${lastIdx + 1}: mực nước hạ lưu dâng (h_hl = ${fmtNum(hTail, 2)} m > h₀) → đường dâng <b>M₁</b>.`);
      } else {
        const hEnd = Math.max(hTail, hk);
        reachSegments[lastIdx].push({ kind: 'M₂', hStart: h0Last, hEnd, label: 'M₂' });
        pushChain('M₂');
        narration.push(`Cuối Đoạn ${lastIdx + 1}: mực nước hạ lưu thấp (h_hl = ${fmtNum(hTail, 2)} m < h₀) → đường hạ <b>M₂</b>.`);
      }
    }
  }

  const reachChecks = reaches.map((r) => ({
    name: `Đoạn ${r.index}: S₀${r.index} = ${fmtNum(r.S0, 5)} vs Sc = ${fmtNum(Sk, 5)}`,
    calc: r.h0 !== null ? `h₀${r.index} = ${fmtNum(r.h0, 3)} m (${r.h0 < hk ? '<' : r.h0 > hk ? '>' : '='} hk = ${fmtNum(hk, 3)} m)` : 'Không tồn tại h₀',
    limit: r.slopeName,
    pass: true,
    note: r.regime === 'subcritical' ? 'Kênh thoải (M) — chảy đều êm' : r.regime === 'supercritical' ? 'Kênh dốc lớn (S) — chảy đều xiết' : 'Chế độ tới hạn / đặc biệt'
  }));

  const allChecks = [...reachChecks, ...checks];

  // Step-by-step KaTeX showing explicit textbook method ("cách làm") + substituted numbers!
  const bStr = fmtTex(b, 1);
  const nStr = fmtTex(n, 3);
  const QStr = fmtTex(Q, 2);

  const hkFormula =
    Math.abs(m) < 1e-9
      ? `\\text{1. Tính độ sâu phân giới } h_k:\\; h_k = \\sqrt[3]{\\frac{\\alpha Q^2}{g b^2}} = \\sqrt[3]{\\frac{${fmtTex(alpha, 1)} \\cdot ${QStr}^2}{9{,}81 \\cdot ${bStr}^2}} = \\mathbf{${fmtTex(hk, 3)}\\text{ m}}`
      : `\\text{1. Giải phương trình phân giới } \\frac{\\alpha Q^2}{g} = \\frac{\\omega_k^3}{B_k} \\Rightarrow \\mathbf{h_k = ${fmtTex(hk, 3)}\\text{ m}},\\; v_k = ${fmtTex(crit.vk, 2)}\\text{ m/s}`;

  const skFormula = `\\text{2. Tính độ dốc phân giới } S_c:\\; K_k = \\frac{\\omega_k}{n}R_k^{2/3} = ${fmtTex(crit.Kk, 2)} \\Rightarrow S_c = \\left(\\frac{Q}{K_k}\\right)^2 = \\mathbf{${fmtSlopeTex(Sk)}}`;

  const h0Formulas = reaches.map((r) => {
    if (r.h0 === null) {
      return `\\text{3.${r.index}. Đoạn ${r.index} (} S_{0${r.index}}=${fmtSlopeTex(r.S0)} \\text{): loại } \\mathbf{${r.slopeType}}`;
    }
    const hSym = `h_{0${r.index}}`;
    const areaExpr = Math.abs(m) < 1e-9 ? `${bStr}\\cdot ${hSym}` : `(${bStr}+${fmtTex(m, 1)}${hSym})${hSym}`;
    const chiExpr = Math.abs(m) < 1e-9 ? `${bStr}+2${hSym}` : `${bStr}+2${hSym}\\sqrt{1+${fmtTex(m, 1)}^2}`;
    return `\\text{3.${r.index}. Đoạn ${r.index}: } ${QStr} = \\frac{${areaExpr}}{${nStr}}\\left(\\frac{${areaExpr}}{${chiExpr}}\\right)^{2/3}\\sqrt{${fmtSlopeTex(r.S0)}} \\Rightarrow \\mathbf{${hSym} = ${fmtTex(r.h0, 3)}\\text{ m}}\\text{ (}S_{0${r.index}} ${r.S0 > Sk ? '>' : '<'} S_c \\Rightarrow \\mathbf{${r.slopeType}}\\text{)}`;
  });

  const katexSteps = [hkFormula, skFormula, ...h0Formulas, ...katexExtra];

  return {
    subMode: 'open_channel',
    Q,
    b,
    m,
    n,
    alpha,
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
