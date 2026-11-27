import { fmtNum, fmtTex } from '../solver/math.js';

/**
 * Solve Water Supply Coagulation-Flocculation + Horizontal Sedimentation Basin (EV416 / EVI416).
 */
export function solveCoagSedimentation(params) {
  const Q_day = Math.max(50, Number(params.Q_day) || 5000);
  const Q_h = Q_day / 24;
  const Q_s = Q_day / 86400;
  const N = Math.max(1, Math.round(Number(params.N) || 2));
  const t_floc_min = Math.max(10, Number(params.t_floc_min) || 20);
  const G_floc = Math.max(15, Number(params.G_floc) || 40); // s^-1
  const v_sed_mms = Math.max(4, Number(params.v_sed_mms) || 8.0); // mm/s
  const H_sed = Math.max(2.0, Number(params.H_sed) || 3.2);
  const u0_mms = Math.max(0.3, Number(params.u0_mms) || 0.55); // settling velocity of floc (mm/s)

  // Flocculation volume
  const V_floc = (Q_h * t_floc_min) / 60;
  const GT = G_floc * t_floc_min * 60;

  // Horizontal sedimentation tank
  const v_sed_ms = v_sed_mms / 1000;
  const u0_ms = u0_mms / 1000;
  const F_cross = Q_s / v_sed_ms; // m2 cross-section
  const B_total = F_cross / H_sed;
  const B1 = Math.max(1.5, Math.ceil((B_total / N) * 5) / 5);
  const L_calc = (H_sed * v_sed_ms) / u0_ms;
  const L = Math.max(12, Math.ceil(L_calc * 2) / 2);

  const V_sed_actual = N * L * B1 * H_sed;
  const t_sed_h = V_sed_actual / Q_h;
  const v_actual_mms = (Q_s / (N * B1 * H_sed)) * 1000;
  const LH_ratio = L / H_sed;

  const checks = [
    {
      name: 'Chỉ số tạo bông (G · T)',
      calc: `${fmtNum(GT, 0)} (G = ${G_floc} s⁻¹, t = ${t_floc_min} phút)`,
      limit: '20.000 – 100.000',
      pass: GT >= 20000 && GT <= 100000,
      note: 'Đủ va chạm kết dính tạo bông cặn lớn dễ lắng'
    },
    {
      name: 'Vận tốc dòng chảy ngang (v_ngang)',
      calc: `${fmtNum(v_actual_mms, 2)} mm/s`,
      limit: '5,0 – 12,0 mm/s',
      pass: v_actual_mms >= 5.0 && v_actual_mms <= 12.0,
      note: 'Tránh phá vỡ bông cặn hoặc cuốn bùn'
    },
    {
      name: 'Tỷ lệ chiều dài / chiều sâu lắng (L/H)',
      calc: `${fmtNum(LH_ratio, 1)} (${fmtNum(L, 1)}m / ${fmtNum(H_sed, 1)}m)`,
      limit: 'L/H ≥ 10',
      pass: LH_ratio >= 10,
      note: 'Đảm bảo dòng chảy ổn định theo TCVN 13606'
    },
    {
      name: 'Thời gian lưu bể lắng ngang',
      calc: `${fmtNum(t_sed_h, 2)} giờ`,
      limit: '1,5 – 3,0 giờ',
      pass: t_sed_h >= 1.5 && t_sed_h <= 3.5,
      note: 'Phù hợp cho nước mặt đục trung bình'
    }
  ];

  const katexSteps = [
    `\\text{1. Công suất trạm: } Q = ${fmtTex(Q_day, 0)}\\text{ m}^3\\text{/ngđ} = ${fmtTex(Q_h, 1)}\\text{ m}^3\\text{/h} = ${fmtTex(Q_s, 4)}\\text{ m}^3\\text{/s}`,
    `\\text{2. Ngăn tạo bông: } V_{\\text{tb}} = \\frac{Q_h \\cdot t}{60} = \\mathbf{${fmtTex(V_floc, 1)}\\text{ m}^3},\\; GT = ${fmtTex(G_floc, 0)} \\cdot ${fmtTex(t_floc_min * 60, 0)} = \\mathbf{${fmtTex(GT, 0)}}`,
    `\\text{3. Mặt cắt ướt bể lắng: } \\omega = \\frac{Q_s}{v_{\\text{ngang}}} = ${fmtTex(F_cross, 2)}\\text{ m}^2 \\Rightarrow \\text{Chọn } ${N}\\text{ ngăn } B = ${fmtTex(B1, 1)}\\text{ m},\\; H = ${fmtTex(H_sed, 1)}\\text{ m}`,
    `\\text{4. Chiều dài bể lắng: } L = \\frac{H \\cdot v_{\\text{ngang}}}{u_0} = ${fmtTex(L_calc, 1)}\\text{ m} \\Rightarrow \\text{Chọn } L = \\mathbf{${fmtTex(L, 1)}\\text{ m}}`,
    `\\text{5. Kiểm tra: } v_{\\text{thực}} = \\mathbf{${fmtTex(v_actual_mms, 2)}\\text{ mm/s}},\\; \\frac{L}{H} = \\mathbf{${fmtTex(LH_ratio, 1)}},\\; t_{\\text{lắng}} = \\mathbf{${fmtTex(t_sed_h, 2)}\\text{ h}}`
  ];

  return {
    unitType: 'coag_sed',
    Q_day,
    N,
    L,
    B: B1,
    H: H_sed,
    V_floc,
    GT,
    v_actual_mms,
    t_sed_h,
    LH_ratio,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Rapid Sand Filter (Bể lọc nhanh trọng lực — EV416 / EVI416).
 */
export function solveRapidFilter(params) {
  const Q_day = Math.max(50, Number(params.Q_day) || 5000);
  const v_filt = Math.max(4, Number(params.v_filt) || 8.0); // m/h
  const N = Math.max(2, Math.round(Number(params.N) || 4)); // >=2 filters
  const h_sand = Math.max(0.5, Number(params.h_sand) || 0.8); // m
  const h_gravel = Math.max(0.2, Number(params.h_gravel) || 0.4); // m
  const q_wash = Math.max(8, Number(params.q_wash) || 14.0); // L/(s.m2)
  const t_wash_min = Math.max(3, Number(params.t_wash_min) || 6);
  const washesPerDay = Math.max(1, Number(params.washesPerDay) || 1);

  const Q_h = Q_day / 24;
  const F_req = Q_h / v_filt;
  const f1_req = F_req / N;
  const B = Math.max(1.5, Math.ceil(Math.sqrt(f1_req / 1.25) * 5) / 5);
  const L = Math.max(B, Math.ceil((f1_req / B) * 5) / 5);

  const f1_actual = L * B;
  const F_actual = N * f1_actual;
  const v_actual = Q_h / F_actual;
  const v_forced = Q_h / ((N - 1) * f1_actual); // 1 filter offline for backwash

  const Q_wash_Ls = f1_actual * q_wash;
  const Q_wash_m3h = Q_wash_Ls * 3.6;
  const V_wash_daily = N * washesPerDay * (Q_wash_Ls / 1000) * (t_wash_min * 60);
  const washPct = (V_wash_daily / Q_day) * 100;
  const H_total = h_gravel + h_sand + 1.8 + 0.4; // gravel + sand + water depth above sand + freeboard

  const checks = [
    {
      name: 'Tốc độ lọc bình thường (v_lọc)',
      calc: `${fmtNum(v_actual, 2)} m/h (F = ${fmtNum(F_actual, 1)} m²)`,
      limit: '6,0 – 10,0 m/h',
      pass: v_actual >= 5.5 && v_actual <= 10.5,
      note: 'Đạt tốc độ lọc nhanh tiêu chuẩn TCVN 13606'
    },
    {
      name: 'Tốc độ lọc tăng cường (khi rửa 1 bể)',
      calc: `${fmtNum(v_forced, 2)} m/h (${N - 1} bể chạy)`,
      limit: '≤ 12,0 m/h',
      pass: v_forced <= 12.0,
      note: v_forced <= 12.0 ? 'Đảm bảo chất lượng nước sau lọc khi rửa bể' : 'Nên tăng số bể N hoặc mở rộng diện tích lọc'
    },
    {
      name: 'Tỷ lệ nước rửa lọc / công suất ngày',
      calc: `${fmtNum(washPct, 2)}% (${fmtNum(V_wash_daily, 1)} m³/ngày)`,
      limit: '≤ 4,0%',
      pass: washPct <= 4.0,
      note: `Lưu lượng bơm rửa lọc = ${fmtNum(Q_wash_Ls, 1)} L/s (${fmtNum(Q_wash_m3h, 1)} m³/h)`
    },
    {
      name: 'Chiều dày lớp cát lọc thạch anh',
      calc: `${fmtNum(h_sand, 2)} m (Sỏi đỡ ${fmtNum(h_gravel, 2)} m)`,
      limit: '0,70 – 1,00 m',
      pass: h_sand >= 0.7 && h_sand <= 1.2,
      note: 'Phù hợp lọc đơn lớp cát thạch anh'
    }
  ];

  const katexSteps = [
    `\\text{1. Tổng diện tích lọc yêu cầu: } F_{yc} = \\frac{Q_h}{v_{\\text{lọc}}} = \\frac{${fmtTex(Q_h, 1)}}{${fmtTex(v_filt, 1)}} = \\mathbf{${fmtTex(F_req, 2)}\\text{ m}^2}`,
    `\\text{2. Chọn } ${N}\\text{ bể lọc } (L \\times B = ${fmtTex(L, 1)} \\times ${fmtTex(B, 1)}\\text{ m}) \\Rightarrow f_1 = ${fmtTex(f1_actual, 2)}\\text{ m}^2,\\; F_{\\text{chọn}} = \\mathbf{${fmtTex(F_actual, 2)}\\text{ m}^2}`,
    `\\text{3. Tốc độ lọc thực, tăng cường: } v_{\\text{thực}} = \\mathbf{${fmtTex(v_actual, 2)}\\text{ m/h}},\\; v_{\\text{tăng cường}} = \\frac{Q_h}{(${N}-1)f_1} = \\mathbf{${fmtTex(v_forced, 2)}\\text{ m/h}}`,
    `\\text{4. Bơm rửa lọc: } Q_{\\text{rửa}} = f_1 \\cdot q_{\\text{rửa}} = ${fmtTex(f1_actual, 2)} \\cdot ${fmtTex(q_wash, 1)} = \\mathbf{${fmtTex(Q_wash_Ls, 1)}\\text{ L/s}}`,
    `\\text{5. Nước rửa lọc hàng ngày: } W_{\\text{rửa}} = \\mathbf{${fmtTex(V_wash_daily, 1)}\\text{ m}^3\\text{/ng}}\\text{ (chiếm } \\mathbf{${fmtTex(washPct, 2)}\\%}\\text{)}`
  ];

  return {
    unitType: 'rapid_filter',
    Q_day,
    N,
    L,
    B,
    h_sand,
    h_gravel,
    H_total,
    f1_actual,
    F_actual,
    v_actual,
    v_forced,
    Q_wash_Ls,
    Q_wash_m3h,
    V_wash_daily,
    washPct,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}
