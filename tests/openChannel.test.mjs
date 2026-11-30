import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sectionProps,
  solveConjugateDepth,
  solveCritical,
  solveNormalDepth,
  solveOpenChannel
} from '../src/env/openChannel.js';
import { parseSmartNumber, fmtSciTex, fmtSciText } from '../src/solver/math.js';
import { renderOpenChannelSvg } from '../src/render/envSvgDiagrams.js';
import { createInitialEnvState, getUnitFactor, renderEnvNotebookColumns, solveActiveEnvTab } from '../src/env/envNotebook.js';

test('Rectangular channel hk, Sk, h0, and Belanger conjugate depth match exact theory', () => {
  const Q = 12, b = 4, m = 0, n = 0.015;
  const crit = solveCritical(Q, b, m, n, 1.0);
  const exactHk = Math.cbrt((Q * Q) / (9.81 * b * b));
  assert.ok(Math.abs(crit.hk - exactHk) < 1e-6);

  // At S0 = Sk, normal depth h0 MUST equal hk
  const normAtSk = solveNormalDepth(Q, b, m, n, crit.Sk, 1.0);
  assert.ok(Math.abs(normAtSk.h0 - crit.hk) < 1e-4);

  // Momentum J(h1) == J(h2)
  const h1 = 0.4;
  const h2 = solveConjugateDepth(h1, Q, b, m, 1.0, crit.hk);
  const J1 = sectionProps(h1, b, m, n, 1.0, Q).J;
  const J2 = sectionProps(h2, b, m, n, 1.0, Q).J;
  assert.ok(Math.abs(J1 - J2) < 1e-5);
});

test('Trapezoidal channel solves hk, h0, and conjugate depth with equal momentum J', () => {
  const Q = 18, b = 3, m = 1.5, n = 0.02;
  const crit = solveCritical(Q, b, m, n, 1.0);
  const pk = sectionProps(crit.hk, b, m, n, 1.0, Q);
  assert.ok(Math.abs(pk.Fr - 1.0) < 1e-4);

  const h1 = 0.55;
  const h2 = solveConjugateDepth(h1, Q, b, m, 1.0, crit.hk);
  assert.ok(h2 > crit.hk);
  const J1 = sectionProps(h1, b, m, n, 1.0, Q).J;
  const J2 = sectionProps(h2, b, m, n, 1.0, Q).J;
  assert.ok(Math.abs(J1 - J2) < 1e-4);
});

test('3-Reach M -> S -> M channel with gate hc traces M3, jump, M2, S2, jump, S1 cleanly', () => {
  const res = solveOpenChannel({
    Q: 12,
    b: 4,
    m: 0,
    n: 0.015,
    reachCount: 3,
    S01: 0.001,
    S02: 0.015,
    S03: 0.0008,
    hasGate: true,
    hc: 0.4
  });

  assert.equal(res.reaches[0].slopeType, 'M');
  assert.equal(res.reaches[1].slopeType, 'S');
  assert.equal(res.reaches[2].slopeType, 'M');

  // Reach 1: pushed jump -> M₃, jump, uniform, then M₂ at junction 1->2
  const k1 = res.reachSegments[0].map((s) => s.kind);
  assert.ok(k1.includes('M₃') && k1.includes('jump') && k1.includes('M₂'));

  // Reach 2: S₂, uniform, then jump + S₁ because h02'' < h03
  const k2 = res.reachSegments[1].map((s) => s.kind);
  assert.ok(k2.includes('S₂') && k2.includes('jump') && k2.includes('S₁'));

  // Reach 3: uniform h03
  assert.ok(res.reachSegments[2].some((s) => s.kind === 'uniform'));
  assert.ok(res.narration.length >= 3);

  // KaTeX hygiene check
  for (const tex of res.katexSteps) {
    assert.equal(/(?<!\\)&/.test(tex), false, `Unescaped & in KaTeX: ${tex}`);
    assert.equal(tex.includes('·'), false, `Raw middle-dot in KaTeX: ${tex}`);
  }
});

test('Submerged gate jump and pushed S->M jump onto reach 2 are detected', () => {
  // Large hc (0.85m -> small hc'') on mild slope -> submerged jump
  const sub = solveOpenChannel({
    Q: 12, b: 4, m: 0, n: 0.015, reachCount: 1, S01: 0.0005, hasGate: true, hc: 0.85
  });
  assert.equal(sub.reachSegments[0][0].kind, 'submerged_jump');

  // Very steep S01 (0.04) -> mild S02 (0.0025): h01'' > h02 -> jump pushed onto Reach 2 (M₃)
  const pushed = solveOpenChannel({
    Q: 12, b: 4, m: 0, n: 0.015, reachCount: 2, S01: 0.04, S02: 0.0025, hasGate: false
  });
  const k2 = pushed.reachSegments[1].map((s) => s.kind);
  assert.ok(k2.includes('M₃') && k2.includes('jump'));
  assert.ok(renderOpenChannelSvg(pushed).includes('<svg'));
});

test('parseSmartNumber handles 2x10^3, 2e-3, Vietnamese comma, and per-mille', () => {
  assert.equal(parseSmartNumber('2x10^3'), 2000);
  assert.equal(parseSmartNumber('2*10^-3'), 0.002);
  assert.equal(parseSmartNumber('1,5×10^-4'), 0.00015);
  assert.equal(parseSmartNumber('10^-3'), 0.001);
  assert.equal(parseSmartNumber('2e3'), 2000);
  assert.equal(parseSmartNumber('2e-3'), 0.002);
  assert.equal(parseSmartNumber('5‰'), 0.005);
  assert.equal(parseSmartNumber('2%'), 0.02);
  assert.equal(parseSmartNumber('0,015'), 0.015);
  assert.equal(parseSmartNumber('2x10^'), null);
  assert.ok(fmtSciTex(0.0059, 2, 0.1).includes('10^{-3}'));
  assert.ok(fmtSciText(0.0059, 2, 0.1).includes('10⁻³'));
  assert.equal(getUnitFactor('Q', { Q: 'Ls' }), 0.001);
  assert.equal(getUnitFactor('S03', { S03: 'e-4' }), 1e-4);
  assert.equal(getUnitFactor('S01', { S01: 'pct' }), 0.01);
});

test('Finite short reaches vs very long reaches adapt water profile and omit false uniform flow', () => {
  // 1) Reservoir into short steep Reach 1 (L1=10m) -> stays on S2 without fake dd1
  const shortSteep = solveOpenChannel({
    Q: 36, b: 6, m: 0, n: 0.021, reachCount: 1, S01: 0.03,
    upstreamMode: 'reservoir', reachMode1: 'finite', L1: 10
  });
  const k1 = shortSteep.reachSegments[0].map((s) => s.kind);
  assert.ok(k1.includes('S₂') && !k1.includes('uniform'));

  // 2) Short mild Reach 2 (L2=8m) after steep S01 -> stays M3 without jumping inside Reach 2
  const shortMild = solveOpenChannel({
    Q: 12, b: 4, m: 0, n: 0.015, reachCount: 2, S01: 0.04, S02: 0.0025,
    reachMode1: 'long', reachMode2: 'finite', L2: 8
  });
  const k2 = shortMild.reachSegments[1].map((s) => s.kind);
  assert.ok(k2.includes('M₃') && !k2.includes('jump') && !k2.includes('uniform'));

  // 3) Check Sc textbook formula uses A_k^2 R_k^{4/3} cleanly & no nested \text or _ inside \text
  const scStep = shortSteep.katexSteps.find((s) => s.includes('S_c'));
  assert.ok(scStep && scStep.includes('A_k^2 R_k^{4/3}') && scStep.includes('P_k') && scStep.includes('10^{'));
  for (const tex of [...shortSteep.katexSteps, ...shortMild.katexSteps]) {
    const textBlocks = [...tex.matchAll(/\\text\{([^{}]*)\}/g)].map((m) => m[1]);
    for (const blk of textBlocks) {
      assert.equal(blk.includes('_'), false, `Underscore inside \\text{}: ${tex}`);
    }
  }
  assert.ok(renderOpenChannelSvg(shortMild).includes('BC:'));
});

test('Qualitative AB-BC-CD short reaches, varWidth (b1!=b2), gate at B, and Câu 2 jumpScenario overrides work cleanly', () => {
  // Qualitative 'short' reach BC with Câu 2 scenario override forcing jump onto BC
  const forcedAfter = solveOpenChannel({
    Q: 36, b: 6, m: 0, n: 0.021, reachCount: 2, S01: 0.008, S02: 0.0002,
    reachMode1: 'long', reachMode2: 'short', jumpScenario: 'jump_after'
  });
  const kBC = forcedAfter.reachSegments[1].map((s) => s.kind);
  assert.ok(kBC.includes('M₃') && kBC.includes('jump') && !kBC.includes('uniform'));
  const svgAfter = renderOpenChannelSvg(forcedAfter);
  assert.ok(svgAfter.includes('AB') && svgAfter.includes('BC') && svgAfter.includes('Ngắn'));

  // Per-reach variable width b1=6 -> b2=1 (narrowing b=1m)
  const narrow = solveOpenChannel({
    Q: 12, b: 6, varWidth: true, b1: 6, b2: 1, m: 0, n: 0.015, reachCount: 2, S01: 0.02, S02: 0.002
  });
  assert.equal(narrow.hasVarWidth, true);
  assert.ok(narrow.reaches[1].hk > narrow.reaches[0].hk);

  // Normal / natural reach mode ('normal') forms đđ cleanly without forcing 'Rất dài' label
  const natural = solveOpenChannel({
    Q: 12, b: 4, m: 0, n: 0.015, reachCount: 2, S01: 0.04, S02: 0.0025,
    reachMode1: 'normal', reachMode2: 'normal'
  });
  assert.equal(natural.reaches[0].lengthMode, 'normal');
  assert.ok(natural.reachSegments[0].some((s) => s.kind === 'uniform'));
  const svgNat = renderOpenChannelSvg(natural);
  assert.equal(svgNat.includes('Rất dài'), false);

  // Gate at B
  const gateB = solveOpenChannel({
    Q: 12, b: 4, m: 0, n: 0.015, reachCount: 2, S01: 0.001, S02: 0.001, upstreamMode: 'gate_B', hc: 0.35
  });
  assert.equal(gateB.hasGateAtB, true);
  assert.ok(gateB.reachSegments[1].some((s) => s.kind === 'jump'));
});

test('User handwritten notebook example (Q=36, b=6, n=0.021, S03=2.5e-4, river) gives h03≈5.19 and exact flowChain', () => {
  const res = solveOpenChannel({
    Q: 36,
    b: 6,
    m: 0,
    n: 0.021,
    reachCount: 3,
    S01: 0.02,
    S02: 0.004,
    S03: 0.00025,
    hasGate: false,
    downstreamMode: 'river'
  });
  assert.ok(Math.abs(res.reaches[2].h0 - 5.19) < 0.02, `Expected h03≈5.19, got ${res.reaches[2].h0}`);
  assert.deepEqual(res.flowChain, ['đđ₁', 'M₃', 'nước nhảy', 'đđ₂', 'M₁', 'đđ₃', 'M₂']);
  assert.ok(renderOpenChannelSvg(res).includes('Sông'));
});

test('Clean initial state contains zero preloaded demo calculations', () => {
  const init = createInitialEnvState();
  for (const tab of ['hydraulics', 'wastewater', 'waterSupply', 'airSolid']) {
    const solved = solveActiveEnvTab(tab, init);
    assert.equal(solved, null, `Tab ${tab} should start clean without demo calculation`);
    const { leftHtml, rightHtml } = renderEnvNotebookColumns(tab, solved);
    assert.ok(leftHtml.includes('Khu vực vẽ') && rightHtml.includes('Hệ thống sạch hoàn toàn'));
  }
});

test('Forced jump_after M3 rises toward hk and S->M(short)->S stays continuous', () => {
  const forcedAfter = solveOpenChannel({
    Q: 36,
    b: 6,
    m: 0,
    n: 0.021,
    reachCount: 2,
    S01: 0.02,
    S02: 0.00025,
    jumpScenario: 'jump_after'
  });
  const m3 = forcedAfter.reachSegments[1].find((s) => s.kind === 'M₃');
  assert.ok(m3 && m3.hEnd > m3.hStart, `M3 must rise before jump: ${m3?.hStart} -> ${m3?.hEnd}`);

  const shortMid = solveOpenChannel({
    Q: 36,
    b: 6,
    m: 0,
    n: 0.021,
    reachCount: 3,
    S01: 0.02,
    S02: 0.004,
    S03: 0.02,
    reachMode2: 'short'
  });
  const segs2 = shortMid.reachSegments[1];
  const jumpSeg = segs2.find((s) => s.kind === 'jump');
  const m2Seg = segs2.find((s) => s.kind === 'M₂');
  assert.ok(jumpSeg && m2Seg);
  assert.ok(Math.abs(jumpSeg.hEnd - m2Seg.hStart) < 1e-6, 'M2 should start smoothly from jump end depth');
});
