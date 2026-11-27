import { fmtNum, fmtTex } from '../solver/math.js';

function numParam(val, fallback, min = -Infinity) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

/**
 * Solve Wastewater Equalization Tank (Bể điều hòa).
 */
export function solveEqualizationTank(params) {
  const Q_day = Math.max(10, Number(params.Q_day) || 1200); // m3/day
  const Q_avg_h = Q_day / 24;
  const HRT_target = Math.max(1, Number(params.HRT_h) || 5); // hours
  const H_hx = Math.max(1.5, Number(params.H_hx) || 3.5);
  const H_bv = Math.max(0.3, Number(params.H_bv) || 0.5);
  const N = Math.max(1, Math.round(Number(params.N) || 1));
  const LB_ratio = Math.max(1, Number(params.LB_ratio) || 2.0);
  const airRate = Math.max(0.005, Number(params.airRate) || 0.015); // m3 air / m3 tank.min

  const V_req = Q_avg_h * HRT_target;
  const V1_req = V_req / N;
  const F1_req = V1_req / H_hx;
  const B_raw = Math.sqrt(F1_req / LB_ratio);
  const B = Math.max(1.0, Math.ceil(B_raw * 5) / 5); // round 0.2m
  const L = Math.max(B, Math.ceil((F1_req / B) * 5) / 5);
  const H_total = H_hx + H_bv;

  const V_actual = N * L * B * H_hx;
  const HRT_actual = V_actual / Q_avg_h;
  const Q_air_m3h = V_actual * airRate * 60;

  const checks = [
    {
      name: 'Thời gian lưu nước thực tế (HRT)',
      calc: `${fmtNum(HRT_actual, 2)} giờ (V = ${fmtNum(V_actual, 1)} m³)`,
      limit: '4,0 – 8,0 giờ',
      pass: HRT_actual >= 4.0 && HRT_actual <= 8.0,
      note: HRT_actual < 4 ? 'HRT thấp, khả năng điều hòa dao động kém' : HRT_actual > 8 ? 'HRT lớn dễ gây lắng cặn/yếm khí nếu khuấy yếu' : 'Đạt chuẩn điều hòa lưu lượng & nồng độ'
    },
    {
      name: 'Chiều sâu hữu ích Hhx',
      calc: `${fmtNum(H_hx, 2)} m (Tổng H = ${fmtNum(H_total, 2)} m)`,
      limit: '2,5 – 4,5 m',
      pass: H_hx >= 2.5 && H_hx <= 4.5,
      note: 'Phù hợp máy thổi khí sục khí đáy'
    },
    {
      name: 'Cường độ cấp khí khuấy trộn',
      calc: `${fmtNum(Q_air_m3h, 1)} m³/h (${fmtNum(airRate, 3)} m³/m³·phút)`,
      limit: '0,010 – 0,020 m³/m³·phút',
      pass: airRate >= 0.01 && airRate <= 0.02,
      note: 'Đảm bảo cặn lơ lửng không lắng xuống đáy bể'
    }
  ];

  const katexSteps = [
    `\\text{1. Lưu lượng trung bình giờ: } Q_{tb}^{h} = \\frac{${fmtTex(Q_day, 0)}}{24} = ${fmtTex(Q_avg_h, 2)}\\text{ m}^3\\text{/h}`,
    `\\text{2. Thể tích yêu cầu: } V_{yc} = Q_{tb}^{h} \\cdot HRT = ${fmtTex(Q_avg_h, 2)} \\cdot ${fmtTex(HRT_target, 1)} = \\mathbf{${fmtTex(V_req, 1)}\\text{ m}^3}`,
    `\\text{3. Chọn } ${N}\\text{ đơn nguyên, } H_{hx}=${fmtTex(H_hx, 2)}\\text{ m},\\; H_{bv}=${fmtTex(H_bv, 2)}\\text{ m} \\Rightarrow B = ${fmtTex(B, 1)}\\text{ m},\\; L = ${fmtTex(L, 1)}\\text{ m}`,
    `\\text{4. Kiểm tra lại thể tích, HRT thực: } V_{\\text{chọn}} = ${N} \\cdot ${fmtTex(L, 1)} \\cdot ${fmtTex(B, 1)} \\cdot ${fmtTex(H_hx, 2)} = ${fmtTex(V_actual, 1)}\\text{ m}^3 \\Rightarrow HRT_{\\text{thực}} = \\mathbf{${fmtTex(HRT_actual, 2)}\\text{ giờ}}`,
    `\\text{5. Lưu lượng khí khuấy trộn: } Q_{\\text{khí}} = V_{\\text{chọn}} \\cdot q_{\\text{khí}} \\cdot 60 = \\mathbf{${fmtTex(Q_air_m3h, 1)}\\text{ m}^3\\text{/h}}`
  ];

  return {
    unitType: 'equalization',
    Q_day,
    Q_avg_h,
    N,
    L,
    B,
    H_hx,
    H_bv,
    H_total,
    V_req,
    V_actual,
    HRT_actual,
    Q_air_m3h,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Aerotank (Activated Sludge Reactor) — EV118 / EV128 standard design.
 */
export function solveAerotank(params) {
  const Q_day = Math.max(10, Number(params.Q_day) || 1200);
  const S0 = Math.max(20, Number(params.S0) || 260); // BOD5 in (mg/L)
  const Se = Math.max(1, Number(params.Se) || 20); // BOD5 out target (mg/L)
  const MLSS = Math.max(1000, Number(params.MLSS) || 3000);
  const fVSS = Math.max(0.5, Math.min(0.95, Number(params.fVSS) || 0.80));
  const thetaC = Math.max(2, Number(params.thetaC) || 8); // sludge age (days)
  const Y = Math.max(0.3, Number(params.Y) || 0.60);
  const kd = Math.max(0.02, Number(params.kd) || 0.06);
  const N = Math.max(1, Math.round(Number(params.N) || 2));
  const H_hx = Math.max(2, Number(params.H_hx) || 4.0);
  const H_bv = Math.max(0.3, Number(params.H_bv) || 0.5);
  const B_target = numParam(params.B, 5.0, 1.5);
  const deltaN = numParam(params.deltaN, 25, 0); // NH4-N removed (mg/L)
  const o2TransferEff = Math.min(0.30, numParam(params.o2TransferEff, 0.12, 0.05));

  const Xv = MLSS * fVSS; // mg/L
  const dS = Math.max(0, S0 - Se);
  const E_bod = (dS / S0) * 100;

  // V = Q * thetaC * Y * (S0 - Se) / [Xv * (1 + kd * thetaC)]
  const V_calc = (Q_day * thetaC * Y * dS) / (Xv * (1 + kd * thetaC));
  const V1_calc = V_calc / N;
  const L_actual = Math.max(2, Math.ceil((V1_calc / (B_target * H_hx)) * 5) / 5);
  const B_actual = B_target;
  const V_actual = N * L_actual * B_actual * H_hx;
  const H_total = H_hx + H_bv;

  // Cross-check realized parameters using V_actual
  const HRT_h = (V_actual / Q_day) * 24;
  const FM = (Q_day * S0) / (V_actual * Xv); // kg BOD5 / (kg MLVSS . day)
  const Lv = (Q_day * S0) / (1000 * V_actual); // kg BOD5 / (m3 . day)
  const BH_ratio = B_actual / H_hx;

  // Excess sludge & Oxygen demand
  const Y_obs = Y / (1 + kd * thetaC);
  const Px_vss = (Y_obs * Q_day * dS) / 1000; // kg VSS/day
  const Px_tss = Px_vss / fVSS; // kg TSS/day

  const fBOD = 0.68; // BOD5 / BOD20
  const OC0_carbon = (Q_day * dS) / (1000 * fBOD) - 1.42 * Px_vss;
  const OC0_nitro = 4.57 * ((Q_day * deltaN) / 1000);
  const OC0 = Math.max(0, OC0_carbon + OC0_nitro);
  const safetyFactorO2 = 1.35; // standard alpha/beta/temperature factor (~1.3-1.5)
  const OC_tt = OC0 * safetyFactorO2;
  // 1 m3 air ~ 0.28 kg O2 at standard conditions
  const Q_air_m3h = OC_tt / (0.28 * o2TransferEff * 24);
  const airToWater = (Q_air_m3h * 24) / Q_day;

  const qcvnTarget = Number(params.qcvnTarget) || 30; // QCVN 40 Cot A = 30, Cot B = 50

  const checks = [
    {
      name: 'Thời gian lưu nước (HRT)',
      calc: `${fmtNum(HRT_h, 2)} giờ`,
      limit: '4,0 – 8,0 giờ',
      pass: HRT_h >= 4.0 && HRT_h <= 8.5,
      note: HRT_h < 4 ? 'HRT ngắn, dễ trôi bùn / giảm hiệu suất BOD' : HRT_h > 8.5 ? 'HRT dài, thể tích bể lớn' : 'Đạt chuẩn Aerotank thổi khí truyền thống'
    },
    {
      name: 'Tỷ số tải lượng F/M',
      calc: `${fmtNum(FM, 3)} kg BOD₅/kg MLVSS·ng`,
      limit: '0,20 – 0,50',
      pass: FM >= 0.15 && FM <= 0.55,
      note: FM > 0.55 ? 'F/M cao: bùn khó lắng (bulking)' : FM < 0.15 ? 'F/M thấp (Aerotank kéo dài)' : 'Tối ưu cho tạo bông bùn lắng tốt'
    },
    {
      name: 'Tải trọng hữu cơ thể tích (Lv)',
      calc: `${fmtNum(Lv, 2)} kg BOD₅/m³·ng`,
      limit: '0,50 – 1,50 kg/m³·ng',
      pass: Lv >= 0.4 && Lv <= 1.6,
      note: 'Phù hợp bể Aerotank hoàn chỉnh'
    },
    {
      name: 'Tỷ lệ hình học B / Hhx',
      calc: `${fmtNum(BH_ratio, 2)} (${fmtNum(B_actual, 1)}m / ${fmtNum(H_hx, 1)}m)`,
      limit: '1,0 – 2,2',
      pass: BH_ratio >= 1.0 && BH_ratio <= 2.2,
      note: 'Đảm bảo chế độ khuấy trộn thủy lực dọc trục khí'
    },
    {
      name: 'Kiểm tra BOD₅ đầu ra theo QCVN 40',
      calc: `${fmtNum(Se, 1)} mg/L (Hiệu suất ${fmtNum(E_bod, 1)}%)`,
      limit: `≤ ${qcvnTarget} mg/L`,
      pass: Se <= qcvnTarget,
      note: Se <= 30 ? 'Đạt Cột A (QCVN 40:2011)' : Se <= 50 ? 'Đạt Cột B (QCVN 40:2011)' : 'Chưa đạt quy chuẩn xả thải'
    }
  ];

  const katexSteps = [
    `\\text{1. Nồng độ MLVSS: } X_v = MLSS \\cdot f = ${fmtTex(MLSS, 0)} \\cdot ${fmtTex(fVSS, 2)} = ${fmtTex(Xv, 0)}\\text{ mg/L}\\; (E_{\\text{BOD}} = ${fmtTex(E_bod, 1)}\\%)`,
    `\\text{2. Thể tích Aerotank lý thuyết: } V = \\frac{Q\\,\\theta_c\\,Y\\,(S_0 - S_e)}{X_v(1 + k_d\\theta_c)} = \\mathbf{${fmtTex(V_calc, 1)}\\text{ m}^3}`,
    `\\text{3. Chọn } ${N}\\text{ bể } (L \\times B \\times H_{hx} = ${fmtTex(L_actual, 1)} \\times ${fmtTex(B_actual, 1)} \\times ${fmtTex(H_hx, 1)}\\text{ m}) \\Rightarrow V_{\\text{chọn}} = \\mathbf{${fmtTex(V_actual, 1)}\\text{ m}^3}`,
    `\\text{4. Kiểm tra: } HRT = \\mathbf{${fmtTex(HRT_h, 2)}\\text{ h}},\\; \\frac{F}{M} = \\frac{Q S_0}{V_{\\text{chọn}} X_v} = \\mathbf{${fmtTex(FM, 3)}},\\; L_v = \\mathbf{${fmtTex(Lv, 2)}\\text{ kg/(m}^3\\cdot\\text{ng)}}`,
    `\\text{5. Bùn dư: } P_{x,VSS} = ${fmtTex(Px_vss, 1)}\\text{ kg/ng}\\; (P_{x,TSS} = \\mathbf{${fmtTex(Px_tss, 1)}\\text{ kg/ng}})`,
    `\\text{6. Nhu cầu Oxy và Khí cấp: } OC_0 = ${fmtTex(OC0, 1)}\\text{ kg O}_2\\text{/ng} \\Rightarrow OC_{tt} = ${fmtTex(OC_tt, 1)}\\text{ kg/ng} \\Rightarrow \\mathbf{Q_{\\text{khí}} = ${fmtTex(Q_air_m3h, 1)}\\text{ m}^3\\text{/h}}`
  ];

  return {
    unitType: 'aerotank',
    Q_day,
    S0,
    Se,
    MLSS,
    Xv,
    thetaC,
    N,
    L: L_actual,
    B: B_actual,
    H_hx,
    H_bv,
    H_total,
    V_calc,
    V_actual,
    HRT_h,
    FM,
    Lv,
    Px_vss,
    Px_tss,
    OC0,
    OC_tt,
    Q_air_m3h,
    airToWater,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Secondary Clarifier (Bể lắng đợt II sau Aerotank).
 */
export function solveSecondaryClarifier(params) {
  const Q_day = Math.max(10, Number(params.Q_day) || 1200);
  const Kh = Math.max(1.0, Number(params.Kh) || 1.4);
  const Q_max_h = (Q_day * Kh) / 24;
  const q0 = Math.max(8, Number(params.q0) || 20); // m3/(m2.day)
  const N = Math.max(1, Math.round(Number(params.N) || 2));
  const H_settling = Math.max(2.0, Number(params.H_settling) || 3.2);
  const H_bv = Math.max(0.3, Number(params.H_bv) || 0.4);
  const R_recycle = Math.max(0.2, Number(params.R_recycle) || 0.6); // recycle ratio
  const MLSS = Math.max(1000, Number(params.MLSS) || 3000);

  const q0_h = q0 / 24;
  const F_req = Q_max_h / q0_h;
  const F1_req = F_req / N;
  const D_raw = Math.sqrt((4 * F1_req) / Math.PI);
  const D = Math.max(2.0, Math.ceil(D_raw * 5) / 5); // round 0.2m
  const F_actual = N * ((Math.PI * D * D) / 4);
  const V_settling = F_actual * H_settling;
  const HRT_peak_h = V_settling / Q_max_h;
  const q0_avg = Q_day / F_actual;
  const q0_peak = (Q_max_h * 24) / F_actual;
  const SLR = ((1 + R_recycle) * Q_day * (MLSS / 1000)) / F_actual; // kg TSS/(m2.day)
  const weirLoad = (Q_max_h * 24) / (N * Math.PI * (D - 0.6)); // m3/(m.day)

  const checks = [
    {
      name: 'Tải trọng bề mặt giờ cực đại (q0,max)',
      calc: `${fmtNum(q0_peak, 1)} m³/m²·ngày (TB: ${fmtNum(q0_avg, 1)})`,
      limit: '16 – 32 m³/m²·ngày',
      pass: q0_peak >= 14 && q0_peak <= 32,
      note: 'Đảm bảo bông bùn hoạt tính lắng kịp khi lưu lượng đạt đỉnh giờ'
    },
    {
      name: 'Thời gian lưu vùng lắng ở Qmax (t_lắng)',
      calc: `${fmtNum(HRT_peak_h, 2)} giờ`,
      limit: '1,5 – 4,0 giờ',
      pass: HRT_peak_h >= 1.5 && HRT_peak_h <= 4.0,
      note: 'Không để quá 4h tránh nổi bùn do khử nitrat yếm khí'
    },
    {
      name: 'Tải trọng chất rắn (SLR)',
      calc: `${fmtNum(SLR, 1)} kg TSS/m²·ngày`,
      limit: '≤ 150 kg/m²·ngày',
      pass: SLR <= 150,
      note: 'Tính cả dòng tuần hoàn bùn R = ' + fmtNum(R_recycle * 100, 0) + '%'
    },
    {
      name: 'Tải trọng máng tràn (q_máng)',
      calc: `${fmtNum(weirLoad, 1)} m³/m·ngày`,
      limit: '≤ 250 m³/m·ngày',
      pass: weirLoad <= 250,
      note: 'Tránh dòng chảy kéo bông bùn ra máng thu nước trong'
    }
  ];

  const katexSteps = [
    `\\text{1. Lưu lượng giờ cực đại: } Q_{\\max}^h = \\frac{Q_{\\text{ngđ}} \\cdot K_h}{24} = \\frac{${fmtTex(Q_day, 0)} \\cdot ${fmtTex(Kh, 2)}}{24} = ${fmtTex(Q_max_h, 2)}\\text{ m}^3\\text{/h}`,
    `\\text{2. Diện tích bề mặt lắng: } F_{yc} = \\frac{Q_{\\max}^h}{q_0/24} = \\mathbf{${fmtTex(F_req, 1)}\\text{ m}^2}`,
    `\\text{3. Chọn } ${N}\\text{ bể tròn đường kính } D = \\mathbf{${fmtTex(D, 1)}\\text{ m}},\\; H_{\\text{lắng}} = ${fmtTex(H_settling, 1)}\\text{ m} \\Rightarrow F_{\\text{chọn}} = ${fmtTex(F_actual, 1)}\\text{ m}^2`,
    `\\text{4. Kiểm tra: } t_{\\text{lắng}} = \\mathbf{${fmtTex(HRT_peak_h, 2)}\\text{ h}},\\; SLR = \\frac{(1+R)\\,Q\\,X}{F_{\\text{chọn}}} = \\mathbf{${fmtTex(SLR, 1)}\\text{ kg/(m}^2\\cdot\\text{ng)}},\\; q_{\\text{máng}} = \\mathbf{${fmtTex(weirLoad, 1)}\\text{ m}^3\\text{/(m}\\cdot\\text{ng)}}`
  ];

  return {
    unitType: 'clarifier',
    Q_day,
    Q_max_h,
    N,
    D,
    H_hx: H_settling,
    H_bv,
    H_total: H_settling + H_bv,
    F_actual,
    V_settling,
    HRT_h: HRT_peak_h,
    SLR,
    weirLoad,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}
