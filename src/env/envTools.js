/**
 * Environmental Engineering calculation utilities:
 * 1. Hydrostatic & earth pressure converter (p = gamma * H * stripWidth)
 * 2. Pipe & fluid weight load converter for wastewater/water pipe racks
 * 3. Preliminary structural & corrosion-adjusted safety check for RC tank walls & steel racks
 */

export const FLUID_TYPES = [
  { id: 'clean_water', name: 'Nước sạch (γ = 9,81 kN/m³)', gamma: 9.81 },
  { id: 'wastewater', name: 'Nước thải sinh hoạt / CN (γ = 10,2 kN/m³)', gamma: 10.2 },
  { id: 'activated_sludge', name: 'Bùn hoạt tính bể Aerotank (γ = 10,5 kN/m³)', gamma: 10.5 },
  { id: 'thickened_sludge', name: 'Bùn đặc / Bể nén bùn (γ = 11,5 kN/m³)', gamma: 11.5 },
  { id: 'moist_soil', name: 'Đất đắp ẩm sau tường chắn (Ka·γ ≈ 6,5 kN/m³)', gamma: 6.5 },
  { id: 'saturated_soil', name: 'Đất bão hòa + nước ngầm (≈ 12,5 kN/m³)', gamma: 12.5 }
];

export const PIPE_MATERIALS = [
  { id: 'hdpe', name: 'Nhựa HDPE / uPVC (nhẹ)', unitWeightPerMeterFactor: 0.12 },
  { id: 'steel', name: 'Thép / Inox 304 (trung bình)', unitWeightPerMeterFactor: 0.35 },
  { id: 'ductile_iron', name: 'Gang dẻo (nặng)', unitWeightPerMeterFactor: 0.52 },
  { id: 'rc_pipe', name: 'Bê tông cốt thép ly tâm (rất nặng)', unitWeightPerMeterFactor: 1.45 }
];

export const CONCRETE_GRADES = {
  B20: { name: 'B20 (Rb = 11,5 MPa, Rbt = 0,90 MPa)', Rb: 11.5, Rbt: 0.90 },
  B25: { name: 'B25 (Rb = 14,5 MPa, Rbt = 1,05 MPa)', Rb: 14.5, Rbt: 1.05 },
  B30: { name: 'B30 (Rb = 17,0 MPa, Rbt = 1,15 MPa)', Rb: 17.0, Rbt: 1.15 }
};

export const STEEL_REBAR_GRADES = {
  CB300V: { name: 'CB300-V (Rs = 260 MPa)', Rs: 260 },
  CB400V: { name: 'CB400-V (Rs = 350 MPa)', Rs: 350 }
};

export const STEEL_PROFILES = {
  I160: { name: 'Thép chữ I160 (W=109 cm³, A=20,1 cm²)', Wx_cm3: 109, A_cm2: 20.1, h_mm: 160, tw_mm: 5.0 },
  I200: { name: 'Thép chữ I200 (W=184 cm³, A=26,8 cm²)', Wx_cm3: 184, A_cm2: 26.8, h_mm: 200, tw_mm: 5.2 },
  I250: { name: 'Thép chữ I250 (W=328 cm³, A=35,5 cm²)', Wx_cm3: 328, A_cm2: 35.5, h_mm: 250, tw_mm: 6.0 },
  H150: { name: 'Thép chữ H150x150 (W=216 cm³, A=40,1 cm²)', Wx_cm3: 216, A_cm2: 40.1, h_mm: 150, tw_mm: 7.0 },
  BOX150: { name: 'Hộp vuông 150x150x6 (W=155 cm³, A=33,8 cm²)', Wx_cm3: 155, A_cm2: 33.8, h_mm: 150, tw_mm: 12.0 }
};

/**
 * Compute trapezoidal/triangular hydrostatic or earth pressure on a vertical/inclined wall strip.
 */
export function calcHydrostaticLoad({ fluidId = 'wastewater', depthM = 4, topWaterM = 0, stripWidthM = 1, loadFactor = 1.0, customGamma = null }) {
  const fluid = FLUID_TYPES.find((f) => f.id === fluidId) || FLUID_TYPES[1];
  const gamma = customGamma > 0 ? customGamma : fluid.gamma;
  const hTop = Math.max(0, Number(topWaterM) || 0);
  const hBot = hTop + Math.max(0, Number(depthM) || 0);
  const w = Math.max(0.1, Number(stripWidthM) || 1);
  const gf = Math.max(0.5, Number(loadFactor) || 1.0);

  const q1 = Number((gamma * hTop * w * gf).toFixed(2));
  const q2 = Number((gamma * hBot * w * gf).toFixed(2));
  const totalForce = Number((((q1 + q2) / 2) * Math.max(0, Number(depthM) || 0)).toFixed(2));
  return { gamma, q1, q2, totalForce, fluidName: fluid.name };
}

/**
 * Estimate distributed load q (kN/m) and saddle point load P (kN) for water/wastewater pipes.
 */
export function calcPipeLoad({ dnMm = 600, materialId = 'steel', fillRatio = 1.0, fluidGamma = 10.2, supportSpacingM = 4.0, loadFactor = 1.15 }) {
  const mat = PIPE_MATERIALS.find((m) => m.id === materialId) || PIPE_MATERIALS[1];
  const dM = Math.max(0.05, Number(dnMm) / 1000);
  const area = Math.PI * (dM / 2) ** 2;
  const fluidWeightPerM = area * Math.max(0, Math.min(1, fillRatio)) * fluidGamma; // kN/m
  // Empirical pipe self-weight (kN/m) scaled cleanly with diameter squared/thickness
  const pipeSelfPerM = mat.unitWeightPerMeterFactor * (dM / 0.5) ** 1.45 * 2.2;
  const qService = pipeSelfPerM + fluidWeightPerM;
  const qDesign = Number((qService * loadFactor).toFixed(2));
  const pSaddle = Number((qDesign * Math.max(0.5, supportSpacingM)).toFixed(2));
  return {
    pipeSelfPerM: Number(pipeSelfPerM.toFixed(2)),
    fluidWeightPerM: Number(fluidWeightPerM.toFixed(2)),
    qService: Number(qService.toFixed(2)),
    qDesign,
    pSaddle
  };
}

/**
 * Preliminary structural check for Environmental Engineering members using solved M_max, Q_max, N_max.
 */
export function checkEnvSection({
  mode = 'rc_tank_wall',
  Mmax = 0,
  Qmax = 0,
  Nmax = 0,
  concreteGrade = 'B25',
  rebarGrade = 'CB400V',
  wallThickMm = 250,
  stripWidthMm = 1000,
  coverMm = 40,
  steelProfileId = 'I200',
  steelYieldMPa = 235,
  envFactor = 0.85
}) {
  const M = Math.abs(Mmax); // kN.m
  const Q = Math.abs(Qmax); // kN
  const N = Math.abs(Nmax); // kN

  if (mode === 'rc_tank_wall') {
    const conc = CONCRETE_GRADES[concreteGrade] || CONCRETE_GRADES.B25;
    const reb = STEEL_REBAR_GRADES[rebarGrade] || STEEL_REBAR_GRADES.CB400V;
    const b = Math.max(100, stripWidthMm);
    const h = Math.max(100, wallThickMm);
    const h0 = Math.max(50, h - coverMm - 8);
    // alpha_m = M (N.mm) / (Rb (MPa) * b (mm) * h0^2 (mm^2))
    const M_Nmm = M * 1e6;
    const alphaM = M_Nmm / (conc.Rb * b * h0 * h0);
    const alphaR = 0.42; // limit for single reinforcement
    const okFlexure = alphaM <= alphaR;
    const zeta = okFlexure ? 0.5 * (1 + Math.sqrt(Math.max(0, 1 - 2 * alphaM))) : 0.7;
    const As_mm2 = M > 0 ? M_Nmm / (reb.Rs * zeta * h0) : 0;
    const muPct = (As_mm2 / (b * h0)) * 100;
    // Shear check without stirrups (for walls/slabs): Q <= 0.5 * Rbt * b * h0 (in N)
    const Qb_kN = (0.5 * conc.Rbt * b * h0) / 1000;
    const okShear = Q <= Qb_kN;
    // Crack control proxy for water-retaining structures: service tensile stress in concrete
    // W_el = b*h^2/6 (mm^3), sigma_bt = M_Nmm / W_el (rough service check using 1.15 factor)
    const W_el = (b * h * h) / 6;
    const sigmaBt = (M_Nmm / 1.15) / W_el;
    const crackNote =
      sigmaBt <= conc.Rbt * 1.35
        ? 'Ứng suất kéo bê tông thấp — thuận lợi chống thấm/chống nứt thành bể.'
        : 'Cần kiểm tra bề rộng khe nứt (TCVN 5574) hoặc tăng dày thành bể.';

    return {
      mode,
      ok: okFlexure && okShear,
      headline: okFlexure && okShear ? 'ĐẠT SƠ BỘ (Thành bể / Bản BTCT)' : 'CẦN TĂNG TIẾT DIỆN',
      metrics: [
        { label: 'Chiều cao làm việc h₀', value: `${h0} mm (lớp bảo vệ ${coverMm} mm)` },
        { label: 'Hệ số αm / αR', value: `${alphaM.toFixed(3)} / ${alphaR.toFixed(2)}`, pass: okFlexure },
        { label: 'Diện tích thép yêu cầu As', value: `${Math.round(As_mm2)} mm²/m (μ = ${muPct.toFixed(2)}%)` },
        { label: 'Khả năng chịu cắt bê tông [Qb]', value: `${Q.toFixed(1)} kN / ${Qb_kN.toFixed(1)} kN`, pass: okShear },
        { label: 'Kiểm soát nứt & thấm XLNT', value: crackNote }
      ]
    };
  }

  // Steel pipe rack / roof frame check
  const prof = STEEL_PROFILES[steelProfileId] || STEEL_PROFILES.I200;
  const fDesign = steelYieldMPa * envFactor; // MPa (N/mm^2)
  // sigma = M (N.mm) / Wx (mm^3) + N (N) / A (mm^2)
  const sigmaM = (M * 1e6) / (prof.Wx_cm3 * 1e3);
  const sigmaN = (N * 1e3) / (prof.A_cm2 * 1e2);
  const sigmaTotal = sigmaM + sigmaN;
  const ratio = sigmaTotal / fDesign;
  const tauWeb = (Q * 1e3) / (prof.h_mm * prof.tw_mm);
  const tauAllow = 0.58 * fDesign;
  const ok = ratio <= 1.0 && tauWeb <= tauAllow;

  return {
    mode,
    ok,
    headline: ok ? `ĐẠT (${(ratio * 100).toFixed(0)}% khả năng chịu lực)` : `QUÁ TẢI (${(ratio * 100).toFixed(0)}% > 100%)`,
    metrics: [
      { label: 'Tiết diện kiểm tra', value: prof.name },
      { label: 'Cường độ tính toán (đã nhân γc=' + envFactor + ')', value: `${fDesign.toFixed(1)} MPa` },
      { label: 'Ứng suất pháp tổng hợp σ', value: `${sigmaTotal.toFixed(1)} / ${fDesign.toFixed(1)} MPa`, pass: ratio <= 1.0 },
      { label: 'Ứng suất cắt bản bụng τ', value: `${tauWeb.toFixed(1)} / ${tauAllow.toFixed(1)} MPa`, pass: tauWeb <= tauAllow }
    ]
  };
}
