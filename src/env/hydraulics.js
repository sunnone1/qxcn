import { fmtNum, fmtTex } from '../solver/math.js';

function numParam(val, fallback, min = -Infinity) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

export const PIPE_ROUGHNESS = [
  { id: 'pvc', name: 'Nhựa uPVC / HDPE (n = 0,011, C = 140)', n: 0.011, chw: 140, vMax: 8.0 },
  { id: 'steel', name: 'Thép / Gang mới (n = 0,013, C = 120)', n: 0.013, chw: 120, vMax: 6.0 },
  { id: 'concrete', name: 'Bê tông cốt thép (n = 0,014, C = 110)', n: 0.014, chw: 110, vMax: 4.0 }
];

/**
 * Evaluate circular gravity pipe hydraulics at given filling ratio y = h/D in (0, 1].
 */
export function evalCircularManning(D_m, i, n, y) {
  const clampedY = Math.max(1e-5, Math.min(1.0, y));
  const theta = clampedY >= 1.0 ? 2 * Math.PI : 2 * Math.acos(1 - 2 * clampedY);
  const A = (D_m * D_m / 8) * (theta - Math.sin(theta));
  const chi = (D_m / 2) * theta;
  const R = chi > 1e-12 ? A / chi : 0;
  const B = D_m * Math.sin(theta / 2);
  const v = (1 / n) * Math.pow(R, 2 / 3) * Math.sqrt(Math.max(0, i));
  const Q = A * v; // m3/s
  const Fr = B > 1e-9 ? v / Math.sqrt(9.81 * (A / B)) : 0;
  return { y: clampedY, theta, A, chi, R, B, v, Q, Fr };
}

/**
 * Solve circular gravity pipe Manning equation from target Q (L/s) or fixed filling ratio.
 */
export function solveGravityPipe(params) {
  const Q_Ls = Math.max(0.01, Number(params.Q_Ls) || 45);
  const Q_m3s = Q_Ls / 1000;
  const D_mm = Math.max(100, Number(params.D_mm) || 300);
  const D_m = D_mm / 1000;
  const i = Math.max(0.0001, Number(params.i) || 0.005);
  const mat = PIPE_ROUGHNESS.find((m) => m.id === params.materialId) || PIPE_ROUGHNESS[0];
  const n = Number(params.n) > 0 ? Number(params.n) : mat.n;

  const full = evalCircularManning(D_m, i, n, 1.0);
  // Maximum gravity flow occurs near y = 0.938 (theta ~ 5.278 rad)
  const maxCap = evalCircularManning(D_m, i, n, 0.938);

  let solved = null;
  let overflow = false;
  if (Q_m3s > maxCap.Q) {
    overflow = true;
    solved = full;
  } else {
    // Bisection on y in [0.001, 0.938] where Q(y) is monotonically increasing
    let lo = 0.001;
    let hi = 0.938;
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      const ev = evalCircularManning(D_m, i, n, mid);
      if (ev.Q < Q_m3s) lo = mid;
      else hi = mid;
    }
    solved = evalCircularManning(D_m, i, n, (lo + hi) / 2);
  }

  // TCVN 7957:2008 limits
  let maxFillLimit = 0.80;
  if (D_mm <= 300) maxFillLimit = 0.60;
  else if (D_mm <= 450) maxFillLimit = 0.70;
  else if (D_mm <= 900) maxFillLimit = 0.75;

  let vMinLimit = 1.0;
  if (D_mm <= 250) vMinLimit = 0.70;
  else if (D_mm <= 400) vMinLimit = 0.80;
  else if (D_mm <= 500) vMinLimit = 0.90;

  const vMaxLimit = mat.vMax;
  const checkOverflow = !overflow;
  const checkFill = !overflow && solved.y <= maxFillLimit + 1e-4;
  const checkVmin = solved.v >= vMinLimit - 1e-4;
  const checkVmax = solved.v <= vMaxLimit + 1e-4;
  const relErrPct = Math.abs(solved.Q - Q_m3s) / Q_m3s * 100;

  const checks = [
    {
      name: 'Khả năng tải lưu lượng tự chảy',
      calc: `${fmtNum(Q_Ls, 2)} L/s (Qmax = ${fmtNum(maxCap.Q * 1000, 2)} L/s)`,
      limit: 'Q ≤ Qmax tự chảy',
      pass: checkOverflow,
      note: checkOverflow ? 'Ống dẫn không bị chảy đầy có áp' : 'Cần tăng đường kính D hoặc độ dốc i'
    },
    {
      name: 'Độ đầy h/D (TCVN 7957:2008)',
      calc: `${fmtNum(solved.y, 3)} (h = ${fmtNum(solved.y * D_mm, 1)} mm)`,
      limit: `h/D ≤ ${fmtNum(maxFillLimit, 2)}`,
      pass: checkFill,
      note: checkFill ? 'Đủ khoảng thông hơi trên mặt thoáng' : 'Vượt độ đầy cho phép theo D'
    },
    {
      name: 'Vận tốc tự làm sạch (v_min)',
      calc: `${fmtNum(solved.v, 2)} m/s`,
      limit: `v ≥ ${fmtNum(vMinLimit, 2)} m/s`,
      pass: checkVmin,
      note: checkVmin ? 'Đủ cuốn trôi cặn lắng trong ống' : 'Nguy cơ lắng cặn; cần tăng độ dốc i'
    },
    {
      name: 'Vận tốc chống mài mòn (v_max)',
      calc: `${fmtNum(solved.v, 2)} m/s`,
      limit: `v ≤ ${fmtNum(vMaxLimit, 1)} m/s`,
      pass: checkVmax,
      note: checkVmax ? 'Không gây mài mòn thành ống' : 'Vượt ngưỡng xói mòn vật liệu ống'
    },
    {
      name: 'Kiểm tra ngược Q = A · v',
      calc: `${fmtNum(solved.Q * 1000, 2)} L/s`,
      limit: `Sai số ${overflow ? 'quá tải' : `${fmtNum(relErrPct, 3)}%`}`,
      pass: !overflow && relErrPct < 0.1,
      note: overflow ? 'Đang lấy tiết diện đầy D' : 'Khớp tuyệt đối phương trình Manning'
    }
  ];

  const katexSteps = [
    `\\text{1. Đổi đơn vị và thông số: } Q = ${fmtTex(Q_Ls, 2)}\\text{ L/s} = ${fmtTex(Q_m3s, 4)}\\text{ m}^3\\text{/s},\\; D = ${fmtTex(D_m, 3)}\\text{ m},\\; i = ${fmtTex(i, 4)},\\; n = ${fmtTex(n, 3)}`,
    `\\text{2. Kiểm tra tiết diện đầy: } R_{\\text{đầy}} = \\frac{D}{4} = ${fmtTex(full.R, 4)}\\text{ m} \\Rightarrow Q_{\\text{đầy}} = \\frac{1}{n}\\frac{\\pi D^2}{4}R_{\\text{đầy}}^{2/3}\\sqrt{i} = ${fmtTex(full.Q * 1000, 2)}\\text{ L/s}`,
    `\\text{3. Tìm độ đầy từ Manning (} Q = \\frac{1}{n} A R^{2/3}\\sqrt{i} \\text{): giải theo góc ướt } \\theta = ${fmtTex(solved.theta, 3)}\\text{ rad} \\Rightarrow \\mathbf{\\frac{h}{D} = ${fmtTex(solved.y, 3)}}\\; (h = ${fmtTex(solved.y * D_mm, 1)}\\text{ mm})`,
    `\\text{4. Tính hình học ướt: } A = \\frac{D^2}{8}(\\theta - \\sin\\theta) = ${fmtTex(solved.A, 4)}\\text{ m}^2,\\; \\chi = \\frac{D\\theta}{2} = ${fmtTex(solved.chi, 3)}\\text{ m},\\; R = \\frac{A}{\\chi} = ${fmtTex(solved.R, 4)}\\text{ m}`,
    `\\text{5. Vận tốc chảy: } v = \\frac{1}{${fmtTex(n, 3)}}\\cdot ${fmtTex(solved.R, 4)}^{2/3}\\cdot\\sqrt{${fmtTex(i, 4)}} = \\mathbf{${fmtTex(solved.v, 2)}\\text{ m/s}},\\; Fr = ${fmtTex(solved.Fr, 2)}`
  ];

  return {
    subMode: 'gravity_pipe',
    D_mm,
    D_m,
    i,
    n,
    Q_Ls,
    Q_m3s,
    full,
    maxCap,
    solved,
    overflow,
    maxFillLimit,
    vMinLimit,
    vMaxLimit,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}

/**
 * Solve Pressure Pipe Head Loss (Hazen-Williams) & Pump Selection.
 */
export function solvePressurePump(params) {
  const Q_m3h = Math.max(0.5, Number(params.Q_m3h) || 120);
  const Q_m3s = Q_m3h / 3600;
  const D_mm = Math.max(32, Number(params.D_mm) || 150);
  const D_m = D_mm / 1000;
  const L_m = Math.max(1, Number(params.L_m) || 250);
  const mat = PIPE_ROUGHNESS.find((m) => m.id === params.materialId) || PIPE_ROUGHNESS[0];
  const chw = Number(params.chw) > 0 ? Number(params.chw) : mat.chw;
  const sumZeta = numParam(params.sumZeta, 6.5, 0);
  const H_geo = numParam(params.H_geo, 12);
  const eta = Math.min(0.95, numParam(params.eta, 0.75, 0.3));

  const A = (Math.PI * D_m * D_m) / 4;
  const v = Q_m3s / A;
  const hf = 10.67 * L_m * Math.pow(Q_m3s, 1.852) * Math.pow(chw, -1.852) * Math.pow(D_m, -4.87);
  const hc = sumZeta * ((v * v) / (2 * 9.81));
  const H_total = H_geo + hf + hc;
  const unitLossPerKm = (hf / L_m) * 1000;

  const P_hyd_kW = H_total > 0 ? (1000 * 9.81 * Q_m3s * H_total) / 1000 : 0;
  const P_shaft_kW = P_hyd_kW / eta;
  const P_motor_kW = P_shaft_kW * 1.15;

  // Generate System Curve points H_sys(Q) for Q in [0, 1.5 * Q_design]
  const curvePoints = [];
  const qMaxPlot = Q_m3h * 1.5;
  for (let s = 0; s <= 15; s++) {
    const qCur = (qMaxPlot * s) / 15;
    const qs = qCur / 3600;
    const vCur = qs / A;
    const hfCur = qs > 0 ? 10.67 * L_m * Math.pow(qs, 1.852) * Math.pow(chw, -1.852) * Math.pow(D_m, -4.87) : 0;
    const hcCur = sumZeta * ((vCur * vCur) / (2 * 9.81));
    curvePoints.push({ Q_m3h: qCur, H_m: H_geo + hfCur + hcCur });
  }

  const checkVel = v >= 0.7 && v <= 2.5;
  const checkUnitLoss = unitLossPerKm <= 15;
  const checks = [
    {
      name: 'Vận tốc kinh tế ống đẩy',
      calc: `${fmtNum(v, 2)} m/s`,
      limit: '0,70 – 2,50 m/s',
      pass: checkVel,
      note: v < 0.7 ? 'Vận tốc thấp dễ lắng cặn' : v > 2.5 ? 'Vận tốc cao gây tổn thất & nước va lớn' : 'Tối ưu giữa chi phí ống & điện năng bơm'
    },
    {
      name: 'Tổn thất thủy lực đơn vị (1000·i)',
      calc: `${fmtNum(unitLossPerKm, 2)} m/km`,
      limit: '≤ 15,0 m/km',
      pass: checkUnitLoss,
      note: checkUnitLoss ? 'Tổn thất dọc đường hợp lý' : 'Nên tăng cỡ ống D để giảm chi phí bơm'
    },
    {
      name: 'Công suất động cơ chọn (có hệ số dự trữ 1,15)',
      calc: `${fmtNum(P_motor_kW, 2)} kW`,
      limit: `Hiệu suất bơm η = ${fmtNum(eta * 100, 0)}%`,
      pass: true,
      note: `Công suất thủy lực = ${fmtNum(P_hyd_kW, 2)} kW; trục bơm = ${fmtNum(P_shaft_kW, 2)} kW`
    }
  ];

  const katexSteps = [
    `\\text{1. Vận tốc trong ống: } Q = ${fmtTex(Q_m3s, 4)}\\text{ m}^3\\text{/s} \\Rightarrow v = \\frac{4Q}{\\pi D^2} = \\frac{4\\cdot ${fmtTex(Q_m3s, 4)}}{\\pi\\cdot ${fmtTex(D_m, 3)}^2} = \\mathbf{${fmtTex(v, 2)}\\text{ m/s}}`,
    `\\text{2. Tổn thất dọc đường (Hazen-Williams): } h_f = 10{,}67 \\cdot ${fmtTex(L_m, 0)} \\cdot ${fmtTex(Q_m3s, 4)}^{1{,}852} \\cdot ${fmtTex(chw, 0)}^{-1{,}852} \\cdot ${fmtTex(D_m, 3)}^{-4{,}87} = \\mathbf{${fmtTex(hf, 2)}\\text{ m}}`,
    `\\text{3. Tổn thất cục bộ: } h_c = \\sum \\zeta \\cdot \\frac{v^2}{2g} = ${fmtTex(sumZeta, 1)} \\cdot \\frac{${fmtTex(v, 2)}^2}{2\\cdot 9{,}81} = \\mathbf{${fmtTex(hc, 2)}\\text{ m}}`,
    `\\text{4. Cột áp toàn phần: } H_{\\text{bơm}} = H_{hh} + h_f + h_c = ${fmtTex(H_geo, 1)} + ${fmtTex(hf, 2)} + ${fmtTex(hc, 2)} = \\mathbf{${fmtTex(H_total, 2)}\\text{ m}}`,
    `\\text{5. Công suất động cơ: } N_{dc} = 1{,}15\\cdot \\frac{1000\\cdot 9{,}81\\cdot ${fmtTex(Q_m3s, 4)}\\cdot ${fmtTex(H_total, 2)}}{1000\\cdot ${fmtTex(eta, 2)}} = \\mathbf{${fmtTex(P_motor_kW, 2)}\\text{ kW}}`
  ];

  return {
    subMode: 'pressure_pump',
    Q_m3h,
    Q_m3s,
    D_mm,
    L_m,
    chw,
    sumZeta,
    H_geo,
    eta,
    v,
    hf,
    hc,
    H_total,
    unitLossPerKm,
    P_hyd_kW,
    P_shaft_kW,
    P_motor_kW,
    curvePoints,
    checks,
    allPass: checks.every((c) => c.pass),
    katexSteps
  };
}
