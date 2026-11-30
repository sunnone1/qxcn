import { fmtNum, fmtSciText } from '../solver/math.js';
import { renderKaTeXHtml } from '../render/katexHelper.js';
import { PIPE_ROUGHNESS, solveGravityPipe, solvePressurePump } from './hydraulics.js';
import { solveOpenChannel } from './openChannel.js';
import { solveAerotank, solveEqualizationTank, solveSecondaryClarifier } from './wastewater.js';
import { solveCoagSedimentation, solveRapidFilter } from './waterSupply.js';
import { CYCLONE_FAMILIES, solveAbsorber, solveCyclone, solveLandfill, solveSettlingChamber } from './airSolid.js';
import {
  renderAirSolidSvg,
  renderHydraulicsSvg,
  renderWastewaterSvg,
  renderWaterSupplySvg
} from '../render/envSvgDiagrams.js';

export const UNIT_GROUPS = {
  flow_m3s: [{ key: 'm3s', label: 'm³/s', factor: 1 }, { key: 'Ls', label: 'L/s', factor: 0.001 }],
  slope: [
    { key: 'raw', label: 'Hệ số', factor: 1 },
    { key: 'e-4', label: '×10⁻⁴', factor: 1e-4 },
    { key: 'pct', label: '%', factor: 0.01 }
  ]
};

export function getUnitFactor(field, units = {}) {
  const map = { Q: 'flow_m3s', S01: 'slope', S02: 'slope', S03: 'slope', i: 'slope' };
  const list = UNIT_GROUPS[map[field]];
  if (!list) return 1;
  const uKey = units[field] || list[0].key;
  return list.find((u) => u.key === uKey)?.factor ?? 1;
}

export function createInitialEnvState() {
  return {
    hydraulics: {
      subMode: 'open_channel',
      params: {
        reachCount: 2,
        upstreamMode: 'auto',
        hasGate: false,
        downstreamMode: 'uniform',
        jumpScenario: 'auto',
        varWidth: false,
        reachMode1: 'normal',
        reachMode2: 'normal',
        reachMode3: 'normal'
      },
      rawInputs: {}
    },
    wastewater: { subMode: 'aerotank', params: {}, rawInputs: {} },
    waterSupply: { subMode: 'rapid_filter', params: {}, rawInputs: {} },
    airSolid: { subMode: 'cyclone', params: {}, rawInputs: {} }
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
      const hasMainB = p.varWidth ? isPos(p.b1) : isPos(p.b);
      if (!isPos(p.Q) || !hasMainB || !isPos(p.n) || !isNum(p.S01)) return false;
      if (rCnt >= 2 && !isNum(p.S02)) return false;
      if (rCnt >= 3 && !isNum(p.S03)) return false;
      if (p.varWidth) {
        if (rCnt >= 2 && !isPos(p.b2)) return false;
        if (rCnt >= 3 && !isPos(p.b3)) return false;
      }
      if ((p.upstreamMode === 'gate' || p.upstreamMode === 'gate_B' || p.hasGate) && !isPos(p.hc)) return false;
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
  if (subMode === 'settling_chamber') return isPos(p.Q_m3h) && (isPos(p.u_gas) || (isPos(p.B_m) && isPos(p.H_m)));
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
  if (tab === 'airSolid') {
    if (s.subMode === 'settling_chamber') return solveSettlingChamber(s.params);
    if (s.subMode === 'absorber') return solveAbsorber(s.params);
    if (s.subMode === 'landfill') return solveLandfill(s.params);
    return solveCyclone(s.params);
  }
  return null;
}

export function getFieldContextKind(field) {
  if (['S01', 'S02', 'S03', 'i'].includes(field)) return 'slope';
  if (['Q', 'Q_Ls', 'Q_m3h', 'Q_day'].includes(field)) return `flow:${field}`;
  if (['b', 'b1', 'b2', 'b3', 'hc', 'hTail', 'L_m', 'D_mm'].includes(field)) return `len:${field}`;
  return 'generic';
}

export function renderContextHelperHtml(field = 'S01') {
  const kind = getFieldContextKind(field);
  if (kind === 'slope') {
    return `
      <span class="text-[10.5px] font-semibold text-blue-800 shrink-0">Độ dốc:</span>
      <div class="flex items-center gap-1 flex-wrap">
        <button type="button" data-ctx-append="x10^-2" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-mono font-bold text-slate-800">×10⁻²</button>
        <button type="button" data-ctx-append="x10^-3" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-mono font-bold text-slate-800">×10⁻³</button>
        <button type="button" data-ctx-append="x10^-4" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-mono font-bold text-slate-800">×10⁻⁴</button>
        <button type="button" data-ctx-append="‰" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-mono font-bold text-slate-800">‰</button>
        <button type="button" data-ctx-append="%" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-mono font-bold text-slate-800">%</button>
      </div>`;
  }
  if (kind.startsWith('flow:')) {
    const fName = kind.split(':')[1];
    const btns =
      fName === 'Q'
        ? [
            ['Đổi L/s → m³/s', 0.001],
            ['Đổi m³/h → m³/s', 1 / 3600]
          ]
        : fName === 'Q_Ls'
          ? [['Đổi m³/s → L/s', 1000]]
          : fName === 'Q_day'
            ? [
                ['m³/h → m³/ng', 24],
                ['L/s → m³/ng', 86.4]
              ]
            : [
                ['L/s → m³/h', 3.6],
                ['m³/s → m³/h', 3600]
              ];
    return `
      <span class="text-[10.5px] font-semibold text-emerald-800 shrink-0">Đổi nhanh:</span>
      <div class="flex items-center gap-1 flex-wrap">
        ${btns.map(([lbl, mul]) => `<button type="button" data-ctx-scale="${mul}" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold text-emerald-900">${lbl}</button>`).join('')}
        <button type="button" data-ctx-append="x10^3" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700">×10³</button>
      </div>`;
  }
  if (kind.startsWith('len:')) {
    const fName = kind.split(':')[1];
    const btns =
      fName === 'D_mm'
        ? [
            ['cm → mm', 10],
            ['m → mm', 1000]
          ]
        : fName === 'L_m'
          ? [['km → m', 1000]]
          : [
              ['cm → m', 0.01],
              ['mm → m', 0.001]
            ];
    return `
      <span class="text-[10.5px] font-semibold text-slate-700 shrink-0">Đổi nhanh:</span>
      <div class="flex items-center gap-1 flex-wrap">
        ${btns.map(([lbl, mul]) => `<button type="button" data-ctx-scale="${mul}" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-slate-200 text-[11px] font-semibold text-slate-800">${lbl}</button>`).join('')}
      </div>`;
  }
  return `
    <span class="text-[10.5px] text-slate-500 shrink-0">Nhập nhanh:</span>
    <div class="flex items-center gap-1 flex-wrap">
      <button type="button" data-ctx-append="x10^" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700">×10^</button>
      <button type="button" data-ctx-append="x10^-" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700">×10⁻</button>
      <button type="button" data-ctx-append="e-" class="ctx-helper-btn px-2 py-1 rounded bg-white hover:bg-blue-100 border border-slate-200 text-[11px] font-mono font-bold text-slate-700">e-</button>
    </div>`;
}

function escapeAttr(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fieldInput(id, label, curState, placeholder = 'Nhập số...') {
  const params = curState.params || {};
  const rawInputs = curState.rawInputs || {};
  const raw = rawInputs[id];
  const dispVal = raw !== undefined && raw !== null ? raw : params[id] !== undefined && params[id] !== null && params[id] !== '' ? params[id] : '';
  return `
    <div>
      <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">${label}</label>
      <input data-env-field="${id}" type="text" inputmode="text" value="${escapeAttr(dispVal)}" placeholder="${escapeAttr(placeholder)}"
        class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 sm:py-1.5 bg-white font-medium placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500" />
    </div>
  `;
}

const REACH_LABELS = ['AB', 'BC', 'CD'];

export function renderEnvSidebarHtml(tab, envState, res) {
  const cur = envState[tab];
  const p = cur.params;

  let subButtons = [];
  let fieldsHtml = '';
  let defaultCtxField = 'S01';

  if (tab === 'hydraulics') {
    subButtons = [
      { id: 'open_channel', label: 'Kênh hở & Nước nhảy' },
      { id: 'gravity_pipe', label: 'Ống tự chảy' },
      { id: 'pressure_pump', label: 'Ống đẩy & Bơm' }
    ];
    if (cur.subMode === 'open_channel') {
      const rCnt = Math.max(1, Math.min(3, Math.round(Number(p.reachCount) || 2)));
      const upMode = p.upstreamMode || (p.hasGate ? 'gate' : 'auto');
      const varWidth = Boolean(p.varWidth);
      const jumpScenario = p.jumpScenario || 'auto';

      const reachCardsHtml = [1, 2, 3]
        .slice(0, rCnt)
        .map((idx) => {
          const rName = REACH_LABELS[idx - 1];
          const rawMode = p[`reachMode${idx}`];
          const rMode = rawMode === 'short' || rawMode === 'finite' ? 'short' : rawMode === 'long' ? 'long' : 'normal';
          const slopePh = idx === 1 ? '2x10^-2' : idx === 2 ? '4x10^-3' : '2,5x10^-4';
          return `
            <div class="rounded-lg border border-slate-200 bg-slate-50/75 p-2 space-y-1.5">
              <div class="flex items-center justify-between gap-1.5 flex-wrap">
                <span class="text-[11px] font-bold text-slate-800">Đoạn ${rName}</span>
                <div class="flex rounded-md border border-slate-200 bg-white p-0.5 text-[10px] font-semibold">
                  <button type="button" data-reach-idx="${idx}" data-reach-mode="normal" title="Bình thường tự nhiên (không ép nhãn dài/ngắn)"
                    class="reach-len-btn px-1.5 py-0.5 rounded transition ${rMode === 'normal' ? 'bg-slate-700 text-white' : 'text-slate-600 hover:bg-slate-100'}">Không</button>
                  <button type="button" data-reach-idx="${idx}" data-reach-mode="long" title="Đoạn rất dài (đạt chảy đều đđ)"
                    class="reach-len-btn px-1.5 py-0.5 rounded transition ${rMode === 'long' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}">Rất dài</button>
                  <button type="button" data-reach-idx="${idx}" data-reach-mode="short" title="Đoạn ngắn / hữu hạn (không kịp đạt đđ)"
                    class="reach-len-btn px-1.5 py-0.5 rounded transition ${rMode === 'short' ? 'bg-amber-500 text-white' : 'text-slate-600 hover:bg-slate-100'}">Ngắn / HH</button>
                </div>
              </div>
              <div class="grid ${varWidth ? 'grid-cols-2' : 'grid-cols-1'} gap-1.5">
                ${fieldInput(`S0${idx}`, `Độ dốc đáy S₀${idx}`, cur, slopePh)}
                ${varWidth ? fieldInput(`b${idx}`, `Bề rộng b${idx} (m)`, cur, 'VD: 1') : ''}
              </div>
            </div>
          `;
        })
        .join('');

      fieldsHtml = `
        <div class="space-y-2.5">
          <div class="grid grid-cols-2 gap-2">
            ${fieldInput('Q', 'Lưu lượng Q (m³/s)', cur, 'VD: 36')}
            ${varWidth ? '' : fieldInput('b', 'Bề rộng đáy b (m)', cur, 'VD: 6')}
            ${fieldInput('m', 'Hệ số mái m (0 = HCN)', cur, '0 (HCN)')}
            ${fieldInput('n', 'Hệ số nhám n', cur, 'VD: 0,021')}
          </div>

          <label class="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer select-none">
            <input data-env-field="varWidth" data-rerender-sidebar="true" type="checkbox" ${varWidth ? 'checked' : ''} class="env-field-input rounded border-slate-300 text-blue-600" />
            <span>Bề rộng b thay đổi theo đoạn (thu hẹp / mở rộng)</span>
          </label>

          <div class="pt-1 border-t border-slate-100 space-y-2">
            <div>
              <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Số đoạn kênh nối tiếp</label>
              <select data-env-field="reachCount" data-rerender-sidebar="true" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-2 sm:py-1.5 bg-white font-semibold">
                <option value="1" ${rCnt === 1 ? 'selected' : ''}>1 đoạn (AB)</option>
                <option value="2" ${rCnt === 2 ? 'selected' : ''}>2 đoạn (AB → BC)</option>
                <option value="3" ${rCnt === 3 ? 'selected' : ''}>3 đoạn (AB → BC → CD)</option>
              </select>
            </div>
            <div class="space-y-2">${reachCardsHtml}</div>
          </div>

          <div class="pt-1 border-t border-slate-100 space-y-2">
            <div>
              <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Điều kiện đầu kênh / Cửa cống</label>
              <select data-env-field="upstreamMode" data-rerender-sidebar="true" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-2 sm:py-1.5 bg-white font-medium">
                <option value="auto" ${upMode === 'auto' ? 'selected' : ''}>Tự nhiên từ thượng lưu (đđ₁)</option>
                <option value="reservoir" ${upMode === 'reservoir' ? 'selected' : ''}>Từ hồ / đập tràn tại A (qua hk)</option>
                <option value="gate" ${upMode === 'gate' ? 'selected' : ''}>Cửa cống tại A (nhập hc)</option>
                ${rCnt >= 2 ? `<option value="gate_B" ${upMode === 'gate_B' ? 'selected' : ''}>Cửa cống tại B (nhập hc)</option>` : ''}
              </select>
            </div>
            ${upMode === 'gate' || upMode === 'gate_B' ? fieldInput('hc', 'Độ sâu co hẹp hc (m)', cur, 'VD: 0,4') : ''}

            <div>
              <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Điều kiện cuối kênh</label>
              <select data-env-field="downstreamMode" data-rerender-sidebar="true" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-2 py-2 sm:py-1.5 bg-white font-medium">
                <option value="uniform" ${!p.downstreamMode || p.downstreamMode === 'uniform' ? 'selected' : ''}>Chảy đều đến cuối đoạn (đđ)</option>
                <option value="river" ${p.downstreamMode === 'river' ? 'selected' : ''}>Đổ ra sông / Cửa xả thấp (M₂)</option>
                <option value="custom" ${p.downstreamMode === 'custom' ? 'selected' : ''}>Mực nước hạ lưu khống chế (h_hl)</option>
              </select>
            </div>
            ${p.downstreamMode === 'custom' ? fieldInput('hTail', 'Độ sâu hạ lưu h_hl (m)', cur, 'VD: 2,0') : ''}

            ${
              rCnt >= 2
                ? `<div>
                    <label class="block text-[10.5px] font-medium text-blue-800 mb-0.5">Tùy biến vị trí bước nhảy (Câu 2)</label>
                    <select data-env-field="jumpScenario" class="env-field-input w-full text-xs border border-blue-200 rounded-lg px-2 py-2 sm:py-1.5 bg-blue-50/50 font-semibold text-blue-950">
                      <option value="auto" ${jumpScenario === 'auto' ? 'selected' : ''}>Tự động theo số liệu (h'' vs h₀)</option>
                      <option value="jump_before" ${jumpScenario === 'jump_before' ? 'selected' : ''}>Vẽ bước nhảy trên AB (+ S₁)</option>
                      <option value="jump_at_break" ${jumpScenario === 'jump_at_break' ? 'selected' : ''}>Vẽ bước nhảy ngay tại B</option>
                      <option value="jump_after" ${jumpScenario === 'jump_after' ? 'selected' : ''}>Vẽ bước nhảy trên BC (M₃ → nhảy)</option>
                      <option value="pass_through" ${jumpScenario === 'pass_through' ? 'selected' : ''}>BC ngắn — chảy xiết xuyên qua</option>
                    </select>
                  </div>`
                : ''
            }
          </div>
        </div>`;
    } else if (cur.subMode === 'gravity_pipe') {
      defaultCtxField = 'i';
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_Ls', 'Lưu lượng Q (L/s)', cur, 'VD: 45')}
          ${fieldInput('D_mm', 'Đường kính D (mm)', cur, 'VD: 300')}
          ${fieldInput('i', 'Độ dốc thủy lực i', cur, 'VD: 5‰')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Vật liệu / Độ nhám n</label>
            <select data-env-field="materialId" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-2 sm:py-1.5 bg-white">
              ${PIPE_ROUGHNESS.map((mat) => `<option value="${mat.id}" ${mat.id === p.materialId ? 'selected' : ''}>${mat.name.split('(')[0].trim()} (n=${fmtNum(mat.n, 3)})</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else {
      defaultCtxField = 'Q_m3h';
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng bơm Q (m³/h)', cur, 'VD: 120')}
          ${fieldInput('D_mm', 'Đường kính D (mm)', cur, 'VD: 200')}
          ${fieldInput('L_m', 'Chiều dài ống L (m)', cur, 'VD: 250')}
          ${fieldInput('H_geo', 'Chênh cao Hhh (m)', cur, 'VD: 12')}
          ${fieldInput('sumZeta', 'Tổng tổn thất cục bộ ∑ζ', cur, 'VD: 6,5')}
          ${fieldInput('eta', 'Hiệu suất bơm η', cur, 'VD: 0,75')}
        </div>`;
    }
  } else if (tab === 'wastewater') {
    defaultCtxField = 'Q_day';
    subButtons = [
      { id: 'aerotank', label: 'Bể Aerotank' },
      { id: 'equalization', label: 'Bể Điều Hòa' },
      { id: 'clarifier', label: 'Bể Lắng Đợt II' }
    ];
    if (cur.subMode === 'aerotank') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', cur, 'VD: 1200')}
          ${fieldInput('N', 'Số đơn nguyên bể N', cur, 'VD: 2')}
          ${fieldInput('S0', 'BOD₅ vào S₀ (mg/L)', cur, 'VD: 260')}
          ${fieldInput('Se', 'BOD₅ ra Se (mg/L)', cur, 'VD: 20')}
          ${fieldInput('MLSS', 'Bùn MLSS (mg/L)', cur, 'VD: 3000')}
          ${fieldInput('thetaC', 'Tuổi bùn θc (ngày)', cur, 'VD: 8')}
          ${fieldInput('H_hx', 'Chiều sâu Hhx (m)', cur, 'VD: 4')}
          ${fieldInput('B', 'Chiều rộng 1 bể B (m)', cur, 'VD: 5')}
          ${fieldInput('deltaN', 'NH₄⁺-N khử ΔN (mg/L)', cur, 'VD: 25')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Chuẩn xả thải QCVN 40</label>
            <select data-env-field="qcvnTarget" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-2 sm:py-1.5 bg-white">
              <option value="30" ${Number(p.qcvnTarget ?? 30) === 30 ? 'selected' : ''}>Cột A (BOD₅ ≤ 30 mg/L)</option>
              <option value="50" ${Number(p.qcvnTarget) === 50 ? 'selected' : ''}>Cột B (BOD₅ ≤ 50 mg/L)</option>
            </select>
          </div>
        </div>`;
    } else if (cur.subMode === 'equalization') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', cur, 'VD: 1200')}
          ${fieldInput('HRT_h', 'Thời gian lưu HRT (h)', cur, 'VD: 5')}
          ${fieldInput('H_hx', 'Chiều sâu Hhx (m)', cur, 'VD: 3,5')}
          ${fieldInput('N', 'Số bể N', cur, 'VD: 1')}
          ${fieldInput('LB_ratio', 'Tỷ lệ L / B', cur, 'VD: 2')}
          ${fieldInput('airRate', 'Khí khuấy (m³/m³·ph)', cur, 'VD: 0,015')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Lưu lượng Q (m³/ngđ)', cur, 'VD: 1200')}
          ${fieldInput('Kh', 'Hệ số Kh', cur, 'VD: 1,4')}
          ${fieldInput('q0', 'Tải bề mặt q₀ (m³/m²·ng)', cur, 'VD: 20')}
          ${fieldInput('N', 'Số bể tròn N', cur, 'VD: 2')}
          ${fieldInput('H_settling', 'Chiều sâu lắng (m)', cur, 'VD: 3,2')}
          ${fieldInput('R_recycle', 'Tuần hoàn bùn R', cur, 'VD: 0,6')}
        </div>`;
    }
  } else if (tab === 'waterSupply') {
    defaultCtxField = 'Q_day';
    subButtons = [
      { id: 'rapid_filter', label: 'Bể Lọc Nhanh' },
      { id: 'coag_sed', label: 'Tạo Bông & Lắng' }
    ];
    if (cur.subMode === 'rapid_filter') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Công suất Q (m³/ngđ)', cur, 'VD: 5000')}
          ${fieldInput('v_filt', 'Tốc độ lọc (m/h)', cur, 'VD: 8')}
          ${fieldInput('N', 'Số bể lọc N (≥ 2)', cur, 'VD: 4')}
          ${fieldInput('h_sand', 'Chiều dày cát (m)', cur, 'VD: 0,8')}
          ${fieldInput('q_wash', 'Cường độ rửa (L/s·m²)', cur, 'VD: 14')}
          ${fieldInput('t_wash_min', 'Thời gian rửa (phút)', cur, 'VD: 6')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_day', 'Công suất Q (m³/ngđ)', cur, 'VD: 5000')}
          ${fieldInput('N', 'Số ngăn lắng N', cur, 'VD: 2')}
          ${fieldInput('t_floc_min', 'T.gian tạo bông (phút)', cur, 'VD: 20')}
          ${fieldInput('G_floc', 'Gradient G (s⁻¹)', cur, 'VD: 40')}
          ${fieldInput('v_sed_mms', 'Vận tốc lắng (mm/s)', cur, 'VD: 8')}
          ${fieldInput('H_sed', 'Chiều sâu lắng H (m)', cur, 'VD: 3,2')}
        </div>`;
    }
  } else {
    defaultCtxField = 'Q_m3h';
    subButtons = [
      { id: 'settling_chamber', label: 'Buồng lắng bụi' },
      { id: 'cyclone', label: 'Cyclone Bụi' },
      { id: 'absorber', label: 'Tháp Hấp Thụ' },
      { id: 'landfill', label: 'Bãi Chôn Lấp' }
    ];
    if (cur.subMode === 'settling_chamber') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng khí Q (m³/h)', cur, 'VD: 5400')}
          ${fieldInput('u_gas', 'Vận tốc khí u (m/s)', cur, 'VD: 0,3')}
          ${fieldInput('dParticle', 'Cỡ hạt bụi d (μm)', cur, 'VD: 80')}
          ${fieldInput('rhoP', 'K.lượng riêng bụi (kg/m³)', cur, 'VD: 2200')}
          ${fieldInput('T_C', 'Nhiệt độ khí (°C)', cur, 'VD: 25')}
          ${fieldInput('N_trays', 'Số tầng lắng (mặc định 1)', cur, '1')}
          ${fieldInput('L_m', 'Chiều dài L (tùy chọn, m)', cur, 'Tự tính')}
          ${fieldInput('H_m', 'Chiều cao H (tùy chọn, m)', cur, 'VD: 2')}
          ${fieldInput('B_m', 'Chiều rộng B (tùy chọn, m)', cur, 'Tự tính')}
        </div>`;
    } else if (cur.subMode === 'cyclone') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng khí Q (m³/h)', cur, 'VD: 5400')}
          ${fieldInput('T_C', 'Nhiệt độ khí (°C)', cur, 'VD: 80')}
          ${fieldInput('vIn', 'Vận tốc cửa vào vc (m/s)', cur, 'VD: 16')}
          ${fieldInput('rhoP', 'K.lượng riêng bụi (kg/m³)', cur, 'VD: 2200')}
          ${fieldInput('dParticle', 'Cỡ hạt bụi d (μm)', cur, 'VD: 15')}
          ${fieldInput('N_parallel', 'Số nhánh // (mặc định 1)', cur, '1')}
          ${fieldInput('Ne', 'Số vòng xoáy n (4–5)', cur, '5')}
          <div>
            <label class="block text-[10.5px] font-medium text-slate-600 mb-0.5">Kiểu Xyclon (Slide 59)</label>
            <select data-env-field="familyId" class="env-field-input w-full text-xs border border-slate-300 rounded-lg px-1.5 py-2 sm:py-1.5 bg-white">
              ${CYCLONE_FAMILIES.map((f) => `<option value="${f.id}" ${f.id === p.familyId ? 'selected' : ''}>${f.name.split('(')[0].trim()}</option>`).join('')}
            </select>
          </div>
        </div>`;
    } else if (cur.subMode === 'absorber') {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('Q_m3h', 'Lưu lượng khí Q (m³/h)', cur, 'VD: 6000')}
          ${fieldInput('w_gas', 'Vận tốc khí tháp (m/s)', cur, 'VD: 1,1')}
          ${fieldInput('C_in', 'Nồng độ vào (mg/Nm³)', cur, 'VD: 1200')}
          ${fieldInput('C_out', 'Nồng độ ra (mg/Nm³)', cur, 'VD: 150')}
          ${fieldInput('HTU', 'Chiều cao 1 ĐVTK HTU (m)', cur, 'VD: 0,65')}
          ${fieldInput('qcvnLimit', 'Ngưỡng QCVN (mg/Nm³)', cur, 'VD: 500')}
        </div>`;
    } else {
      fieldsHtml = `
        <div class="grid grid-cols-2 gap-2">
          ${fieldInput('M_ton_day', 'Lượng rác (tấn/ngày)', cur, 'VD: 80')}
          ${fieldInput('years', 'Thời gian (năm)', cur, 'VD: 15')}
          ${fieldInput('density', 'Tỷ trọng (tấn/m³)', cur, 'VD: 0,8')}
          ${fieldInput('H_fill', 'Chiều cao đắp (m)', cur, 'VD: 12')}
          ${fieldInput('rain_mm_yr', 'Lượng mưa (mm/năm)', cur, 'VD: 1800')}
          ${fieldInput('infilCoef', 'Hệ số thấm C', cur, 'VD: 0,3')}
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
        <p class="text-[11px] text-slate-500">Chạm vào bất kỳ ô nào để dùng thanh chuyển đổi đơn vị / số mũ nhanh ngay bên dưới.</p>
      </div>`;
  } else {
    const passCount = res.checks.filter((c) => c.pass).length;
    const totalChecks = res.checks.length;
    statusCard = `
      <div class="rounded-xl border p-3 space-y-1.5 ${res.allPass ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold ${res.allPass ? 'text-emerald-900' : 'text-amber-900'}">3. KẾT QUẢ GIẢI &amp; ĐỐI CHIẾU</span>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${res.allPass ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">
            ${res.allPass ? `✓ ĐẠT ${passCount}/${totalChecks}` : `⚠ ${passCount}/${totalChecks} ĐẠT`}
          </span>
        </div>
        <p class="text-[11px] ${res.allPass ? 'text-emerald-800' : 'text-amber-900'}">
          ${res.allPass ? 'Đã giải xong — xem sơ đồ & trình bày từng bước.' : 'Đã giải xong — có lưu ý về bước nhảy / tiêu chuẩn cần xem chi tiết.'}
        </p>
        <button type="button" id="btn-sidebar-view-result" class="lg:hidden w-full py-2 rounded-lg bg-blue-600 text-white text-xs font-bold shadow-sm">
          📐 Mở Hình vẽ &amp; Bài giải chi tiết →
        </button>
      </div>`;
  }

  return `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">1. CHỌN HẠNG MỤC TÍNH TOÁN</div>
      <div class="grid ${subButtons.length === 4 || subButtons.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5">
        ${subButtons
          .map(
            (b) => `<button data-env-sub="${b.id}" class="env-sub-btn py-2 sm:py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition ${
              cur.subMode === b.id ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }">${b.label}</button>`
          )
          .join('')}
      </div>
    </div>

    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="flex items-center justify-between gap-1">
        <span class="text-[11px] font-bold uppercase tracking-wide text-slate-700">2. THÔNG SỐ ĐỀ BÀI</span>
        <span class="text-[10px] text-slate-400">Hỗ trợ: 2x10^3, 5‰, 2%</span>
      </div>
      ${fieldsHtml}
      <div id="env-context-helper" class="rounded-lg bg-blue-50/70 border border-blue-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap">
        ${renderContextHelperHtml(defaultCtxField)}
      </div>
    </div>

    ${statusCard}
  `;
}

function buildSummarySpecs(tab, res) {
  if (tab === 'hydraulics') {
    if (res.subMode === 'open_channel') {
      const h0Str = res.reaches
        .map((r) => `h₀${r.index}=${r.h0 !== null ? fmtNum(r.h0, 3) + 'm' : '—'} (${r.name}, ${r.slopeType})`)
        .join(' • ');
      const upDesc =
        res.upstreamMode === 'gate'
          ? `Cửa cống tại A (hc=${fmtNum(res.hc, 2)}m → hc''=${fmtNum(res.hcConj, 3)}m)`
          : res.upstreamMode === 'gate_B'
            ? `Cửa cống tại B (hc=${fmtNum(res.hc, 2)}m → hc''=${fmtNum(res.hcConj, 3)}m)`
            : res.upstreamMode === 'reservoir'
              ? 'Từ hồ / đập tràn tại A (qua hk)'
              : 'Chảy tự nhiên từ thượng lưu';
      return [
        ['Độ sâu phân giới hk', res.hasVarWidth ? res.reaches.map((r) => `${r.name}: ${fmtNum(r.hk, 3)}m`).join(' • ') : `${fmtNum(res.hk, 3)} m (vk = ${fmtNum(res.vk, 2)} m/s)`],
        ['Độ dốc phân giới Sc', res.hasVarWidth ? res.reaches.map((r) => `${r.name}: ${fmtSciText(r.Sk, 2, 0.1)}`).join(' • ') : `${fmtSciText(res.Sk, 2, 0.1)} (${fmtNum(res.Sk * 1000, 2)}‰)`],
        ['Độ sâu đều từng đoạn', h0Str],
        ['Điều kiện đầu kênh', upDesc]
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
  if (res.unitType === 'settling_chamber') {
    return [
      ['Kích thước buồng (B×H×L)', `${fmtNum(res.B, 2)} × ${fmtNum(res.H, 2)} × ${fmtNum(res.L, 2)} m${res.N_trays > 1 ? ` (${res.N_trays} tầng)` : ''}`],
      ['Vận tốc lắng v_gh & d_min', `${fmtNum(res.vgh_ms, 4)} m/s • d_min = ${fmtNum(res.dMin_um, 1)} μm`],
      ['Hiệu suất dòng / rối', `η_d = ${fmtNum(res.eta_laminar, 1)}% • η_r = ${fmtNum(res.eta_turbulent, 1)}%`],
      ['Vận tốc khí & Thời gian', `u = ${fmtNum(res.u_actual, 2)} m/s • t₁=${fmtNum(res.t1_s, 1)}s / t₂=${fmtNum(res.t2_s, 1)}s`]
    ];
  }
  if (res.unitType === 'cyclone') {
    return [
      ['Đường kính & Chiều cao', `Dc = ${res.D_mm} mm • Lc/Zc = ${fmtNum(res.H_cyl, 2)}/${fmtNum(res.H_cone, 2)} m`],
      ['Cửa vào & Ống thoát', `${fmtNum(res.a * 1000, 0)}×${fmtNum(res.b * 1000, 0)} mm • De = ${fmtNum(res.Do * 1000, 0)} mm (Sc=${fmtNum(res.Sc * 1000, 0)})`],
      ['Hiệu suất Lapple / Xoáy', `d₅₀ = ${fmtNum(res.d50_um, 2)} μm • η = ${fmtNum(res.eta_d, 1)}% (rối ${fmtNum(res.eta_turbulent, 1)}%)`],
      ['Tổn thất áp suất ΔP', `${fmtNum(res.dP_Pa, 0)} Pa (tự do ${fmtNum(res.dP_open_Pa, 0)} Pa)`]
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
      <div class="rounded-xl border border-dashed border-slate-300 bg-white/80 p-6 sm:p-8 text-center space-y-2">
        <div class="text-2xl">📐</div>
        <div class="text-sm font-bold text-slate-700">Khu vực vẽ Sơ đồ &amp; Biểu đồ</div>
        <p class="text-xs text-slate-500 max-w-sm mx-auto">Nhập số liệu bài toán của bạn ở bảng thông số để hiển thị mặt cắt dọc, đường mặt nước / bước nhảy hoặc sơ đồ công trình.</p>
      </div>`;
    const rightHtml = `
      <div class="rounded-xl border border-dashed border-slate-300 bg-white/80 p-6 sm:p-8 text-center space-y-2">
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
      <div class="rounded-lg border border-slate-200 bg-white/85 p-1.5 overflow-x-auto">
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
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-2 mt-1 text-[11px]">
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
