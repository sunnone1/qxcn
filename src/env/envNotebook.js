import { fmtNum } from '../solver/math.js';
import { renderKaTeXHtml } from '../render/katexHelper.js';
import { PIPE_ROUGHNESS, solveGravityPipe, solvePressurePump } from './hydraulics.js';
import { solveOpenChannel } from './openChannel.js';
import { solveAerotank, solveEqualizationTank, solveSecondaryClarifier } from './wastewater.js';
import { solveCoagSedimentation, solveRapidFilter } from './waterSupply.js';
import { CYCLONE_FAMILIES, solveAbsorber, solveCyclone, solveLandfill } from './airSolid.js';
import {
  renderAirSolidSvg,
  renderHydraulicsSvg,
  renderWastewaterSvg,
  renderWaterSupplySvg
} from '../render/envSvgDiagrams.js';

export function createInitialEnvState() {
  return {
    hydraulics: { subMode: 'open_channel', params: { reachCount: 2, hasGate: false, downstreamMode: 'uniform' } },
    wastewater: { subMode: 'aerotank', params: {} },
    waterSupply: { subMode: 'rapid_filter', params: {} },
    airSolid: { subMode: 'cyclone', params: {} }
  };
}

function isPos(val) {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

function isNum(val) {
  return typeof val === 'number' && Number.isFinite(val);
}

export function hasRequiredInputs(tab, subMode, p) {
  if (!p) return false;
  if (tab === 'hydraulics') {
    if (subMode === 'open_channel') {
      const rCnt = Math.max(1, Math.min(3, Math.round(Number(p.reachCount) || 2)));
      if (!isPos(p.Q) || !isPos(p.b) || !isPos(p.n) || !isNum(p.S01)) return false;
      if (rCnt >= 2 && !isNum(p.S02)) return false;
      if (rCnt >= 3 && !isNum(p.S03)) return false;
      if (p.hasGate && !isPos(p.hc)) return false;
      if (p.downstreamMode === 'custom' && !isPos(p.hTail)) return false;
      return true;
    }
    if (subMode === 'gravity_pipe') return isPos(p.Q_Ls) && isPos(p.D_mm) && isPos(p.i);
    return isPos(p.Q_m3h) && isPos(p.D_mm) && isPos(p.L_m);
  }
  if (tab === 'wastewater') {
    if (subMode === 'aerotank') return isPos(p.Q_day) && isPos(p.S0) && isPos(p.Se) && isPos(p.MLSS);
    if (subMode === 'equalization') return isPos(p.Q_day) && isPos(p.HRT_h) && isPos(p.H_hx);
    return isPos(p.Q_day) && isPos(p.q0);
  }
  if (tab === 'waterSupply') {
    if (subMode === 'rapid_filter') return isPos(p.Q_day) && isPos(p.v_filt) && isPos(p.N) && p.N >= 2;
    return isPos(p.Q_day) && isPos(p.v_sed_mms) && isPos(p.H_sed);
  }
  if (subMode === 'cyclone') return isPos(p.Q_m3h) && isPos(p.vIn);
  if (subMode === 'absorber') return isPos(p.Q_m3h) && isPos(p.C_in) && isPos(p.C_out);
  return isPos(p.M_ton_day) && isPos(p.years) && isPos(p.H_fill);
}

export function solveActiveEnvTab(tab, envState) {
  const s = envState[tab];
  if (!hasRequiredInputs(tab, s.subMode, s.params)) {
    return null;
  }
  if (tab === 'hydraulics') {
    if (s.subMode === 'open_channel') return solveOpenChannel(s.params);
    return s.subMode === 'gravity_pipe' ? solveGravityPipe(s.params) : solvePressurePump(s.params);
  }
  if (tab === 'wastewater') {
    if (s.subMode === 'equalization') return solveEqualizationTank(s.params);
    if (s.subMode === 'clarifier') return solveSecondaryClarifier(s.params);
    return solveAerotank(s.params);
  }
  if (tab === 'waterSupply') {
    return s.subMode === 'coag_sed' ? solveCoagSedimentation(s.params) : solveRapidFilter(s.params);
  }
  if (s.subMode === 'absorber') return solveAbsorber(s.params);
  if (s.subMode === 'landfill') return solveLandfill(s.params);
  return solveCyclone(s.params);
}

function fieldInput(id, label, value, placeholder = 'Nhập số...') {
  const dispVal = value !== undefined && value !== null && value !== '' ? value : '';
  return `
    <div>
      <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">${label}</label>
      <input data-env-field="${id}" type="text" inputmode="decimal" value="${dispVal}" placeholder="${placeholder}" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white font-medium placeholder:text-slate-300 focus:outline-none focus:ring-1 focus:ring-blue-500" />
    </div>
  `;
}

export function renderEnvSidebarHtml(tab, envState, res) {
  const cur = envState[tab];
  const p = cur.params;

  let subButtons = [];
  let fieldsHtml = '';

  if (tab === 'hydraulics') {
    subButtons = [
      { id: 'open_channel', label: 'Kênh hở & Nước nhảy' },
      { id: 'gravity_pipe', label: 'Ống tự chảy' },
      { id: 'pressure_pump', label: 'Ống đẩy & Bơm' }
    ];
    if (cur.subMode === 'open_channel') {
      const rCnt = Math.max(1, Math.min(3, Math.round(Number(p.reachCount) || 2)));
      const hasGate = Boolean(p.hasGate);
      fieldsHtml = `
        <div class="space-y-2.5">
          <div class="grid grid-cols-2 gap-2">
            ${fieldInput('Q', 'Lưu lượng Q (m³/s)', p.Q, 'VD: 36')}
            ${fieldInput('b', 'Bề rộng đáy b (m)', p.b, 'VD: 6')}
            ${fieldInput('m', 'Hệ số mái m (0 = HCN)', p.m ?? '', '0 (HCN)')}
            ${fieldInput('n', 'Hệ số nhám n', p.n, 'VD: 0,021')}
          </div>

          <div class="pt-1 border-t border-slate-100 space-y-2">
            <div>
              <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Số đoạn kênh nối tiếp</label>
              <select data-env-field="reachCount" data-rerender-sidebar="true" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white font-semibold">
                <option value="1" ${rCnt === 1 ? 'selected' : ''}>1 đoạn kênh (S₀₁)</option>
                <option value="2" ${rCnt === 2 ? 'selected' : ''}>2 đoạn kênh (S₀₁ → S₀₂)</option>
                <option value="3" ${rCnt === 3 ? 'selected' : ''}>3 đoạn kênh (S₀₁ → S₀₂ → S₀₃)</option>
              </select>
            </div>
            <div class="grid ${rCnt === 3 ? 'grid-cols-3' : rCnt === 2 ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">
              ${fieldInput('S01', 'Độ dốc S₀₁', p.S01, '2x10^-2')}
              ${rCnt >= 2 ? fieldInput('S02', 'Độ dốc S₀₂', p.S02, '4x10^-3') : ''}
              ${rCnt >= 3 ? fieldInput('S03', 'Độ dốc S₀₃', p.S03, '2,5x10^-4') : ''}
            </div>
          </div>

          <div class="pt-1 border-t border-slate-100 space-y-1.5">
            <label class="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
              <input data-env-field="hasGate" data-rerender-sidebar="true" type="checkbox" ${hasGate ? 'checked' : ''} class="env-field-input rounded border-slate-300 text-blue-600" />
              <span>Có cửa cống đầu kênh (hc)</span>
            </label>
            ${hasGate ? fieldInput('hc', 'Độ sâu co hẹp hc (m)', p.hc, 'VD: 0,4') : ''}

            <div>
              <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Điều kiện cuối kênh</label>
              <select data-env-field="downstreamMode" data-rerender-sidebar="true" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white font-medium">
                <option value="uniform" ${!p.downstreamMode || p.downstreamMode === 'uniform' ? 'selected' : ''}>Chảy đều đến cuối đoạn (đđ)</option>
                <option value="river" ${p.downstreamMode === 'river' ? 'selected' : ''}>Đổ ra sông / Cửa xả thấp (M₂)</option>
                <option value="custom" ${p.downstreamMode === 'custom' ? 'selected' : ''}>Mực nước hạ lưu khống chế (h_hl)</option>
              </select>
            </div>
            ${p.downstreamMode === 'custom' ? fieldInput('hTail', 'Độ sâu hạ lưu h_hl (m)', p.hTail, 'VD: 2,0') : ''}
          </div>
        </div>`;
    } else if (cur.subMode === 'gravity_pipe') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_Ls', 'Lưu lượng Q (L/s)', p.Q_Ls, 'VD: 45')}
          ${fieldInput('D_mm', 'Đường kính D (mm)', p.D_mm, 'VD: 300')}
          ${fieldInput('i', 'Độ dốc thủy lực i', p.i, 'VD: 5‰')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Vật liệu / Độ nhám n</label>
            <select data-env-field="materialId" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
              ${PIPE_ROUGHNESS.map((m) => `<option value="${m.id}" ${m.id === p.materialId ? 'selected' : ''}>${m.name.split('(')[0].trim()} (n=${fmtNum(m.n, 3)})</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng bơm Q (m³/h)', p.Q_m3h, 'VD: 120')}
          ${fieldInput('D_mm', 'Đường kính D (mm)', p.D_mm, 'VD: 200')}
          ${fieldInput('L_m', 'Chiều dài ống L (m)', p.L_m, 'VD: 250')}
          ${fieldInput('H_geo', 'Chênh cao Hhh (m)', p.H_geo, 'VD: 12')}
          ${fieldInput('sumZeta', 'Tổng tổn thất cục bộ ∑ζ', p.sumZeta, 'VD: 6,5')}
          ${fieldInput('eta', 'Hiệu suất bơm η', p.eta, 'VD: 0,75')}
        </div>`;
    }
  } else if (tab === 'wastewater') {
    subButtons = [
      { id: 'aerotank', label: 'Bể Aerotank' },
      { id: 'equalization', label: 'Bể Điều Hòa' },
      { id: 'clarifier', label: 'Bể Lắng Đợt II' }
    ];
    if (cur.subMode === 'aerotank') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', p.Q_day, 'VD: 1200')}
          ${fieldInput('N', 'Số đơn nguyên bể N', p.N, 'VD: 2')}
          ${fieldInput('S0', 'BOD₅ vào S₀ (mg/L)', p.S0, 'VD: 260')}
          ${fieldInput('Se', 'BOD₅ ra Se (mg/L)', p.Se, 'VD: 20')}
          ${fieldInput('MLSS', 'Bùn MLSS (mg/L)', p.MLSS, 'VD: 3000')}
          ${fieldInput('thetaC', 'Tuổi bùn θc (ngày)', p.thetaC, 'VD: 8')}
          ${fieldInput('H_hx', 'Chiều sâu Hhx (m)', p.H_hx, 'VD: 4')}
          ${fieldInput('B', 'Chiều rộng 1 bể B (m)', p.B, 'VD: 5')}
          ${fieldInput('deltaN', 'NH₄⁺-N khử ΔN (mg/L)', p.deltaN, 'VD: 25')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Chuẩn xả thải QCVN 40</label>
            <select data-env-field="qcvnTarget" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
              <option value="30" ${Number(p.qcvnTarget ?? 30) === 30 ? 'selected' : ''}>Cột A (BOD₅ ≤ 30 mg/L)</option>
              <option value="50" ${Number(p.qcvnTarget) === 50 ? 'selected' : ''}>Cột B (BOD₅ ≤ 50 mg/L)</option>
            </select>
          </div>
        </div>`;
    } else if (cur.subMode === 'equalization') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', p.Q_day, 'VD: 1200')}
          ${fieldInput('HRT_h', 'Thời gian lưu HRT (h)', p.HRT_h, 'VD: 5')}
          ${fieldInput('H_hx', 'Chiều sâu Hhx (m)', p.H_hx, 'VD: 3,5')}
          ${fieldInput('N', 'Số bể N', p.N, 'VD: 1')}
          ${fieldInput('LB_ratio', 'Tỷ lệ L / B', p.LB_ratio, 'VD: 2')}
          ${fieldInput('airRate', 'Khí khuấy (m³/m³·ph)', p.airRate, 'VD: 0,015')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', p.Q_day, 'VD: 1200')}
          ${fieldInput('Kh', 'Hệ số Kh', p.Kh, 'VD: 1,4')}
          ${fieldInput('q0', 'Tải bề mặt q₀ (m³/m²·ng)', p.q0, 'VD: 20')}
          ${fieldInput('N', 'Số bể tròn N', p.N, 'VD: 2')}
          ${fieldInput('H_settling', 'Chiều sâu lắng (m)', p.H_settling, 'VD: 3,2')}
          ${fieldInput('R_recycle', 'Tuần hoàn bùn R', p.R_recycle, 'VD: 0,6')}
        </div>`;
    }
  } else if (tab === 'waterSupply') {
    subButtons = [
      { id: 'rapid_filter', label: 'Bể Lọc Nhanh' },
      { id: 'coag_sed', label: 'Tạo Bông & Lắng' }
    ];
    if (cur.subMode === 'rapid_filter') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Công suất Q (m³/ngđ)', p.Q_day, 'VD: 5000')}
          ${fieldInput('v_filt', 'Tốc độ lọc (m/h)', p.v_filt, 'VD: 8')}
          ${fieldInput('N', 'Số bể lọc N (≥ 2)', p.N, 'VD: 4')}
          ${fieldInput('h_sand', 'Chiều dày cát (m)', p.h_sand, 'VD: 0,8')}
          ${fieldInput('q_wash', 'Cường độ rửa (L/s·m²)', p.q_wash, 'VD: 14')}
          ${fieldInput('t_wash_min', 'Thời gian rửa (phút)', p.t_wash_min, 'VD: 6')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Công suất Q (m³/ngđ)', p.Q_day, 'VD: 5000')}
          ${fieldInput('N', 'Số ngăn lắng N', p.N, 'VD: 2')}
          ${fieldInput('t_floc_min', 'T.gian tạo bông (phút)', p.t_floc_min, 'VD: 20')}
          ${fieldInput('G_floc', 'Gradient G (s⁻¹)', p.G_floc, 'VD: 40')}
          ${fieldInput('v_sed_mms', 'Vận tốc lắng (mm/s)', p.v_sed_mms, 'VD: 8')}
          ${fieldInput('H_sed', 'Chiều sâu lắng H (m)', p.H_sed, 'VD: 3,2')}
        </div>`;
    }
  } else {
    subButtons = [
      { id: 'cyclone', label: 'Cyclone Bụi' },
      { id: 'absorber', label: 'Tháp Hấp Thụ' },
      { id: 'landfill', label: 'Bãi Chôn Lấp' }
    ];
    if (cur.subMode === 'cyclone') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng khí Q (m³/h)', p.Q_m3h, 'VD: 5400')}
          ${fieldInput('T_C', 'Nhiệt độ khí (°C)', p.T_C, 'VD: 80')}
          ${fieldInput('vIn', 'Vận tốc cửa vào (m/s)', p.vIn, 'VD: 16')}
          ${fieldInput('rhoP', 'Tỷ trọng bụi (kg/m³)', p.rhoP, 'VD: 2200')}
          ${fieldInput('dParticle', 'Cỡ hạt bụi d (μm)', p.dParticle, 'VD: 15')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Kiểu Cyclone</label>
            <select data-env-field="familyId" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
              ${CYCLONE_FAMILIES.map((f) => `<option value="${f.id}" ${f.id === p.familyId ? 'selected' : ''}>${f.name.split('(')[0].trim()}</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else if (cur.subMode === 'absorber') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng khí Q (m³/h)', p.Q_m3h, 'VD: 6000')}
          ${fieldInput('w_gas', 'Vận tốc khí tháp (m/s)', p.w_gas, 'VD: 1,1')}
          ${fieldInput('C_in', 'Nồng độ vào (mg/Nm³)', p.C_in, 'VD: 1200')}
          ${fieldInput('C_out', 'Nồng độ ra (mg/Nm³)', p.C_out, 'VD: 150')}
          ${fieldInput('HTU', 'Chiều cao 1 ĐVTK HTU (m)', p.HTU, 'VD: 0,65')}
          ${fieldInput('qcvnLimit', 'Ngưỡng QCVN (mg/Nm³)', p.qcvnLimit, 'VD: 500')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('M_ton_day', 'Lượng rác (tấn/ngày)', p.M_ton_day, 'VD: 80')}
          ${fieldInput('years', 'Thời gian (năm)', p.years, 'VD: 15')}
          ${fieldInput('density', 'Tỷ trọng (tấn/m³)', p.density, 'VD: 0,8')}
          ${fieldInput('H_fill', 'Chiều cao đắp (m)', p.H_fill, 'VD: 12')}
          ${fieldInput('rain_mm_yr', 'Lượng mưa (mm/năm)', p.rain_mm_yr, 'VD: 1800')}
          ${fieldInput('infilCoef', 'Hệ số thấm C', p.infilCoef, 'VD: 0,3')}
        </div>`;
    }
  }

  let statusCard = '';
  if (!res) {
    statusCard = `
      <div class="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-slate-700">3. TRẠNG THÁI</span>
          <span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 text-slate-600">CHỜ NHẬP SỐ LIỆU</span>
        </div>
        <p class="text-[11px] text-slate-500">Nhập các thông số đầu vào phía trên để tự động giải và đối chiếu tiêu chuẩn.</p>
      </div>`;
  } else {
    const passCount = res.checks.filter((c) => c.pass).length;
    const totalChecks = res.checks.length;
    statusCard = `
      <div class="rounded-xl border p-3 space-y-1.5 ${res.allPass ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold ${res.allPass ? 'text-emerald-900' : 'text-amber-900'}">3. TRẠNG THÁI ĐỐI CHIẾU</span>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${res.allPass ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
            ${res.allPass ? `✓ ĐẠT ${passCount}/${totalChecks}` : `⚠ ${passCount}/${totalChecks} ĐẠT`}
          </span>
        </div>
        <p class="text-[11px] ${res.allPass ? 'text-emerald-800' : 'text-amber-900'}">
          ${res.allPass ? 'Tất cả thông số đều nằm trong ngưỡng tiêu chuẩn TCVN / QCVN.' : 'Có thông số vượt ngưỡng chuẩn — xem bảng đối chiếu chi tiết bên phải để điều chỉnh.'}
        </p>
      </div>`;
  }

  return `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">1. CHỌN HẠNG MỤC TÍNH TOÁN</div>
      <div class="grid ${subButtons.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5">
        ${subButtons
          .map(
            (b) => `<button data-env-sub="${b.id}" class="env-sub-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition ${
              cur.subMode === b.id ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }">${b.label}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[11px] font-bold uppercase tracking-wide text-slate-700">2. THÔNG SỐ ĐẦU VÀO</span>
        <span class="text-[10px] text-slate-400">Hỗ trợ: 2x10^3, 5‰</span>
      </div>
      ${fieldsHtml}
    </div>

    ${statusCard}
  `;
}

function buildSummarySpecs(tab, res) {
  if (tab === 'hydraulics') {
    if (res.subMode === 'open_channel') {
      const h0Str = res.reaches
        .map((r) => `h₀${r.index}=${r.h0 !== null ? fmtNum(r.h0, 3) + 'm' : '—'} (${r.slopeType})`)
        .join(' • ');
      return [
        ['Độ sâu phân giới hk', `${fmtNum(res.hk, 3)} m (vk = ${fmtNum(res.vk, 2)} m/s)`],
        ['Độ dốc phân giới Sc', `${fmtNum(res.Sk, 5)} (${fmtNum(res.Sk * 1000, 2)}‰)`],
        ['Độ sâu đều từng đoạn', h0Str],
        ['Cửa cống & Liên hiệp', res.hasGate ? `hc=${fmtNum(res.hc, 2)}m → hc''=${fmtNum(res.hcConj, 3)}m` : 'Không có cửa cống (chảy tự nhiên)']
      ];
    }
    if (res.subMode === 'gravity_pipe') {
      return [
        ['Đường kính ống D', `${res.D_mm} mm`],
        ['Độ đầy h/D', `${fmtNum(res.solved.y, 3)} (h = ${fmtNum(res.solved.y * res.D_mm, 1)} mm)`],
        ['Vận tốc dòng chảy v', `${fmtNum(res.solved.v, 2)} m/s`],
        ['Lưu lượng đầy Qđầy', `${fmtNum(res.full.Q * 1000, 1)} L/s`]
      ];
    }
    return [
      ['Lưu lượng & Đường kính', `${fmtNum(res.Q_m3h, 0)} m³/h • D${res.D_mm} mm`],
      ['Vận tốc ống đẩy v', `${fmtNum(res.v, 2)} m/s`],
      ['Tổn thất (hf + hc)', `${fmtNum(res.hf + res.hc, 2)} m`],
      ['Cột áp & Động cơ bơm', `H = ${fmtNum(res.H_total, 2)} m • N = ${fmtNum(res.P_motor_kW, 2)} kW`]
    ];
  }
  if (tab === 'wastewater') {
    if (res.unitType === 'aerotank') {
      return [
        ['Số bể & Kích thước', `${res.N} bể (${fmtNum(res.L, 1)} × ${fmtNum(res.B, 1)} × ${fmtNum(res.H_total, 1)} m)`],
        ['Thể tích & HRT thực', `${fmtNum(res.V_actual, 1)} m³ (${fmtNum(res.HRT_h, 2)} giờ)`],
        ['Tỷ số F/M & Lv', `${fmtNum(res.FM, 3)} • ${fmtNum(res.Lv, 2)} kg/m³·ng`],
        ['Bùn dư & Cấp khí', `${fmtNum(res.Px_tss, 1)} kg TSS/ng • ${fmtNum(res.Q_air_m3h, 1)} m³/h`]
      ];
    }
    if (res.unitType === 'equalization') {
      return [
        ['Số bể & Kích thước', `${res.N} bể (${fmtNum(res.L, 1)} × ${fmtNum(res.B, 1)} × ${fmtNum(res.H_total, 1)} m)`],
        ['Thể tích chọn', `${fmtNum(res.V_actual, 1)} m³`],
        ['HRT thực tế', `${fmtNum(res.HRT_actual, 2)} giờ`],
        ['Khí khuấy trộn', `${fmtNum(res.Q_air_m3h, 1)} m³/h`]
      ];
    }
    return [
      ['Số bể & Đường kính', `${res.N} bể tròn D = ${fmtNum(res.D, 1)} m`],
      ['Chiều cao tổng', `H = ${fmtNum(res.H_total, 1)} m (H_lắng = ${fmtNum(res.H_hx, 1)} m)`],
      ['Thời gian lưu ở Qmax', `${fmtNum(res.HRT_h, 2)} giờ`],
      ['SLR & Tải máng tràn', `${fmtNum(res.SLR, 1)} kg/m²·ng • ${fmtNum(res.weirLoad, 1)} m³/m·ng`]
    ];
  }
  if (tab === 'waterSupply') {
    if (res.unitType === 'rapid_filter') {
      return [
        ['Số bể lọc & Kích thước', `${res.N} bể (${fmtNum(res.L, 1)} × ${fmtNum(res.B, 1)} m)`],
        ['Vận tốc lọc / Tăng cường', `${fmtNum(res.v_actual, 2)} / ${fmtNum(res.v_forced, 2)} m/h`],
        ['Lưu lượng bơm rửa lọc', `${fmtNum(res.Q_wash_Ls, 1)} L/s (${fmtNum(res.Q_wash_m3h, 1)} m³/h)`],
        ['Nước rửa lọc / ngày', `${fmtNum(res.V_wash_daily, 1)} m³/ng (${fmtNum(res.washPct, 2)}%)`]
      ];
    }
    return [
      ['Ngăn tạo bông', `V = ${fmtNum(res.V_floc, 1)} m³ (GT = ${fmtNum(res.GT, 0)})`],
      ['Kích thước bể lắng', `${res.N} ngăn (${fmtNum(res.L, 1)} × ${fmtNum(res.B, 1)} × ${fmtNum(res.H, 1)} m)`],
      ['Vận tốc dòng ngang', `${fmtNum(res.v_actual_mms, 2)} mm/s`],
      ['Thời gian lưu lắng', `${fmtNum(res.t_sed_h, 2)} giờ (L/H = ${fmtNum(res.LH_ratio, 1)})`]
    ];
  }
  if (res.unitType === 'cyclone') {
    return [
      ['Đường kính Cyclone', `D = ${res.D_mm} mm (H = ${fmtNum(res.H_total, 2)} m)`],
      ['Cửa vào & Ống thoát', `${fmtNum(res.a * 1000, 0)}×${fmtNum(res.b * 1000, 0)} mm • Do = ${fmtNum(res.Do * 1000, 0)} mm`],
      ['Đường kính cắt & Hiệu suất', `d₅₀ = ${fmtNum(res.d50_um, 2)} μm • η = ${fmtNum(res.eta_d, 1)}%`],
      ['Tổn thất áp suất ΔP', `${fmtNum(res.dP_Pa, 0)} Pa`]
    ];
  }
  if (res.unitType === 'absorber') {
    return [
      ['Đường kính & Chiều cao', `D = ${fmtNum(res.D, 1)} m • Hđệm = ${fmtNum(res.H_pack, 2)} m`],
      ['Hiệu suất xử lý khí', `${fmtNum(res.eff, 1)}% (NTU = ${fmtNum(res.NTU, 2)})`],
      ['Lưu lượng dung dịch tưới', `${fmtNum(res.Q_liq_m3h, 2)} m³/h`],
      ['Tổn thất áp suất tháp', `≈ ${fmtNum(res.dP_Pa, 0)} Pa`]
    ];
  }
  return [
    ['Tổng lượng rác & Thể tích', `${fmtNum(res.M_ton_day * 365 * res.years, 0)} tấn • ${fmtNum(res.V_total, 0)} m³`],
    ['Diện tích ô chôn lấp', `${fmtNum(res.Area_ha, 2)} ha (≈ ${fmtNum(res.sideSquare, 0)}×${fmtNum(res.sideSquare, 0)} m)`],
    ['Chiều cao bãi rác', `${fmtNum(res.H_fill, 1)} m`],
    ['Nước rỉ rác phát sinh', `${fmtNum(res.Q_leachate_day, 1)} m³/ngày`]
  ];
}

export function renderEnvNotebookColumns(tab, res) {
  if (!res) {
    const leftHtml = `
      <div class="rounded-xl border border-dashed border-slate-300 bg-white/80 p-8 text-center space-y-2">
        <div class="text-2xl">📐</div>
        <div class="text-sm font-bold text-slate-700">Khu vực vẽ Sơ đồ &amp; Biểu đồ</div>
        <p class="text-xs text-slate-500 max-w-sm mx-auto">Nhập số liệu bài toán của bạn ở bảng bên trái để hiển thị mặt cắt dọc, đường mặt nước / bước nhảy hoặc sơ đồ công trình.</p>
      </div>`;
    const rightHtml = `
      <div class="rounded-xl border border-dashed border-slate-300 bg-white/80 p-8 text-center space-y-2">
        <div class="text-2xl">📝</div>
        <div class="text-sm font-bold text-slate-700">Khu vực Trình bày Cách làm &amp; Đối chiếu</div>
        <p class="text-xs text-slate-500 max-w-sm mx-auto">Hệ thống sạch hoàn toàn, không chứa bài mẫu có sẵn. Khi nhập đủ thông số bắt buộc, lời giải tự luận từng bước (KaTeX) và kiểm tra tiêu chuẩn sẽ hiện ngay tại đây.</p>
      </div>`;
    return { leftHtml, rightHtml };
  }

  let svgHtml = '';
  if (tab === 'hydraulics') svgHtml = renderHydraulicsSvg(res);
  else if (tab === 'wastewater') svgHtml = renderWastewaterSvg(res);
  else if (tab === 'waterSupply') svgHtml = renderWaterSupplySvg(res);
  else svgHtml = renderAirSolidSvg(res);

  const specs = buildSummarySpecs(tab, res);

  const leftHtml = `
    <div class="space-y-2">
      <div class="text-xs font-extrabold tracking-wide text-slate-800 uppercase">SƠ ĐỒ CÔNG NGHỆ &amp; KÍCH THƯỚC THIẾT KẾ</div>
      <div class="rounded-lg border border-slate-200 bg-white/85 p-1.5">
        ${svgHtml}
      </div>
    </div>

    <div class="rounded-xl border border-slate-200 bg-white/90 p-3 space-y-2">
      <div class="text-xs font-extrabold tracking-wide text-slate-800 uppercase">BẢNG THÔNG SỐ ĐẦU RA TÓM TẮT</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        ${specs
          .map(
            ([k, v]) => `
            <div class="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2">
              <div class="text-[10.5px] text-slate-500 font-medium">${k}</div>
              <div class="text-xs font-bold text-slate-900 mt-0.5">${v}</div>
            </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  const narrationBlock =
    res.subMode === 'open_channel' && res.narration?.length
      ? `<div class="space-y-2 pt-1">
          <div class="text-xs font-extrabold tracking-wide text-blue-900 uppercase">2. ĐƯỜNG MẶT NƯỚC ĐI TỪ ĐÂU ĐẾN ĐÂU</div>
          ${
            res.flowChain?.length
              ? `<div class="rounded-lg bg-blue-600 text-white px-3 py-2 text-xs font-bold tracking-wide shadow-sm">
                  Chuỗi đường nước: ${res.flowChain.join(' → ')}
                </div>`
              : ''
          }
          <div class="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-1.5 text-xs text-slate-800 leading-relaxed">
            ${res.narration.map((line, i) => `<div><b>• Bước ${i + 1}:</b> ${line}</div>`).join('')}
          </div>
        </div>`
      : '';

  const checkSectionIdx = narrationBlock ? 3 : 2;

  const rightHtml = `
    <div class="space-y-2">
      <div class="text-xs font-extrabold tracking-wide text-slate-800 uppercase">1. TRÌNH TỰ TÍNH TOÁN CHI TIẾT (CÁCH LÀM)</div>
      <div class="rounded-xl border border-slate-200 bg-white/90 p-3 space-y-2.5">
        ${res.katexSteps
          .map((tex) => `<div class="border-b border-dashed border-slate-100 pb-1.5 last:border-b-0 last:pb-0 overflow-x-auto">${renderKaTeXHtml(tex, false)}</div>`)
          .join('')}
      </div>
    </div>

    ${narrationBlock}

    <div class="space-y-2 pt-1">
      <div class="flex items-center justify-between">
        <div class="text-xs font-extrabold tracking-wide text-slate-800 uppercase">${checkSectionIdx}. ĐỐI CHIẾU &amp; KIỂM TRA TỪNG MỤC (TCVN / QCVN)</div>
        <span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold ${res.allPass ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-rose-100 text-rose-800 border border-rose-300'}">
          ${res.allPass ? '✓ ĐẠT CHUẨN' : '⚠ CẦN RÀ SOÁT'}
        </span>
      </div>
      <div class="space-y-2">
        ${res.checks
          .map(
            (chk) => `
            <div class="rounded-xl border px-3 py-2 bg-white/90 ${chk.pass ? 'border-emerald-200' : 'border-rose-300 bg-rose-50/40'}">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-slate-900">${chk.name}</span>
                <span class="shrink-0 px-2 py-0.5 rounded text-[10px] font-bold ${chk.pass ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-600 text-white'}">
                  ${chk.pass ? '✓ ĐẠT' : '✕ CẦN CHỈNH'}
                </span>
              </div>
              <div class="grid grid-cols-2 gap-2 mt-1 text-[11px]">
                <div class="text-slate-700">Tính toán: <b class="text-slate-900">${chk.calc}</b></div>
                <div class="text-slate-700">Tiêu chuẩn: <b class="text-blue-800">${chk.limit}</b></div>
              </div>
              <div class="text-[11px] text-slate-500 mt-0.5">${chk.note}</div>
            </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  return { leftHtml, rightHtml };
}
