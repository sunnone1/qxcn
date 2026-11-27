import { fmtNum } from '../solver/math.js';
import { getMemberDistributedLoad, memberGeometry } from '../solver/modelUtils.js';

/**
 * Compute bounding box in math coordinates (with padding) and coordinate mapper to SVG space.
 */
function createViewport(nodes, width = 560, height = 310, padX = 68, padY = padX) {
  if (!nodes.length) {
    return {
      width,
      height,
      scale: 40,
      toSvg: (x, y) => ({ x: width / 2 + x * 40, y: height / 2 - y * 40 }),
      fromSvg: (sx, sy) => ({ x: (sx - width / 2) / 40, y: (height / 2 - sy) / 40 })
    };
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const spanX = Math.max(2, maxX - minX);
  const spanY = Math.max(1.5, maxY - minY);
  const availW = Math.max(100, width - padX * 2);
  const availH = Math.max(90, height - padY * 2);
  const scale = Math.min(availW / spanX, availH / spanY, 72);

  const cxMath = (minX + maxX) / 2;
  const cyMath = (minY + maxY) / 2;
  const cxSvg = width / 2;
  const cySvg = height / 2;

  return {
    width,
    height,
    scale,
    toSvg: (x, y) => ({
      x: cxSvg + (x - cxMath) * scale,
      y: cySvg - (y - cyMath) * scale
    }),
    fromSvg: (sx, sy) => ({
      x: cxMath + (sx - cxSvg) / scale,
      y: cyMath - (sy - cySvg) / scale
    })
  };
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSupportGlyph(node, pos, selected) {
  if (!node.support) return '';
  const { type, angleDeg = 0 } = node.support;
  // Note: roller_v at 0 deg has ground at bottom (pointing up); angleDeg rotates CCW in math => -angleDeg in SVG!
  let rotDeg = -angleDeg;
  if (type === 'roller_h') {
    // roller_h at 0 deg resists horizontal (+X), so ground on left (rotate -90 from bottom? Wait: triangle pointing right is +90 deg)
    rotDeg = 90 - angleDeg;
  }

  if (type === 'fixed') {
    // Ground line with hatching; choose orientation smartly if beam/wall
    return `
      <g transform="translate(${pos.x}, ${pos.y}) rotate(${rotDeg})">
        <line x1="-14" y1="0" x2="14" y2="0" stroke="#0f172a" stroke-width="2.5" />
        <line x1="-12" y1="0" x2="-16" y2="6" stroke="#334155" stroke-width="1.3" />
        <line x1="-6" y1="0" x2="-10" y2="6" stroke="#334155" stroke-width="1.3" />
        <line x1="0" y1="0" x2="-4" y2="6" stroke="#334155" stroke-width="1.3" />
        <line x1="6" y1="0" x2="2" y2="6" stroke="#334155" stroke-width="1.3" />
        <line x1="12" y1="0" x2="8" y2="6" stroke="#334155" stroke-width="1.3" />
      </g>`;
  }

  if (type === 'pin') {
    return `
      <g transform="translate(${pos.x}, ${pos.y}) rotate(${rotDeg})">
        <polygon points="0,2 -9,16 9,16" fill="${selected ? '#dbeafe' : '#ffffff'}" stroke="#0f172a" stroke-width="1.8" />
        <line x1="-13" y1="16" x2="13" y2="16" stroke="#0f172a" stroke-width="1.8" />
        <line x1="-10" y1="16" x2="-14" y2="21" stroke="#475569" stroke-width="1.2" />
        <line x1="-4" y1="16" x2="-8" y2="21" stroke="#475569" stroke-width="1.2" />
        <line x1="2" y1="16" x2="-2" y2="21" stroke="#475569" stroke-width="1.2" />
        <line x1="8" y1="16" x2="4" y2="21" stroke="#475569" stroke-width="1.2" />
        <line x1="13" y1="16" x2="9" y2="21" stroke="#475569" stroke-width="1.2" />
      </g>`;
  }

  // roller_v or roller_h
  return `
    <g transform="translate(${pos.x}, ${pos.y}) rotate(${rotDeg})">
      <polygon points="0,2 -8,14 8,14" fill="${selected ? '#dbeafe' : '#ffffff'}" stroke="#0f172a" stroke-width="1.8" />
      <circle cx="-4.5" cy="17" r="2.4" fill="#ffffff" stroke="#0f172a" stroke-width="1.4" />
      <circle cx="4.5" cy="17" r="2.4" fill="#ffffff" stroke="#0f172a" stroke-width="1.4" />
      <line x1="-12" y1="20" x2="12" y2="20" stroke="#0f172a" stroke-width="1.6" />
      <line x1="-9" y1="20" x2="-12" y2="24" stroke="#475569" stroke-width="1.1" />
      <line x1="-3" y1="20" x2="-6" y2="24" stroke="#475569" stroke-width="1.1" />
      <line x1="3" y1="20" x2="0" y2="24" stroke="#475569" stroke-width="1.1" />
      <line x1="9" y1="20" x2="6" y2="24" stroke="#475569" stroke-width="1.1" />
    </g>`;
}

function renderArrowSvg(x1, y1, x2, y2, color, strokeWidth = 2, markerId = null) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return '';
  const ux = dx / len;
  const uy = dy / len;
  const headLen = Math.min(8, len * 0.4);
  const wx = -uy;
  const wy = ux;
  const bx = x2 - ux * headLen;
  const by = y2 - uy * headLen;
  const p1x = bx + wx * (headLen * 0.48);
  const p1y = by + wy * (headLen * 0.48);
  const p2x = bx - wx * (headLen * 0.48);
  const p2y = by - wy * (headLen * 0.48);
  return `
    <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${color}" stroke-width="${strokeWidth}" />
    <polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="${color}" />
  `;
}

function renderCurvedMomentArrow(cx, cy, r, ccw, color, label = '', labelDx = 0, labelDy = 0) {
  // Start angle 210 deg, sweep 240 deg
  const a1 = (210 * Math.PI) / 180;
  const a2 = ccw ? (-30 * Math.PI) / 180 : (450 * Math.PI) / 180;
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy - r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2);
  const y2 = cy - r * Math.sin(a2);
  const sweepFlag = ccw ? 0 : 1;
  // Tangent at end a2
  const tx = ccw ? -Math.sin(a2) : Math.sin(a2);
  const ty = ccw ? -Math.cos(a2) : Math.cos(a2);
  const tipX = x2;
  const tipY = y2;
  const bx = tipX - tx * 6;
  const by = tipY - ty * 6;
  const wx = -ty;
  const wy = tx;
  return `
    <path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 1 ${sweepFlag} ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.8" />
    <polygon points="${tipX.toFixed(1)},${tipY.toFixed(1)} ${(bx + wx * 3).toFixed(1)},${(by + wy * 3).toFixed(1)} ${(bx - wx * 3).toFixed(1)},${(by - wy * 3).toFixed(1)}" fill="${color}" />
    ${label ? `<text x="${(cx + labelDx).toFixed(1)}" y="${(cy + labelDy).toFixed(1)}" fill="${color}" font-size="11" font-weight="700" text-anchor="middle">${escapeXml(label)}</text>` : ''}
  `;
}

/**
 * Render main interactive structural scheme SVG (SƠ ĐỒ KHUNG PHẲNG / DẦM).
 */
export function renderSchemeSvg({
  nodes,
  members,
  solution,
  selectedNodeId,
  selectedMemberId,
  leftCornerLabel = '',
  mode = 'frame'
}) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const isBeam = mode === 'beam';
  const width = 560;
  const height = isBeam ? 230 : 310;
  const vp = createViewport(nodes, width, height, 86, isBeam ? 68 : 74);

  let svgParts = [];

  // Optional corner label (e.g. "Hình A")
  if (leftCornerLabel && leftCornerLabel.trim()) {
    svgParts.push(`<text x="12" y="20" fill="#475569" font-size="12" font-weight="700">${escapeXml(leftCornerLabel.trim())}</text>`);
  }

  // 1. Distributed loads (drawn behind members)
  for (const m of members) {
    const geom = memberGeometry(m, nodeMap);
    if (!geom) continue;
    const dl = getMemberDistributedLoad(m, geom);
    if (!dl) continue;

    const p1 = vp.toSvg(geom.u.x, geom.u.y);
    const p2 = vp.toSvg(geom.v.x, geom.v.y);
    // Load vector in SVG coords (ux, -uy) -> arrows push TOWARD the bar along (ux, -uy)
    const dirSvgX = dl.ux;
    const dirSvgY = -dl.uy;
    const maxQ = Math.max(Math.abs(dl.q1), Math.abs(dl.q2), 1);
    const maxH = 30;
    const h1 = (Math.abs(dl.q1) / maxQ) * maxH;
    const h2 = (Math.abs(dl.q2) / maxQ) * maxH;

    // Envelope points (tail of arrows)
    const e1x = p1.x - dirSvgX * h1;
    const e1y = p1.y - dirSvgY * h1;
    const e2x = p2.x - dirSvgX * h2;
    const e2y = p2.y - dirSvgY * h2;

    svgParts.push(`<polygon points="${p1.x.toFixed(1)},${p1.y.toFixed(1)} ${e1x.toFixed(1)},${e1y.toFixed(1)} ${e2x.toFixed(1)},${e2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}" fill="rgba(51, 65, 85, 0.07)" stroke="none" />`);
    svgParts.push(`<line x1="${e1x.toFixed(1)}" y1="${e1y.toFixed(1)}" x2="${e2x.toFixed(1)}" y2="${e2y.toFixed(1)}" stroke="#334155" stroke-width="1.3" />`);

    const count = Math.max(4, Math.min(10, Math.round((geom.L * vp.scale) / 24)));
    for (let i = 0; i <= count; i++) {
      const r = i / count;
      const bx = p1.x + (p2.x - p1.x) * r;
      const by = p1.y + (p2.y - p1.y) * r;
      const qHere = dl.q1 + (dl.q2 - dl.q1) * r;
      const hh = (Math.abs(qHere) / maxQ) * maxH;
      if (hh < 4) continue;
      const sx = bx - dirSvgX * hh * Math.sign(qHere || 1);
      const sy = by - dirSvgY * hh * Math.sign(qHere || 1);
      svgParts.push(renderArrowSvg(sx, sy, bx, by, '#334155', 1.2));
    }

    const midEx = (e1x + e2x) / 2 - dirSvgX * 11;
    const midEy = (e1y + e2y) / 2 - dirSvgY * 11;
    const qLabel = dl.isUniform ? `q=${fmtNum(dl.q1)}` : `q=${fmtNum(dl.q1)}→${fmtNum(dl.q2)}`;
    svgParts.push(`<text x="${midEx.toFixed(1)}" y="${midEy.toFixed(1)}" fill="#0f172a" font-size="11" font-weight="700" font-style="italic" text-anchor="middle">${escapeXml(qLabel)}</text>`);
  }

  // 2. Members + Dimensions + Section Cut Markers
  members.forEach((m, idx) => {
    const geom = memberGeometry(m, nodeMap);
    if (!geom) return;
    const p1 = vp.toSvg(geom.u.x, geom.u.y);
    const p2 = vp.toSvg(geom.v.x, geom.v.y);
    const isSel = m.id === selectedMemberId;

    // Wide invisible hit area for easy clicking
    svgParts.push(`<line data-member-id="${m.id}" class="cursor-pointer" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="transparent" stroke-width="14" />`);
    svgParts.push(`<line data-member-id="${m.id}" class="pointer-events-none" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="${isSel ? '#ea580c' : '#0f172a'}" stroke-width="${isSel ? '4.5' : '3'}" stroke-linecap="round" />`);

    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    // Member normal in SVG: (ty, tx)
    const nSvgX = geom.ty;
    const nSvgY = geom.tx;
    // Place dimension label on the opposite side of any distributed load to prevent overlap
    const dl = getMemberDistributedLoad(m, geom);
    let dimSign = 1;
    if (dl) {
      const dot = (-dl.ux) * nSvgX + dl.uy * nSvgY;
      if (dot > 0.2) dimSign = -1;
    }
    const dimX = mx + nSvgX * 14 * dimSign;
    const dimY = my + nSvgY * 14 * dimSign + 4;
    svgParts.push(`<text x="${dimX.toFixed(1)}" y="${dimY.toFixed(1)}" fill="#64748b" font-size="10.5" font-style="italic" text-anchor="middle">${fmtNum(geom.L)}m</text>`);

    // Section cut marker ① ② ③ if solved
    if (solution?.ok) {
      const cutX = mx;
      const cutY = my;
      const c1x = cutX - nSvgX * 10;
      const c1y = cutY - nSvgY * 10;
      const c2x = cutX + nSvgX * 10;
      const c2y = cutY + nSvgY * 10;
      const badgeX = cutX - nSvgX * 20;
      const badgeY = cutY - nSvgY * 20;
      svgParts.push(`<line x1="${c1x.toFixed(1)}" y1="${c1y.toFixed(1)}" x2="${c2x.toFixed(1)}" y2="${c2y.toFixed(1)}" stroke="#e11d48" stroke-width="1.3" stroke-dasharray="3,2" />`);
      svgParts.push(`<circle cx="${badgeX.toFixed(1)}" cy="${badgeY.toFixed(1)}" r="7.5" fill="#ffffff" stroke="#e11d48" stroke-width="1.3" />`);
      svgParts.push(`<text x="${badgeX.toFixed(1)}" y="${(badgeY + 3.5).toFixed(1)}" fill="#e11d48" font-size="9.5" font-weight="700" text-anchor="middle">${idx + 1}</text>`);
    }
  });

  // 3. Supports, Nodal Loads, Solved Reactions, and Nodes
  for (const n of nodes) {
    const pos = vp.toSvg(n.x, n.y);
    const isSel = n.id === selectedNodeId;

    svgParts.push(renderSupportGlyph(n, pos, isSel));

    // External Nodal Loads (Red)
    const { fx = 0, fy = 0, m = 0 } = n.nodalLoad || {};
    if (Math.abs(fx) > 1e-7) {
      const sign = Math.sign(fx);
      const ax1 = pos.x - sign * 42;
      const ax2 = pos.x - sign * 7;
      svgParts.push(renderArrowSvg(ax1, pos.y, ax2, pos.y, '#be123c', 2.2));
      svgParts.push(`<text x="${(ax1 - sign * 4).toFixed(1)}" y="${(pos.y - 6).toFixed(1)}" fill="#be123c" font-size="11" font-weight="700" text-anchor="${sign > 0 ? 'end' : 'start'}">P=${fmtNum(Math.abs(fx))}kN</text>`);
    }
    if (Math.abs(fy) > 1e-7) {
      const sign = Math.sign(fy); // +1 up => from below or above
      const ay1 = pos.y + sign * 42;
      const ay2 = pos.y + sign * 7;
      svgParts.push(renderArrowSvg(pos.x, ay1, pos.x, ay2, '#be123c', 2.2));
      svgParts.push(`<text x="${(pos.x + 8).toFixed(1)}" y="${((ay1 + ay2) / 2 + 4).toFixed(1)}" fill="#be123c" font-size="11" font-weight="700">P=${fmtNum(Math.abs(fy))}kN</text>`);
    }
    if (Math.abs(m) > 1e-7) {
      svgParts.push(renderCurvedMomentArrow(pos.x, pos.y, 15, m > 0, '#be123c', `M=${fmtNum(Math.abs(m))}`, 0, -20));
    }

    // Solved Reactions (Green)
    if (solution?.ok) {
      const nodeReacts = solution.reactions.filter((r) => r.nodeId === n.id);
      for (const r of nodeReacts) {
        if (r.kind === 'moment') {
          svgParts.push(renderCurvedMomentArrow(pos.x, pos.y, 18, r.value >= 0, '#15803d', `${r.label}=${fmtNum(r.value)}`, -24, -18));
        } else {
          // Draw arrow in the positive defined direction of reaction, or flipped if negative
          const rx = r.fx;
          const ry = r.fy;
          // In SVG, vector is (rx, -ry). Place arrow tip near support base and tail outward
          const isVertical = Math.abs(rx) < 0.2;
          const offsetBase = n.support?.type === 'fixed' ? 8 : 24;
          const ax2 = pos.x - rx * (isVertical ? 0 : offsetBase);
          const ay2 = pos.y + ry * offsetBase;
          const ax1 = ax2 - rx * 32;
          const ay1 = ay2 + ry * 32;
          svgParts.push(renderArrowSvg(ax1, ay1, ax2, ay2, '#15803d', 2.0));
          const lblX = isVertical ? pos.x + 6 : (ax1 + ax2) / 2;
          const lblY = isVertical ? ay1 + (ry >= 0 ? 12 : -4) : ay1 - 8;
          const anchor = isVertical ? 'start' : 'middle';
          svgParts.push(`<text x="${lblX.toFixed(1)}" y="${lblY.toFixed(1)}" fill="#15803d" font-size="10.5" font-weight="700" text-anchor="${anchor}">${r.label}=${fmtNum(r.value)}kN</text>`);
        }
      }
    }

    // Node Circle + ID Label
    if (isSel) {
      svgParts.push(`<circle cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="10" fill="rgba(37, 99, 235, 0.16)" stroke="#2563eb" stroke-width="1.4" stroke-dasharray="2,2" />`);
    }
    const fillNode = n.hasInternalHinge ? '#ffffff' : isSel ? '#2563eb' : '#0f172a';
    const strokeNode = n.hasInternalHinge ? '#0f172a' : '#ffffff';
    svgParts.push(`<circle data-node-id="${n.id}" class="cursor-pointer" cx="${pos.x.toFixed(1)}" cy="${pos.y.toFixed(1)}" r="${n.hasInternalHinge ? 5.2 : 4.5}" fill="${fillNode}" stroke="${strokeNode}" stroke-width="1.8" />`);
    svgParts.push(`<text x="${(pos.x - 9).toFixed(1)}" y="${(pos.y - 9).toFixed(1)}" fill="#0f172a" font-size="12" font-weight="700" font-style="italic">${escapeXml(n.id)}</text>`);
  }

  return `<svg id="scheme-svg" viewBox="0 0 ${width} ${height}" class="w-full h-auto select-none" data-vp-width="${width}" data-vp-height="${height}">
    ${svgParts.join('\n')}
  </svg>`;
}

/**
 * Render M, Q, or N internal force diagram SVG.
 * @param {'M'|'Q'|'N'} kind
 */
export function renderDiagramSvg({ nodes, members, sections, kind, mode = 'frame' }) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const isBeam = mode === 'beam';
  const width = 560;
  const height = isBeam ? 190 : 265;
  const vp = createViewport(nodes, width, height, 86, isBeam ? 58 : 66);

  const palette = {
    M: { stroke: '#881337', fill: 'rgba(136, 19, 55, 0.13)', text: '#881337' },
    Q: { stroke: '#0284c7', fill: 'rgba(2, 132, 199, 0.14)', text: '#0369a1' },
    N: { stroke: '#15803d', fill: 'rgba(21, 128, 61, 0.14)', text: '#15803d' }
  }[kind];

  // Determine global max amplitude for clean scaling
  let maxVal = 0;
  const SAMPLES = 36;
  for (const sec of sections) {
    for (let i = 0; i <= SAMPLES; i++) {
      const v = sec.evalAtStartRatio(i / SAMPLES)[kind];
      if (Math.abs(v) > maxVal) maxVal = Math.abs(v);
    }
    if (kind === 'M') {
      for (const ex of sec.extrema) {
        if (Math.abs(ex.val) > maxVal) maxVal = Math.abs(ex.val);
      }
    }
  }
  const maxOffsetPx = isBeam ? 46 : 48;
  const scaleAmp = maxVal > 1e-6 ? maxOffsetPx / maxVal : 1;

  const parts = [];

  for (const sec of sections) {
    const geom = sec.geom;
    const p1 = vp.toSvg(geom.u.x, geom.u.y);
    const p2 = vp.toSvg(geom.v.x, geom.v.y);

    // Offset normal vector in SVG
    let offX, offY;
    if (kind === 'M') {
      // Canonical tension normal n_e_svg = (ty, tx) -> invariant to member direction & keepSide!
      offX = geom.ty;
      offY = geom.tx;
    } else {
      // Q & N: canonical plot direction (UP on horizontal, LEFT on vertical)
      const flipDir = geom.tx < -1e-6 || (Math.abs(geom.tx) <= 1e-6 && geom.ty < 0);
      const qnx = flipDir ? -geom.tx : geom.tx;
      const qny = flipDir ? -geom.ty : geom.ty;
      // Left normal in SVG: (-qny, -qnx) -> for (1,0) gives (0,-1) UP; for (0,1) gives (-1,0) LEFT!
      offX = -qny;
      offY = -qnx;
    }

    const polyPts = [`${p1.x.toFixed(1)},${p1.y.toFixed(1)}`];
    const curvePts = [];

    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      const val = sec.evalAtStartRatio(u)[kind];
      const bx = p1.x + (p2.x - p1.x) * u;
      const by = p1.y + (p2.y - p1.y) * u;
      const px = bx + offX * val * scaleAmp;
      const py = by + offY * val * scaleAmp;
      polyPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
      curvePts.push({ u, val, bx, by, px, py });
    }
    polyPts.push(`${p2.x.toFixed(1)},${p2.y.toFixed(1)}`);

    // Filled polygon
    parts.push(`<polygon points="${polyPts.join(' ')}" fill="${palette.fill}" stroke="none" />`);

    // Hatching lines along bar every ~9px
    const barPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const hatchCount = Math.max(3, Math.floor(barPx / 9));
    for (let h = 1; h < hatchCount; h++) {
      const u = h / hatchCount;
      const val = sec.evalAtStartRatio(u)[kind];
      if (Math.abs(val) * scaleAmp < 1.5) continue;
      const bx = p1.x + (p2.x - p1.x) * u;
      const by = p1.y + (p2.y - p1.y) * u;
      const px = bx + offX * val * scaleAmp;
      const py = by + offY * val * scaleAmp;
      parts.push(`<line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${palette.stroke}" stroke-opacity="0.32" stroke-width="0.9" />`);
    }

    // Curve outline + vertical end closures
    const curveD = curvePts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.px.toFixed(1)} ${pt.py.toFixed(1)}`).join(' ');
    parts.push(`<path d="${curveD}" fill="none" stroke="${palette.stroke}" stroke-width="1.8" />`);
    parts.push(`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${curvePts[0].px.toFixed(1)}" y2="${curvePts[0].py.toFixed(1)}" stroke="${palette.stroke}" stroke-width="1.5" />`);
    parts.push(`<line x1="${p2.x.toFixed(1)}" y1="${p2.y.toFixed(1)}" x2="${curvePts[curvePts.length - 1].px.toFixed(1)}" y2="${curvePts[curvePts.length - 1].py.toFixed(1)}" stroke="${palette.stroke}" stroke-width="1.5" />`);

    // Base member skeleton
    parts.push(`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#0f172a" stroke-width="2" />`);

    // Endpoint numeric labels
    const vStart = curvePts[0];
    const vEnd = curvePts[curvePts.length - 1];
    const fmtLabel = (v) => (kind === 'M' ? fmtNum(Math.abs(v)) : fmtNum(Math.abs(v)));

    if (Math.abs(vStart.val) > 1e-4) {
      const sgn = Math.sign(vStart.val);
      const lx = vStart.px + offX * sgn * 10;
      const ly = vStart.py + offY * sgn * 11 + 3;
      parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="${palette.text}" font-size="10.5" font-weight="700" text-anchor="middle">${fmtLabel(vStart.val)}</text>`);
    }
    if (Math.abs(vEnd.val) > 1e-4) {
      const sgn = Math.sign(vEnd.val);
      const lx = vEnd.px + offX * sgn * 10;
      const ly = vEnd.py + offY * sgn * 11 + 3;
      parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="${palette.text}" font-size="10.5" font-weight="700" text-anchor="middle">${fmtLabel(vEnd.val)}</text>`);
    }

    // Extrema dots for M, or +/- circle badges for Q and N
    if (kind === 'M') {
      for (const ex of sec.extrema) {
        const u = sec.keepSide === 'start' ? ex.z / sec.L : 1 - ex.z / sec.L;
        const bx = p1.x + (p2.x - p1.x) * u;
        const by = p1.y + (p2.y - p1.y) * u;
        const px = bx + offX * ex.val * scaleAmp;
        const py = by + offY * ex.val * scaleAmp;
        const sgn = Math.sign(ex.val || 1);
        parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.8" fill="${palette.stroke}" />`);
        parts.push(`<text x="${(px + offX * sgn * 12).toFixed(1)}" y="${(py + offY * sgn * 13 + 3).toFixed(1)}" fill="${palette.text}" font-size="10.5" font-weight="700" text-anchor="middle">${fmtNum(Math.abs(ex.val))}</text>`);
      }
    } else {
      const midPt = curvePts[Math.floor(curvePts.length / 2)];
      if (Math.abs(midPt.val) > 1e-4) {
        const cx = (midPt.bx + midPt.px) / 2;
        const cy = (midPt.by + midPt.py) / 2;
        const signSym = midPt.val > 0 ? '+' : '−';
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" fill="#ffffff" stroke="${palette.stroke}" stroke-width="1.1" />`);
        parts.push(`<text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" fill="${palette.text}" font-size="10" font-weight="700" text-anchor="middle">${signSym}</text>`);
      }
    }
  }

  return `<svg viewBox="0 0 ${width} ${height}" class="w-full h-auto select-none">
    ${parts.join('\n')}
  </svg>`;
}

/**
 * Render compact Mini-FBD SVG for each section cut card (Mặt cắt k-k).
 */
export function renderMiniFbdSvg(sec, allNodes, reactionResult) {
  const width = 260;
  const height = 132;

  // Include all nodes in isolated kept side + a virtual cut node O_k at 68% of cut member
  const geom = sec.geom;
  const cutRatio = 0.68;
  const cutMathX = sec.keepNode.x + sec.tCutX * (geom.L * cutRatio);
  const cutMathY = sec.keepNode.y + sec.tCutY * (geom.L * cutRatio);

  const fbdNodes = [
    ...sec.isolated.nodes,
    { id: `__CUT__`, x: cutMathX, y: cutMathY }
  ];
  const vp = createViewport(fbdNodes, width, height, 40);

  const parts = [];
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));

  // Draw kept members (other members in isolated side)
  for (const m of sec.isolated.members) {
    const mg = memberGeometry(m, nodeMap);
    if (!mg) continue;
    const p1 = vp.toSvg(mg.u.x, mg.u.y);
    const p2 = vp.toSvg(mg.v.x, mg.v.y);
    parts.push(`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#0f172a" stroke-width="2.2" />`);
  }

  // Draw cut member segment from keepNode to cut point O_k
  const pKeep = vp.toSvg(sec.keepNode.x, sec.keepNode.y);
  const pCut = vp.toSvg(cutMathX, cutMathY);
  parts.push(`<line x1="${pKeep.x.toFixed(1)}" y1="${pKeep.y.toFixed(1)}" x2="${pCut.x.toFixed(1)}" y2="${pCut.y.toFixed(1)}" stroke="#0f172a" stroke-width="2.6" />`);

  // Cut dashed line perpendicular to cut tangent
  const nCutSvgX = sec.nCutX;
  const nCutSvgY = -sec.nCutY;
  const tCutSvgX = sec.tCutX;
  const tCutSvgY = -sec.tCutY;

  parts.push(`<line x1="${(pCut.x - nCutSvgX * 10).toFixed(1)}" y1="${(pCut.y - nCutSvgY * 10).toFixed(1)}" x2="${(pCut.x + nCutSvgX * 10).toFixed(1)}" y2="${(pCut.y + nCutSvgY * 10).toFixed(1)}" stroke="#be123c" stroke-width="1.3" stroke-dasharray="3,2" />`);

  // Internal forces at cut: N_k along +tCut, Q_k along +nCut, M_k curved
  const nTipX = pCut.x + tCutSvgX * 26;
  const nTipY = pCut.y + tCutSvgY * 26;
  parts.push(renderArrowSvg(pCut.x, pCut.y, nTipX, nTipY, '#15803d', 1.6));
  parts.push(`<text x="${(nTipX + tCutSvgX * 7).toFixed(1)}" y="${(nTipY + tCutSvgY * 7 + 3).toFixed(1)}" fill="#15803d" font-size="9.5" font-weight="700" font-style="italic" text-anchor="middle">N${sec.index}</text>`);

  const qTipX = pCut.x + nCutSvgX * 24;
  const qTipY = pCut.y + nCutSvgY * 24;
  parts.push(renderArrowSvg(pCut.x, pCut.y, qTipX, qTipY, '#0f172a', 1.6));
  parts.push(`<text x="${(qTipX + nCutSvgX * 9).toFixed(1)}" y="${(qTipY + nCutSvgY * 9 + 3).toFixed(1)}" fill="#0f172a" font-size="9.5" font-weight="700" font-style="italic" text-anchor="middle">Q${sec.index}</text>`);

  // Moment arrow M_k: CCW when keepSide === 'start', CW when keepSide === 'end'
  parts.push(renderCurvedMomentArrow(pCut.x, pCut.y, 11, sec.keepSide === 'start', '#be123c'));

  // Smart O_k label placed on OPPOSITE side of Q_k so it NEVER overlaps Q_k!
  const okX = pCut.x - nCutSvgX * 15;
  const okY = pCut.y - nCutSvgY * 15 + 3;
  parts.push(`<text x="${okX.toFixed(1)}" y="${okY.toFixed(1)}" fill="#be123c" font-size="9.5" font-weight="700" font-style="italic" text-anchor="middle">O${sec.index}</text>`);

  // z_k label along kept segment
  const zx = (pKeep.x + pCut.x) / 2 + nCutSvgX * 11;
  const zy = (pKeep.y + pCut.y) / 2 + nCutSvgY * 11 + 3;
  parts.push(`<text x="${zx.toFixed(1)}" y="${zy.toFixed(1)}" fill="#334155" font-size="9.5" font-weight="700" font-style="italic" text-anchor="middle">z${sec.index}</text>`);

  // Distributed load mini indicator on cut member if present
  if (sec.selfLoadLocal) {
    const ux = sec.selfLoadLocal.uDotT * tCutSvgX + sec.selfLoadLocal.uDotN * nCutSvgX;
    const uy = sec.selfLoadLocal.uDotT * tCutSvgY + sec.selfLoadLocal.uDotN * nCutSvgY;
    const qMax = Math.max(Math.abs(sec.selfLoadLocal.qKeep), Math.abs(sec.selfLoadLocal.qOther), 1);
    const qAtCut = sec.selfLoadLocal.qKeep + (sec.selfLoadLocal.qOther - sec.selfLoadLocal.qKeep) * cutRatio;
    const hStart = Math.max(5, (Math.abs(sec.selfLoadLocal.qKeep) / qMax) * 16);
    const hCut = Math.max(5, (Math.abs(qAtCut) / qMax) * 16);
    for (const r of [0.15, 0.4, 0.65, 0.9]) {
      const bx = pKeep.x + (pCut.x - pKeep.x) * r;
      const by = pKeep.y + (pCut.y - pKeep.y) * r;
      const hr = hStart + (hCut - hStart) * r;
      parts.push(renderArrowSvg(bx - ux * hr, by - uy * hr, bx, by, '#475569', 1.0));
    }
    parts.push(`<line x1="${(pKeep.x - ux * hStart).toFixed(1)}" y1="${(pKeep.y - uy * hStart).toFixed(1)}" x2="${(pCut.x - ux * hCut).toFixed(1)}" y2="${(pCut.y - uy * hCut).toFixed(1)}" stroke="#475569" stroke-width="1" />`);
  }

  // Reactions & nodal loads on isolated nodes
  for (const n of sec.isolated.nodes) {
    const np = vp.toSvg(n.x, n.y);
    parts.push(`<circle cx="${np.x.toFixed(1)}" cy="${np.y.toFixed(1)}" r="3" fill="#0f172a" />`);
    parts.push(`<text x="${(np.x - 7).toFixed(1)}" y="${(np.y - 6).toFixed(1)}" fill="#0f172a" font-size="9.5" font-weight="700" font-style="italic">${escapeXml(n.id)}</text>`);

    const nodeReacts = (reactionResult?.reactions || []).filter((r) => r.nodeId === n.id);
    for (const r of nodeReacts) {
      if (r.kind === 'moment') {
        parts.push(renderCurvedMomentArrow(np.x, np.y, 12, r.value >= 0, '#15803d'));
      } else {
        const ax1 = np.x - r.fx * 20;
        const ay1 = np.y + r.fy * 20;
        parts.push(renderArrowSvg(ax1, ay1, np.x, np.y, '#15803d', 1.5));
        parts.push(`<text x="${(ax1 - r.fx * 5 + 4).toFixed(1)}" y="${(ay1 + r.fy * 8 + 3).toFixed(1)}" fill="#15803d" font-size="9" font-weight="700">${escapeXml(r.label)}</text>`);
      }
    }
    const nl = n.nodalLoad || {};
    if (Math.abs(nl.fx || 0) > 1e-7) {
      const sgn = Math.sign(nl.fx);
      parts.push(renderArrowSvg(np.x - sgn * 20, np.y, np.x - sgn * 3, np.y, '#be123c', 1.5));
    }
    if (Math.abs(nl.fy || 0) > 1e-7) {
      const sgn = Math.sign(nl.fy);
      parts.push(renderArrowSvg(np.x, np.y + sgn * 20, np.x, np.y + sgn * 3, '#be123c', 1.5));
    }
  }

  return `<svg viewBox="0 0 ${width} ${height}" class="w-full max-w-[270px] h-auto bg-white/80 border border-slate-200 rounded-md">
    ${parts.join('\n')}
  </svg>`;
}
