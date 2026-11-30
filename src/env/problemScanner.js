import { parseSmartNumber } from '../solver/math.js';

export const SCAN_TARGETS = [
  {
    domain: 'airSolid',
    subMode: 'settling_chamber',
    label: 'Khí & CTR → Buồng lắng bụi trọng lực',
    fields: {
      Q_m3h: 'Lưu lượng khí Q (m³/h)',
      u_gas: 'Vận tốc khí u (m/s)',
      dParticle: 'Cỡ hạt bụi d (μm)',
      rhoP: 'Khối lượng riêng bụi (kg/m³)',
      T_C: 'Nhiệt độ khí (°C)',
      N_trays: 'Số tầng lắng',
      L_m: 'Chiều dài L (m)',
      H_m: 'Chiều cao H (m)',
      B_m: 'Chiều rộng B (m)'
    }
  },
  {
    domain: 'airSolid',
    subMode: 'cyclone',
    label: 'Khí & CTR → Cyclone lọc bụi',
    fields: {
      Q_m3h: 'Lưu lượng khí Q (m³/h)',
      T_C: 'Nhiệt độ khí (°C)',
      vIn: 'Vận tốc cửa vào vc (m/s)',
      rhoP: 'Khối lượng riêng bụi (kg/m³)',
      dParticle: 'Cỡ hạt bụi d (μm)',
      N_parallel: 'Số nhánh song song',
      Ne: 'Số vòng xoáy hiệu quả n',
      familyId: 'Kiểu hình học Xyclon'
    }
  },
  {
    domain: 'airSolid',
    subMode: 'absorber',
    label: 'Khí & CTR → Tháp hấp thụ khí thải',
    fields: {
      Q_m3h: 'Lưu lượng khí Q (m³/h)',
      w_gas: 'Vận tốc khí tháp (m/s)',
      C_in: 'Nồng độ vào (mg/Nm³)',
      C_out: 'Nồng độ ra (mg/Nm³)',
      HTU: 'Chiều cao 1 ĐVTK HTU (m)',
      qcvnLimit: 'Ngưỡng QCVN (mg/Nm³)'
    }
  },
  {
    domain: 'airSolid',
    subMode: 'landfill',
    label: 'Khí & CTR → Bãi chôn lấp hợp vệ sinh',
    fields: {
      M_ton_day: 'Lượng rác (tấn/ngày)',
      years: 'Thời gian chôn lấp (năm)',
      density: 'Tỷ trọng nén (tấn/m³)',
      H_fill: 'Chiều cao đắp rác (m)',
      rain_mm_yr: 'Lượng mưa (mm/năm)',
      infilCoef: 'Hệ số thấm C'
    }
  },
  {
    domain: 'hydraulics',
    subMode: 'open_channel',
    label: 'Thủy lực → Kênh hở & Nước nhảy',
    fields: {
      Q: 'Lưu lượng Q (m³/s)',
      b: 'Bề rộng đáy b (m)',
      m: 'Hệ số mái m',
      n: 'Hệ số nhám n',
      reachCount: 'Số đoạn kênh',
      S01: 'Độ dốc đáy S₀₁',
      S02: 'Độ dốc đáy S₀₂',
      S03: 'Độ dốc đáy S₀₃',
      hc: 'Độ sâu co hẹp hc (m)',
      hTail: 'Mực nước hạ lưu h_hl (m)'
    }
  },
  {
    domain: 'hydraulics',
    subMode: 'gravity_pipe',
    label: 'Thủy lực → Ống tự chảy Manning',
    fields: {
      Q_Ls: 'Lưu lượng Q (L/s)',
      D_mm: 'Đường kính ống D (mm)',
      i: 'Độ dốc thủy lực i'
    }
  },
  {
    domain: 'hydraulics',
    subMode: 'pressure_pump',
    label: 'Thủy lực → Ống đẩy & Chọn bơm',
    fields: {
      Q_m3h: 'Lưu lượng bơm Q (m³/h)',
      D_mm: 'Đường kính ống D (mm)',
      L_m: 'Chiều dài ống L (m)',
      H_geo: 'Chênh cao hình học Hhh (m)',
      sumZeta: 'Tổng tổn thất cục bộ ∑ζ',
      eta: 'Hiệu suất bơm η'
    }
  },
  {
    domain: 'wastewater',
    subMode: 'aerotank',
    label: 'Nước thải → Bể Aerotank',
    fields: {
      Q_day: 'Lưu lượng Q (m³/ngđ)',
      N: 'Số đơn nguyên N',
      S0: 'BOD₅ vào S₀ (mg/L)',
      Se: 'BOD₅ ra Se (mg/L)',
      MLSS: 'Nồng độ bùn MLSS (mg/L)',
      thetaC: 'Tuổi bùn θc (ngày)',
      H_hx: 'Chiều sâu hữu ích Hhx (m)',
      B: 'Chiều rộng B (m)',
      deltaN: 'NH₄⁺-N khử ΔN (mg/L)'
    }
  },
  {
    domain: 'wastewater',
    subMode: 'equalization',
    label: 'Nước thải → Bể Điều hòa',
    fields: {
      Q_day: 'Lưu lượng Q (m³/ngđ)',
      HRT_h: 'Thời gian lưu HRT (giờ)',
      H_hx: 'Chiều sâu Hhx (m)',
      N: 'Số bể N',
      LB_ratio: 'Tỷ lệ L / B',
      airRate: 'Khí khuấy (m³/m³·phút)'
    }
  },
  {
    domain: 'wastewater',
    subMode: 'clarifier',
    label: 'Nước thải → Bể Lắng đợt II',
    fields: {
      Q_day: 'Lưu lượng Q (m³/ngđ)',
      Kh: 'Hệ số không điều hòa Kh',
      q0: 'Tải trọng bề mặt q₀ (m³/m²·ng)',
      N: 'Số bể tròn N',
      H_settling: 'Chiều sâu vùng lắng (m)',
      R_recycle: 'Tỷ lệ tuần hoàn bùn R'
    }
  },
  {
    domain: 'waterSupply',
    subMode: 'rapid_filter',
    label: 'Nước cấp → Bể lọc nhanh',
    fields: {
      Q_day: 'Công suất Q (m³/ngđ)',
      v_filt: 'Tốc độ lọc (m/h)',
      N: 'Số bể lọc N',
      h_sand: 'Chiều dày cát lọc (m)',
      q_wash: 'Cường độ rửa lọc (L/s·m²)',
      t_wash_min: 'Thời gian rửa (phút)'
    }
  },
  {
    domain: 'waterSupply',
    subMode: 'coag_sed',
    label: 'Nước cấp → Tạo bông & Lắng ngang',
    fields: {
      Q_day: 'Công suất Q (m³/ngđ)',
      N: 'Số ngăn lắng N',
      t_floc_min: 'Thời gian tạo bông (phút)',
      G_floc: 'Gradient vận tốc G (s⁻¹)',
      v_sed_mms: 'Vận tốc lắng ngang (mm/s)',
      H_sed: 'Chiều sâu lắng H (m)'
    }
  }
];

const SUP_TO_ASCII = { '⁻': '-', '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };

export function normalizeProblemText(raw) {
  let s = String(raw || '');
  // Normalize superscripts after 10 or standalone exponents
  s = s.replace(/10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, sup) => `10^${sup.split('').map((c) => SUP_TO_ASCII[c] ?? c).join('')}`);
  // Normalize 2.10^-3 or 2·10^-3 into 2x10^-3 so parseSmartNumber handles it
  s = s.replace(/(\d(?:[.,]\d+)?)\s*[.·•*xX×]\s*10\s*\^\s*([+-]?\d+)/g, '$1x10^$2');
  // Normalize OCR glitches like "m3/h", "m³/h", "μm" / "µm"
  s = s.replace(/µ/g, 'μ').replace(/[–−]/g, '-');
  return s;
}

const NUM_TOKEN = '([+-]?\\d+(?:[.,]\\d+)?(?:\\s*(?:[xX×*]\\s*10\\s*\\^\\s*[+-]?\\d+|[eE][+-]?\\d+))?\\s*[‰%]?)';

function parseToken(str) {
  if (!str) return null;
  return parseSmartNumber(str.replace(/\s+/g, ''));
}

function matchValueWithUnit(text, regex) {
  const m = text.match(regex);
  if (!m) return null;
  const val = parseToken(m[1]);
  if (val === null) return null;
  return { val, unit: (m[2] || '').toLowerCase(), raw: m[0].trim() };
}

function detectTarget(normText, hint = {}) {
  const t = normText.toLowerCase();
  const scores = new Map(SCAN_TARGETS.map((tgt) => [`${tgt.domain}:${tgt.subMode}`, 0]));
  const bump = (key, pts) => scores.set(key, (scores.get(key) || 0) + pts);

  if (/buồng lắng|lắng bụi|chảy dòng|chảy rối|tầng lắng|dmin|d_min|tốc độ lắng giới hạn|buong lang/.test(t)) bump('airSolid:settling_chamber', 12);
  if (/xyclon|cyclone|ly tâm|stairmand|lapple|vòng xoáy|d50|d_50|cửa vào/.test(t)) bump('airSolid:cyclone', 12);
  if (/tháp hấp thụ|tháp đệm|vật liệu đệm|htu|ntu|khí thải.*nồng độ|qcvn\s*19|mg\/nm/.test(t)) bump('airSolid:absorber', 12);
  if (/chôn lấp|bãi rác|nước rỉ rác|tấn\/ngày|đất phủ|rác thải/.test(t)) bump('airSolid:landfill', 12);

  if (/kênh hở|nước nhảy|độ sâu phân giới|độ dốc phân giới|s01|s02|s₀|h₀|hk|cửa cống|đổ ra sông|mặt cắt dọc|mực nước hạ lưu|rất dài/.test(t)) bump('hydraulics:open_channel', 12);
  if (/ống tự chảy|thoát nước|độ đầy|h\/d|manning.*ống/.test(t)) bump('hydraulics:gravity_pipe', 11);
  if (/ống đẩy|cột áp|bơm|hazen|tổn thất cục bộ|hiệu suất bơm|hệ số dự trữ|hhh/.test(t)) bump('hydraulics:pressure_pump', 11);

  if (/aerotank|mlss|mlvss|bod5|bod₅|tuổi bùn|bùn hoạt tính|θc/.test(t)) bump('wastewater:aerotank', 12);
  if (/điều hòa|khuấy trộn|hrt/.test(t)) bump('wastewater:equalization', 10);
  if (/lắng đợt ii|lắng đợt 2|slr|máng tràn|tuần hoàn bùn/.test(t)) bump('wastewater:clarifier', 12);

  if (/lọc nhanh|rửa lọc|cát lọc|sỏi đỡ/.test(t)) bump('waterSupply:rapid_filter', 12);
  if (/tạo bông|lắng ngang|gradient|keo tụ/.test(t)) bump('waterSupply:coag_sed', 12);

  // Secondary clues from units/variables
  if (/bụi|μm|um|khối lượng riêng.*bụi|ρb/.test(t)) {
    bump('airSolid:settling_chamber', 3);
    bump('airSolid:cyclone', 3);
  }
  if (/m³\/ng|m3\/ng|ngđ/.test(t)) {
    bump('wastewater:aerotank', 2);
    bump('waterSupply:rapid_filter', 2);
  }

  let bestKey = `${hint.domain || 'airSolid'}:${hint.subMode || 'settling_chamber'}`;
  let bestScore = -1;
  for (const [k, sc] of scores.entries()) {
    if (sc > bestScore) {
      bestScore = sc;
      bestKey = k;
    }
  }
  if (bestScore <= 0 && hint.domain && hint.subMode) {
    bestKey = `${hint.domain}:${hint.subMode}`;
  }
  const [domain, subMode] = bestKey.split(':');
  const target = SCAN_TARGETS.find((tgt) => tgt.domain === domain && tgt.subMode === subMode) || SCAN_TARGETS[0];
  return { ...target, confidence: bestScore >= 10 ? 'high' : bestScore > 0 ? 'medium' : 'fallback' };
}

function convertFlowToUnit(val, unit, targetUnit) {
  if (val === null) return null;
  let m3s = val;
  if (/m[3³]\s*\/\s*(h|giờ)/.test(unit)) m3s = val / 3600;
  else if (/l(?:ít)?\s*\/\s*s/.test(unit)) m3s = val / 1000;
  else if (/m[3³]\s*\/\s*(ng|ngày|d)/.test(unit)) m3s = val / 86400;
  else if (/m[3³]\s*\/\s*s/.test(unit)) m3s = val;
  else {
    // No explicit unit -> assume target unit directly
    return val;
  }

  if (targetUnit === 'm3s') return Number(m3s.toPrecision(6));
  if (targetUnit === 'Ls') return Number((m3s * 1000).toPrecision(6));
  if (targetUnit === 'm3h') return Number((m3s * 3600).toPrecision(6));
  if (targetUnit === 'm3day') return Number((m3s * 86400).toPrecision(6));
  return val;
}

/**
 * Extract structured engineering parameters from OCR/pasted Vietnamese/English exam text.
 */
export function extractProblemFromText(rawText, hint = {}, forceTarget = false) {
  const norm = normalizeProblemText(rawText);
  let target = detectTarget(norm, hint);
  if (forceTarget && hint.domain && hint.subMode) {
    const forced = SCAN_TARGETS.find((t) => t.domain === hint.domain && t.subMode === hint.subMode);
    if (forced) target = { ...forced, confidence: 'manual' };
  }
  const params = {};
  const rawInputs = {};
  const matchedFields = [];

  const setField = (key, val, sourceSnippet = '') => {
    if (val === undefined || val === null || val === '') return;
    if (typeof val === 'number' && !Number.isFinite(val)) return;
    params[key] = val;
    rawInputs[key] = typeof val === 'number' ? String(val).replace('.', ',') : String(val);
    matchedFields.push({
      key,
      label: target.fields[key] || key,
      value: val,
      sourceSnippet
    });
  };

  const tLow = norm.toLowerCase();

  // 1. Flow Rate Q (require unit or assignment operator for bare symbol Q)
  const qMatch = matchValueWithUnit(
    norm,
    new RegExp(`(?:(?:lưu lượng|công suất)\\s*(?:khí|nước|bơm|thải|thiết kế)?\\s*(?:Q)?\\s*(?:=|là|:|≈)?|\\bQ\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m[3³]\\s*\\/\\s*(?:h|giờ|s|ng[đd]?|ngày)|l(?:ít)?\\s*\\/\\s*s)?`, 'i')
  );
  if (qMatch) {
    if (target.subMode === 'open_channel') setField('Q', convertFlowToUnit(qMatch.val, qMatch.unit, 'm3s'), qMatch.raw);
    else if (target.subMode === 'gravity_pipe') setField('Q_Ls', convertFlowToUnit(qMatch.val, qMatch.unit, 'Ls'), qMatch.raw);
    else if (target.domain === 'wastewater' || target.domain === 'waterSupply') setField('Q_day', convertFlowToUnit(qMatch.val, qMatch.unit, 'm3day'), qMatch.raw);
    else setField('Q_m3h', convertFlowToUnit(qMatch.val, qMatch.unit, 'm3h'), qMatch.raw);
  }

  // 2. Domain-specific extraction
  if (target.domain === 'airSolid') {
    if (target.subMode === 'settling_chamber' || target.subMode === 'cyclone') {
      const tempC = matchValueWithUnit(norm, new RegExp(`(?:nhiệt độ|\\bT\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(?:°|o|độ)?\\s*([ck])\\b`, 'i'));
      if (tempC) {
        const degC = tempC.unit === 'k' ? tempC.val - 273.15 : tempC.val;
        setField('T_C', Number(degC.toFixed(1)), tempC.raw);
      }

      const rhoMatch = matchValueWithUnit(norm, new RegExp(`(?:(?:khối lượng riêng|tỷ trọng)\\s*(?:của)?\\s*(?:bụi|hạt)?\\s*(?:ρb|pb)?\\s*(?:=|là|:|≈)?|(?:ρb|pb|rho_?p)\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(kg\\s*\\/\\s*m[3³]|g\\s*\\/\\s*cm[3³])?`, 'i'));
      if (rhoMatch) {
        const kgm3 = rhoMatch.unit.includes('g/cm') || rhoMatch.val < 20 ? rhoMatch.val * 1000 : rhoMatch.val;
        setField('rhoP', Number(kgm3.toFixed(1)), rhoMatch.raw);
      }

      const dMatch = matchValueWithUnit(norm, new RegExp(`(?:(?:đường kính hạt|cỡ hạt|kích thước hạt)\\s*(?:bụi)?\\s*(?:dp?|δ)?\\s*(?:=|là|:|≈|≥|>=)?|(?:\\bdp?|δ)\\s*(?:=|là|:|≈|≥|>=))\\s*${NUM_TOKEN}\\s*(μm|um|micromet|micron|mm)?`, 'i'));
      if (dMatch) {
        const um = dMatch.unit === 'mm' ? dMatch.val * 1000 : dMatch.val;
        setField('dParticle', Number(um.toPrecision(5)), dMatch.raw);
      }

      if (target.subMode === 'settling_chamber') {
        const uMatch = matchValueWithUnit(norm, new RegExp(`(?:(?:vận tốc dòng khí|vận tốc khí|tốc độ khí)\\s*(?:trong buồng)?\\s*(?:u)?\\s*(?:=|là|:|≈)?|\\bu\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m\\s*\\/\\s*s)?`, 'i'));
        if (uMatch) setField('u_gas', uMatch.val, uMatch.raw);

        const lMatch = matchValueWithUnit(norm, new RegExp(`(?:chiều dài\\s*(?:buồng)?\\s*(?:=|là|:|≈)?|\\bL\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m|cm)?\\b`, 'i'));
        if (lMatch) setField('L_m', lMatch.unit === 'cm' ? lMatch.val / 100 : lMatch.val, lMatch.raw);

        const hMatch = matchValueWithUnit(norm, new RegExp(`(?:chiều cao\\s*(?:buồng)?\\s*(?:=|là|:|≈)?|\\bH\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m|cm)?\\b`, 'i'));
        if (hMatch) setField('H_m', hMatch.unit === 'cm' ? hMatch.val / 100 : hMatch.val, hMatch.raw);

        const bMatch = matchValueWithUnit(norm, new RegExp(`(?:(?:chiều rộng|bề rộng)\\s*(?:buồng)?\\s*(?:=|là|:|≈)?|\\bB\\b\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m|cm)?\\b`, 'i'));
        if (bMatch) setField('B_m', bMatch.unit === 'cm' ? bMatch.val / 100 : bMatch.val, bMatch.raw);

        const trayMatch = norm.match(/(?:số tầng|nhiều tầng)\s*(?:=|là|:)?\s*(\d+)|(\d+)\s*tầng/i);
        if (trayMatch) setField('N_trays', Number(trayMatch[1] || trayMatch[2]), trayMatch[0]);
      } else {
        const vInMatch = matchValueWithUnit(norm, new RegExp(`(?:(?:vận tốc cửa vào|vận tốc vào)\\s*(?:vc|vi)?\\s*(?:=|là|:|≈)?|(?:\\bvc\\b|\\bvi\\b|v_?in)\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}\\s*(m\\s*\\/\\s*s)?`, 'i'));
        if (vInMatch) setField('vIn', vInMatch.val, vInMatch.raw);

        const neMatch = matchValueWithUnit(norm, new RegExp(`(?:số vòng xoáy|\\bn\\b\\s*(?:=|là|:|≈)|Ne\\s*(?:=|là|:|≈))\\s*${NUM_TOKEN}`, 'i'));
        if (neMatch && neMatch.val >= 1 && neMatch.val <= 15) setField('Ne', neMatch.val, neMatch.raw);

        const parMatch = norm.match(/(\d+)\s*(?:xyclon|cyclone)\s*(?:song song|\/\/)/i);
        if (parMatch) setField('N_parallel', Number(parMatch[1]), parMatch[0]);

        if (/lapple|conventional|thông thường/i.test(norm)) setField('familyId', 'lapple_std', 'Lapple / Thông thường');
        else if (/medium|trung bình/i.test(norm)) setField('familyId', 'medium_eff', 'Hiệu suất trung bình');
        else if (/cn-?15/i.test(norm)) setField('familyId', 'cn15', 'CN-15');
        else if (/stairmand|hiệu suất cao/i.test(norm)) setField('familyId', 'stairmand_he', 'Stairmand');
      }
    } else if (target.subMode === 'absorber') {
      const cInM = matchValueWithUnit(norm, new RegExp(`(?:nồng độ vào|C_?vào|C_?in|C1)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (cInM) setField('C_in', cInM.val, cInM.raw);
      const cOutM = matchValueWithUnit(norm, new RegExp(`(?:nồng độ ra|C_?ra|C_?out|C2)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (cOutM) setField('C_out', cOutM.val, cOutM.raw);
      const wM = matchValueWithUnit(norm, new RegExp(`(?:vận tốc khí|w_?k|w)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(m\\s*\\/\\s*s)`, 'i'));
      if (wM) setField('w_gas', wM.val, wM.raw);
      const htuM = matchValueWithUnit(norm, new RegExp(`HTU\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (htuM) setField('HTU', htuM.val, htuM.raw);
    } else if (target.subMode === 'landfill') {
      const mM = matchValueWithUnit(norm, new RegExp(`(?:lượng rác|khối lượng rác|\\bM\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(tấn\\s*\\/\\s*ngày)?`, 'i'));
      if (mM) setField('M_ton_day', mM.val, mM.raw);
      const yM = matchValueWithUnit(norm, new RegExp(`(?:thời gian|tuổi thọ)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*năm|(\\d+)\\s*năm`, 'i'));
      if (yM) setField('years', yM.val, yM.raw);
      const hM = matchValueWithUnit(norm, new RegExp(`(?:chiều cao đắp|\\bH\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*m`, 'i'));
      if (hM) setField('H_fill', hM.val, hM.raw);
      const rM = matchValueWithUnit(norm, new RegExp(`(?:lượng mưa)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(mm)?`, 'i'));
      if (rM) setField('rain_mm_yr', rM.val, rM.raw);
    }
  } else if (target.domain === 'hydraulics') {
    if (target.subMode === 'open_channel') {
      const bM = matchValueWithUnit(norm, new RegExp(`(?:bề rộng|chiều rộng|\\bb\\b)\\s*(?:đáy)?\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(m|cm)?`, 'i'));
      if (bM) setField('b', bM.unit === 'cm' ? bM.val / 100 : bM.val, bM.raw);
      const mM = matchValueWithUnit(norm, new RegExp(`(?:hệ số mái|\\bm\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (mM && mM.val >= 0 && mM.val <= 10) setField('m', mM.val, mM.raw);
      const nM = matchValueWithUnit(norm, new RegExp(`(?:hệ số nhám|\\bn\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (nM && nM.val > 0 && nM.val < 0.2) setField('n', nM.val, nM.raw);

      const s1 = matchValueWithUnit(norm, new RegExp(`(?:S_?0?1|i_?1)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      const s2 = matchValueWithUnit(norm, new RegExp(`(?:S_?0?2|i_?2)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      const s3 = matchValueWithUnit(norm, new RegExp(`(?:S_?0?3|i_?3)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (s1) setField('S01', s1.val, s1.raw);
      if (s2) setField('S02', s2.val, s2.raw);
      if (s3) setField('S03', s3.val, s3.raw);

      if (!s1) {
        const sAny = matchValueWithUnit(norm, new RegExp(`(?:độ dốc|S_?0|S₀)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
        if (sAny) setField('S01', sAny.val, sAny.raw);
      }
      const rCount = s3 ? 3 : s2 ? 2 : 1;
      setField('reachCount', rCount, `${rCount} đoạn`);

      const hcM = matchValueWithUnit(norm, new RegExp(`(?:hc|co hẹp)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(m)?`, 'i'));
      if (hcM) {
        setField('hc', hcM.val, hcM.raw);
        setField('upstreamMode', /tại b/i.test(norm) ? 'gate_B' : 'gate', 'Có cửa cống');
      }
      if (/đổ ra sông|cửa xả thấp/i.test(tLow)) setField('downstreamMode', 'river', 'Đổ ra sông');
      if (/rất dài/.test(tLow)) setField('reachMode1', 'long', 'Rất dài');
      if (/ngắn|hữu hạn/.test(tLow)) setField('reachMode2', 'short', 'Ngắn/HH');
    } else if (target.subMode === 'gravity_pipe') {
      const dM = matchValueWithUnit(norm, new RegExp(`(?:đường kính|\\bD\\b|DN)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(mm|cm|m)?`, 'i'));
      if (dM) setField('D_mm', dM.unit === 'm' ? dM.val * 1000 : dM.unit === 'cm' ? dM.val * 10 : dM.val, dM.raw);
      const iM = matchValueWithUnit(norm, new RegExp(`(?:độ dốc|\\bi\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (iM) setField('i', iM.val, iM.raw);
    } else {
      const dM = matchValueWithUnit(norm, new RegExp(`(?:đường kính|\\bD\\b|DN)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(mm|cm|m)?`, 'i'));
      if (dM) setField('D_mm', dM.unit === 'm' ? dM.val * 1000 : dM.unit === 'cm' ? dM.val * 10 : dM.val, dM.raw);
      const lM = matchValueWithUnit(norm, new RegExp(`(?:chiều dài|\\bL\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}\\s*(km|m)?`, 'i'));
      if (lM) setField('L_m', lM.unit === 'km' ? lM.val * 1000 : lM.val, lM.raw);
      const hM = matchValueWithUnit(norm, new RegExp(`(?:H_?hh|chênh cao|chiều cao hình học)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (hM) setField('H_geo', hM.val, hM.raw);
      const zM = matchValueWithUnit(norm, new RegExp(`(?:tổng hệ số|∑ζ|zeta|cục bộ)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (zM) setField('sumZeta', zM.val, zM.raw);
      const etaM = matchValueWithUnit(norm, new RegExp(`(?:hiệu suất|η)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
      if (etaM) setField('eta', etaM.val > 1 ? etaM.val / 100 : etaM.val, etaM.raw);
    }
  } else if (target.domain === 'wastewater') {
    const s0M = matchValueWithUnit(norm, new RegExp(`(?:S_?0|BOD5?\\s*vào)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (s0M) setField('S0', s0M.val, s0M.raw);
    const seM = matchValueWithUnit(norm, new RegExp(`(?:S_?e|BOD5?\\s*ra)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (seM) setField('Se', seM.val, seM.raw);
    const mlssM = matchValueWithUnit(norm, new RegExp(`MLSS\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (mlssM) setField('MLSS', mlssM.val, mlssM.raw);
    const tcM = matchValueWithUnit(norm, new RegExp(`(?:tuổi bùn|θc|theta_?c)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (tcM) setField('thetaC', tcM.val, tcM.raw);
    const hrtM = matchValueWithUnit(norm, new RegExp(`(?:HRT|thời gian lưu)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (hrtM) setField('HRT_h', hrtM.val, hrtM.raw);
    const q0M = matchValueWithUnit(norm, new RegExp(`(?:tải trọng bề mặt|q_?0)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (q0M) setField('q0', q0M.val, q0M.raw);
    const hM = matchValueWithUnit(norm, new RegExp(`(?:H_?hx|chiều sâu)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (hM) setField(target.subMode === 'clarifier' ? 'H_settling' : 'H_hx', hM.val, hM.raw);
  } else if (target.domain === 'waterSupply') {
    const vfM = matchValueWithUnit(norm, new RegExp(`(?:tốc độ lọc|v_?lọc)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (vfM) setField('v_filt', vfM.val, vfM.raw);
    const nM = matchValueWithUnit(norm, new RegExp(`(?:số bể|số ngăn|\\bN\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (nM) setField('N', Math.round(nM.val), nM.raw);
    const vsM = matchValueWithUnit(norm, new RegExp(`(?:vận tốc lắng|v_?ngang)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (vsM) setField('v_sed_mms', vsM.val, vsM.raw);
    const hM = matchValueWithUnit(norm, new RegExp(`(?:chiều sâu|\\bH\\b)\\s*(?:=|là|:)?\\s*${NUM_TOKEN}`, 'i'));
    if (hM) setField('H_sed', hM.val, hM.raw);
  }

  return {
    domain: target.domain,
    subMode: target.subMode,
    label: target.label,
    confidence: target.confidence,
    params,
    rawInputs,
    matchedFields,
    normalizedText: norm
  };
}

/**
 * Optional Gemini Vision prompt for users who provide their own API key for blurry/handwritten exams.
 */
export function buildGeminiVisionPrompt() {
  const schemaSummary = SCAN_TARGETS.map((t) => `- ${t.domain}/${t.subMode}: ${Object.keys(t.fields).join(', ')}`).join('\n');
  return `Bạn là trợ lý trích xuất đề bài kỹ thuật môi trường & thủy lực. Hãy đọc ảnh đề bài và trả về DUY NHẤT JSON hợp lệ (không markdown) có cấu trúc:
{"domain":"...","subMode":"...","params":{...}}
Chọn đúng domain/subMode trong danh sách sau và quy đổi đơn vị khớp với tên biến (Q là m3/s cho open_channel, Q_Ls là L/s cho gravity_pipe, Q_m3h là m3/h cho khí thải/bơm, Q_day là m3/ngày cho nước cấp/thải, dParticle là micromet, rhoP là kg/m3, T_C là độ C):
${schemaSummary}`;
}
