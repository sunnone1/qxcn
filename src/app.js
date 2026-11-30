import { fmtNum, fmtTex, parseSmartNumber } from './solver/math.js';
import { memberGeometry } from './solver/modelUtils.js';
import { solveStructureReactions } from './solver/reactionSolver.js';
import { computeMemberSection } from './solver/sectionCut.js';
import { renderKaTeXHtml } from './render/katexHelper.js';
import { renderDiagramSvg, renderMiniFbdSvg, renderSchemeSvg } from './render/svgDiagrams.js';
import {
  CONCRETE_GRADES,
  FLUID_TYPES,
  PIPE_MATERIALS,
  STEEL_PROFILES,
  STEEL_REBAR_GRADES,
  calcHydrostaticLoad,
  calcPipeLoad,
  checkEnvSection
} from './env/envTools.js';
import {
  createInitialEnvState,
  renderContextHelperHtml,
  renderEnvNotebookColumns,
  renderEnvSidebarHtml,
  solveActiveEnvTab
} from './env/envNotebook.js';
import { SCAN_TARGETS, buildGeminiVisionPrompt, extractProblemFromText } from './env/problemScanner.js';

const state = {
  domain: 'hydraulics', // 'hydraulics' | 'wastewater' | 'waterSupply' | 'airSolid' | 'structure'
  mode: 'frame', // 'frame' | 'beam' (within 'structure' domain)
  envModules: createInitialEnvState(),
  nodes: [],
  members: [],
  selectedType: 'node', // 'node' | 'member'
  selectedId: 'B',
  keepSides: {}, // memberId -> 'start' | 'end'
  zoom: 100,
  leftCornerLabel: '',
  // Frame builder UI state
  directDraw: false,
  gridSize: 1,
  anchorNodeId: 'A',
  stepLength: 4,
  angledLength: 4,
  angledDeg: 30,
  autoChain: true,
  accQuickTemplatesOpen: false,
  accManualOpen: false,
  // Member load UI toggle for trapezoidal/hydrostatic
  showTrapezoidalInput: false,
  // Beam mode UI state
  beamSegmentsInput: '5;2;1',
  beamCustomX: 0,
  beamLoadType: 'fy', // 'fy' | 'm' | 'fx'
  beamLoadVal: 10,
  beamLoadDir: -1,
  // Environmental drawer state
  envOpen: false,
  envTab: 'hydro', // 'hydro' | 'pipe' | 'check'
  envHydro: { fluidId: 'wastewater', depthM: 4, topWaterM: 0, stripWidthM: 1, loadFactor: 1.0 },
  envPipe: { dnMm: 600, materialId: 'steel', fillRatio: 1.0, fluidGamma: 10.2, supportSpacingM: 4.0, loadFactor: 1.15 },
  envCheck: {
    mode: 'rc_tank_wall',
    concreteGrade: 'B25',
    rebarGrade: 'CB400V',
    wallThickMm: 250,
    coverMm: 40,
    steelProfileId: 'I200',
    envFactor: 0.85,
    showInNotebook: false
  },
  lastSolved: null
};

const ALPHA_SEQ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function nextNodeId() {
  const used = new Set(state.nodes.map((n) => n.id));
  for (const ch of ALPHA_SEQ) {
    if (!used.has(ch)) return ch;
  }
  let idx = 1;
  while (used.has(`N${idx}`)) idx++;
  return `N${idx}`;
}

function makeNode(id, x, y) {
  return {
    id,
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    support: null,
    hasInternalHinge: false,
    nodalLoad: { fx: 0, fy: 0, m: 0 }
  };
}

function initCleanStructure() {
  state.keepSides = {};
  state.showTrapezoidalInput = false;
  if (state.mode === 'beam') {
    state.beamSegmentsInput = '4;4';
    state.nodes = [makeNode('A', 0, 0), makeNode('B', 4, 0), makeNode('C', 8, 0)];
    state.members = [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null }
    ];
    state.selectedType = 'node';
    state.selectedId = 'A';
  } else {
    state.nodes = [makeNode('A', 0, 0)];
    state.members = [];
    state.anchorNodeId = 'A';
    state.selectedType = 'node';
    state.selectedId = 'A';
  }
  renderAll();
}

function createSkeletonFrame(kind) {
  state.keepSides = {};
  state.showTrapezoidalInput = false;
  if (kind === 'pi') {
    state.nodes = [makeNode('A', 0, 0), makeNode('B', 0, 4), makeNode('C', 6, 4), makeNode('D', 6, 0)];
    state.members = [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null }
    ];
  } else if (kind === 'l') {
    state.nodes = [makeNode('A', 0, 4), makeNode('B', 4, 4), makeNode('C', 4, 0)];
    state.members = [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null }
    ];
  } else if (kind === '3hinge') {
    state.nodes = [makeNode('A', 0, 0), makeNode('B', 0, 4), makeNode('C', 4, 6), makeNode('D', 8, 4), makeNode('E', 8, 0)];
    state.nodes[2].hasInternalHinge = true;
    state.members = [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null },
      { id: 'DE', startNodeId: 'D', endNodeId: 'E', distributedLoad: null }
    ];
  } else {
    state.nodes = [makeNode('A', 0, 4), makeNode('B', 0, 0), makeNode('C', 4, 4)];
    state.members = [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'AC', startNodeId: 'A', endNodeId: 'C', distributedLoad: null }
    ];
  }
  state.selectedType = 'node';
  state.selectedId = state.nodes[0].id;
  state.anchorNodeId = state.nodes[state.nodes.length - 1].id;
  renderAll();
}

function addMemberBetween(uId, vId) {
  if (!uId || !vId || uId === vId) return null;
  const dup = state.members.find(
    (m) => (m.startNodeId === uId && m.endNodeId === vId) || (m.startNodeId === vId && m.endNodeId === uId)
  );
  if (dup) return dup;
  const id = `${uId}${vId}`;
  const mem = { id, startNodeId: uId, endNodeId: vId, distributedLoad: null };
  state.members.push(mem);
  return mem;
}

function addFrameStep(dx, dy) {
  const anchor = state.nodes.find((n) => n.id === state.anchorNodeId) || state.nodes[0];
  if (!anchor) return;
  const nx = Number((anchor.x + dx).toFixed(4));
  const ny = Number((anchor.y + dy).toFixed(4));

  // Check if node already exists near (nx, ny)
  let target = state.nodes.find((n) => Math.hypot(n.x - nx, n.y - ny) < 1e-4);
  if (!target) {
    target = makeNode(nextNodeId(), nx, ny);
    state.nodes.push(target);
  }
  if (state.autoChain) {
    addMemberBetween(anchor.id, target.id);
    state.anchorNodeId = target.id;
  }
  state.selectedType = 'node';
  state.selectedId = target.id;
  renderAll();
}

function deleteNode(nodeId) {
  if (state.nodes.length <= 1) return;
  state.nodes = state.nodes.filter((n) => n.id !== nodeId);
  state.members = state.members.filter((m) => m.startNodeId !== nodeId && m.endNodeId !== nodeId);
  if (state.anchorNodeId === nodeId) {
    state.anchorNodeId = state.nodes[0]?.id || 'A';
  }
  if (state.selectedId === nodeId) {
    state.selectedType = 'node';
    state.selectedId = state.nodes[0]?.id || null;
  }
  renderAll();
}

function deleteMember(memberId) {
  state.members = state.members.filter((m) => m.id !== memberId);
  if (state.selectedType === 'member' && state.selectedId === memberId) {
    state.selectedType = 'node';
    state.selectedId = state.nodes[0]?.id || null;
  }
  renderAll();
}

function splitMemberAt(memberId, distA) {
  const memIdx = state.members.findIndex((m) => m.id === memberId);
  if (memIdx < 0) return;
  const mem = state.members[memIdx];
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  const geom = memberGeometry(mem, nodeMap);
  if (!geom) return;
  if (!(distA > 1e-4 && distA < geom.L - 1e-4)) {
    showToast(`Khoảng cách a phải nằm trong (0; ${fmtNum(geom.L)} m).`);
    return;
  }
  const ratio = distA / geom.L;
  const newX = geom.u.x + geom.dx * ratio;
  const newY = geom.u.y + geom.dy * ratio;
  const newNode = makeNode(nextNodeId(), newX, newY);
  state.nodes.push(newNode);

  // Split distributed load proportionally if trapezoidal
  let dl1 = null;
  let dl2 = null;
  if (mem.distributedLoad) {
    const q1 = mem.distributedLoad.q;
    const q2 = mem.distributedLoad.qEnd ?? q1;
    const qMid = Number((q1 + (q2 - q1) * ratio).toFixed(3));
    dl1 = { ...mem.distributedLoad, q: q1, qEnd: qMid };
    dl2 = { ...mem.distributedLoad, q: qMid, qEnd: q2 };
  }

  const m1 = { id: `${mem.startNodeId}${newNode.id}`, startNodeId: mem.startNodeId, endNodeId: newNode.id, distributedLoad: dl1 };
  const m2 = { id: `${newNode.id}${mem.endNodeId}`, startNodeId: newNode.id, endNodeId: mem.endNodeId, distributedLoad: dl2 };
  state.members.splice(memIdx, 1, m1, m2);
  state.selectedType = 'node';
  state.selectedId = newNode.id;
  renderAll();
}

function rebuildBeamFromSegments(str) {
  const parts = str
    .split(/[;,\s]+/)
    .map((s) => Number(s.trim().replace(',', '.')))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (!parts.length) return;

  state.beamSegmentsInput = parts.join(';');
  const nodes = [];
  const members = [];
  let xAcc = 0;
  nodes.push(makeNode(ALPHA_SEQ[0], 0, 0));
  for (let i = 0; i < parts.length; i++) {
    xAcc = Number((xAcc + parts[i]).toFixed(4));
    const nid = ALPHA_SEQ[i + 1] || `N${i + 1}`;
    nodes.push(makeNode(nid, xAcc, 0));
    members.push({
      id: `${nodes[i].id}${nid}`,
      startNodeId: nodes[i].id,
      endNodeId: nid,
      distributedLoad: null
    });
  }
  state.nodes = nodes;
  state.members = members;
  state.keepSides = {};
  state.selectedType = 'node';
  state.selectedId = nodes[0].id;
  renderAll();
}

function insertBeamNodeAtX(targetX) {
  if (!Number.isFinite(targetX)) return;
  const existing = state.nodes.find((n) => Math.abs(n.x - targetX) < 1e-4);
  if (existing) {
    state.selectedType = 'node';
    state.selectedId = existing.id;
    renderAll();
    return;
  }
  // Find containing member along X
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  const host = state.members.find((m) => {
    const u = nodeMap.get(m.startNodeId);
    const v = nodeMap.get(m.endNodeId);
    return u && v && targetX > Math.min(u.x, v.x) + 1e-4 && targetX < Math.max(u.x, v.x) - 1e-4;
  });
  if (!host) {
    showToast('Tọa độ x phải nằm trong phạm vi chiều dài dầm hiện tại.');
    return;
  }
  const u = nodeMap.get(host.startNodeId);
  splitMemberAt(host.id, Math.abs(targetX - u.x));
}

function solveAndCompute() {
  const reactionRes = solveStructureReactions(state.nodes, state.members);
  let sections = [];
  if (reactionRes.ok) {
    sections = state.members
      .map((m, idx) => computeMemberSection(m, idx + 1, state.nodes, state.members, reactionRes, state.keepSides[m.id]))
      .filter(Boolean);
  }
  state.lastSolved = { reactionRes, sections };
  return state.lastSolved;
}

function renderSidebar(solved) {
  const sidebar = document.getElementById('left-sidebar');
  if (state.mode === 'frame') {
    sidebar.innerHTML = renderFrameSidebarHtml(solved);
    bindFrameSidebarEvents();
  } else {
    sidebar.innerHTML = renderBeamSidebarHtml(solved);
    bindBeamSidebarEvents();
  }
}

function renderFrameSidebarHtml() {
  const selNode = state.selectedType === 'node' ? state.nodes.find((n) => n.id === state.selectedId) : null;
  const selMember = state.selectedType === 'member' ? state.members.find((m) => m.id === state.selectedId) : null;
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));

  const card1 = `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">1. VẼ KHUNG THEO ĐIỂM LÀM GỐC &amp; KÍCH THƯỚC</div>
      <div class="flex items-center gap-1.5">
        <button id="btn-direct-draw" class="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
          state.directDraw ? 'bg-amber-500 text-white shadow-sm' : 'bg-blue-600 text-white hover:bg-blue-700'
        }">
          ✏ Vẽ bằng chuột: ${state.directDraw ? 'BẬT' : 'TẮT'}
        </button>
        <select id="select-grid" class="text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white">
          <option value="0.5" ${state.gridSize === 0.5 ? 'selected' : ''}>Lưới 0,5m</option>
          <option value="1" ${state.gridSize === 1 ? 'selected' : ''}>Lưới 1m</option>
          <option value="2" ${state.gridSize === 2 ? 'selected' : ''}>Lưới 2m</option>
        </select>
        <button id="btn-new-frame" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold">Mới</button>
      </div>

      <div>
        <label class="block text-[11px] font-medium text-slate-600 mb-1">Điểm làm gốc (Mốc):</label>
        <div class="flex gap-1.5">
          <select id="select-anchor" class="flex-1 text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white font-medium">
            ${state.nodes.map((n) => `<option value="${n.id}" ${n.id === state.anchorNodeId ? 'selected' : ''}>${n.id} (${fmtNum(n.x)}; ${fmtNum(n.y)})</option>`).join('')}
          </select>
          <button id="btn-origin-a" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold">Gốc A(0;0)</button>
        </div>
      </div>

      <div class="grid grid-cols-12 gap-2 items-end">
        <div class="col-span-4">
          <label class="block text-[11px] text-slate-600 mb-1">Chiều dài L (m)</label>
          <input id="input-step-len" type="number" step="0.5" min="0.5" value="${state.stepLength}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white font-medium" />
        </div>
        <div class="col-span-8">
          <label class="block text-[11px] text-slate-600 mb-1">Vẽ thẳng từ gốc theo hướng:</label>
          <div class="grid grid-cols-4 gap-1">
            <button data-dir="up" class="dir-step-btn py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-semibold">↑ Lên</button>
            <button data-dir="down" class="dir-step-btn py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-semibold">↓ Xuống</button>
            <button data-dir="left" class="dir-step-btn py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-semibold">← Trái</button>
            <button data-dir="right" class="dir-step-btn py-1.5 rounded-md border border-slate-300 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-semibold">→ Phải</button>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-12 gap-1.5 items-end">
        <div class="col-span-4">
          <label class="block text-[11px] text-slate-600 mb-1">Dài L (m)</label>
          <input id="input-ang-len" type="number" step="0.5" min="0.5" value="${state.angledLength}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5" />
        </div>
        <div class="col-span-4">
          <label class="block text-[11px] text-slate-600 mb-1">Góc nghiêng α (°)</label>
          <input id="input-ang-deg" type="number" step="5" value="${state.angledDeg}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5" />
        </div>
        <div class="col-span-4">
          <button id="btn-draw-angled" class="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Vẽ xiên</button>
        </div>
      </div>

      <label class="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer">
        <input id="chk-autochain" type="checkbox" ${state.autoChain ? 'checked' : ''} class="mt-0.5 rounded border-slate-300 text-blue-600" />
        <span>Tự động nối thanh từ gốc &amp; chuyển gốc sang điểm mới</span>
      </label>

      <div class="grid grid-cols-2 gap-1.5">
        <button id="btn-undo-member" class="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">↩ Xóa thanh cuối</button>
        <button id="btn-clear-all" class="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-700">🗑 Xóa dầm / khung</button>
      </div>

      <div class="border-t border-slate-100 pt-2 space-y-1.5">
        <button id="acc-quick-btn" class="w-full text-left text-[11px] font-semibold text-slate-700 hover:text-blue-700 flex items-center justify-between">
          <span>${state.accQuickTemplatesOpen ? '▾' : '▸'} + Tạo nhanh khung mẫu (Π, L, 3 khớp, mái dốc)</span>
        </button>
        ${
          state.accQuickTemplatesOpen
            ? `<div class="grid grid-cols-2 gap-1.5 pt-1">
                <button data-qtmpl="pi" class="qtmpl-btn py-1 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-medium">Khung Π (6m×4m)</button>
                <button data-qtmpl="l" class="qtmpl-btn py-1 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-medium">Khung chữ ┐</button>
                <button data-qtmpl="3hinge" class="qtmpl-btn py-1 px-2 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-medium">Khung 3 khớp</button>
                <button data-qtmpl="tank" class="qtmpl-btn py-1 px-2 rounded border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-medium text-emerald-800">Thành bể chữ L</button>
              </div>`
            : ''
        }

        <button id="acc-manual-btn" class="w-full text-left text-[11px] font-semibold text-slate-700 hover:text-blue-700 flex items-center justify-between">
          <span>${state.accManualOpen ? '▾' : '▸'} + Mở rộng: Thêm nút (x, y) &amp; nối thanh thủ công</span>
        </button>
        ${
          state.accManualOpen
            ? `<div class="space-y-1.5 pt-1 bg-slate-50 p-2 rounded-lg border border-slate-200">
                <div class="flex gap-1 items-center">
                  <input id="manual-nx" type="number" step="0.5" placeholder="x (m)" class="w-16 text-xs border border-slate-300 rounded px-1.5 py-1 bg-white" />
                  <input id="manual-ny" type="number" step="0.5" placeholder="y (m)" class="w-16 text-xs border border-slate-300 rounded px-1.5 py-1 bg-white" />
                  <button id="btn-manual-addnode" class="flex-1 py-1 rounded bg-slate-800 text-white text-[11px] font-semibold">+ Thêm nút</button>
                </div>
                <div class="flex gap-1 items-center">
                  <select id="manual-u" class="flex-1 text-xs border border-slate-300 rounded px-1 py-1 bg-white">
                    ${state.nodes.map((n) => `<option value="${n.id}">${n.id}</option>`).join('')}
                  </select>
                  <span class="text-xs">→</span>
                  <select id="manual-v" class="flex-1 text-xs border border-slate-300 rounded px-1 py-1 bg-white">
                    ${state.nodes.map((n, i) => `<option value="${n.id}" ${i === 1 ? 'selected' : ''}>${n.id}</option>`).join('')}
                  </select>
                  <button id="btn-manual-connect" class="px-2 py-1 rounded bg-blue-600 text-white text-[11px] font-semibold">Nối</button>
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  let card2 = '';
  if (selNode) {
    const sup = selNode.support;
    const nl = selNode.nodalLoad || { fx: 0, fy: 0, m: 0 };
    const supLabelMap = { pin: 'Gối cố định', roller_v: 'Gối di động đứng', roller_h: 'Gối di động ngang', fixed: 'Ngàm cứng' };

    card2 = `
      <div class="bg-white rounded-xl border-2 border-blue-200 shadow-sm p-3 space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase text-blue-900">2. ĐANG CHỌN: NÚT KHUNG</span>
          <span class="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-xs font-bold">${selNode.id} (${fmtNum(selNode.x)}; ${fmtNum(selNode.y)})</span>
        </div>
        <p class="text-[11px] text-slate-500 leading-snug bg-blue-50/70 px-2 py-1.5 rounded-lg">
          💡 Click <b>Nút tròn</b> trên sơ đồ để gắn Gối / Khớp / Lực nút, hoặc click <b>Thanh khung</b> để gắn tải phân bố <i>q</i> / đặt điểm lực cách đầu thanh.
        </p>

        <div class="space-y-2">
          <div class="text-[11px] font-bold text-slate-700">A. Gắn liên kết / Khớp tại nút này:</div>
          <div class="flex items-end gap-1.5">
            <div class="flex-1">
              <label class="block text-[10px] text-slate-500 mb-0.5">Góc nghiêng gối α (°) (0° = chuẩn)</label>
              <input id="input-sup-angle" type="number" step="5" value="${sup?.angleDeg ?? 0}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1" />
            </div>
            <button id="btn-apply-angle" class="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold">Áp dụng góc</button>
          </div>

          <div class="grid grid-cols-2 gap-1.5">
            <button data-sup="pin" class="sup-btn p-1.5 rounded-lg border text-left transition ${sup?.type === 'pin' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold text-slate-800">▲ Gối cố định</div>
              <div class="text-[10px] text-slate-500">Phản lực V, H</div>
            </button>
            <button data-sup="roller_v" class="sup-btn p-1.5 rounded-lg border text-left transition ${sup?.type === 'roller_v' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold text-slate-800">△ Gối di động đứng</div>
              <div class="text-[10px] text-slate-500">Phản lực đứng V</div>
            </button>
            <button data-sup="roller_h" class="sup-btn p-1.5 rounded-lg border text-left transition ${sup?.type === 'roller_h' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold text-slate-800">◁ Gối di động ngang</div>
              <div class="text-[10px] text-slate-500">Phản lực ngang H</div>
            </button>
            <button data-sup="fixed" class="sup-btn p-1.5 rounded-lg border text-left transition ${sup?.type === 'fixed' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold text-slate-800">⊥ Ngàm cứng</div>
              <div class="text-[10px] text-slate-500">Phản lực V, H, M</div>
            </button>
            <button id="btn-toggle-hinge" class="p-1.5 rounded-lg border text-left transition ${selNode.hasInternalHinge ? 'border-purple-500 bg-purple-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold text-slate-800">⚪ Khớp nội bộ</div>
              <div class="text-[10px] text-slate-500">Bật/tắt khớp giữa</div>
            </button>
            <button id="btn-clear-support" class="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-left transition">
              <div class="text-xs font-semibold text-rose-700">✕ Xóa liên kết</div>
              <div class="text-[10px] text-slate-500">Tại nút này</div>
            </button>
          </div>
        </div>

        <div class="space-y-1.5 pt-1 border-t border-slate-100">
          <div class="text-[11px] font-bold text-slate-700">B. Gắn lực tập trung / Mômen tại nút này:</div>
          <div class="grid grid-cols-3 gap-1.5">
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">Fx ngang (kN, →+)</label>
              <input id="input-fx" type="number" step="1" value="${nl.fx}" class="w-full text-xs border border-slate-300 rounded px-1.5 py-1" />
            </div>
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">Fy đứng (kN, ↑+)</label>
              <input id="input-fy" type="number" step="1" value="${nl.fy}" class="w-full text-xs border border-slate-300 rounded px-1.5 py-1" />
            </div>
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">M (kN.m, ↺+)</label>
              <input id="input-m" type="number" step="1" value="${nl.m}" class="w-full text-xs border border-slate-300 rounded px-1.5 py-1" />
            </div>
          </div>
          <button id="btn-apply-nodal-load" class="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Gắn lực / mômen vào nút này</button>
        </div>

        ${
          sup || selNode.hasInternalHinge || nl.fx || nl.fy || nl.m
            ? `<div class="space-y-1 pt-1 border-t border-slate-100">
                <div class="text-[11px] font-semibold text-slate-500">Đang gắn tại nút này:</div>
                ${
                  sup
                    ? `<div class="flex items-center justify-between text-xs bg-slate-50 border border-slate-200 rounded px-2 py-1">
                        <span><b class="text-blue-700">Gối</b> ${supLabelMap[sup.type] || sup.type}${sup.angleDeg ? ` (${sup.angleDeg}°)` : ''}</span>
                        <button id="chip-del-sup" class="text-slate-400 hover:text-rose-600 font-bold">×</button>
                      </div>`
                    : ''
                }
                ${
                  selNode.hasInternalHinge
                    ? `<div class="flex items-center justify-between text-xs bg-purple-50 border border-purple-200 rounded px-2 py-1">
                        <span><b class="text-purple-700">Khớp</b> Khớp nội bộ</span>
                        <button id="chip-del-hinge" class="text-slate-400 hover:text-rose-600 font-bold">×</button>
                      </div>`
                    : ''
                }
                ${
                  nl.fx || nl.fy || nl.m
                    ? `<div class="flex items-center justify-between text-xs bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        <span><b class="text-amber-700">Lực</b> Fx=${fmtNum(nl.fx)}, Fy=${fmtNum(nl.fy)}, M=${fmtNum(nl.m)}</span>
                        <button id="chip-del-load" class="text-slate-400 hover:text-rose-600 font-bold">×</button>
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }

        <button id="btn-delete-node" class="w-full py-1.5 rounded-lg border border-slate-300 hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-700">✕ Xóa nút khung này</button>
      </div>
    `;
  } else if (selMember) {
    const geom = memberGeometry(selMember, nodeMap);
    const dl = selMember.distributedLoad || { q: 10, qEnd: 10, direction: 'perp_down' };
    const isTrap = state.showTrapezoidalInput || (dl.qEnd !== undefined && Math.abs(dl.qEnd - dl.q) > 1e-6);

    card2 = `
      <div class="bg-white rounded-xl border-2 border-amber-300 shadow-sm p-3 space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase text-amber-900">2. ĐANG CHỌN: THANH KHUNG</span>
          <span class="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-xs font-bold">Thanh ${selMember.id} (${geom ? fmtNum(geom.L) : '?'}m)</span>
        </div>
        <div class="text-xs bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 text-amber-900">
          Đang chọn thanh <b>${selMember.id}</b> dài <b>${geom ? fmtNum(geom.L) : '?'} m</b>.
        </div>

        <div class="space-y-2">
          <div class="text-[11px] font-bold text-slate-700">A. Gắn tải phân bố q lên thanh này:</div>
          <div class="grid grid-cols-2 gap-1.5">
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">${isTrap ? 'Cường độ q₁ đầu (kN/m)' : 'Cường độ q (kN/m)'}</label>
              <input id="input-q" type="number" step="1" value="${dl.q ?? 10}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-medium" />
            </div>
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">Hướng tác dụng</label>
              <select id="select-q-dir" class="w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
                <option value="perp_down" ${dl.direction === 'perp_down' ? 'selected' : ''}>Vuông góc thanh (↓)</option>
                <option value="perp_up" ${dl.direction === 'perp_up' ? 'selected' : ''}>Vuông góc ngược lại (↑)</option>
                <option value="global_y" ${dl.direction === 'global_y' ? 'selected' : ''}>Theo Y toàn cục (↓)</option>
                <option value="global_x" ${dl.direction === 'global_x' ? 'selected' : ''}>Theo X toàn cục (→)</option>
                <option value="global_x_left" ${dl.direction === 'global_x_left' ? 'selected' : ''}>Theo X ngược lại (←)</option>
              </select>
            </div>
          </div>

          <label class="flex items-center justify-between gap-2 text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2 py-1 cursor-pointer">
            <span class="flex items-center gap-1.5">
              <input id="chk-trap" type="checkbox" ${isTrap ? 'checked' : ''} class="rounded border-emerald-400 text-emerald-600" />
              <span>Tải hình thang / thủy tĩnh (q₁ → q₂)</span>
            </span>
            <button id="btn-open-hydro-quick" type="button" class="text-[10px] font-bold underline text-emerald-700 hover:text-emerald-900">💧 Tính áp lực nước</button>
          </label>

          ${
            isTrap
              ? `<div>
                  <label class="block text-[10px] text-slate-500 mb-0.5">Cường độ q₂ cuối thanh tại ${selMember.endNodeId} (kN/m)</label>
                  <input id="input-q-end" type="number" step="1" value="${dl.qEnd ?? dl.q ?? 20}" class="w-full text-xs border border-emerald-300 rounded-lg px-2 py-1.5 font-medium" />
                </div>`
              : ''
          }

          <div class="flex gap-1.5">
            <button id="btn-apply-q" class="flex-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Gắn tải q</button>
            <button id="btn-clear-q" class="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 text-xs font-semibold text-slate-700">✕ Xóa tải q</button>
          </div>
        </div>

        <div class="space-y-1.5 pt-2 border-t border-slate-100">
          <div class="text-[11px] font-bold text-slate-700">B. Chia thanh / Đặt điểm lực cách đầu thanh a (m):</div>
          <div class="flex gap-1.5 items-end">
            <div class="flex-1">
              <label class="block text-[10px] text-slate-500 mb-0.5">Khoảng cách a từ nút ${selMember.startNodeId} (m)</label>
              <input id="input-split-a" type="number" step="0.5" min="0.1" value="${geom ? (geom.L / 2).toFixed(1) : 2}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5" />
            </div>
            <button id="btn-split-member" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold">+ Thêm nút tại a</button>
          </div>
        </div>

        <button id="btn-delete-member" class="w-full py-1.5 rounded-lg border border-slate-300 hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold text-slate-700">✕ Xóa thanh khung này</button>
      </div>
    `;
  }

  const supNames = { pin: 'Gối cố định', roller_v: 'Gối di động đứng', roller_h: 'Gối di động ngang', fixed: 'Ngàm cứng' };
  const card3 = `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">3. DANH SÁCH NÚT &amp; THANH KHUNG</div>
      <div class="space-y-1">
        <div class="text-[11px] text-slate-500 font-medium">Các nút khung:</div>
        ${state.nodes
          .map((n) => {
            const active = state.selectedType === 'node' && state.selectedId === n.id;
            const tags = [];
            if (n.support) tags.push(`${supNames[n.support.type]}${n.support.angleDeg ? ` ${n.support.angleDeg}°` : ''}`);
            if (n.hasInternalHinge) tags.push('Khớp nội bộ');
            return `
              <div data-pick-node="${n.id}" class="pick-node-row flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs cursor-pointer ${
                active ? 'border-blue-400 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
              }">
                <div class="flex items-center gap-1.5 truncate">
                  <span class="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">${n.id}</span>
                  <span class="text-slate-700 font-medium">(${fmtNum(n.x)}; ${fmtNum(n.y)})</span>
                  ${tags.length ? `<span class="text-slate-500 text-[11px] truncate">• ${tags.join(', ')}</span>` : ''}
                </div>
                <button data-del-node="${n.id}" class="del-node-btn text-slate-400 hover:text-rose-600 px-1 font-bold">×</button>
              </div>`;
          })
          .join('')}
      </div>

      <div class="space-y-1 pt-1 border-t border-slate-100">
        <div class="text-[11px] text-slate-500 font-medium">Các thanh khung:</div>
        ${state.members
          .map((m) => {
            const g = memberGeometry(m, nodeMap);
            const active = state.selectedType === 'member' && state.selectedId === m.id;
            const dl = m.distributedLoad;
            const qTxt = dl
              ? dl.qEnd !== undefined && Math.abs(dl.qEnd - dl.q) > 1e-6
                ? `• q=${fmtNum(dl.q)}→${fmtNum(dl.qEnd)} kN/m`
                : `• q=${fmtNum(dl.q)} kN/m`
              : '';
            return `
              <div data-pick-mem="${m.id}" class="pick-mem-row flex items-center justify-between px-2 py-1.5 rounded-lg border text-xs cursor-pointer ${
                active ? 'border-amber-400 bg-amber-50' : 'border-slate-200 hover:bg-slate-50'
              }">
                <div class="flex items-center gap-1.5 truncate">
                  <span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">${m.id}</span>
                  <span class="text-slate-700 font-medium">L=${g ? fmtNum(g.L) : '?'}m</span>
                  ${qTxt ? `<span class="text-amber-700 text-[11px] font-medium truncate">${qTxt}</span>` : ''}
                </div>
                <button data-del-mem="${m.id}" class="del-mem-btn text-slate-400 hover:text-rose-600 px-1 font-bold">×</button>
              </div>`;
          })
          .join('')}
      </div>
    </div>
  `;

  return card1 + card2 + card3;
}

function renderBeamSidebarHtml() {
  const selNode = state.selectedType === 'node' ? state.nodes.find((n) => n.id === state.selectedId) : null;
  const selMember = state.selectedType === 'member' ? state.members.find((m) => m.id === state.selectedId) : null;
  const nodeMap = new Map(state.nodes.map((n) => [n.id, n]));
  const totalL = state.nodes.length ? Math.max(...state.nodes.map((n) => n.x)) : 0;

  const card1 = `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2.5">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">1. THIẾT LẬP DẦM &amp; CÁC ĐOẠN</div>
      <div>
        <label class="block text-[11px] text-slate-600 mb-1">Chiều dài các đoạn (m), cách nhau dấu phẩy hoặc ;</label>
        <div class="flex gap-1.5">
          <input id="input-beam-segs" type="text" value="${state.beamSegmentsInput}" class="flex-1 text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-medium" placeholder="VD: 5;2;1" />
          <button id="btn-create-beam" class="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Tạo dầm</button>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] text-slate-600 mb-1">Tổng chiều dài L (m)</label>
          <input type="text" value="${fmtNum(totalL)}" readonly class="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50 text-slate-700 font-semibold" />
        </div>
        <div>
          <label class="block text-[11px] text-slate-600 mb-1">Lưới chia mật độ</label>
          <select id="select-grid-beam" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white">
            <option value="0.5">0,5 m</option>
            <option value="1" selected>1,0 m</option>
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-1.5">
        <button id="btn-beam-clear-loads" class="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold">✕ Xóa lực &amp; gối</button>
        <button id="btn-beam-reset" class="py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 text-xs font-semibold">🗑 Xóa dầm</button>
      </div>
    </div>
  `;

  let card2 = '';
  if (selNode) {
    const sup = selNode.support;
    const isLeftEnd = Math.abs(selNode.x) < 1e-6;
    const isRightEnd = Math.abs(selNode.x - totalL) < 1e-6;
    card2 = `
      <div class="bg-white rounded-xl border-2 border-blue-200 shadow-sm p-3 space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase text-blue-900">2. ĐANG CHỌN: NÚT TRÊN DẦM</span>
          <span class="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-xs font-bold">${selNode.id} (x = ${fmtNum(selNode.x)}m)</span>
        </div>
        <div>
          <label class="block text-[10px] text-slate-500 mb-1">Tọa độ điểm đặt x (m) — nhập số lẻ thoải mái:</label>
          <div class="flex gap-1.5">
            <input id="input-beam-x" type="number" step="0.5" min="0" max="${totalL}" value="${selNode.x}" class="flex-1 text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-medium" />
            <button id="btn-beam-pick-x" class="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold">Chọn</button>
            <button id="btn-beam-del-node" class="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-rose-50">✕ Xóa điểm</button>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="text-[11px] font-bold text-slate-700">A. Gắn liên kết tại điểm này:</div>
          <div class="grid grid-cols-2 gap-1.5">
            <button data-sup="pin" class="sup-btn p-1.5 rounded-lg border text-left ${sup?.type === 'pin' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold">▲ Gối cố định</div>
              <div class="text-[10px] text-slate-500">Phản lực V, H</div>
            </button>
            <button data-sup="roller_v" class="sup-btn p-1.5 rounded-lg border text-left ${sup?.type === 'roller_v' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold">△ Gối di động</div>
              <div class="text-[10px] text-slate-500">Phản lực đứng V</div>
            </button>
            <button id="btn-toggle-hinge" class="p-1.5 rounded-lg border text-left ${selNode.hasInternalHinge ? 'border-purple-500 bg-purple-50' : 'border-slate-200 hover:bg-slate-50'}">
              <div class="text-xs font-semibold">⚪ Khớp trung gian</div>
              <div class="text-[10px] text-slate-500">Khớp Gerber (M=0)</div>
            </button>
            <button id="btn-beam-fix-left" ${!isLeftEnd ? 'disabled' : ''} class="p-1.5 rounded-lg border text-left ${!isLeftEnd ? 'opacity-40 cursor-not-allowed' : 'hover:bg-slate-50'} ${sup?.type === 'fixed' && isLeftEnd ? 'border-blue-500 bg-blue-50' : 'border-slate-200'}">
              <div class="text-xs font-semibold">⊢ Ngàm trái (x=0)</div>
              <div class="text-[10px] text-slate-500">Phản lực V, H, M</div>
            </button>
            <button id="btn-beam-fix-right" ${!isRightEnd ? 'disabled' : ''} class="p-1.5 rounded-lg border text-left ${!isRightEnd ? 'opacity-40 cursor-not-allowed' : 'hover:bg-slate-50'} ${sup?.type === 'fixed' && isRightEnd ? 'border-blue-500 bg-blue-50' : 'border-slate-200'}">
              <div class="text-xs font-semibold">⊣ Ngàm phải (x=L)</div>
              <div class="text-[10px] text-slate-500">Phản lực V, H, M</div>
            </button>
            <button id="btn-clear-support" class="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-left">
              <div class="text-xs font-semibold text-rose-700">✕ Xóa liên kết</div>
              <div class="text-[10px] text-slate-500">Tại điểm đang chọn</div>
            </button>
          </div>
        </div>

        <div class="space-y-1.5 pt-1 border-t border-slate-100">
          <div class="text-[11px] font-bold text-slate-700">B. Gắn lực tập trung / Mômen tại điểm này:</div>
          <select id="select-beam-load-type" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white">
            <option value="fy" ${state.beamLoadType === 'fy' ? 'selected' : ''}>Lực tập trung đứng P (kN)</option>
            <option value="m" ${state.beamLoadType === 'm' ? 'selected' : ''}>Mômen tập trung M (kN.m)</option>
            <option value="fx" ${state.beamLoadType === 'fx' ? 'selected' : ''}>Lực dọc trục Fx (kN)</option>
          </select>
          <div class="grid grid-cols-2 gap-1.5">
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">Giá trị</label>
              <input id="input-beam-load-val" type="number" step="1" value="${state.beamLoadVal}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5" />
            </div>
            <div>
              <label class="block text-[10px] text-slate-500 mb-0.5">Chiều tác dụng</label>
              <select id="select-beam-load-dir" class="w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
                <option value="-1" ${state.beamLoadDir === -1 ? 'selected' : ''}>${state.beamLoadType === 'm' ? 'Cùng chiều KĐH (↻)' : 'Hướng xuống / trái (−)'}</option>
                <option value="1" ${state.beamLoadDir === 1 ? 'selected' : ''}>${state.beamLoadType === 'm' ? 'Ngược chiều KĐH (↺)' : 'Hướng lên / phải (+)'}</option>
              </select>
            </div>
          </div>
          <div class="flex gap-1.5">
            <button id="btn-beam-apply-load" class="flex-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Gắn vào điểm này</button>
            <button id="btn-beam-clear-nodeload" class="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-rose-50">Xóa</button>
          </div>
        </div>
      </div>
    `;
  } else if (selMember) {
    const geom = memberGeometry(selMember, nodeMap);
    const dl = selMember.distributedLoad || { q: 10, qEnd: 10, direction: 'perp_down' };
    const isTrap = state.showTrapezoidalInput || (dl.qEnd !== undefined && Math.abs(dl.qEnd - dl.q) > 1e-6);
    card2 = `
      <div class="bg-white rounded-xl border-2 border-amber-300 shadow-sm p-3 space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold uppercase text-amber-900">2. ĐANG CHỌN: ĐOẠN DẦM</span>
          <span class="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-xs font-bold">${selMember.id} (${geom ? fmtNum(geom.L) : '?'}m)</span>
        </div>
        <div class="grid grid-cols-2 gap-1.5">
          <div>
            <label class="block text-[10px] text-slate-500 mb-0.5">${isTrap ? 'q₁ đầu (kN/m)' : 'Cường độ q (kN/m)'}</label>
            <input id="input-q" type="number" step="1" value="${dl.q ?? 10}" class="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block text-[10px] text-slate-500 mb-0.5">Chiều tác dụng</label>
            <select id="select-q-dir" class="w-full text-xs border border-slate-300 rounded-lg px-1.5 py-1.5 bg-white">
              <option value="perp_down" ${dl.direction === 'perp_down' ? 'selected' : ''}>Hướng xuống (↓)</option>
              <option value="perp_up" ${dl.direction === 'perp_up' ? 'selected' : ''}>Hướng lên (↑)</option>
            </select>
          </div>
        </div>
        <label class="flex items-center gap-1.5 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 cursor-pointer">
          <input id="chk-trap" type="checkbox" ${isTrap ? 'checked' : ''} />
          <span>Tải hình thang / thủy tĩnh (q₁ → q₂)</span>
        </label>
        ${
          isTrap
            ? `<div>
                <label class="block text-[10px] text-slate-500 mb-0.5">Cường độ q₂ cuối (kN/m)</label>
                <input id="input-q-end" type="number" step="1" value="${dl.qEnd ?? dl.q ?? 20}" class="w-full text-xs border border-emerald-300 rounded-lg px-2 py-1.5" />
              </div>`
            : ''
        }
        <div class="flex gap-1.5">
          <button id="btn-apply-q" class="flex-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">+ Gắn tải q</button>
          <button id="btn-clear-q" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-rose-50">Xóa tải</button>
        </div>
      </div>
    `;
  }

  const card3 = `
    <div class="bg-white rounded-xl border border-slate-200 shadow-sm p-3 space-y-2">
      <div class="text-[11px] font-bold uppercase tracking-wide text-slate-700">3. DANH SÁCH ĐIỂM &amp; ĐOẠN DẦM</div>
      <div class="space-y-1">
        ${state.nodes
          .map(
            (n) => `<div data-pick-node="${n.id}" class="pick-node-row flex items-center justify-between px-2 py-1 rounded border text-xs cursor-pointer ${
              state.selectedType === 'node' && state.selectedId === n.id ? 'border-blue-400 bg-blue-50' : 'border-slate-200'
            }"><span><b>${n.id}</b> (x=${fmtNum(n.x)}m) ${n.support ? `• ${n.support.type}` : ''} ${n.hasInternalHinge ? '• Khớp' : ''}</span></div>`
          )
          .join('')}
        ${state.members
          .map(
            (m) => `<div data-pick-mem="${m.id}" class="pick-mem-row flex items-center justify-between px-2 py-1 rounded border text-xs cursor-pointer ${
              state.selectedType === 'member' && state.selectedId === m.id ? 'border-amber-400 bg-amber-50' : 'border-slate-200'
            }"><span>Đoạn <b>${m.id}</b> ${m.distributedLoad ? `• q=${fmtNum(m.distributedLoad.q)}${m.distributedLoad.qEnd !== undefined && m.distributedLoad.qEnd !== m.distributedLoad.q ? `→${fmtNum(m.distributedLoad.qEnd)}` : ''}` : ''}</span></div>`
          )
          .join('')}
      </div>
    </div>
  `;

  return card1 + card2 + card3;
}

function bindCommonNodeMemberEvents() {
  document.querySelectorAll('.sup-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const node = state.nodes.find((n) => n.id === state.selectedId);
      if (!node) return;
      const angleInput = document.getElementById('input-sup-angle');
      const ang = angleInput ? Number(angleInput.value) || 0 : 0;
      node.support = { type: btn.dataset.sup, angleDeg: ang };
      renderAll();
    });
  });

  document.getElementById('btn-toggle-hinge')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node) return;
    node.hasInternalHinge = !node.hasInternalHinge;
    renderAll();
  });

  document.getElementById('btn-clear-support')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node) return;
    node.support = null;
    renderAll();
  });

  document.getElementById('chk-trap')?.addEventListener('change', (e) => {
    state.showTrapezoidalInput = e.target.checked;
    renderSidebar(state.lastSolved);
  });

  document.getElementById('btn-apply-q')?.addEventListener('click', () => {
    const mem = state.members.find((m) => m.id === state.selectedId);
    if (!mem) return;
    const q = Number(document.getElementById('input-q').value) || 0;
    const qEndEl = document.getElementById('input-q-end');
    const qEnd = qEndEl ? Number(qEndEl.value) || 0 : q;
    const direction = document.getElementById('select-q-dir').value;
    mem.distributedLoad = { q, qEnd, direction };
    renderAll();
  });

  document.getElementById('btn-clear-q')?.addEventListener('click', () => {
    const mem = state.members.find((m) => m.id === state.selectedId);
    if (!mem) return;
    mem.distributedLoad = null;
    renderAll();
  });

  document.querySelectorAll('.pick-node-row').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedType = 'node';
      state.selectedId = el.dataset.pickNode;
      renderAll();
    });
  });
  document.querySelectorAll('.pick-mem-row').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedType = 'member';
      state.selectedId = el.dataset.pickMem;
      renderAll();
    });
  });
}

function bindFrameSidebarEvents() {
  bindCommonNodeMemberEvents();

  document.getElementById('btn-direct-draw')?.addEventListener('click', () => {
    state.directDraw = !state.directDraw;
    renderSidebar(state.lastSolved);
  });
  document.getElementById('select-grid')?.addEventListener('change', (e) => {
    state.gridSize = Number(e.target.value) || 1;
  });
  document.getElementById('btn-new-frame')?.addEventListener('click', () => {
    state.nodes = [makeNode('A', 0, 0)];
    state.members = [];
    state.anchorNodeId = 'A';
    state.selectedType = 'node';
    state.selectedId = 'A';
    renderAll();
  });
  document.getElementById('select-anchor')?.addEventListener('change', (e) => {
    state.anchorNodeId = e.target.value;
  });
  document.getElementById('btn-origin-a')?.addEventListener('click', () => {
    if (state.nodes.some((n) => n.id === 'A')) state.anchorNodeId = 'A';
    renderSidebar(state.lastSolved);
  });
  document.getElementById('input-step-len')?.addEventListener('change', (e) => {
    state.stepLength = Math.max(0.5, Number(e.target.value) || 4);
  });
  document.querySelectorAll('.dir-step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const L = Number(document.getElementById('input-step-len')?.value) || state.stepLength;
      state.stepLength = L;
      const d = btn.dataset.dir;
      if (d === 'up') addFrameStep(0, L);
      if (d === 'down') addFrameStep(0, -L);
      if (d === 'left') addFrameStep(-L, 0);
      if (d === 'right') addFrameStep(L, 0);
    });
  });
  document.getElementById('btn-draw-angled')?.addEventListener('click', () => {
    const L = Number(document.getElementById('input-ang-len').value) || 4;
    const deg = Number(document.getElementById('input-ang-deg').value) || 0;
    state.angledLength = L;
    state.angledDeg = deg;
    const rad = (deg * Math.PI) / 180;
    addFrameStep(L * Math.cos(rad), L * Math.sin(rad));
  });
  document.getElementById('chk-autochain')?.addEventListener('change', (e) => {
    state.autoChain = e.target.checked;
  });
  document.getElementById('btn-undo-member')?.addEventListener('click', () => {
    if (state.members.length > 0) {
      state.members.pop();
      renderAll();
    }
  });
  document.getElementById('btn-clear-all')?.addEventListener('click', () => {
    state.nodes = [makeNode('A', 0, 0)];
    state.members = [];
    state.anchorNodeId = 'A';
    state.selectedType = 'node';
    state.selectedId = 'A';
    renderAll();
  });

  document.getElementById('acc-quick-btn')?.addEventListener('click', () => {
    state.accQuickTemplatesOpen = !state.accQuickTemplatesOpen;
    renderSidebar(state.lastSolved);
  });
  document.querySelectorAll('.qtmpl-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      createSkeletonFrame(btn.dataset.qtmpl);
    });
  });

  document.getElementById('acc-manual-btn')?.addEventListener('click', () => {
    state.accManualOpen = !state.accManualOpen;
    renderSidebar(state.lastSolved);
  });
  document.getElementById('btn-manual-addnode')?.addEventListener('click', () => {
    const x = Number(document.getElementById('manual-nx').value) || 0;
    const y = Number(document.getElementById('manual-ny').value) || 0;
    const n = makeNode(nextNodeId(), x, y);
    state.nodes.push(n);
    state.selectedType = 'node';
    state.selectedId = n.id;
    renderAll();
  });
  document.getElementById('btn-manual-connect')?.addEventListener('click', () => {
    const u = document.getElementById('manual-u').value;
    const v = document.getElementById('manual-v').value;
    const m = addMemberBetween(u, v);
    if (m) {
      state.selectedType = 'member';
      state.selectedId = m.id;
      renderAll();
    }
  });

  document.getElementById('btn-apply-angle')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node) return;
    const ang = Number(document.getElementById('input-sup-angle').value) || 0;
    if (!node.support) node.support = { type: 'roller_v', angleDeg: ang };
    else node.support.angleDeg = ang;
    renderAll();
  });

  document.getElementById('btn-apply-nodal-load')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node) return;
    node.nodalLoad = {
      fx: Number(document.getElementById('input-fx').value) || 0,
      fy: Number(document.getElementById('input-fy').value) || 0,
      m: Number(document.getElementById('input-m').value) || 0
    };
    renderAll();
  });

  document.getElementById('chip-del-sup')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.support = null; renderAll(); }
  });
  document.getElementById('chip-del-hinge')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.hasInternalHinge = false; renderAll(); }
  });
  document.getElementById('chip-del-load')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.nodalLoad = { fx: 0, fy: 0, m: 0 }; renderAll(); }
  });

  document.getElementById('btn-delete-node')?.addEventListener('click', () => deleteNode(state.selectedId));
  document.getElementById('btn-delete-member')?.addEventListener('click', () => deleteMember(state.selectedId));
  document.getElementById('btn-split-member')?.addEventListener('click', () => {
    const a = Number(document.getElementById('input-split-a').value);
    splitMemberAt(state.selectedId, a);
  });
  document.getElementById('btn-open-hydro-quick')?.addEventListener('click', () => {
    state.envOpen = true;
    state.envTab = 'hydro';
    renderEnvDrawer();
  });

  document.querySelectorAll('.del-node-btn').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteNode(b.dataset.delNode);
    });
  });
  document.querySelectorAll('.del-mem-btn').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteMember(b.dataset.delMem);
    });
  });
}

function bindBeamSidebarEvents() {
  bindCommonNodeMemberEvents();

  document.getElementById('btn-create-beam')?.addEventListener('click', () => {
    const val = document.getElementById('input-beam-segs').value;
    rebuildBeamFromSegments(val);
  });
  document.getElementById('btn-beam-clear-loads')?.addEventListener('click', () => {
    state.nodes.forEach((n) => {
      n.support = null;
      n.hasInternalHinge = false;
      n.nodalLoad = { fx: 0, fy: 0, m: 0 };
    });
    state.members.forEach((m) => {
      m.distributedLoad = null;
    });
    renderAll();
  });
  document.getElementById('btn-beam-reset')?.addEventListener('click', () => {
    rebuildBeamFromSegments('4;4');
  });

  document.getElementById('btn-beam-pick-x')?.addEventListener('click', () => {
    const x = Number(document.getElementById('input-beam-x').value);
    insertBeamNodeAtX(x);
  });
  document.getElementById('btn-beam-del-node')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node || state.nodes.length <= 2) return;
    // Merge adjacent members on beam if deleting intermediate node
    const leftMem = state.members.find((m) => m.endNodeId === node.id);
    const rightMem = state.members.find((m) => m.startNodeId === node.id);
    if (leftMem && rightMem) {
      const idx = state.members.indexOf(leftMem);
      const merged = {
        id: `${leftMem.startNodeId}${rightMem.endNodeId}`,
        startNodeId: leftMem.startNodeId,
        endNodeId: rightMem.endNodeId,
        distributedLoad: leftMem.distributedLoad
      };
      state.members = state.members.filter((m) => m !== leftMem && m !== rightMem);
      state.members.splice(idx, 0, merged);
      state.nodes = state.nodes.filter((n) => n.id !== node.id);
      state.selectedId = state.nodes[0].id;
      renderAll();
    }
  });

  document.getElementById('btn-beam-fix-left')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.support = { type: 'fixed', angleDeg: 0 }; renderAll(); }
  });
  document.getElementById('btn-beam-fix-right')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.support = { type: 'fixed', angleDeg: 180 }; renderAll(); }
  });

  document.getElementById('select-beam-load-type')?.addEventListener('change', (e) => {
    state.beamLoadType = e.target.value;
    renderSidebar(state.lastSolved);
  });
  document.getElementById('btn-beam-apply-load')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (!node) return;
    const type = document.getElementById('select-beam-load-type').value;
    const val = Math.abs(Number(document.getElementById('input-beam-load-val').value) || 0);
    const dir = Number(document.getElementById('select-beam-load-dir').value) || -1;
    state.beamLoadType = type;
    state.beamLoadVal = val;
    state.beamLoadDir = dir;
    if (!node.nodalLoad) node.nodalLoad = { fx: 0, fy: 0, m: 0 };
    node.nodalLoad[type] = val * dir;
    renderAll();
  });
  document.getElementById('btn-beam-clear-nodeload')?.addEventListener('click', () => {
    const node = state.nodes.find((n) => n.id === state.selectedId);
    if (node) { node.nodalLoad = { fx: 0, fy: 0, m: 0 }; renderAll(); }
  });
}

function renderNotebook(solved) {
  const banner = document.getElementById('determinacy-banner');
  const leftCol = document.getElementById('notebook-left');
  const rightCol = document.getElementById('notebook-right');
  const { reactionRes, sections } = solved;

  if (!reactionRes.ok) {
    banner.classList.remove('hidden');
    banner.innerHTML = `⚠ <b>Hệ ${state.mode === 'frame' ? 'khung' : 'dầm'} chưa tĩnh định</b> (${reactionRes.reason})`;
  } else {
    banner.classList.add('hidden');
  }

  // Left Column: Scheme + M, Q, N diagrams
  const schemeTitle = state.mode === 'frame' ? 'SƠ ĐỒ KHUNG PHẲNG' : 'SƠ ĐỒ DẦM TĨNH ĐỊNH';
  let leftHtml = `
    <div class="space-y-1">
      <div class="text-xs font-extrabold tracking-wide text-slate-800 uppercase">${schemeTitle}</div>
      <div class="rounded-lg border border-slate-200/80 bg-white/75 p-1">
        ${renderSchemeSvg({
          nodes: state.nodes,
          members: state.members,
          solution: reactionRes,
          selectedNodeId: state.selectedType === 'node' ? state.selectedId : null,
          selectedMemberId: state.selectedType === 'member' ? state.selectedId : null,
          leftCornerLabel: state.leftCornerLabel,
          mode: state.mode
        })}
      </div>
    </div>
  `;

  if (reactionRes.ok && sections.length) {
    leftHtml += `
      <div class="space-y-1 pt-2 border-t border-dashed border-slate-300">
        <div class="text-xs font-extrabold tracking-wide text-[#881337] uppercase">BIỂU ĐỒ MÔMEN M (kN.m)</div>
        <div class="rounded-lg bg-white/60 p-1">
          ${renderDiagramSvg({ nodes: state.nodes, members: state.members, sections, kind: 'M', mode: state.mode })}
        </div>
      </div>
      <div class="space-y-1 pt-2 border-t border-dashed border-slate-300">
        <div class="text-xs font-extrabold tracking-wide text-[#0284c7] uppercase">BIỂU ĐỒ LỰC CẮT Q (kN)</div>
        <div class="rounded-lg bg-white/60 p-1">
          ${renderDiagramSvg({ nodes: state.nodes, members: state.members, sections, kind: 'Q', mode: state.mode })}
        </div>
      </div>
      <div class="space-y-1 pt-2 border-t border-dashed border-slate-300">
        <div class="text-xs font-extrabold tracking-wide text-[#15803d] uppercase">BIỂU ĐỒ LỰC DỌC N (kN)</div>
        <div class="rounded-lg bg-white/60 p-1">
          ${renderDiagramSvg({ nodes: state.nodes, members: state.members, sections, kind: 'N', mode: state.mode })}
        </div>
      </div>
    `;
  }
  leftCol.innerHTML = leftHtml;

  // Bind clicks on SVG nodes & members
  const schemeSvg = document.getElementById('scheme-svg');
  if (schemeSvg) {
    schemeSvg.querySelectorAll('[data-node-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        state.selectedType = 'node';
        state.selectedId = el.dataset.nodeId;
        state.anchorNodeId = el.dataset.nodeId;
        renderAll();
      });
    });
    schemeSvg.querySelectorAll('[data-member-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        state.selectedType = 'member';
        state.selectedId = el.dataset.memberId;
        renderAll();
      });
    });

    // Direct mouse click drawing when enabled in Frame mode
    if (state.mode === 'frame' && state.directDraw) {
      schemeSvg.addEventListener('click', (e) => {
        if (e.target.dataset.nodeId || e.target.dataset.memberId) return;
        const rect = schemeSvg.getBoundingClientRect();
        const vbW = Number(schemeSvg.dataset.vpWidth) || 560;
        const vbH = Number(schemeSvg.dataset.vpHeight) || 310;
        const sx = ((e.clientX - rect.left) / rect.width) * vbW;
        const sy = ((e.clientY - rect.top) / rect.height) * vbH;

        // Reconstruct viewport mapping matching createViewport
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        state.nodes.forEach((n) => {
          minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
          minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
        });
        const spanX = Math.max(2, maxX - minX);
        const spanY = Math.max(1.5, maxY - minY);
        const scale = Math.min((vbW - 148) / spanX, (vbH - 148) / spanY, 72);
        const cxMath = (minX + maxX) / 2;
        const cyMath = (minY + maxY) / 2;
        const rawX = cxMath + (sx - vbW / 2) / scale;
        const rawY = cyMath - (sy - vbH / 2) / scale;
        const g = state.gridSize || 1;
        const snapX = Math.round(rawX / g) * g;
        const snapY = Math.round(rawY / g) * g;

        const anchor = state.nodes.find((n) => n.id === state.anchorNodeId) || state.nodes[0];
        if (!anchor) return;
        const dx = snapX - anchor.x;
        const dy = snapY - anchor.y;
        if (Math.hypot(dx, dy) > 0.1) addFrameStep(dx, dy);
      });
    }
  }

  // Right Column: Reactions + Sections KaTeX
  if (!reactionRes.ok) {
    rightCol.innerHTML = `
      <div class="rounded-xl border border-slate-200 bg-white/80 p-5 text-center space-y-2 mt-4">
        <div class="text-sm font-bold text-slate-700">Chưa đủ liên kết tĩnh định</div>
        <p class="text-xs text-slate-500">Hãy click vào các nút trên sơ đồ bên trái để gắn liên kết (VD: 1 gối cố định + 1 gối di động, hoặc 1 ngàm cứng).<br/>Hệ thống sẽ tự động giải phương trình cân bằng và vẽ biểu đồ M, Q, N tức thời.</p>
      </div>
    `;
    return;
  }

  let rightHtml = '';
  const hasMultipleSystems = reactionRes.subsystemSteps.length > 1;
  if (hasMultipleSystems) {
    const hingeList = reactionRes.activeHinges.map((h) => h.node.id).join(', ');
    rightHtml += `
      <div class="space-y-3">
        <div class="text-xs font-bold text-slate-800">– Tách hệ tại khớp (${hingeList}) &amp; Tìm phản lực cho từng hệ:</div>
        <div class="space-y-2.5">
          ${reactionRes.subsystemSteps
            .map(
              (st) => `
              <div class="rounded-lg border border-slate-200 bg-white/85 p-3 space-y-2">
                <div class="text-xs font-bold text-blue-900">${st.title}</div>
                <div class="space-y-1 pl-1">
                  <div>${renderKaTeXHtml(st.eqX, false)}</div>
                  <div>${renderKaTeXHtml(st.eqY, false)}</div>
                  <div>${renderKaTeXHtml(st.eqM, false)}</div>
                  <div class="pt-1">${renderKaTeXHtml(`\\Longrightarrow \\begin{cases} ${st.resultLines.join(' \\\\ ')} \\end{cases}`, false)}</div>
                </div>
              </div>`
            )
            .join('')}
        </div>
      </div>
    `;
  } else {
    const st = reactionRes.subsystemSteps[0];
    rightHtml += `
      <div class="space-y-2">
        <div class="text-xs font-bold text-slate-800">– Xác định phản lực liên kết hệ ${state.mode === 'frame' ? 'khung' : 'dầm'}:</div>
        <div class="pl-2 space-y-1.5">
          <div>${renderKaTeXHtml(st.eqX, false)}</div>
          <div>${renderKaTeXHtml(st.eqY, false)}</div>
          <div>${renderKaTeXHtml(st.eqM, false)}</div>
          <div class="pt-1">${renderKaTeXHtml(`\\Longrightarrow \\begin{cases} ${st.resultLines.join(' \\\\ ')} \\end{cases}`, false)}</div>
        </div>
      </div>
    `;
  }

  // Section cuts
  rightHtml += `<div class="space-y-3 pt-2 border-t border-slate-200">`;
  for (const sec of sections) {
    const rangeTex = `0 \\le z_{${sec.index}} \\le ${fmtTex(sec.L)}\\text{ m từ } ${sec.keepNode.id}`;
    rightHtml += `
      <div class="rounded-xl border border-slate-200 bg-white/85 p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
            <span class="w-4 h-4 rounded-full border border-slate-700 inline-flex items-center justify-center text-[10px]">+</span>
            <span>Mặt cắt ${sec.index}-${sec.index} — Đoạn ${sec.label} (${renderKaTeXHtml(rangeTex, false)}):</span>
          </div>
          <button data-toggle-side="${sec.memberId}" class="toggle-side-btn shrink-0 px-2 py-0.5 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[11px] font-semibold">
            Giữ phía ${sec.keepNode.id} ⇄
          </button>
        </div>

        <div>${renderMiniFbdSvg(sec, state.nodes, reactionRes)}</div>

        <div class="pl-1">${renderKaTeXHtml(sec.katex.eqSystem, false)}</div>

        ${
          sec.katex.extremumLines.length
            ? `<div class="rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 space-y-1">
                ${sec.katex.extremumLines.map((ln) => `<div>${renderKaTeXHtml(ln, false)}</div>`).join('')}
              </div>`
            : ''
        }

        <div class="space-y-1 pl-1 text-xs">
          <div>• ${renderKaTeXHtml(sec.katex.eval0Tex, false)}</div>
          <div>• ${renderKaTeXHtml(sec.katex.evalLTex, false)}</div>
        </div>
      </div>
    `;
  }
  rightHtml += `</div>`;

  // Optional Environmental Engineering Check summary card inside Notebook when enabled
  if (state.envCheck.showInNotebook) {
    const envExt = computeGlobalMaxInternalForces(sections);
    const chk = checkEnvSection({ ...state.envCheck, ...envExt });
    rightHtml += `
      <div class="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-emerald-900">🌿 Kiểm tra nhanh Kết cấu Môi trường</span>
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${chk.ok ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'}">${chk.headline}</span>
        </div>
        <div class="text-[11px] text-slate-700">Nội lực nguy hiểm nhất: |M|max = <b>${fmtNum(envExt.Mmax)} kN.m</b>, |Q|max = <b>${fmtNum(envExt.Qmax)} kN</b>, |N|max = <b>${fmtNum(envExt.Nmax)} kN</b></div>
        <ul class="text-[11px] space-y-0.5 text-slate-700">
          ${chk.metrics.map((m) => `<li>• ${m.label}: <b>${m.value}</b></li>`).join('')}
        </ul>
      </div>
    `;
  }

  rightCol.innerHTML = rightHtml;

  document.querySelectorAll('.toggle-side-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mId = btn.dataset.toggleSide;
      const curSec = sections.find((s) => s.memberId === mId);
      const next = curSec?.keepSide === 'start' ? 'end' : 'start';
      state.keepSides[mId] = next;
      renderAll();
    });
  });
}

function computeGlobalMaxInternalForces(sections) {
  let Mmax = 0, Qmax = 0, Nmax = 0;
  for (const sec of sections) {
    for (let i = 0; i <= 30; i++) {
      const v = sec.evalAtStartRatio(i / 30);
      Mmax = Math.max(Mmax, Math.abs(v.M));
      Qmax = Math.max(Qmax, Math.abs(v.Q));
      Nmax = Math.max(Nmax, Math.abs(v.N));
    }
    for (const ex of sec.extrema) {
      Mmax = Math.max(Mmax, Math.abs(ex.val));
    }
  }
  return { Mmax, Qmax, Nmax };
}

function renderEnvDrawer() {
  const drawer = document.getElementById('env-drawer');
  const body = document.getElementById('env-drawer-body');
  if (!state.envOpen) {
    drawer.classList.add('hidden');
    return;
  }
  drawer.classList.remove('hidden');

  const solved = state.lastSolved;
  const envExt = solved?.reactionRes?.ok ? computeGlobalMaxInternalForces(solved.sections) : { Mmax: 0, Qmax: 0, Nmax: 0 };

  const tabsHtml = `
    <div class="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
      <button data-env-tab="hydro" class="env-tab-btn py-1.5 rounded-md text-[11px] font-bold ${state.envTab === 'hydro' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}">💧 Áp lực nước</button>
      <button data-env-tab="pipe" class="env-tab-btn py-1.5 rounded-md text-[11px] font-bold ${state.envTab === 'pipe' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}">🔧 Tải ống XLNT</button>
      <button data-env-tab="check" class="env-tab-btn py-1.5 rounded-md text-[11px] font-bold ${state.envTab === 'check' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600'}">🛡 Kiểm tra bể/thép</button>
    </div>
  `;

  let contentHtml = '';
  if (state.envTab === 'hydro') {
    const res = calcHydrostaticLoad(state.envHydro);
    const selMem = state.selectedType === 'member' ? state.members.find((m) => m.id === state.selectedId) : state.members[0];
    contentHtml = `
      <div class="space-y-3">
        <div class="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
          Quy đổi áp lực thủy tĩnh / áp lực bùn / đất theo chiều sâu <b>p = γ · H · b</b> thành tải phân bố hình tam giác hoặc hình thang (<b>q₁ → q₂</b>) cho thành bể Aerotank, bể lắng, tường chắn.
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Loại lưu chất / đất đắp</label>
          <select id="env-fluid-id" class="w-full border border-slate-300 rounded-lg px-2 py-1.5">
            ${FLUID_TYPES.map((f) => `<option value="${f.id}" ${f.id === state.envHydro.fluidId ? 'selected' : ''}>${f.name}</option>`).join('')}
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Chiều sâu nước trên đoạn H (m)</label>
            <input id="env-depth" type="number" step="0.5" min="0.5" value="${state.envHydro.depthM}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Cột nước phía trên h₀ (m)</label>
            <input id="env-top-water" type="number" step="0.5" min="0" value="${state.envHydro.topWaterM}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Bề rộng dải tính b (m)</label>
            <input id="env-strip-w" type="number" step="0.5" min="0.1" value="${state.envHydro.stripWidthM}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Hệ số vượt tải γf</label>
            <input id="env-load-factor" type="number" step="0.05" min="1" value="${state.envHydro.loadFactor}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
        </div>

        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div>Áp lực đỉnh (q₁): <b class="text-emerald-700">${fmtNum(res.q1)} kN/m</b></div>
          <div>Áp lực đáy (q₂): <b class="text-emerald-700">${fmtNum(res.q2)} kN/m</b></div>
          <div>Tổng hợp lực ngang: <b>${fmtNum(res.totalForce)} kN</b></div>
        </div>

        ${
          selMem
            ? `<button id="btn-apply-hydro-to-mem" class="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                Gắn tải q₁=${fmtNum(res.q1)} → q₂=${fmtNum(res.q2)} kN/m vào thanh ${selMem.id}
              </button>`
            : `<div class="text-slate-500 italic">Hãy vẽ ít nhất 1 thanh để gắn tải trực tiếp.</div>`
        }
      </div>
    `;
  } else if (state.envTab === 'pipe') {
    const res = calcPipeLoad(state.envPipe);
    const selMem = state.selectedType === 'member' ? state.members.find((m) => m.id === state.selectedId) : null;
    const selNode = state.selectedType === 'node' ? state.nodes.find((n) => n.id === state.selectedId) : null;
    contentHtml = `
      <div class="space-y-3">
        <div class="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-900">
          Tính nhanh trọng lượng bản thân ống + nước thải trong ống để gắn vào dầm/khung giá đỡ ống trạm XLNT.
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Vật liệu ống</label>
          <select id="env-pipe-mat" class="w-full border border-slate-300 rounded-lg px-2 py-1.5">
            ${PIPE_MATERIALS.map((m) => `<option value="${m.id}" ${m.id === state.envPipe.materialId ? 'selected' : ''}>${m.name}</option>`).join('')}
          </select>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Đường kính DN (mm)</label>
            <input id="env-pipe-dn" type="number" step="50" min="50" value="${state.envPipe.dnMm}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Độ đầy lưu chất (0..1)</label>
            <input id="env-pipe-fill" type="number" step="0.1" min="0" max="1" value="${state.envPipe.fillRatio}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Bước khung đỡ ống (m)</label>
            <input id="env-pipe-span" type="number" step="0.5" min="1" value="${state.envPipe.supportSpacingM}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Hệ số tin cậy γf</label>
            <input id="env-pipe-gf" type="number" step="0.05" min="1" value="${state.envPipe.loadFactor}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
          </div>
        </div>

        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div>Tải ống rỗng: <b>${fmtNum(res.pipeSelfPerM)} kN/m</b> + Lưu chất: <b>${fmtNum(res.fluidWeightPerM)} kN/m</b></div>
          <div>Tải phân bố tính toán: <b class="text-blue-700">q = ${fmtNum(res.qDesign)} kN/m</b></div>
          <div>Lực tập trung tại 1 gối đỡ ống: <b class="text-rose-700">P = ${fmtNum(res.pSaddle)} kN</b></div>
        </div>

        <div class="space-y-1.5">
          ${
            selMem
              ? `<button id="btn-apply-pipe-q" class="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold">Gắn tải phân bố q=${fmtNum(res.qDesign)} kN/m vào thanh ${selMem.id}</button>`
              : `<div class="text-slate-500 text-[11px]">Chọn 1 thanh trên sơ đồ để gắn q = ${fmtNum(res.qDesign)} kN/m.</div>`
          }
          ${
            selNode
              ? `<button id="btn-apply-pipe-p" class="w-full py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold">Gắn lực gối ống P=${fmtNum(res.pSaddle)} kN (↓) vào nút ${selNode.id}</button>`
              : `<div class="text-slate-500 text-[11px]">Chọn 1 nút trên sơ đồ để gắn lực gối P = ${fmtNum(res.pSaddle)} kN.</div>`
          }
        </div>
      </div>
    `;
  } else {
    const chk = checkEnvSection({ ...state.envCheck, ...envExt });
    contentHtml = `
      <div class="space-y-3">
        <div class="p-2.5 rounded-lg bg-slate-100 border border-slate-200">
          Nội lực lớn nhất từ bài giải hiện tại:<br/>
          <b>|M|max = ${fmtNum(envExt.Mmax)} kN.m</b> • <b>|Q|max = ${fmtNum(envExt.Qmax)} kN</b> • <b>|N|max = ${fmtNum(envExt.Nmax)} kN</b>
        </div>
        <div>
          <label class="block font-semibold text-slate-700 mb-1">Loại cấu kiện công trình môi trường</label>
          <select id="env-check-mode" class="w-full border border-slate-300 rounded-lg px-2 py-1.5">
            <option value="rc_tank_wall" ${state.envCheck.mode === 'rc_tank_wall' ? 'selected' : ''}>Thành bể / Bản đáy BTCT (TCVN 5574)</option>
            <option value="steel_rack" ${state.envCheck.mode === 'steel_rack' ? 'selected' : ''}>Khung thép giá đỡ / mái che XLNT</option>
          </select>
        </div>

        ${
          state.envCheck.mode === 'rc_tank_wall'
            ? `<div class="grid grid-cols-2 gap-2">
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Cấp độ bền bê tông</label>
                  <select id="env-conc" class="w-full border border-slate-300 rounded-lg px-1.5 py-1.5">
                    ${Object.entries(CONCRETE_GRADES).map(([k, v]) => `<option value="${k}" ${k === state.envCheck.concreteGrade ? 'selected' : ''}>${k}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Cốt thép</label>
                  <select id="env-rebar" class="w-full border border-slate-300 rounded-lg px-1.5 py-1.5">
                    ${Object.entries(STEEL_REBAR_GRADES).map(([k]) => `<option value="${k}" ${k === state.envCheck.rebarGrade ? 'selected' : ''}>${k}</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Chiều dày thành bể (mm)</label>
                  <input id="env-wall-h" type="number" step="50" min="120" value="${state.envCheck.wallThickMm}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
                </div>
                <div>
                  <label class="block font-semibold text-slate-700 mb-1">Lớp bảo vệ chống thấm (mm)</label>
                  <input id="env-cover" type="number" step="5" min="25" value="${state.envCheck.coverMm}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
                </div>
              </div>`
            : `<div class="grid grid-cols-2 gap-2">
                <div class="col-span-2">
                  <label class="block font-semibold text-slate-700 mb-1">Tiết diện thép hình</label>
                  <select id="env-steel-prof" class="w-full border border-slate-300 rounded-lg px-2 py-1.5">
                    ${Object.entries(STEEL_PROFILES).map(([k, v]) => `<option value="${k}" ${k === state.envCheck.steelProfileId ? 'selected' : ''}>${v.name}</option>`).join('')}
                  </select>
                </div>
                <div class="col-span-2">
                  <label class="block font-semibold text-slate-700 mb-1">Hệ số môi trường ăn mòn XLNT (γc)</label>
                  <input id="env-corr-factor" type="number" step="0.05" min="0.5" max="1" value="${state.envCheck.envFactor}" class="w-full border border-slate-300 rounded-lg px-2 py-1.5" />
                </div>
              </div>`
        }

        <div class="p-3 rounded-xl border ${chk.ok ? 'bg-emerald-50 border-emerald-300' : 'bg-rose-50 border-rose-300'} space-y-1.5">
          <div class="font-bold ${chk.ok ? 'text-emerald-800' : 'text-rose-800'}">${chk.headline}</div>
          <ul class="space-y-1 text-slate-700">
            ${chk.metrics.map((m) => `<li>• ${m.label}: <b>${m.value}</b></li>`).join('')}
          </ul>
        </div>

        <label class="flex items-center gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
          <input id="chk-show-env-notebook" type="checkbox" ${state.envCheck.showInNotebook ? 'checked' : ''} />
          <span class="font-semibold text-slate-700">Đính kèm bảng kiểm tra này vào cuối bài giải</span>
        </label>
      </div>
    `;
  }

  body.innerHTML = tabsHtml + contentHtml;

  // Bind drawer events
  body.querySelectorAll('.env-tab-btn').forEach((b) => {
    b.addEventListener('click', () => {
      state.envTab = b.dataset.envTab;
      renderEnvDrawer();
    });
  });

  if (state.envTab === 'hydro') {
    const syncHydro = () => {
      state.envHydro.fluidId = document.getElementById('env-fluid-id').value;
      state.envHydro.depthM = Number(document.getElementById('env-depth').value) || 0;
      state.envHydro.topWaterM = Number(document.getElementById('env-top-water').value) || 0;
      state.envHydro.stripWidthM = Number(document.getElementById('env-strip-w').value) || 1;
      state.envHydro.loadFactor = Number(document.getElementById('env-load-factor').value) || 1;
      renderEnvDrawer();
    };
    ['env-fluid-id', 'env-depth', 'env-top-water', 'env-strip-w', 'env-load-factor'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', syncHydro);
    });
    document.getElementById('btn-apply-hydro-to-mem')?.addEventListener('click', () => {
      const mem = state.selectedType === 'member' ? state.members.find((m) => m.id === state.selectedId) : state.members[0];
      if (!mem) return;
      const res = calcHydrostaticLoad(state.envHydro);
      const geom = memberGeometry(mem, new Map(state.nodes.map((n) => [n.id, n])));
      const isVert = geom && Math.abs(geom.tx) < 0.1;
      mem.distributedLoad = {
        q: res.q1,
        qEnd: res.q2,
        direction: isVert ? 'global_x' : 'perp_down'
      };
      state.selectedType = 'member';
      state.selectedId = mem.id;
      state.showTrapezoidalInput = true;
      renderAll();
    });
  } else if (state.envTab === 'pipe') {
    const syncPipe = () => {
      state.envPipe.materialId = document.getElementById('env-pipe-mat').value;
      state.envPipe.dnMm = Number(document.getElementById('env-pipe-dn').value) || 300;
      const rawFill = Number(document.getElementById('env-pipe-fill').value);
      state.envPipe.fillRatio = Number.isFinite(rawFill) ? rawFill : 1;
      state.envPipe.supportSpacingM = Number(document.getElementById('env-pipe-span').value) || 4;
      state.envPipe.loadFactor = Number(document.getElementById('env-pipe-gf').value) || 1.15;
      renderEnvDrawer();
    };
    ['env-pipe-mat', 'env-pipe-dn', 'env-pipe-fill', 'env-pipe-span', 'env-pipe-gf'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', syncPipe);
    });
    document.getElementById('btn-apply-pipe-q')?.addEventListener('click', () => {
      const mem = state.members.find((m) => m.id === state.selectedId);
      if (!mem) return;
      const res = calcPipeLoad(state.envPipe);
      mem.distributedLoad = { q: res.qDesign, qEnd: res.qDesign, direction: 'global_y' };
      renderAll();
    });
    document.getElementById('btn-apply-pipe-p')?.addEventListener('click', () => {
      const node = state.nodes.find((n) => n.id === state.selectedId);
      if (!node) return;
      const res = calcPipeLoad(state.envPipe);
      node.nodalLoad = { ...(node.nodalLoad || { fx: 0, fy: 0, m: 0 }), fy: -res.pSaddle };
      renderAll();
    });
  } else {
    const syncCheck = () => {
      state.envCheck.mode = document.getElementById('env-check-mode').value;
      if (state.envCheck.mode === 'rc_tank_wall') {
        state.envCheck.concreteGrade = document.getElementById('env-conc')?.value || state.envCheck.concreteGrade;
        state.envCheck.rebarGrade = document.getElementById('env-rebar')?.value || state.envCheck.rebarGrade;
        state.envCheck.wallThickMm = Number(document.getElementById('env-wall-h')?.value) || 250;
        state.envCheck.coverMm = Number(document.getElementById('env-cover')?.value) || 40;
      } else {
        state.envCheck.steelProfileId = document.getElementById('env-steel-prof')?.value || state.envCheck.steelProfileId;
        state.envCheck.envFactor = Number(document.getElementById('env-corr-factor')?.value) || 0.85;
      }
      renderEnvDrawer();
      if (state.envCheck.showInNotebook) renderNotebook(state.lastSolved);
    };
    ['env-check-mode', 'env-conc', 'env-rebar', 'env-wall-h', 'env-cover', 'env-steel-prof', 'env-corr-factor'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', syncCheck);
    });
    document.getElementById('chk-show-env-notebook')?.addEventListener('change', (e) => {
      state.envCheck.showInNotebook = e.target.checked;
      renderNotebook(state.lastSolved);
    });
  }
}

function updateZoomUI() {
  document.getElementById('zoom-label').textContent = `${state.zoom}%`;
  const wrap = document.getElementById('notebook-zoom-wrap');
  wrap.style.transform = `scale(${state.zoom / 100})`;
}

let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('app-toast');
  const msgEl = document.getElementById('app-toast-msg');
  if (!toast || !msgEl) return;
  msgEl.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 3600);
}

async function exportNotebookPng() {
  const sheet = document.getElementById('notebook-sheet');
  const wrap = document.getElementById('notebook-zoom-wrap');
  if (!sheet || !window.html2canvas) {
    showToast('Thư viện xuất PNG đang tải hoặc chưa sẵn sàng. Bạn có thể dùng In / PDF.');
    return;
  }
  const prevTransform = wrap.style.transform;
  wrap.style.transform = 'scale(1)';
  try {
    const canvas = await window.html2canvas(sheet, { scale: 2, backgroundColor: '#ffffff', useCORS: true });
    const link = document.createElement('a');
    link.download = `qxcn_${state.domain}_giai.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } finally {
    wrap.style.transform = prevTransform;
  }
}

function downloadSchemeSvg() {
  const svg = document.getElementById('scheme-svg');
  if (!svg) return;
  const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `qxcn_${state.domain}_sodo.svg`;
  a.click();
  URL.revokeObjectURL(url);
}

let lastFocusedEnvInput = null;
let mobileTab = 'input'; // 'input' | 'result' on screens < lg

function setMobileTab(tab) {
  mobileTab = tab;
  const sidebar = document.getElementById('left-sidebar');
  const workspace = document.getElementById('right-workspace');
  const btnIn = document.getElementById('mobile-tab-input');
  const btnRes = document.getElementById('mobile-tab-result');
  if (sidebar && workspace) {
    if (tab === 'result') {
      sidebar.classList.add('hidden', 'lg:block');
      workspace.classList.remove('hidden');
      workspace.classList.add('flex');
    } else {
      sidebar.classList.remove('hidden');
      workspace.classList.add('hidden', 'lg:flex');
      workspace.classList.remove('flex');
    }
  }
  if (btnIn && btnRes) {
    btnIn.className =
      tab === 'input'
        ? 'py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 bg-blue-50 text-blue-700 border-t-2 border-blue-600'
        : 'py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 text-slate-600 border-t-2 border-transparent';
    btnRes.className =
      tab === 'result'
        ? 'py-2.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 bg-blue-50 text-blue-700 border-t-2 border-blue-600'
        : 'py-2.5 px-3 text-xs font-semibold flex items-center justify-center gap-1.5 text-slate-600 border-t-2 border-transparent';
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateMobileResultBadge(hasResult) {
  const badge = document.getElementById('mobile-result-badge');
  if (!badge) return;
  if (hasResult) badge.classList.remove('hidden');
  else badge.classList.add('hidden');
}

function refreshEnvOutputOnly() {
  const res = solveActiveEnvTab(state.domain, state.envModules);
  const { leftHtml, rightHtml } = renderEnvNotebookColumns(state.domain, res);
  document.getElementById('notebook-left').innerHTML = leftHtml;
  document.getElementById('notebook-right').innerHTML = rightHtml;
  updateMobileResultBadge(Boolean(res));
  const statusBox = document.querySelector('#left-sidebar > div:last-child');
  if (statusBox) {
    if (!res) {
      statusBox.className = 'rounded-xl border border-slate-200 bg-white p-3 space-y-1';
      statusBox.innerHTML = `
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-slate-700">3. TRẠNG THÁI</span>
          <span class="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-slate-100 text-slate-600">CHỜ NHẬP SỐ LIỆU</span>
        </div>
        <p class="text-[11px] text-slate-500">Chạm vào bất kỳ ô nào để dùng thanh chuyển đổi đơn vị / số mũ nhanh ngay bên dưới.</p>`;
    } else {
      const passCount = res.checks.filter((c) => c.pass).length;
      const totalChecks = res.checks.length;
      statusBox.className = `rounded-xl border p-3 space-y-1.5 ${res.allPass ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300'}`;
      statusBox.innerHTML = `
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
        </button>`;
      document.getElementById('btn-sidebar-view-result')?.addEventListener('click', () => setMobileTab('result'));
    }
  }
}

function bindContextHelperButtons() {
  document.querySelectorAll('.ctx-helper-btn').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      const target =
        lastFocusedEnvInput && document.body.contains(lastFocusedEnvInput)
          ? lastFocusedEnvInput
          : document.querySelector('#left-sidebar input.env-field-input[type="text"]');
      if (!target) return;

      if (btn.dataset.ctxScale) {
        const parsed = parseSmartNumber(target.value);
        if (parsed !== null) {
          const mul = Number(btn.dataset.ctxScale);
          const nextVal = Number((parsed * mul).toPrecision(7));
          target.value = String(nextVal).replace('.', ',');
          target.dispatchEvent(new Event('input', { bubbles: true }));
        }
        target.focus();
        return;
      }

      const tok = btn.dataset.ctxAppend || '';
      const val = target.value;
      // If user typed base number like "2,5" and clicks "x10^-4", replace trailing incomplete x10^ if any, or append cleanly
      const cleaned = val.replace(/(?:[*xX×]?10\^[-+]?|[eE][+-]?)$/, '');
      if (cleaned && /^[+-]?\d+(?:[.,]\d+)?$/.test(cleaned.trim()) && tok.startsWith('x10^') && !tok.endsWith('^') && !tok.endsWith('-')) {
        target.value = cleaned.trim() + tok;
      } else {
        const start = target.selectionStart ?? val.length;
        const end = target.selectionEnd ?? val.length;
        target.value = val.slice(0, start) + tok + val.slice(end);
      }
      target.focus();
      target.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
}

function bindEnvSidebarEvents() {
  document.querySelectorAll('.env-sub-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const subId = btn.dataset.envSub;
      state.envModules[state.domain].subMode = subId;
      renderAll();
    });
  });

  document.querySelectorAll('.reach-len-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = btn.dataset.reachIdx;
      const mode = btn.dataset.reachMode;
      state.envModules[state.domain].params[`reachMode${idx}`] = mode;
      renderAll();
    });
  });

  document.querySelectorAll('.env-field-input').forEach((el) => {
    if (el.tagName === 'INPUT' && el.type !== 'checkbox') {
      el.addEventListener('focus', () => {
        lastFocusedEnvInput = el;
        const helperBox = document.getElementById('env-context-helper');
        if (helperBox) {
          helperBox.innerHTML = renderContextHelperHtml(el.dataset.envField);
          bindContextHelperButtons();
        }
      });
    }
    const isCheckOrSelect = el.type === 'checkbox' || el.tagName === 'SELECT';
    const evtName = isCheckOrSelect ? 'change' : 'input';
    el.addEventListener(evtName, () => {
      const curMod = state.envModules[state.domain];
      const field = el.dataset.envField;
      curMod.rawInputs = curMod.rawInputs || {};
      let val;
      if (el.type === 'checkbox') {
        val = el.checked;
      } else if (el.tagName === 'SELECT') {
        val = el.value;
      } else {
        curMod.rawInputs[field] = el.value;
        if (el.value.trim() === '') {
          val = undefined;
        } else {
          const parsed = parseSmartNumber(el.value);
          if (parsed === null) return;
          val = parsed;
        }
      }
      curMod.params[field] = val;
      if (field === 'upstreamMode') {
        curMod.params.hasGate = val === 'gate' || val === 'gate_B';
      }
      if (el.dataset.rerenderSidebar === 'true') {
        renderAll();
        return;
      }
      refreshEnvOutputOnly();
    });
  });

  document.getElementById('btn-sidebar-view-result')?.addEventListener('click', () => setMobileTab('result'));
  bindContextHelperButtons();
}

function renderAll() {
  if (state.domain !== 'structure') {
    document.getElementById('determinacy-banner').classList.add('hidden');
    const res = solveActiveEnvTab(state.domain, state.envModules);
    document.getElementById('left-sidebar').innerHTML = renderEnvSidebarHtml(state.domain, state.envModules, res);
    bindEnvSidebarEvents();
    const { leftHtml, rightHtml } = renderEnvNotebookColumns(state.domain, res);
    document.getElementById('notebook-left').innerHTML = leftHtml;
    document.getElementById('notebook-right').innerHTML = rightHtml;
    updateMobileResultBadge(Boolean(res));
    updateZoomUI();
    return;
  }

  const solved = solveAndCompute();
  renderSidebar(solved);
  renderNotebook(solved);
  if (state.envOpen) renderEnvDrawer();
  updateMobileResultBadge(Boolean(solved?.reactionRes?.ok));
  updateZoomUI();
}

function updateToolbarVisibility() {
  const isStruct = state.domain === 'structure';
  const structWrap = document.getElementById('struct-submode-wrap');
  const toggleEnvBtn = document.getElementById('btn-toggle-env');
  const canvasToolbar = document.getElementById('canvas-toolbar');

  if (isStruct) {
    structWrap.classList.remove('hidden');
    structWrap.classList.add('flex');
    toggleEnvBtn.classList.remove('hidden');
    toggleEnvBtn.classList.add('flex');
    canvasToolbar?.classList.remove('hidden');
  } else {
    structWrap.classList.add('hidden');
    structWrap.classList.remove('flex');
    toggleEnvBtn.classList.add('hidden');
    toggleEnvBtn.classList.remove('flex');
    canvasToolbar?.classList.add('hidden');
    state.envOpen = false;
    renderEnvDrawer();
  }
}

function setDomain(newDomain) {
  state.domain = newDomain;
  document.querySelectorAll('.domain-tab-btn').forEach((btn) => {
    const active = btn.dataset.domain === newDomain;
    btn.className = active
      ? 'domain-tab-btn shrink-0 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold transition flex items-center gap-1 bg-white text-blue-700 shadow-sm border border-blue-200'
      : 'domain-tab-btn shrink-0 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-semibold transition flex items-center gap-1 text-slate-600 hover:text-slate-900';
  });

  updateToolbarVisibility();
  if (newDomain === 'structure') {
    setMode(state.mode);
  } else {
    renderAll();
  }
}

function setMode(newMode) {
  state.mode = newMode;
  const beamBtn = document.getElementById('mode-beam-btn');
  const frameBtn = document.getElementById('mode-frame-btn');
  const hintNode = document.getElementById('hint-node');
  const hintMem = document.getElementById('hint-member');
  if (newMode === 'beam') {
    beamBtn.className = 'px-2 py-0.5 rounded text-[11px] font-semibold transition bg-white text-blue-700 shadow-sm';
    frameBtn.className = 'px-2 py-0.5 rounded text-[11px] font-semibold transition text-slate-600';
    if (hintNode) hintNode.innerHTML = '● Click <b>Nút trên dầm</b> (hoặc nhập tọa độ x) → Gắn Gối / Lực / Mômen M';
    if (hintMem) hintMem.innerHTML = '■ Click <b>Đoạn dầm</b> → Gắn Tải phân bố q / Tải thủy tĩnh';
  } else {
    frameBtn.className = 'px-2 py-0.5 rounded text-[11px] font-semibold transition bg-white text-blue-700 shadow-sm';
    beamBtn.className = 'px-2 py-0.5 rounded text-[11px] font-semibold transition text-slate-600';
    if (hintNode) hintNode.innerHTML = '● Click <b>Nút khung</b> → Gắn Gối / Ngàm / Khớp / Lực nút';
    if (hintMem) hintMem.innerHTML = '■ Click <b>Thanh khung</b> → Gắn Tải phân bố q / Chia thanh tại a';
  }
  initCleanStructure();
}

function closeWelcomeModal() {
  const modal = document.getElementById('welcome-modal');
  const chk = document.getElementById('chk-hide-welcome');
  try {
    if (chk?.checked) localStorage.setItem('qxcn_hide_welcome', '1');
    else localStorage.removeItem('qxcn_hide_welcome');
  } catch {}
  modal?.classList.add('hidden');
}

function openWelcomeModal() {
  const modal = document.getElementById('welcome-modal');
  const chk = document.getElementById('chk-hide-welcome');
  if (chk) {
    try { chk.checked = localStorage.getItem('qxcn_hide_welcome') === '1'; } catch {}
  }
  modal?.classList.remove('hidden');
}

// --- ONE-TAP CAMERA / IMAGE PROBLEM SCANNER ---
let scanExtractState = null;

function setScanStatus(msg, isError = false) {
  const el = document.getElementById('scan-status');
  if (!el) return;
  if (!msg) {
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  el.className = `rounded-lg border px-3 py-2 text-[11px] font-medium ${
    isError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-blue-200 bg-blue-50 text-blue-900'
  }`;
  el.textContent = msg;
}

function renderScanPreview() {
  const sel = document.getElementById('scan-target-select');
  const previewEl = document.getElementById('scan-fields-preview');
  const applyBtn = document.getElementById('btn-scan-apply');
  if (!sel || !previewEl || !applyBtn) return;

  if (!sel.options.length) {
    sel.innerHTML = SCAN_TARGETS.map((t) => `<option value="${t.domain}:${t.subMode}">${t.label}</option>`).join('');
  }

  if (!scanExtractState || !scanExtractState.matchedFields.length) {
    previewEl.innerHTML = '<div class="italic text-slate-400">Chưa có số liệu được lọc. Hãy chụp ảnh hoặc dán nội dung đề bài.</div>';
    applyBtn.disabled = true;
    return;
  }

  sel.value = `${scanExtractState.domain}:${scanExtractState.subMode}`;
  const targetMeta = SCAN_TARGETS.find((t) => t.domain === scanExtractState.domain && t.subMode === scanExtractState.subMode);
  previewEl.innerHTML = scanExtractState.matchedFields
    .map(
      (f, idx) => `
      <div class="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded px-2.5 py-1.5">
        <div class="min-w-0">
          <div class="font-semibold text-slate-800 truncate">${targetMeta?.fields[f.key] || f.label || f.key}</div>
          ${f.sourceSnippet ? `<div class="text-[10px] text-slate-400 truncate">Đọc từ: "${f.sourceSnippet}"</div>` : ''}
        </div>
        <input data-scan-idx="${idx}" type="text" value="${scanExtractState.rawInputs[f.key] ?? f.value}"
          class="scan-edited-val w-24 shrink-0 text-right font-mono font-bold text-blue-800 border border-slate-300 rounded px-1.5 py-1 text-xs bg-slate-50" />
      </div>`
    )
    .join('');

  previewEl.querySelectorAll('.scan-edited-val').forEach((inp) => {
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.scanIdx);
      const item = scanExtractState?.matchedFields[idx];
      if (!item) return;
      const raw = inp.value.trim();
      scanExtractState.rawInputs[item.key] = raw;
      const parsed = parseSmartNumber(raw);
      scanExtractState.params[item.key] = parsed !== null ? parsed : raw;
    });
  });

  applyBtn.disabled = false;
}

function runTextScanExtraction(text, overrideTarget = null, forceTarget = false) {
  const hint = overrideTarget || {
    domain: state.domain === 'structure' ? 'airSolid' : state.domain,
    subMode: state.envModules[state.domain]?.subMode || 'settling_chamber'
  };
  scanExtractState = extractProblemFromText(text, hint, forceTarget);
  renderScanPreview();
}

async function ensureTesseractLoaded() {
  if (window.Tesseract) return window.Tesseract;
  await new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    sc.onload = resolve;
    sc.onerror = () => reject(new Error('Không tải được bộ nhận diện ảnh OCR.'));
    document.head.appendChild(sc);
  });
  return window.Tesseract;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      resolve({ dataUrl: res, base64: res.split(',')[1] || '', mimeType: file.type || 'image/jpeg' });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function handleScanImageFile(file) {
  if (!file) return;
  const { dataUrl, base64, mimeType } = await fileToBase64(file);
  const imgWrap = document.getElementById('scan-img-wrap');
  const imgEl = document.getElementById('scan-img-preview');
  if (imgEl && imgWrap) {
    imgEl.src = dataUrl;
    imgWrap.classList.remove('hidden');
  }

  let geminiKey = '';
  try { geminiKey = (localStorage.getItem('qxcn_gemini_key') || '').trim(); } catch {}

  if (geminiKey) {
    try {
      setScanStatus('Đang đọc ảnh bằng Gemini Vision...');
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: buildGeminiVisionPrompt() },
                { inline_data: { mime_type: mimeType, data: base64 } }
              ]
            }]
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = rawJson.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed?.domain && parsed?.subMode && parsed?.params) {
          const targetMeta = SCAN_TARGETS.find((t) => t.domain === parsed.domain && t.subMode === parsed.subMode) || SCAN_TARGETS[0];
          const matchedFields = [];
          const rawInputs = {};
          for (const [k, v] of Object.entries(parsed.params)) {
            if (v !== null && v !== undefined && v !== '') {
              rawInputs[k] = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
              matchedFields.push({ key: k, label: targetMeta.fields[k] || k, value: v, sourceSnippet: 'Gemini Vision' });
            }
          }
          scanExtractState = { domain: targetMeta.domain, subMode: targetMeta.subMode, label: targetMeta.label, params: parsed.params, rawInputs, matchedFields };
          renderScanPreview();
          setScanStatus(`Đã nhận diện xong ${matchedFields.length} thông số bằng Gemini Vision.`);
          return;
        }
      }
    } catch {
      // Fallback transparently to local browser OCR
    }
  }

  try {
    setScanStatus('Đang tải bộ nhận diện chữ OCR và đọc đề bài (0%)...');
    const Tesseract = await ensureTesseractLoaded();
    const result = await Tesseract.recognize(dataUrl, 'vie+eng', {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          setScanStatus(`Đang đọc đề bài trên ảnh (${Math.round((m.progress || 0) * 100)}%)...`);
        }
      }
    });
    const text = result?.data?.text || '';
    const txtEl = document.getElementById('scan-raw-text');
    if (txtEl) txtEl.value = text.trim();
    runTextScanExtraction(text);
    const cnt = scanExtractState?.matchedFields?.length || 0;
    setScanStatus(cnt ? `Đã tự động lọc được ${cnt} thông số từ ảnh.` : 'Đã đọc ảnh nhưng chưa bắt được số rõ ràng — bạn có thể chỉnh nhẹ chữ ở ô dưới rồi bấm Lọc lại.', cnt === 0);
  } catch (err) {
    setScanStatus(err?.message || 'Không thể đọc ảnh. Bạn có thể dán trực tiếp nội dung đề bài vào ô văn bản.', true);
  }
}

function openScanModal() {
  const modal = document.getElementById('scan-modal');
  const keyInput = document.getElementById('scan-gemini-key');
  if (keyInput) {
    try { keyInput.value = localStorage.getItem('qxcn_gemini_key') || ''; } catch {}
  }
  renderScanPreview();
  modal?.classList.remove('hidden');
}

function closeScanModal() {
  document.getElementById('scan-modal')?.classList.add('hidden');
}

function applyScannedProblem() {
  if (!scanExtractState || !state.envModules[scanExtractState.domain]) return;
  const { domain, subMode, params, rawInputs, label } = scanExtractState;
  const fresh = createInitialEnvState()[domain];
  fresh.subMode = subMode;
  fresh.params = { ...fresh.params, ...params };
  fresh.rawInputs = { ...fresh.rawInputs, ...rawInputs };
  if (params.upstreamMode) {
    fresh.params.hasGate = params.upstreamMode === 'gate' || params.upstreamMode === 'gate_B';
  }
  state.envModules[domain] = fresh;
  closeScanModal();
  setDomain(domain);
  if (window.innerWidth < 1024) {
    setMobileTab('result');
  }
  showToast(`Đã tự điền ${Object.keys(params).length} thông số vào ${label}.`);
}

// Bootstrap global listeners
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.domain-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setDomain(btn.dataset.domain));
  });
  document.getElementById('mode-beam-btn').addEventListener('click', () => setMode('beam'));
  document.getElementById('mode-frame-btn').addEventListener('click', () => setMode('frame'));
  document.getElementById('btn-clear-workspace').addEventListener('click', () => {
    if (state.domain === 'structure') {
      initCleanStructure();
    } else {
      const sub = state.envModules[state.domain].subMode;
      const fresh = createInitialEnvState()[state.domain];
      fresh.subMode = sub;
      state.envModules[state.domain] = fresh;
      renderAll();
    }
  });
  document.getElementById('mobile-tab-input')?.addEventListener('click', () => setMobileTab('input'));
  document.getElementById('mobile-tab-result')?.addEventListener('click', () => setMobileTab('result'));
  setMobileTab('input');
  document.getElementById('left-corner-input')?.addEventListener('input', (e) => {
    state.leftCornerLabel = e.target.value;
    if (state.domain === 'structure') renderNotebook(state.lastSolved);
  });
  document.getElementById('zoom-in').addEventListener('click', () => {
    state.zoom = Math.min(150, state.zoom + 10);
    updateZoomUI();
  });
  document.getElementById('zoom-out').addEventListener('click', () => {
    state.zoom = Math.max(60, state.zoom - 10);
    updateZoomUI();
  });
  document.getElementById('btn-download-svg').addEventListener('click', downloadSchemeSvg);
  document.getElementById('btn-export-png-top').addEventListener('click', exportNotebookPng);
  document.getElementById('btn-print-pdf').addEventListener('click', () => window.print());
  document.getElementById('btn-toggle-env').addEventListener('click', () => {
    state.envOpen = !state.envOpen;
    renderEnvDrawer();
  });
  document.getElementById('btn-close-env').addEventListener('click', () => {
    state.envOpen = false;
    renderEnvDrawer();
  });

  // Welcome Modal & Toast listeners
  document.getElementById('btn-start-welcome')?.addEventListener('click', closeWelcomeModal);
  document.getElementById('btn-close-welcome-x')?.addEventListener('click', closeWelcomeModal);
  document.getElementById('btn-show-welcome')?.addEventListener('click', openWelcomeModal);
  document.getElementById('welcome-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'welcome-modal') closeWelcomeModal();
  });
  document.getElementById('app-toast-close')?.addEventListener('click', () => {
    document.getElementById('app-toast')?.classList.add('hidden');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const wModal = document.getElementById('welcome-modal');
      const sModal = document.getElementById('scan-modal');
      if (sModal && !sModal.classList.contains('hidden')) closeScanModal();
      else if (wModal && !wModal.classList.contains('hidden')) closeWelcomeModal();
    }
  });

  // One-Tap Camera / Problem Scanner listeners
  document.getElementById('btn-open-scanner')?.addEventListener('click', openScanModal);
  document.getElementById('btn-close-scan-x')?.addEventListener('click', closeScanModal);
  document.getElementById('btn-scan-cancel')?.addEventListener('click', closeScanModal);
  document.getElementById('scan-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'scan-modal') closeScanModal();
  });
  document.getElementById('btn-scan-camera')?.addEventListener('click', () => {
    document.getElementById('scan-file-input')?.click();
  });
  document.getElementById('btn-scan-gallery')?.addEventListener('click', () => {
    document.getElementById('scan-gallery-input')?.click();
  });
  document.getElementById('scan-file-input')?.addEventListener('change', (e) => {
    handleScanImageFile(e.target.files?.[0]);
    e.target.value = '';
  });
  document.getElementById('scan-gallery-input')?.addEventListener('change', (e) => {
    handleScanImageFile(e.target.files?.[0]);
    e.target.value = '';
  });
  document.getElementById('scan-raw-text')?.addEventListener('input', (e) => {
    runTextScanExtraction(e.target.value);
  });
  document.getElementById('btn-scan-reparse')?.addEventListener('click', () => {
    const val = document.getElementById('scan-raw-text')?.value || '';
    const selVal = document.getElementById('scan-target-select')?.value || '';
    const [d, s] = selVal.split(':');
    runTextScanExtraction(val, d && s ? { domain: d, subMode: s } : null, Boolean(d && s));
  });
  document.getElementById('scan-target-select')?.addEventListener('change', (e) => {
    const [d, s] = String(e.target.value || '').split(':');
    const txt = document.getElementById('scan-raw-text')?.value || '';
    if (d && s) runTextScanExtraction(txt, { domain: d, subMode: s }, true);
  });
  document.getElementById('btn-scan-apply')?.addEventListener('click', applyScannedProblem);
  document.getElementById('btn-save-gemini-key')?.addEventListener('click', () => {
    const val = document.getElementById('scan-gemini-key')?.value?.trim() || '';
    try {
      if (val) localStorage.setItem('qxcn_gemini_key', val);
      else localStorage.removeItem('qxcn_gemini_key');
    } catch {}
    showToast(val ? 'Đã lưu Gemini API Key cục bộ.' : 'Đã xóa Gemini API Key.');
  });
  document.addEventListener('paste', (e) => {
    const sModal = document.getElementById('scan-modal');
    if (!sModal || sModal.classList.contains('hidden')) return;
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type?.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleScanImageFile(file);
        }
        break;
      }
    }
  });

  try {
    if (localStorage.getItem('qxcn_hide_welcome') !== '1') {
      openWelcomeModal();
    }
  } catch {
    openWelcomeModal();
  }

  // Boot cleanly with zero demo data
  setDomain('hydraulics');
  window.addEventListener('load', () => renderAll());
});
