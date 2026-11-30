import { fmtNum, fmtTex } from '../solver/math.js';

function numParam(val, fallback, min = -Infinity) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

export const CYCLONE_FAMILIES = [
  { id: 'stairmand_he', name: 'Hiệu suất cao — Stairmand (Hc=0,5D; Bc=0,2D; De=0,5D)', aRatio: 0.5, bRatio: 0.2, DoRatio: 0.5, sRatio: 0.5, hCylRatio: 1.5, hTotalRatio: 4.0, Ne: 5.0, zeta: 8.0 },
  { id: 'medium_eff', name: 'Hiệu suất trung bình (Hc=0,75D; Bc=0,375D; De=0,75D)', aRatio: 0.75, bRatio: 0.375, DoRatio: 0.75, sRatio: 0.875, hCylRatio: 1.5, hTotalRatio: 4.0, Ne: 5.0, zeta: 6.4 },
  { id: 'lapple_std', name: 'Thông thường — Conventional / Lapple (Hc=0,5D; Bc=0,25D; De=0,5D)', aRatio: 0.5, bRatio: 0.25, DoRatio: 0.5, sRatio: 0.625, hCylRatio: 2.0, hTotalRatio: 4.0, Ne: 5.0, zeta: 8.0 },
  { id: 'cn15', name: 'Cyclone ĐƠN CN-15 (Hc=0,66D; Bc=0,26D; De=0,59D)', aRatio: 0.66, bRatio: 0.26, DoRatio: 0.59, sRatio: 0.6, hCylRatio: 2.26, hTotalRatio: 4.26, Ne: 4.5, zeta: 10.5 }
];

const GRAVITY = 9.81;

function gasPropsAtTemp(T_C) {
  const T_K = T_C + 273.15;
  const rhoG = 1.293 * (273.15 / T_K);
  const muG = 1.716e-5 * Math.pow(T_K / 273.15, 1.5) * ((273.15 + 110.4) / (T_K + 110.4));
  return { T_K, rhoG, muG };
}

/**
 * Overall collection efficiency of devices connected in series (Slide 25):
 * eta = 1 - prod(1 - eta_i), taking values in [0..1] or percentages [0..100].
 */
export function calcSeriesDustEfficiency(efficienciesPct = []) {
  let passThrough = 1;
  for (const val of efficienciesPct) {
    const frac = Math.max(0, Math.min(1, Number(val) > 1 ? Number(val) / 100 : Number(val)));
    if (Number.isFinite(frac)) passThrough *= 1 - frac;
  }
  return (1 - passThrough) * 100;
}

/**
 * Solve Gravity Dust Settling Chamber (Buồng lắng bụi trọng lực — Chương 3, mục 3.2.1).
 * Supports both sizing (Q, u, H -> B, L) and verification when L, B, H are provided directly.
 */
export function solveSettlingChamber(params) {
  const Q_m3h = Math.max(10, Number(params.Q_m3h) || 5400);
  const Q_m3s = Q_m3h / 3600;
  const T_C = numParam(params.T_C, 25);
  const rhoP = Math.max(300, Number(params.rhoP) || 2200);
  const d_particle_um = Math.max(1, Number(params.dParticle) || 80);
  const d_m = d_particle_um * 1e-6;
  const u_target = Math.max(0.05, Number(params.u_gas) || 0.3); // default 0.3 m/s (Trần Ngọc Chấn, 2011)
  const N_trays = Math.max(1, Math.round(Number(params.N_trays) || 1));

  const { rhoG, muG } = gasPropsAtTemp(T_C);

  // Stokes terminal settling velocity: v_gh = g * d^2 * (rho_b - rho_k) / (18 * mu) (Slide 34, eq. 3.1)
  const deltaRho = Math.max(100, rhoP - rhoG);
  const vgh_ms = (GRAVITY * d_m * d_m * deltaRho) / (18 * muG);
  const vgh_real_ms = vgh_ms * 0.5; // Slide 45 practical adjustment for partial turbulence

  // Chamber geometry: use explicit H, B, L if given; otherwise design cleanly from Q and u_target
  const hasB = Number(params.B_m) > 0;
  const hasH = Number(params.H_m) > 0;
  const hasL = Number(params.L_m) > 0;

  let H = hasH ? Math.max(0.4, Number(params.H_m)) : 2.0;
  let B;
  if (hasB) {
    B = Math.max(0.4, Number(params.B_m));
    if (!hasH) {
      H = Math.max(0.5, Number((Q_m3s / (u_target * B)).toFixed(2)));
    }
  } else {
    const areaReq = Q_m3s / u_target;
    B = Math.max(0.5, Math.ceil((areaReq / H) * 10) / 10);
  }

  const u_actual = Q_m3s / (B * H);
  const H_eff = H / N_trays; // Slide 47-48: horizontal trays divide vertical falling distance

  // Length: if user gave L_m use it; otherwise size L >= H_eff * u / v_gh so d_particle_um settles 100%
  const L_min_calc = (H_eff * u_actual) / Math.max(1e-6, vgh_ms);
  const L = hasL ? Math.max(0.5, Number(params.L_m)) : Math.max(1.0, Math.min(40, Math.ceil(L_min_calc * 10) / 10));

  const t1_s = H_eff / Math.max(1e-7, vgh_ms); // falling time H/v
  const t2_s = L / u_actual; // gas residence time L/u = L*B*H/Q

  // Critical settling velocity v = Q / (B * L * N_trays) and minimum 100% captured diameter d_min (Slide 38)
  const v_crit_chamber = Q_m3s / (B * L * N_trays);
  const dMin_m = Math.sqrt((18 * muG * u_actual * H_eff) / (deltaRho * GRAVITY * L));
  const dMin_um = dMin_m * 1e6;

  // Collection efficiency (Slide 45-46):
  // Laminar: eta_d = (L * g * d^2 * (rho_b - rho_k)) / (18 * H_eff * u * mu)
  // Turbulent: eta_r = 1 - exp(-eta_d)
  const eta_d_raw = (L * GRAVITY * d_m * d_m * deltaRho) / (18 * H_eff * u_actual * muG);
  const eta_laminar = Math.min(1, Math.max(0, eta_d_raw)) * 100;
  const eta_turbulent = (1 - Math.exp(-Math.max(0, eta_d_raw))) * 100;

  // Practical laminar check using 0.5 * vgh (Slide 45)
  const eta_practical_laminar = Math.min(1, Math.max(0, eta_d_raw * 0.5)) * 100;

  // Pressure drop in settling chamber is very low (approx expansion + contraction losses ~ 50 - 150 Pa)
  const dP_Pa = Math.max(20, 1.5 * 0.5 * rhoG * u_actual * u_actual + 40);

  const checkVelRange = u_actual >= 0.2 && u_actual <= 3.05;
  const checkCaptured = d_particle_um >= dMin_um - 1e-3;
  const checkCoarse = d_particle_um >= 60;

  const checks = [
    {
      name: 'Vận tốc dòng khí u trong buồng (Theodore / Trần Ngọc Chấn)',
      calc: `${fmtNum(u_actual, 2)} m/s (${B.toFixed(1)}×${H.toFixed(1)}×${L.toFixed(1)} m)`,
      limit: '0,30 – 3,05 m/s (tối ưu ≈ 0,3 m/s)',
      pass: checkVelRange,
      note: u_actual > 3.05 ? 'Vận tốc cao dễ cuốn bụi đã lắng ra ngoài' : u_actual < 0.2 ? 'Vận tốc quá nhỏ làm buồng cồng kềnh' : 'Đảm bảo không cuốn trôi hạt đã lắng'
    },
    {
      name: `Đường kính hạt tối thiểu tách 100% (d_min)`,
      calc: `d_min = ${fmtNum(dMin_um, 1)} μm (hạt tính d = ${fmtNum(d_particle_um, 0)} μm)`,
      limit: 'd ≥ d_min (t₁ ≤ t₂)',
      pass: checkCaptured,
      note: checkCaptured ? `Thời gian lắng t₁=${fmtNum(t1_s, 1)}s ≤ t₂=${fmtNum(t2_s, 1)}s` : `Cần tăng chiều dài L ≥ ${fmtNum(L_min_calc, 1)} m hoặc thêm tầng khay`
    },
    {
      name: 'Phạm vi kích thước bụi áp dụng buồng lắng',
      calc: `d = ${fmtNum(d_particle_um, 0)} μm • η_dòng = ${fmtNum(eta_laminar, 1)}% • η_rối = ${fmtNum(eta_turbulent, 1)}%`,
      limit: 'Khuyến nghị d > 60 μm',
      pass: checkCoarse,
      note: checkCoarse ? `Thực tế nửa-rối (v_gh/2): η ≈ ${fmtNum(eta_practical_laminar, 1)}%` : 'Hạt < 60 μm khó lắng bằng trọng lực; nên lắp Cyclone / Túi vải sau buồng lắng'
    }
  ];

  const trayTag = N_trays > 1 ? ` (${N_trays}\\text{ tầng, } H_{\\text{tầng}} = ${fmtTex(H_eff, 2)}\\text{ m})` : '';
  const katexSteps = [
    `\\text{1. Khí ở } ${fmtTex(T_C, 0)}^\\circ\\text{C}: \\rho_k = ${fmtTex(rhoG, 3)}\\text{ kg/m}^3,\\; \\mu = ${fmtTex(muG * 1e5, 2)}\\times 10^{-5}\\text{ Pa}\\cdot\\text{s}`,
    `\\text{2. Vận tốc lắng giới hạn (Stokes, 3.1): } v_{gh} = \\frac{g d^2 (\\rho_b - \\rho_k)}{18\\mu} = \\frac{9{,}81 \\cdot (${fmtTex(d_particle_um, 0)}\\times 10^{-6})^2 \\cdot (${fmtTex(rhoP, 0)} - ${fmtTex(rhoG, 2)})}{18 \\cdot ${fmtTex(muG * 1e5, 2)}\\times 10^{-5}} = \\mathbf{${fmtTex(vgh_ms, 4)}\\text{ m/s}}`,
    `\\text{3. Kích thước buồng lắng }${trayTag}: B = ${fmtTex(B, 2)}\\text{ m},\\; H = ${fmtTex(H, 2)}\\text{ m},\\; L = ${fmtTex(L, 2)}\\text{ m} \\Rightarrow u = \\frac{Q}{BH} = \\mathbf{${fmtTex(u_actual, 2)}\\text{ m/s}}`,
    `\\text{4. Đường kính } d_{\\min} \\text{ tách } 100\\%: d_{\\min} = \\sqrt{\\frac{18\\mu Q}{(\\rho_b - \\rho_k) g B L${N_trays > 1 ? ` \\cdot ${N_trays}` : ''}}} = \\mathbf{${fmtTex(dMin_um, 1)}\\;\\mu\\text{m}}`,
    `\\text{5. Hiệu suất tách bụi: } \\eta_{\\text{dòng}} = \\min\\left(1, \\frac{L g d^2 \\rho_b}{18 H u \\mu}\\right) = \\mathbf{${fmtTex(eta_laminar, 1)}\\%},\\; \\eta_{\\text{rối}} = 1 - e^{-\\eta_d} = \\mathbf{${fmtTex(eta_turbulent, 1)}\\%}`
  ];

  return {
    unitType: 'settling_chamber',
    Q_m3h,
    Q_m3s,
    T_C,
    rhoP,
    rhoG,
    muG,
    d_particle_um,
    N_trays,
    B,
    H,
    H_eff,
    L,
    L_min_calc,
    u_actual,
    vgh_ms,
    vgh_real_ms,
    v_crit_chamber,
    t1_s,
    t2_s,
    dMin_um,
    eta_laminar,
    eta_turbulent,
    eta_practical_laminar,
    dP_Pa,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Cyclone Dust Collector (Xyclon — Chương 3, mục 3.2.2 + Lapple + tổn thất áp suất).
 */
export function solveCyclone(params) {
  const Q_m3h = Math.max(50, Number(params.Q_m3h) || 5400);
  const N_parallel = Math.max(1, Math.round(Number(params.N_parallel) || 1));
  const Q_unit_m3s = Q_m3h / 3600 / N_parallel;
  const T_C = numParam(params.T_C, 80);
  const rhoP = Math.max(300, Number(params.rhoP) || 2200); // particle density kg/m3
  const vIn_target = Math.max(5, Number(params.vIn) || 16); // m/s
  const d_particle_um = Math.max(1, Number(params.dParticle) || 15); // target dust size um
  const fam = CYCLONE_FAMILIES.find((f) => f.id === params.familyId) || CYCLONE_FAMILIES[0];
  const Ne = Number(params.Ne) > 0 ? Number(params.Ne) : fam.Ne;
  const K_zeta = Number(params.K_zeta) > 0 ? Number(params.K_zeta) : fam.zeta;

  const { rhoG, muG } = gasPropsAtTemp(T_C);

  // Inlet area A_in = H_c * B_c = (aRatio * bRatio) * D_c^2 = Q_unit / vIn
  const areaCoef = fam.aRatio * fam.bRatio;
  const D_calc = Math.sqrt(Q_unit_m3s / (vIn_target * areaCoef));
  const D_mm = Math.max(150, Math.ceil((D_calc * 1000) / 50) * 50); // round to 50 mm
  const D = D_mm / 1000;

  const a = fam.aRatio * D; // H_c: Inlet height
  const b = fam.bRatio * D; // B_c: Inlet width
  const Do = fam.DoRatio * D; // D_e / D_o: Outlet diameter
  const Sc = (fam.sRatio ?? 0.5) * D; // S_c: Exit tube length inside cyclone
  const H_cyl = fam.hCylRatio * D; // L_c: Cylinder length
  const H_total = fam.hTotalRatio * D; // L_c + Z_c
  const H_cone = H_total - H_cyl; // Z_c: Cone length

  const vIn_actual = Q_unit_m3s / (a * b);
  const v_outlet = Q_unit_m3s / ((Math.PI * Do * Do) / 4);
  const R_orbit = 0.5 * Do; // Slide 64: R = 0.5 * D_o
  const d_m = d_particle_um * 1e-6;

  // Slide 64: Centrifugal terminal velocity v_gh = (v_c^2 * d^2 * rho_b) / (18 * mu * R)
  const vgh_ms = (vIn_actual * vIn_actual * d_m * d_m * rhoP) / (18 * muG * R_orbit);

  // Slide 69: Outer-vortex efficiency formulas (laminar eta_t & turbulent eta_r)
  const eta_vortex_raw = (Ne * Math.PI * vIn_actual * d_m * d_m * rhoP) / (9 * b * muG);
  const eta_laminar = Math.min(1, Math.max(0, eta_vortex_raw)) * 100;
  const eta_turbulent = (1 - Math.exp(-Math.max(0, eta_vortex_raw))) * 100;

  // Slide 70 (Lapple cut diameter d_50): sqrt[ 9 * mu * B_c / (2 * pi * n * v_c * (rho_b - rho_k)) ]
  const d50_m = Math.sqrt((9 * muG * b) / (2 * Math.PI * Ne * vIn_actual * Math.max(100, rhoP - rhoG)));
  const d50_um = d50_m * 1e6;

  // Lapple collection efficiency for target particle size d_p (Slide 70)
  const eta_d = (1 / (1 + Math.pow(d50_um / d_particle_um, 2))) * 100;

  // Slide 86 & 90 Pressure drop:
  // In network: dP = K * (v_i^2 / 2) * rho_k
  // Discharging directly to atmosphere (open): dP_open = dP + (v_o^2 / 2) * rho_k * (D_o / D)^4
  const dP_Pa = K_zeta * ((vIn_actual * vIn_actual) / 2) * rhoG;
  const dP_open_Pa = dP_Pa + ((v_outlet * v_outlet) / 2) * rhoG * Math.pow(Do / D, 4);

  const needsParallelWarning = Q_m3h > 20000 && N_parallel === 1;
  const checkTemp = T_C <= 370;

  const checks = [
    {
      name: 'Vận tốc khí cửa vào (v_c)',
      calc: `${fmtNum(vIn_actual, 2)} m/s${N_parallel > 1 ? ` (${N_parallel} xyclon //)` : ''}`,
      limit: '12,0 – 22,0 m/s',
      pass: vIn_actual >= 12 && vIn_actual <= 22 && !needsParallelWarning,
      note: needsParallelWarning
        ? 'Theo slide 93: Q > 20.000 m³/h nên ghép nhiều Xyclon song song (N ≥ 2)'
        : 'Vận tốc nhỏ lực ly tâm yếu; quá lớn gây cuốn bụi ngược & hao điện quạt'
    },
    {
      name: 'Tổn thất áp suất qua Xyclon (ΔP)',
      calc: `${fmtNum(dP_Pa, 0)} Pa (${fmtNum(dP_Pa / 9.81, 1)} mmH₂O)`,
      limit: '400 – 1.850 Pa (5–25 cmH₂O)',
      pass: dP_Pa >= 400 && dP_Pa <= 2500,
      note: `Nếu xả tự do không qua mạng lưới (mục 3.2.2.5): ΔP_tổng ≈ ${fmtNum(dP_open_Pa, 0)} Pa`
    },
    {
      name: `Hiệu suất tách hạt d = ${fmtNum(d_particle_um, 0)} μm`,
      calc: `Lapple: ${fmtNum(eta_d, 1)}% (d₅₀ = ${fmtNum(d50_um, 2)} μm)`,
      limit: `≥ 80% • Rối xoáy: ${fmtNum(eta_turbulent, 1)}%`,
      pass: eta_d >= 80 && checkTemp,
      note: !checkTemp
        ? 'Nhiệt độ > 370°C làm tăng độ nhớt khí và giảm hiệu suất tách bụi (Slide 94)'
        : eta_d >= 80
          ? `Chảy tầng xoáy η_t = ${fmtNum(eta_laminar, 1)}% • Nhiệt độ ${fmtNum(T_C, 0)}°C ≤ 370°C`
          : 'Hạt quá mịn cho Xyclon đơn; cân nhắc ghép chùm / song song hoặc lọc túi vải'
    }
  ];

  const katexSteps = [
    `\\text{1. Thông số khí ở } ${fmtTex(T_C, 0)}^\\circ\\text{C}: \\rho_k = ${fmtTex(rhoG, 3)}\\text{ kg/m}^3,\\; \\mu = ${fmtTex(muG * 1e5, 2)}\\times 10^{-5}\\text{ Pa}\\cdot\\text{s}${N_parallel > 1 ? `,\\; Q_1 = \\frac{${fmtTex(Q_m3h, 0)}}{${N_parallel}} = ${fmtTex(Q_m3h / N_parallel, 0)}\\text{ m}^3\\text{/h}` : ''}`,
    `\\text{2. Đường kính thân Xyclon: } D_c = \\sqrt{\\frac{Q_1}{v_c \\cdot ${fmtTex(areaCoef, 3)}}} = ${fmtTex(D_calc * 1000, 0)}\\text{ mm} \\Rightarrow \\mathbf{D_c = ${D_mm}\\text{ mm}}`,
    `\\text{3. Kích thước (Slide 59): } H_c\\times B_c = ${fmtTex(a * 1000, 0)}\\times ${fmtTex(b * 1000, 0)}\\text{ mm},\\; D_e = ${fmtTex(Do * 1000, 0)}\\text{ mm},\\; S_c = ${fmtTex(Sc * 1000, 0)}\\text{ mm},\\; L_c = ${fmtTex(H_cyl, 2)}\\text{ m},\\; Z_c = ${fmtTex(H_cone, 2)}\\text{ m}`,
    `\\text{4. Đường kính cắt } d_{50} \\text{ (} n=${fmtTex(Ne, 1)} \\text{ vòng): } d_{50} = \\sqrt{\\frac{9\\mu B_c}{2\\pi n v_c(\\rho_b - \\rho_k)}} = \\mathbf{${fmtTex(d50_um, 2)}\\;\\mu\\text{m}} \\Rightarrow \\eta(${fmtTex(d_particle_um, 0)}\\mu\\text{m}) = \\frac{1}{1+(d_{50}/d)^2} = \\mathbf{${fmtTex(eta_d, 1)}\\%}`,
    `\\text{5. Mô hình xoáy ốc \\& Lắng ly tâm: } v_{gh} = \\frac{v_c^2 d^2 \\rho_b}{18\\mu R} = ${fmtTex(vgh_ms, 3)}\\text{ m/s} \\Rightarrow \\eta_t = \\mathbf{${fmtTex(eta_laminar, 1)}\\%},\\; \\eta_r = 1 - e^{-\\eta_t} = \\mathbf{${fmtTex(eta_turbulent, 1)}\\%}`,
    `\\text{6. Tổn thất áp suất (} K=${fmtTex(K_zeta, 1)} \\text{): } \\Delta P = K\\frac{v_c^2}{2}\\rho_k = \\mathbf{${fmtTex(dP_Pa, 0)}\\text{ Pa}}\\; (\\Delta P_{\\text{tự do}} \\approx ${fmtTex(dP_open_Pa, 0)}\\text{ Pa})`
  ];

  return {
    unitType: 'cyclone',
    Q_m3h,
    Q_unit_m3s,
    N_parallel,
    T_C,
    rhoP,
    rhoG,
    muG,
    Ne,
    K_zeta,
    D_mm,
    D,
    a,
    b,
    Do,
    Sc,
    H_cyl,
    H_cone,
    H_total,
    vIn_actual,
    v_outlet,
    vgh_ms,
    d50_um,
    d_particle_um,
    eta_d,
    eta_laminar,
    eta_turbulent,
    dP_Pa,
    dP_open_Pa,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Packed-Bed Absorption Tower (Tháp hấp thụ đệm — APCD317 / MPEP327).
 */
export function solveAbsorber(params) {
  const Q_m3h = Math.max(100, Number(params.Q_m3h) || 6000);
  const Q_m3s = Q_m3h / 3600;
  const C_in = Math.max(10, Number(params.C_in) || 1200); // mg/Nm3
  const C_out = Math.max(1, Number(params.C_out) || 150); // mg/Nm3
  const w_gas = Math.max(0.4, Number(params.w_gas) || 1.1); // superficial gas velocity m/s
  const HTU = Math.max(0.2, Number(params.HTU) || 0.65); // height of transfer unit (m)
  const L_G = Math.max(0.5, Number(params.L_G) || 2.5); // L liquid / m3 gas
  const qcvnLimit = Number(params.qcvnLimit) || 500; // e.g. QCVN 19 SO2 = 500 mg/Nm3

  const eff = ((C_in - C_out) / C_in) * 100;
  const F_cross = Q_m3s / w_gas;
  const D_calc = Math.sqrt((4 * F_cross) / Math.PI);
  const D = Math.max(0.4, Math.ceil(D_calc * 10) / 10);
  const F_actual = (Math.PI * D * D) / 4;
  const w_actual = Q_m3s / F_actual;

  const NTU = C_out < C_in ? Math.log(C_in / C_out) : 0;
  const H_pack = Math.max(0.8, Math.ceil((NTU * HTU) * 10) / 10);
  const H_total = H_pack + 1.8; // sump + distributor + demister
  const Q_liq_m3h = (Q_m3h * L_G) / 1000;
  const dP_Pa = H_pack * 450 + 250; // approx packed bed + demister

  const checks = [
    {
      name: 'Vận tốc khí bề mặt tháp (w_k)',
      calc: `${fmtNum(w_actual, 2)} m/s (D = ${fmtNum(D, 1)} m)`,
      limit: '0,80 – 1,60 m/s',
      pass: w_actual >= 0.7 && w_actual <= 1.7,
      note: 'Đảm bảo dưới vận tốc sặc (flooding) của tháp đệm'
    },
    {
      name: 'Chiều cao lớp vật liệu đệm (H_đệm)',
      calc: `${fmtNum(H_pack, 2)} m (NTU = ${fmtNum(NTU, 2)})`,
      limit: '1,0 – 4,5 m',
      pass: H_pack >= 0.8 && H_pack <= 4.5,
      note: 'Nếu > 3m nên chia thành 2 tầng đệm có bộ phân phối lại lỏng'
    },
    {
      name: 'Nồng độ khí sau xử lý (QCVN 19)',
      calc: `${fmtNum(C_out, 0)} mg/Nm³ (Hiệu suất ${fmtNum(eff, 1)}%)`,
      limit: `C_ra < C_vào và ≤ ${fmtNum(qcvnLimit, 0)} mg/Nm³`,
      pass: C_out < C_in && C_out <= qcvnLimit,
      note: C_out >= C_in ? 'Nồng độ đầu ra phải nhỏ hơn nồng độ đầu vào' : C_out <= qcvnLimit ? 'Đạt chuẩn khí thải công nghiệp' : 'Vượt quy chuẩn; cần giảm C_out mục tiêu'
    }
  ];

  const katexSteps = [
    `\\text{1. Hiệu suất xử lý yêu cầu: } E = \\frac{${fmtTex(C_in, 0)} - ${fmtTex(C_out, 0)}}{${fmtTex(C_in, 0)}} = \\mathbf{${fmtTex(eff, 1)}\\%}`,
    `\\text{2. Đường kính tháp đệm: } D = \\sqrt{\\frac{4 Q}{\\pi w_k}} = ${fmtTex(D_calc, 2)}\\text{ m} \\Rightarrow \\mathbf{D = ${fmtTex(D, 1)}\\text{ m}}\\; (w_{\\text{thực}} = ${fmtTex(w_actual, 2)}\\text{ m/s})`,
    `\\text{3. Số đơn vị truyền khối, chiều cao đệm: } NTU = \\ln\\frac{C_{\\text{vào}}}{C_{\\text{ra}}} = ${fmtTex(NTU, 2)} \\Rightarrow H_{\\text{đệm}} = NTU \\cdot HTU = \\mathbf{${fmtTex(H_pack, 2)}\\text{ m}}`,
    `\\text{4. Lưu lượng dung dịch tưới: } Q_L = Q_k \\cdot (L/G) = \\mathbf{${fmtTex(Q_liq_m3h, 2)}\\text{ m}^3\\text{/h}},\\; H_{\\text{tháp}} \\approx ${fmtTex(H_total, 2)}\\text{ m}`
  ];

  return {
    unitType: 'absorber',
    Q_m3h,
    C_in,
    C_out,
    eff,
    D,
    H_pack,
    H_total,
    w_actual,
    NTU,
    Q_liq_m3h,
    dP_Pa,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Sanitary Landfill Sizing & Leachate Estimation (EV238 / MPSW228).
 */
export function solveLandfill(params) {
  const M_ton_day = Math.max(1, Number(params.M_ton_day) || 80); // tons/day
  const years = Math.max(1, Number(params.years) || 15);
  const density = Math.max(0.5, Number(params.density) || 0.80); // tons/m3 compacted
  const soilRatio = Math.max(0.1, Math.min(0.35, Number(params.soilRatio) || 0.20)); // daily/intermediate cover
  const H_fill = Math.max(4, Number(params.H_fill) || 12); // m
  const rain_mm_yr = Math.max(200, Number(params.rain_mm_yr) || 1800);
  const infilCoef = Math.max(0.1, Math.min(0.6, Number(params.infilCoef) || 0.30));

  const M_total_ton = M_ton_day * 365 * years;
  const V_waste = M_total_ton / density;
  const V_total = V_waste * (1 + soilRatio);
  const Area_m2 = V_total / H_fill;
  const Area_ha = Area_m2 / 10000;
  const sideSquare = Math.sqrt(Area_m2);

  // Leachate estimation: Q = C * Rain(m/yr) * Area(m2) / 365
  const Q_leachate_day = (infilCoef * (rain_mm_yr / 1000) * Area_m2) / 365;

  const checks = [
    {
      name: 'Thời gian sử dụng ô chôn lấp',
      calc: `${fmtNum(years, 0)} năm (${fmtNum(M_total_ton, 0)} tấn rác)`,
      limit: '10 – 25 năm',
      pass: years >= 10 && years <= 25,
      note: 'Đạt tuổi thọ quy hoạch bãi chôn lấp hợp vệ sinh'
    },
    {
      name: 'Chiều cao đắp rác (H_rác)',
      calc: `${fmtNum(H_fill, 1)} m`,
      limit: '8,0 – 20,0 m',
      pass: H_fill >= 8 && H_fill <= 20,
      note: 'Đảm bảo ổn định mái dốc taluy (1:3) & thu khí gas'
    },
    {
      name: 'Lưu lượng nước rỉ rác cần xử lý',
      calc: `${fmtNum(Q_leachate_day, 1)} m³/ngày`,
      limit: `Hệ số thấm C = ${fmtNum(infilCoef, 2)}`,
      pass: true,
      note: 'Dùng giá trị này làm đầu vào cho trạm xử lý nước rỉ rác'
    }
  ];

  const katexSteps = [
    `\\text{1. Tổng khối lượng rác tiếp nhận } (${years}\\text{ năm}): M = ${fmtTex(M_ton_day, 0)} \\cdot 365 \\cdot ${years} = \\mathbf{${fmtTex(M_total_ton, 0)}\\text{ tấn}}`,
    `\\text{2. Thể tích rác + đất phủ } (${fmtTex(soilRatio * 100, 0)}\\%): V = \\frac{M}{\\gamma}(1 + ${fmtTex(soilRatio, 2)}) = \\mathbf{${fmtTex(V_total, 0)}\\text{ m}^3}`,
    `\\text{3. Diện tích chôn lấp } (H = ${fmtTex(H_fill, 1)}\\text{ m}): F = \\frac{V}{H} = ${fmtTex(Area_m2, 0)}\\text{ m}^2 = \\mathbf{${fmtTex(Area_ha, 2)}\\text{ ha}}\\text{ (}\\approx ${fmtTex(sideSquare, 0)}\\times ${fmtTex(sideSquare, 0)}\\text{ m)}`,
    `\\text{4. Lưu lượng nước rỉ rác TB: } Q_{\\text{rỉ}} = \\frac{C \\cdot R_{\\text{mưa}} \\cdot F}{365} = \\mathbf{${fmtTex(Q_leachate_day, 1)}\\text{ m}^3\\text{/ngày}}`
  ];

  return {
    unitType: 'landfill',
    M_ton_day,
    years,
    H_fill,
    V_waste,
    V_total,
    Area_m2,
    Area_ha,
    sideSquare,
    Q_leachate_day,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}
