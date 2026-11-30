import test from 'node:test';
import assert from 'node:assert/strict';
import { evalCircularManning, solveGravityPipe, solvePressurePump } from '../src/env/hydraulics.js';
import { solveAerotank, solveEqualizationTank, solveSecondaryClarifier } from '../src/env/wastewater.js';
import { solveCoagSedimentation, solveRapidFilter } from '../src/env/waterSupply.js';
import { calcSeriesDustEfficiency, solveAbsorber, solveCyclone, solveLandfill, solveSettlingChamber } from '../src/env/airSolid.js';
import { extractProblemFromText } from '../src/env/problemScanner.js';
import {
  renderAirSolidSvg,
  renderHydraulicsSvg,
  renderWastewaterSvg,
  renderWaterSupplySvg
} from '../src/render/envSvgDiagrams.js';

test('Gravity pipe Manning solver matches exact Q = A*v and detects overflow', () => {
  const half = evalCircularManning(0.4, 0.005, 0.013, 0.5);
  assert.ok(Math.abs(half.R - 0.1) < 1e-6); // R = D/4 at half full

  const res = solveGravityPipe({ Q_Ls: 45, D_mm: 300, i: 0.005, materialId: 'pvc' });
  assert.equal(res.overflow, false);
  assert.ok(Math.abs(res.solved.Q * 1000 - 45) < 0.05);
  assert.equal(res.allPass, true);

  const over = solveGravityPipe({ Q_Ls: 500, D_mm: 200, i: 0.002, materialId: 'concrete' });
  assert.equal(over.overflow, true);
  assert.equal(over.allPass, false);
});

test('Pressure pipe Hazen-Williams and Pump power calculations are consistent', () => {
  const res = solvePressurePump({ Q_m3h: 120, D_mm: 200, L_m: 250, materialId: 'pvc', sumZeta: 6.5, H_geo: 12, eta: 0.75 });
  assert.ok(res.v > 0.8 && res.v < 1.5);
  assert.ok(res.H_total > 12);
  assert.ok(res.P_motor_kW > res.P_shaft_kW && res.P_shaft_kW > res.P_hyd_kW);
  assert.equal(res.curvePoints.length, 16);
  assert.equal(res.allPass, true);

  // Verify small pipe triggers unit-loss warning
  const highLoss = solvePressurePump({ Q_m3h: 120, D_mm: 150, L_m: 250, materialId: 'pvc' });
  assert.equal(highLoss.allPass, false);
});

test('Wastewater Equalization, Aerotank, and Clarifier pass standard design checks', () => {
  const eq = solveEqualizationTank({ Q_day: 1200, HRT_h: 5, H_hx: 3.5, N: 1 });
  assert.equal(eq.allPass, true);
  assert.ok(eq.V_actual >= eq.V_req - 1e-6);

  const aero = solveAerotank({ Q_day: 1200, S0: 260, Se: 20, MLSS: 3000, thetaC: 8, N: 2, H_hx: 4.0, B: 5.0 });
  assert.equal(aero.allPass, true);
  assert.ok(aero.HRT_h >= 4 && aero.HRT_h <= 8.5);
  assert.ok(aero.FM >= 0.15 && aero.FM <= 0.55);
  assert.ok(aero.Q_air_m3h > 0 && aero.Px_tss > 0);

  const clar = solveSecondaryClarifier({ Q_day: 1200, Kh: 1.4, q0: 20, N: 2, H_settling: 3.2 });
  assert.equal(clar.allPass, true);
  assert.ok(clar.D > 0 && clar.SLR <= 150);
});

test('Water Supply Coagulation-Sedimentation and Rapid Sand Filter verify forced rate', () => {
  const sed = solveCoagSedimentation({ Q_day: 5000, N: 2, t_floc_min: 20, G_floc: 40, v_sed_mms: 8, H_sed: 3.2, u0_mms: 0.55 });
  assert.equal(sed.allPass, true);
  assert.ok(sed.LH_ratio >= 10);

  const filt = solveRapidFilter({ Q_day: 5000, v_filt: 8, N: 4, h_sand: 0.8, q_wash: 14 });
  assert.equal(filt.allPass, true);
  assert.ok(filt.v_forced > filt.v_actual);
  assert.ok(filt.v_forced <= 12.0);
  assert.ok(filt.washPct <= 4.0);
});

test('Air Pollution Cyclone, Absorber, and Sanitary Landfill produce valid checks', () => {
  const cyc = solveCyclone({ Q_m3h: 5400, T_C: 80, rhoP: 2200, vIn: 16, dParticle: 15, familyId: 'stairmand_he' });
  assert.equal(cyc.allPass, true);
  assert.ok(cyc.d50_um > 0 && cyc.eta_d > 80);

  const abs = solveAbsorber({ Q_m3h: 6000, C_in: 1200, C_out: 150, w_gas: 1.1, HTU: 0.65, qcvnLimit: 500 });
  assert.equal(abs.allPass, true);
  assert.ok(abs.H_pack > 1.0 && abs.eff > 85);

  const lf = solveLandfill({ M_ton_day: 80, years: 15, density: 0.8, H_fill: 12, rain_mm_yr: 1800 });
  assert.equal(lf.allPass, true);
  assert.ok(lf.Area_ha > 1 && lf.Q_leachate_day > 0);
});

test('Environmental SVG schematic renderers output valid SVGs for all submodes', () => {
  assert.ok(renderHydraulicsSvg(solveGravityPipe({ Q_Ls: 45, D_mm: 300, i: 0.005 })).includes('<svg'));
  assert.ok(renderHydraulicsSvg(solvePressurePump({ Q_m3h: 120, D_mm: 200 })).includes('<svg'));
  assert.ok(renderWastewaterSvg(solveEqualizationTank({ Q_day: 1200 })).includes('<svg'));
  assert.ok(renderWastewaterSvg(solveAerotank({ Q_day: 1200 })).includes('<svg'));
  assert.ok(renderWastewaterSvg(solveSecondaryClarifier({ Q_day: 1200 })).includes('<svg'));
  assert.ok(renderWaterSupplySvg(solveCoagSedimentation({ Q_day: 5000 })).includes('<svg'));
  assert.ok(renderWaterSupplySvg(solveRapidFilter({ Q_day: 5000 })).includes('<svg'));
  assert.ok(renderAirSolidSvg(solveSettlingChamber({ Q_m3h: 5400 })).includes('<svg'));
  assert.ok(renderAirSolidSvg(solveCyclone({ Q_m3h: 5400 })).includes('<svg'));
  assert.ok(renderAirSolidSvg(solveAbsorber({ Q_m3h: 6000 })).includes('<svg'));
  assert.ok(renderAirSolidSvg(solveLandfill({ M_ton_day: 80 })).includes('<svg'));
});

test('All KaTeX step formulas avoid unescaped & and middle-dot concatenation bugs', () => {
  const allOutputs = [
    solveGravityPipe({ Q_Ls: 45, D_mm: 300, i: 0.005 }),
    solvePressurePump({ Q_m3h: 120, D_mm: 200 }),
    solveEqualizationTank({ Q_day: 1200 }),
    solveAerotank({ Q_day: 1200 }),
    solveSecondaryClarifier({ Q_day: 1200 }),
    solveCoagSedimentation({ Q_day: 5000 }),
    solveRapidFilter({ Q_day: 5000 }),
    solveSettlingChamber({ Q_m3h: 5400 }),
    solveCyclone({ Q_m3h: 5400 }),
    solveAbsorber({ Q_m3h: 6000 }),
    solveLandfill({ M_ton_day: 80 })
  ];
  for (const out of allOutputs) {
    for (const tex of out.katexSteps) {
      assert.equal(/(?<!\\)&/.test(tex), false, `Unescaped & in KaTeX: ${tex}`);
      assert.equal(tex.includes('·'), false, `Raw middle-dot in KaTeX: ${tex}`);
    }
  }
});

test('Absorber guards invalid C_out >= C_in and pressure pump handles gravity downhill head', () => {
  const badAbs = solveAbsorber({ Q_m3h: 6000, C_in: 100, C_out: 200, qcvnLimit: 500 });
  assert.equal(badAbs.NTU, 0);
  assert.equal(badAbs.allPass, false);

  const downPump = solvePressurePump({ Q_m3h: 100, D_mm: 200, L_m: 100, H_geo: -20, sumZeta: 2, eta: 0.75 });
  assert.equal(downPump.P_motor_kW, 0);
});

test('Gravity settling chamber (Chapter 3.2.1), Cyclone Slide 59 & Series efficiency match theory', () => {
  const sc = solveSettlingChamber({ Q_m3h: 5400, T_C: 25, rhoP: 2200, dParticle: 80, u_gas: 0.3, H_m: 2, N_trays: 2 });
  assert.equal(sc.unitType, 'settling_chamber');
  assert.ok(sc.vgh_ms > 0.1 && sc.dMin_um <= 80.1);
  assert.ok(sc.eta_laminar > 90 && sc.eta_turbulent > 60);
  assert.equal(sc.allPass, true);

  const cycMed = solveCyclone({ Q_m3h: 7200, T_C: 80, rhoP: 2200, vIn: 16, dParticle: 20, familyId: 'medium_eff' });
  assert.ok(cycMed.Sc > 0 && cycMed.eta_turbulent > 0 && cycMed.dP_open_Pa > cycMed.dP_Pa);

  const seriesEta = calcSeriesDustEfficiency([60, 80]);
  assert.ok(Math.abs(seriesEta - 92) < 1e-6);
});

test('Problem scanner extracts dust settling chamber and open-channel exam data automatically', () => {
  const dustText = 'Thiết kế buồng lắng bụi trọng lực lưu lượng khí Q = 5400 m3/h, vận tốc khí u = 0,3 m/s, bụi có khối lượng riêng 2,2 g/cm3, cỡ hạt d = 80 μm, nhiệt độ 25 °C, 2 tầng lắng.';
  const ex1 = extractProblemFromText(dustText);
  assert.equal(ex1.domain, 'airSolid');
  assert.equal(ex1.subMode, 'settling_chamber');
  assert.equal(ex1.params.Q_m3h, 5400);
  assert.equal(ex1.params.u_gas, 0.3);
  assert.equal(ex1.params.rhoP, 2200);
  assert.equal(ex1.params.dParticle, 80);
  assert.equal(ex1.params.T_C, 25);
  assert.equal(ex1.params.N_trays, 2);

  const chanText = 'Kênh hở mặt cắt chữ nhật có Q = 36 m3/s, bề rộng b = 6 m, hệ số nhám n = 0,021, độ dốc S01 = 2x10^-2, S02 = 4x10^-3, cuối kênh đổ ra sông.';
  const ex2 = extractProblemFromText(chanText);
  assert.equal(ex2.domain, 'hydraulics');
  assert.equal(ex2.subMode, 'open_channel');
  assert.equal(ex2.params.Q, 36);
  assert.equal(ex2.params.b, 6);
  assert.equal(ex2.params.n, 0.021);
  assert.equal(ex2.params.S01, 0.02);
  assert.equal(ex2.params.S02, 0.004);
  assert.equal(ex2.params.downstreamMode, 'river');
});
