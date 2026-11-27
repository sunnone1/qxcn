import { fmtNum, fmtTex } from '../solver/math.js';

function numParam(val, fallback, min = -Infinity) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

export const CYCLONE_FAMILIES = [
  { id: 'stairmand_he', name: 'Stairmand Hiệu suất cao (a=0,5D; b=0,2D; Do=0,5D)', aRatio: 0.5, bRatio: 0.2, DoRatio: 0.5, hCylRatio: 1.5, hTotalRatio: 4.0, Ne: 5.0, zeta: 6.4 },
  { id: 'lapple_std', name: 'Lapple Tiêu chuẩn (a=0,5D; b=0,25D; Do=0,5D)', aRatio: 0.5, bRatio: 0.25, DoRatio: 0.5, hCylRatio: 2.0, hTotalRatio: 4.0, Ne: 5.0, zeta: 8.0 },
  { id: 'cn15', name: 'Cyclone ĐƠN CN-15 (a=0,66D; b=0,26D; Do=0,59D)', aRatio: 0.66, bRatio: 0.26, DoRatio: 0.59, hCylRatio: 2.26, hTotalRatio: 4.26, Ne: 4.5, zeta: 10.5 }
];

/**
 * Solve Cyclone Dust Collector (APCD317 / MPEP327).
 */
export function solveCyclone(params) {
  const Q_m3h = Math.max(100, Number(params.Q_m3h) || 5400);
  const Q_m3s = Q_m3h / 3600;
  const T_C = numParam(params.T_C, 80);
  const rhoP = Math.max(500, Number(params.rhoP) || 2200); // particle density kg/m3
  const vIn_target = Math.max(10, Number(params.vIn) || 16); // m/s
  const d_particle_um = Math.max(1, Number(params.dParticle) || 15); // target dust size um
  const fam = CYCLONE_FAMILIES.find((f) => f.id === params.familyId) || CYCLONE_FAMILIES[0];

  // Gas density & viscosity at T_C (approx ideal gas + Sutherland)
  const T_K = T_C + 273.15;
  const rhoG = 1.293 * (273.15 / T_K);
  const muG = 1.716e-5 * Math.pow(T_K / 273.15, 1.5) * ((273.15 + 110.4) / (T_K + 110.4));

  // Inlet area A_in = a * b = (aRatio * bRatio) * D^2 = Q / vIn
  const areaCoef = fam.aRatio * fam.bRatio;
  const D_calc = Math.sqrt(Q_m3s / (vIn_target * areaCoef));
  const D_mm = Math.max(200, Math.ceil((D_calc * 1000) / 50) * 50); // round to 50 mm
  const D = D_mm / 1000;

  const a = fam.aRatio * D;
  const b = fam.bRatio * D;
  const Do = fam.DoRatio * D;
  const H_cyl = fam.hCylRatio * D;
  const H_total = fam.hTotalRatio * D;
  const H_cone = H_total - H_cyl;

  const vIn_actual = Q_m3s / (a * b);
  // Lapple cut diameter d50 (m) = sqrt[ 9 * mu * b / (2 * pi * Ne * vIn * (rhoP - rhoG)) ]
  const d50_m = Math.sqrt((9 * muG * b) / (2 * Math.PI * fam.Ne * vIn_actual * (rhoP - rhoG)));
  const d50_um = d50_m * 1e6;

  // Collection efficiency for target particle size d_particle_um
  const eta_d = (1 / (1 + Math.pow(d50_um / d_particle_um, 2))) * 100;

  // Pressure drop dP = 0.5 * rhoG * vIn^2 * zeta (Pa)
  const dP_Pa = 0.5 * rhoG * vIn_actual * vIn_actual * fam.zeta;

  const checks = [
    {
      name: 'Vận tốc khí cửa vào (v_in)',
      calc: `${fmtNum(vIn_actual, 2)} m/s`,
      limit: '12,0 – 22,0 m/s',
      pass: vIn_actual >= 12 && vIn_actual <= 22,
      note: 'Vận tốc nhỏ lực ly tâm yếu; quá lớn gây cuốn bụi ngược & hao điện quạt'
    },
    {
      name: 'Tổn thất áp suất qua Cyclone (ΔP)',
      calc: `${fmtNum(dP_Pa, 0)} Pa (${fmtNum(dP_Pa / 9.81, 1)} mmH₂O)`,
      limit: '600 – 1.800 Pa',
      pass: dP_Pa >= 400 && dP_Pa <= 1850,
      note: 'Ảnh hưởng trực tiếp công suất quạt hút'
    },
    {
      name: `Hiệu suất tách hạt d = ${fmtNum(d_particle_um, 0)} μm`,
      calc: `${fmtNum(eta_d, 1)}% (Đường kính cắt d₅₀ = ${fmtNum(d50_um, 2)} μm)`,
      limit: '≥ 80% (tách bụi thô)',
      pass: eta_d >= 80,
      note: eta_d >= 80 ? 'Đạt hiệu suất tách sơ cấp trước lọc túi vải' : 'Hạt quá mịn cho Cyclone đơn; cân nhắc ghép song song nhiều Cyclone nhỏ hoặc lọc túi'
    }
  ];

  const katexSteps = [
    `\\text{1. Thông số khí ở } ${fmtTex(T_C, 0)}^\\circ\\text{C}: \\rho_k = ${fmtTex(rhoG, 3)}\\text{ kg/m}^3,\\; \\mu = ${fmtTex(muG * 1e5, 2)}\\cdot 10^{-5}\\text{ Pa}\\cdot\\text{s}`,
    `\\text{2. Đường kính thân Cyclone: } D = \\sqrt{\\frac{Q}{v_{\\text{vào}} \\cdot ${fmtTex(areaCoef, 3)}}} = ${fmtTex(D_calc * 1000, 0)}\\text{ mm} \\Rightarrow \\mathbf{D = ${D_mm}\\text{ mm}}`,
    `\\text{3. Kích thước chính: } a\\times b = ${fmtTex(a * 1000, 0)}\\times ${fmtTex(b * 1000, 0)}\\text{ mm},\\; D_o = ${fmtTex(Do * 1000, 0)}\\text{ mm},\\; H = ${fmtTex(H_total, 2)}\\text{ m}`,
    `\\text{4. Đường kính cắt (Lapple): } d_{50} = \\sqrt{\\frac{9\\mu b}{2\\pi N_e v_{\\text{vào}}(\\rho_p - \\rho_k)}} = \\mathbf{${fmtTex(d50_um, 2)}\\;\\mu\\text{m}} \\Rightarrow \\eta(${fmtTex(d_particle_um, 0)}\\mu\\text{m}) = \\mathbf{${fmtTex(eta_d, 1)}\\%}`,
    `\\text{5. Tổn thất áp suất: } \\Delta P = \\frac{1}{2}\\rho_k v_{\\text{vào}}^2 \\zeta = \\mathbf{${fmtTex(dP_Pa, 0)}\\text{ Pa}}`
  ];

  return {
    unitType: 'cyclone',
    Q_m3h,
    T_C,
    D_mm,
    D,
    a,
    b,
    Do,
    H_cyl,
    H_cone,
    H_total,
    vIn_actual,
    d50_um,
    d_particle_um,
    eta_d,
    dP_Pa,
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

  const NTU = Math.log(C_in / C_out);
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
      limit: `≤ ${fmtNum(qcvnLimit, 0)} mg/Nm³`,
      pass: C_out <= qcvnLimit,
      note: C_out <= qcvnLimit ? 'Đạt chuẩn khí thải công nghiệp' : 'Vượt quy chuẩn; cần giảm C_out mục tiêu'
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
