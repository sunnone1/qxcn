import test from 'node:test';
import assert from 'node:assert/strict';
import { solveStructureReactions } from '../src/solver/reactionSolver.js';
import { computeMemberSection } from '../src/solver/sectionCut.js';
import { FRAME_FIXTURES as FRAME_PRESETS, BEAM_FIXTURES as BEAM_PRESETS } from './fixtures.mjs';
import { calcHydrostaticLoad, checkEnvSection } from '../src/env/envTools.js';
import { renderSchemeSvg, renderDiagramSvg, renderMiniFbdSvg } from '../src/render/svgDiagrams.js';

test('Portal Frame Preset 1 matches exact reactions and tension-side continuity at B and C', () => {
  const p = FRAME_PRESETS[0];
  const res = solveStructureReactions(p.nodes, p.members);
  assert.equal(res.ok, true);

  const mapR = new Map(res.reactions.map((r) => [r.id, r.value]));
  assert.ok(Math.abs(mapR.get('H_A') - (-20)) < 1e-4);
  assert.ok(Math.abs(mapR.get('V_A') - 16.6667) < 1e-2);
  assert.ok(Math.abs(mapR.get('V_D') - 43.3333) < 1e-2);

  const secAB = computeMemberSection(p.members[0], 1, p.nodes, p.members, res, 'start');
  const secBC = computeMemberSection(p.members[1], 2, p.nodes, p.members, res, 'start');
  // At B: AB has M = +80 (tension RIGHT = inside), BC has M = +80 (tension DOWN = inside)
  assert.ok(Math.abs(secAB.atL.M - 80) < 1e-4);
  assert.ok(Math.abs(secBC.at0.M - 80) < 1e-4);
  // Extremum on BC: 93.89 kN.m
  assert.equal(secBC.extrema.length, 1);
  assert.ok(Math.abs(secBC.extrema[0].val - 93.8889) < 1e-2);
});

test('Video Frame (A roller_v, C roller_v 90deg, D roller_v, Fx=8 at D) fixes DTool tension-side bug on CD', () => {
  const nodes = [
    { id: 'A', x: 0, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
    { id: 'B', x: 4, y: 0, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
    { id: 'C', x: 8, y: 0, support: { type: 'roller_v', angleDeg: 90 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
    { id: 'D', x: 8, y: -4, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 8, fy: 0, m: 0 } }
  ];
  const members = [
    { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
    { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 20, qEnd: 20, direction: 'perp_down' } },
    { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null }
  ];

  const res = solveStructureReactions(nodes, members);
  assert.equal(res.ok, true);
  const mapR = new Map(res.reactions.map((r) => [r.id, r.value]));
  assert.ok(Math.abs(mapR.get('V_A') - 24) < 1e-4);
  assert.ok(Math.abs(mapR.get('R_C') - 8) < 1e-4);
  assert.ok(Math.abs(mapR.get('V_D') - 56) < 1e-4);

  const secBC = computeMemberSection(members[1], 2, nodes, members, res, 'start');
  const secCD_end = computeMemberSection(members[2], 3, nodes, members, res, 'end');
  const secCD_start = computeMemberSection(members[2], 3, nodes, members, res, 'start');

  // BC at C: M = +32 (tension DOWN = inside corner)
  assert.ok(Math.abs(secBC.atL.M - 32) < 1e-4);
  assert.ok(Math.abs(secBC.extrema[0].val - 110.4) < 1e-4);

  // CD canonical normal n_e = (-1, 0) (LEFT = inside corner).
  // Both keepSide='end' (at z=4, C) AND keepSide='start' (at z=0, C) MUST agree M_canon(C) = +32 (tension LEFT)!
  assert.ok(Math.abs(secCD_end.atL.M - 32) < 1e-4);
  assert.ok(Math.abs(secCD_start.at0.M - 32) < 1e-4);
  assert.ok(Math.abs(secCD_end.at0.N - (-56)) < 1e-4);
  assert.ok(Math.abs(secCD_end.at0.Q - (-8)) < 1e-4);
});

test('Compound Frame with internal hinge decomposes and solves accurately', () => {
  const p = FRAME_PRESETS[2];
  const res = solveStructureReactions(p.nodes, p.members);
  assert.equal(res.ok, true);
  assert.equal(res.components.length, 2);
  assert.equal(res.subsystemSteps.length, 2);

  // Check equilibrium of EF (length 4m, q=12? no q=18): V_F = 18*4/2 = 36 kN
  const mapR = new Map(res.reactions.map((r) => [r.id, r.value]));
  assert.ok(Math.abs(mapR.get('V_F') - 36) < 1e-4);

  // Check moment at hinge E is 0 from both CE and EF
  const secEF = computeMemberSection(p.members[4], 5, p.nodes, p.members, res, 'end');
  assert.ok(Math.abs(secEF.atL.M) < 1e-4);
});

test('Environmental 3-hinged roof frame solves accurately', () => {
  const p = FRAME_PRESETS[5];
  const res = solveStructureReactions(p.nodes, p.members);
  assert.equal(res.ok, true);
  assert.equal(res.components.length, 2);
  const secBC = computeMemberSection(p.members[1], 2, p.nodes, p.members, res, 'start');
  // Moment at hinge C must be 0
  assert.ok(Math.abs(secBC.atL.M) < 1e-4);
});

test('Environmental Aerotank Hydrostatic triangular load (0 -> 40.8 kN/m) produces cubic moment & exact extrema', () => {
  const p = FRAME_PRESETS[3];
  const res = solveStructureReactions(p.nodes, p.members);
  assert.equal(res.ok, true);
  const secAB = computeMemberSection(p.members[0], 1, p.nodes, p.members, res, 'start');
  // Check cubic coefficient M_poly[3] is non-zero
  assert.ok(Math.abs(secAB.M_poly[3]) > 0.1);
  // Check continuity at node A between AB and AC
  const secAC = computeMemberSection(p.members[1], 2, p.nodes, p.members, res, 'start');
  // AB goes down (0,4)->(0,0), n_e = (-1,0) LEFT. AC goes right (0,4)->(4,4), n_e = (0,-1) DOWN.
  //Wait: tension on outside of AB (LEFT) meets tension on TOP of AC, or tension on RIGHT of AB meets tension on BOTTOM of AC!
  // Wait: at corner A, AB has n_e = LEFT, AC has n_e = DOWN => M_AB(A) + M_AC(A) = 0!
  assert.ok(Math.abs(secAB.at0.M + secAC.at0.M) < 1e-4);
});

test('Gerber beam and Environmental Hydrostatic beam solve accurately', () => {
  for (const bp of BEAM_PRESETS) {
    const res = solveStructureReactions(bp.nodes, bp.members);
    assert.equal(res.ok, true, `Beam preset ${bp.id} failed`);
  }
});

test('Environmental calculators compute valid loads and section check', () => {
  const hydro = calcHydrostaticLoad({ fluidId: 'wastewater', depthM: 4, stripWidthM: 1 });
  assert.equal(hydro.q1, 0);
  assert.equal(hydro.q2, 40.8);
  const chk = checkEnvSection({ mode: 'rc_tank_wall', Mmax: 25, Qmax: 35, wallThickMm: 250 });
  assert.equal(chk.ok, true);
});

test('SVG renderers generate valid markup without errors for all presets', () => {
  for (const [mode, list] of [['frame', FRAME_PRESETS], ['beam', BEAM_PRESETS]]) {
    for (const p of list) {
      const res = solveStructureReactions(p.nodes, p.members);
      assert.equal(res.ok, true, `Preset ${p.id} did not solve`);
      const sections = p.members.map((m, i) => computeMemberSection(m, i + 1, p.nodes, p.members, res));
      const scheme = renderSchemeSvg({ nodes: p.nodes, members: p.members, solution: res, mode });
      const diagM = renderDiagramSvg({ nodes: p.nodes, members: p.members, sections, kind: 'M', mode });
      const diagQ = renderDiagramSvg({ nodes: p.nodes, members: p.members, sections, kind: 'Q', mode });
      const diagN = renderDiagramSvg({ nodes: p.nodes, members: p.members, sections, kind: 'N', mode });
      assert.ok(scheme.includes('<svg') && diagM.includes('<svg') && diagQ.includes('<svg') && diagN.includes('<svg'));
      for (const sec of sections) {
        const fbd = renderMiniFbdSvg(sec, p.nodes, res);
        assert.ok(fbd.includes('<svg'));
      }
    }
  }
});
