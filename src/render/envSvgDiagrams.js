import { fmtNum, fmtSciText } from '../solver/math.js';

function arrow(x1, y1, x2, y2, color = '#0284c7', sw = 2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return '';
  const ux = dx / len;
  const uy = dy / len;
  const hl = Math.min(7, len * 0.4);
  const bx = x2 - ux * hl;
  const by = y2 - uy * hl;
  const wx = -uy;
  const wy = ux;
  return `
    <line x1="${x1}" y1="${y1}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" stroke="${color}" stroke-width="${sw}" />
    <polygon points="${x2},${y2} ${(bx + wx * 3.5).toFixed(1)},${(by + wy * 3.5).toFixed(1)} ${(bx - wx * 3.5).toFixed(1)},${(by - wy * 3.5).toFixed(1)}" fill="${color}" />
  `;
}

function dimLine(x1, y1, x2, y2, label, color = '#475569', textOffset = -6) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const horiz = Math.abs(y2 - y1) < 2;
  return `
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.2" />
    <line x1="${horiz ? x1 : x1 - 4}" y1="${horiz ? y1 - 4 : y1}" x2="${horiz ? x1 : x1 + 4}" y2="${horiz ? y1 + 4 : y1}" stroke="${color}" stroke-width="1.2" />
    <line x1="${horiz ? x2 : x2 - 4}" y1="${horiz ? y2 - 4 : y2}" x2="${horiz ? x2 : x2 + 4}" y2="${horiz ? y2 + 4 : y2}" stroke="${color}" stroke-width="1.2" />
    <text x="${horiz ? mx : mx + textOffset}" y="${horiz ? my + textOffset : my + 3}" fill="${color}" font-size="10.5" font-weight="700" text-anchor="${horiz ? 'middle' : textOffset > 0 ? 'start' : 'end'}">${label}</text>
  `;
}

export function renderOpenChannelSvg(res) {
  const width = 560;
  const height = 320;
  const padL = res.upstreamMode === 'reservoir' ? 48 : 36;
  const padR = res.downstreamMode === 'river' ? 56 : 24;
  const plotW = width - padL - padR;
  const nReaches = res.reaches.length;

  // Give short/finite reaches visibly compact width compared to normal / very long reaches
  const rawWidths = res.reaches.map((r) =>
    r.isShort ? 0.78 : r.lengthMode === 'long' ? 1.18 : r.isFinite ? Math.max(0.68, Math.min(1.12, 0.55 + 0.14 * Math.log10(Math.max(5, r.lengthM)))) : 1.0
  );
  const sumRawW = rawWidths.reduce((a, b) => a + b, 0);
  const reachWidths = rawWidths.map((w) => (w / sumRawW) * plotW);

  let maxDepth = res.hk * 1.4;
  if (res.hasGate && res.hc) maxDepth = Math.max(maxDepth, res.hc * 1.2);
  if (res.hcConj) maxDepth = Math.max(maxDepth, res.hcConj * 1.15);
  if (res.hTail) maxDepth = Math.max(maxDepth, res.hTail * 1.15);
  for (const r of res.reaches) {
    if (r.hk) maxDepth = Math.max(maxDepth, r.hk * 1.35);
    if (r.h0) maxDepth = Math.max(maxDepth, r.h0 * 1.15);
  }
  for (const segs of res.reachSegments) {
    for (const s of segs) {
      maxDepth = Math.max(maxDepth, (s.hStart || 0) * 1.12, (s.hEnd || 0) * 1.12);
    }
  }

  const bedStartY = 160;
  const bedX = [padL];
  const bedY = [bedStartY];
  for (let j = 0; j < nReaches; j++) {
    const r = res.reaches[j];
    let dropPx = 8;
    if (r.slopeType === 'S') dropPx = 22;
    else if (r.slopeType === 'C') dropPx = 14;
    else if (r.slopeType === 'H') dropPx = 0;
    else if (r.slopeType === 'A') dropPx = -8;
    bedX.push(bedX[j] + reachWidths[j]);
    bedY.push(bedY[j] + dropPx);
  }

  const minBed = Math.min(...bedY);
  const maxBed = Math.max(...bedY);
  // Reserve y=[52 .. 252] for water + bed, leaving room below maxBed for S0/h0/L/jump labels
  const depthExp = maxDepth > res.hk * 2.4 ? 0.68 : 1.0;
  const mapDepth = (h) => Math.pow(Math.max(0, h), depthExp);
  const maxMapped = Math.max(mapDepth(maxDepth), 0.4);
  const maxWaterRise = 252 - 54 - (maxBed - minBed);
  const depthScale = Math.min(58, Math.max(34, maxWaterRise / maxMapped));
  const desiredMaxBed = Math.min(250, 54 + (maxBed - minBed) + maxMapped * depthScale);
  const shiftY = desiredMaxBed - maxBed;
  for (let i = 0; i < bedY.length; i++) bedY[i] += shiftY;

  const getBedYAt = (j, t) => bedY[j] + (bedY[j + 1] - bedY[j]) * t;
  const getPt = (j, t, h) => ({
    x: bedX[j] + reachWidths[j] * t,
    y: getBedYAt(j, t) - mapDepth(h) * depthScale
  });

  const parts = [];
  parts.push(`<text x="14" y="20" fill="#0f172a" font-size="11.2" font-weight="700">MẶT CẮT DỌC ĐƯỜNG MẶT NƯỚC (hk = ${fmtNum(res.hk, 3)} m, Sc = ${fmtSciText(res.Sk, 2, 0.1)})</text>`);

  // Compact Legend
  parts.push(`<line x1="330" y1="36" x2="352" y2="36" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="4,3" />`);
  parts.push(`<text x="356" y="39" fill="#dc2626" font-size="9.5" font-weight="700">K (hk)</text>`);
  parts.push(`<line x1="406" y1="36" x2="428" y2="36" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="5,3" />`);
  parts.push(`<text x="432" y="39" fill="#2563eb" font-size="9.5" font-weight="700">N (đđ)</text>`);
  parts.push(`<line x1="484" y1="36" x2="506" y2="36" stroke="#0284c7" stroke-width="2.4" />`);
  parts.push(`<text x="510" y="39" fill="#0369a1" font-size="9.5" font-weight="700">Mặt nước</text>`);

  const bedPoly = [
    ...bedX.map((x, i) => `${x.toFixed(1)},${bedY[i].toFixed(1)}`),
    `${bedX[nReaches].toFixed(1)},296`,
    `${bedX[0].toFixed(1)},296`
  ].join(' ');
  parts.push(`<polygon points="${bedPoly}" fill="#f8fafc" stroke="none" />`);

  // Reach vertical section lines (A, B, C, D) + K & N lines + S0/h0/AB labels below bed
  const titleStat = res.hasVarWidth
    ? `b thay đổi • Mặt cắt dọc đường mặt nước`
    : `hk = ${fmtNum(res.hk, 3)} m, Sc = ${fmtSciText(res.Sk, 2, 0.1)}`;
  parts.splice(0, 1, `<text x="14" y="20" fill="#0f172a" font-size="11.2" font-weight="700">MẶT CẮT DỌC ĐƯỜNG MẶT NƯỚC (${titleStat})</text>`);

  // Node labels at top of vertical section dividers
  for (let idx = 0; idx <= nReaches; idx++) {
    const nodeName = idx === 0 ? res.reaches[0].startNode : res.reaches[idx - 1].endNode;
    const xPos = bedX[idx];
    if (idx > 0 && idx < nReaches) {
      parts.push(`<line x1="${xPos.toFixed(1)}" y1="54" x2="${xPos.toFixed(1)}" y2="294" stroke="#94a3b8" stroke-width="1.3" />`);
    }
    parts.push(`<text x="${xPos.toFixed(1)}" y="51" fill="#475569" font-size="9.5" font-weight="800" text-anchor="middle">${nodeName}</text>`);
  }

  for (let j = 0; j < nReaches; j++) {
    const r = res.reaches[j];
    if (j > 0) {
      const prevR = res.reaches[j - 1];
      if (prevR.slopeType === 'S' && (r.slopeType === 'M' || r.slopeType === 'C') && prevR.h0Conj && r.h0) {
        const cmpConj = prevR.h0Conj < r.h0 - 0.015 ? '<' : prevR.h0Conj > r.h0 + 0.015 ? '>' : '≈';
        parts.push(`<text x="${bedX[j].toFixed(1)}" y="311" fill="#be123c" font-size="9.2" font-weight="700" text-anchor="middle">h''=${fmtNum(prevR.h0Conj, 2)}m ${cmpConj} h₀${r.index}</text>`);
      }
    }
    const k1 = getPt(j, 0, r.hk);
    const k2 = getPt(j, 1, r.hk);
    parts.push(`<line x1="${k1.x.toFixed(1)}" y1="${k1.y.toFixed(1)}" x2="${k2.x.toFixed(1)}" y2="${k2.y.toFixed(1)}" stroke="#dc2626" stroke-width="1.3" stroke-dasharray="4,3" />`);

    if (r.h0 !== null) {
      const n1 = getPt(j, 0, r.h0);
      const n2 = getPt(j, 1, r.h0);
      parts.push(`<line x1="${n1.x.toFixed(1)}" y1="${n1.y.toFixed(1)}" x2="${n2.x.toFixed(1)}" y2="${n2.y.toFixed(1)}" stroke="#2563eb" stroke-width="1.3" stroke-dasharray="6,3" />`);
    }

    const midX = (bedX[j] + bedX[j + 1]) / 2;
    const midBedY = (bedY[j] + bedY[j + 1]) / 2;
    const cmpS = r.S0 > r.Sk ? '>' : r.S0 < r.Sk ? '<' : '=';
    const cmpH = r.h0 !== null ? (r.h0 < r.hk ? '<' : r.h0 > r.hk ? '>' : '=') : '';
    const lenLabel = r.isShort ? ' • Ngắn' : r.lengthMode === 'long' ? ' • Rất dài' : r.isFinite ? ` • L${r.index}=${fmtNum(r.lengthM, 0)}m` : '';
    const bTag = res.hasVarWidth ? ` • b=${fmtNum(r.b, 1)}m` : '';
    parts.push(`<text x="${midX.toFixed(1)}" y="${(midBedY + 14).toFixed(1)}" fill="#0f172a" font-size="9.8" font-weight="700" text-anchor="middle">${r.name}: S₀${r.index} ${cmpS} Sc (${r.slopeType}${bTag})</text>`);
    if (r.h0 !== null) {
      parts.push(`<text x="${midX.toFixed(1)}" y="${(midBedY + 26).toFixed(1)}" fill="#1d4ed8" font-size="9.2" font-weight="600" text-anchor="middle">h₀${r.index}=${fmtNum(r.h0, 2)}m ${cmpH} hk${lenLabel}</text>`);
    } else if (lenLabel) {
      parts.push(`<text x="${midX.toFixed(1)}" y="${(midBedY + 26).toFixed(1)}" fill="#475569" font-size="9.2" font-weight="600" text-anchor="middle">${lenLabel.replace(/^ • /, '')}</text>`);
    }
  }

  // Water surface curves with physically accurate GVF curvature per curve type
  const surfacePts = [];
  for (let j = 0; j < nReaches; j++) {
    const segs = res.reachSegments[j];
    if (!segs.length) continue;

    const weights = segs.map((s) => (s.kind === 'jump' || s.kind === 'submerged_jump' ? 0.17 : s.kind === 'uniform' ? 0.34 : 0.38));
    const totalW = weights.reduce((a, b) => a + b, 0);
    let tCursor = 0;

    segs.forEach((seg, sIdx) => {
      const span = weights[sIdx] / totalW;
      const t0 = tCursor;
      const t1 = tCursor + span;
      tCursor = t1;

      if (seg.kind === 'jump' || seg.kind === 'submerged_jump') {
        const p0 = getPt(j, t0, seg.hStart);
        const p1 = getPt(j, t1, seg.hEnd);
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;

        const cp1x = p0.x + dx * 0.42;
        const cp1y = p0.y + dy * 0.10;
        const cp2x = p0.x + dx * 0.56;
        const cp2y = p1.y - dy * 0.04;

        for (let k = 0; k <= 10; k++) {
          const u = k / 10;
          const mu = 1 - u;
          surfacePts.push({
            x: mu ** 3 * p0.x + 3 * mu ** 2 * u * cp1x + 3 * mu * u ** 2 * cp2x + u ** 3 * p1.x,
            y: mu ** 3 * p0.y + 3 * mu ** 2 * u * cp1y + 3 * mu * u ** 2 * cp2y + u ** 3 * p1.y
          });
        }

        const dJump = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
        const mx = (p0.x + p1.x) / 2;
        const my = (p0.y + p1.y) / 2;
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        const rollerLen = Math.min(18, Math.max(9, Math.hypot(dx, dy) * 0.42));
        const rollerThick = Math.min(7, Math.max(4, Math.abs(dy) * 0.22));
        const topY = Math.min(p0.y, p1.y);

        parts.push(`<g transform="translate(${mx.toFixed(1)}, ${(my + 2).toFixed(1)}) rotate(${angleDeg.toFixed(1)})">
          <ellipse cx="0" cy="0" rx="${rollerLen.toFixed(1)}" ry="${rollerThick.toFixed(1)}" fill="rgba(14, 165, 233, 0.22)" stroke="#0284c7" stroke-width="1.1" stroke-dasharray="3,2" />
          <path d="M ${(-rollerLen * 0.55).toFixed(1)} 0 C ${(-rollerLen * 0.2).toFixed(1)} ${(-rollerThick * 0.9).toFixed(1)}, ${(rollerLen * 0.25).toFixed(1)} ${(rollerThick * 0.9).toFixed(1)}, ${(rollerLen * 0.55).toFixed(1)} 0" fill="none" stroke="#0369a1" stroke-width="1.1" />
        </g>`);
        parts.push(`<path d="${dJump}" fill="none" stroke="#0284c7" stroke-width="2.6" stroke-linecap="round" />`);
        parts.push(`<text x="${mx.toFixed(1)}" y="${(topY - 10).toFixed(1)}" fill="#be123c" font-size="9.5" font-weight="700" text-anchor="middle">${seg.label}</text>`);
      } else {
        const samples = 14;
        const pathPts = [];
        for (let k = 0; k <= samples; k++) {
          const u = k / samples;
          let shape = u;
          if (seg.kind === 'M₁' || seg.kind === 'M₂') {
            // Asymptotic to h0 at upstream (u=0), curves steeper toward downstream end (u=1)
            shape = Math.pow(u, 1.85);
          } else if (seg.kind === 'M₃' || seg.kind === 'C₃' || seg.kind === 'H₃' || seg.kind === 'A₃') {
            // Gently rising then curving up steeper approaching hk / jump
            shape = Math.pow(u, 1.6);
          } else if (seg.kind === 'S₁') {
            shape = u * u * (3 - 2 * u);
          } else if (seg.kind === 'S₂' || seg.kind === 'S₃') {
            // Steep near upstream hk / entry (u=0), smoothly asymptotic to h0 at downstream (u=1)
            shape = 1 - Math.pow(1 - u, 1.9);
          }
          const hVal = seg.hStart + (seg.hEnd - seg.hStart) * shape;
          const pt = getPt(j, t0 + span * u, hVal);
          pathPts.push(pt);
          surfacePts.push(pt);
        }
        const dStr = pathPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        parts.push(`<path d="${dStr}" fill="none" stroke="#0284c7" stroke-width="2.4" />`);
        const midPt = pathPts[Math.floor(pathPts.length / 2)];
        const labelColor = seg.kind === 'uniform' ? '#1e40af' : '#0369a1';
        parts.push(`<text x="${midPt.x.toFixed(1)}" y="${(midPt.y - 6).toFixed(1)}" fill="${labelColor}" font-size="10.5" font-weight="800" text-anchor="middle">${seg.label}</text>`);
      }
    });
  }

  if (surfacePts.length >= 2) {
    const waterPoly = [
      ...surfacePts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
      ...[...bedX].reverse().map((x, idx) => `${x.toFixed(1)},${bedY[bedY.length - 1 - idx].toFixed(1)}`)
    ].join(' ');
    parts.splice(4, 0, `<polygon points="${waterPoly}" fill="rgba(14, 165, 233, 0.16)" stroke="none" />`);
  }

  // Upstream reservoir wall if upstreamMode === 'reservoir'
  if (res.upstreamMode === 'reservoir') {
    const startX = bedX[0];
    const startY = bedY[0];
    const pTop = getPt(0, 0, res.hk * 1.45);
    parts.push(`<polygon points="10,${pTop.y.toFixed(1)} ${startX.toFixed(1)},${pTop.y.toFixed(1)} ${startX.toFixed(1)},${startY.toFixed(1)} 10,${startY.toFixed(1)}" fill="rgba(14, 165, 233, 0.18)" stroke="none" />`);
    parts.push(`<line x1="10" y1="${pTop.y.toFixed(1)}" x2="${startX.toFixed(1)}" y2="${pTop.y.toFixed(1)}" stroke="#0284c7" stroke-width="2" />`);
    parts.push(`<text x="14" y="${(pTop.y - 5).toFixed(1)}" fill="#0369a1" font-size="9.5" font-weight="700">Hồ</text>`);
  }

  // Downstream River drop if downstreamMode === 'river'
  if (res.downstreamMode === 'river') {
    const endX = bedX[nReaches];
    const endY = bedY[nReaches];
    parts.push(`<line x1="${endX.toFixed(1)}" y1="48" x2="${endX.toFixed(1)}" y2="294" stroke="#94a3b8" stroke-width="1.3" />`);
    parts.push(`<path d="M ${endX.toFixed(1)} ${endY.toFixed(1)} Q ${(endX + 18).toFixed(1)} ${(endY + 34).toFixed(1)} ${(endX + 46).toFixed(1)} ${(endY + 26).toFixed(1)}" fill="none" stroke="#0f172a" stroke-width="2.4" />`);
    parts.push(`<text x="${(endX + 26).toFixed(1)}" y="${(endY + 14).toFixed(1)}" fill="#0369a1" font-size="10.5" font-weight="700" text-anchor="middle">Sông</text>`);
  }

  if (res.hasGate && res.hc) {
    const gateIdx = res.hasGateAtB ? 1 : 0;
    const pGateBot = getPt(gateIdx, 0, res.hc);
    const gateTopY = Math.min(pGateBot.y - 38, 60);
    const gx = bedX[gateIdx];
    parts.push(`<rect x="${(gx - 4).toFixed(1)}" y="${gateTopY.toFixed(1)}" width="8" height="${(pGateBot.y - gateTopY).toFixed(1)}" fill="#334155" stroke="#0f172a" stroke-width="1.2" />`);
    parts.push(`<text x="${(gx + 8).toFixed(1)}" y="${(gateTopY + 10).toFixed(1)}" fill="#0f172a" font-size="9.5" font-weight="700">Cửa cống (hc=${fmtNum(res.hc, 2)}m)</text>`);
  }

  const bedLine = bedX.map((x, i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${bedY[i].toFixed(1)}`).join(' ');
  parts.push(`<path d="${bedLine}" fill="none" stroke="#0f172a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`);

  return `<svg id="scheme-svg" viewBox="0 0 ${width} ${height}" class="w-full h-auto select-none">
    ${parts.join('\n')}
  </svg>`;
}

export function renderHydraulicsSvg(res) {
  if (res.subMode === 'open_channel') {
    return renderOpenChannelSvg(res);
  }
  if (res.subMode === 'gravity_pipe') {
    const cx = 164;
    const cy = 150;
    const R = 82;
    const yRatio = res.solved.y;
    const waterTopY = cy + R - 2 * R * yRatio;
    const clipId = 'pipe-clip-water';
    const sx1 = 370, sy1 = 102, sx2 = 526, sy2 = 102 + Math.min(44, Math.max(12, res.i * 3500));

    return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
      <defs>
        <clipPath id="${clipId}">
          <circle cx="${cx}" cy="${cy}" r="${R - 4}" />
        </clipPath>
      </defs>
      <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">MẶT CẮT NGANG ỐNG TỰ CHẢY (h/D = ${fmtNum(yRatio, 3)})</text>

      <circle cx="${cx}" cy="${cy}" r="${R}" fill="#e2e8f0" stroke="#334155" stroke-width="2" />
      <circle cx="${cx}" cy="${cy}" r="${R - 4}" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" />

      <rect x="${cx - R}" y="${waterTopY.toFixed(1)}" width="${R * 2}" height="${(2 * R).toFixed(1)}" fill="rgba(14, 165, 233, 0.28)" clip-path="url(#${clipId})" />
      <line x1="${(cx - Math.sqrt(Math.max(0, (R - 4) ** 2 - (waterTopY - cy) ** 2))).toFixed(1)}" y1="${waterTopY.toFixed(1)}"
            x2="${(cx + Math.sqrt(Math.max(0, (R - 4) ** 2 - (waterTopY - cy) ** 2))).toFixed(1)}" y2="${waterTopY.toFixed(1)}"
            stroke="#0284c7" stroke-width="2" />

      ${dimLine(cx - R - 18, cy - R + 4, cx - R - 18, cy + R - 4, `D=${res.D_mm}mm`, '#0f172a', -5)}
      ${dimLine(cx + R + 16, waterTopY, cx + R + 16, cy + R - 4, `h=${fmtNum(yRatio * res.D_mm, 0)}mm`, '#0284c7', 5)}

      <text x="${cx}" y="${cy + 36}" fill="#0369a1" font-size="11.5" font-weight="700" text-anchor="middle">v = ${fmtNum(res.solved.v, 2)} m/s</text>
      <text x="${cx}" y="${cy + 52}" fill="#0f172a" font-size="10.5" font-weight="600" text-anchor="middle">Q = ${fmtNum(res.solved.Q * 1000, 1)} L/s</text>

      <rect x="352" y="54" width="194" height="150" rx="8" fill="#f8fafc" stroke="#cbd5e1" />
      <text x="449" y="74" fill="#334155" font-size="11" font-weight="700" text-anchor="middle">ĐỘ DỐC DỌC ĐƯỜNG ỐNG</text>
      <line x1="${sx1}" y1="${sy1}" x2="${sx2}" y2="${sy2}" stroke="#0f172a" stroke-width="3" />
      <line x1="${sx1}" y1="${sy1 + 26}" x2="${sx2}" y2="${sy2 + 26}" stroke="#0f172a" stroke-width="3" />
      <line x1="${sx1}" y1="${sy1 + 10}" x2="${sx2}" y2="${sy2 + 10}" stroke="#0284c7" stroke-width="2" stroke-dasharray="4,2" />
      ${arrow(sx1 + 20, sy1 + 18, sx2 - 20, sy2 + 18, '#0284c7', 1.8)}
      <text x="449" y="188" fill="#0369a1" font-size="11" font-weight="700" text-anchor="middle">i = ${fmtNum(res.i, 4)} (${fmtNum(res.i * 1000, 1)}‰)</text>
    </svg>`;
  }

  const padL = 68, padB = 235, wPlot = 445, hPlot = 175;
  const maxQ = Math.max(...res.curvePoints.map((p) => p.Q_m3h), 1);
  const maxH = Math.max(...res.curvePoints.map((p) => p.H_m), 1) * 1.15;
  const toX = (q) => padL + (q / maxQ) * wPlot;
  const toY = (h) => padB - (h / maxH) * hPlot;

  const pathD = res.curvePoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.Q_m3h).toFixed(1)} ${toY(p.H_m).toFixed(1)}`).join(' ');
  const opX = toX(res.Q_m3h);
  const opY = toY(res.H_total);

  return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
    <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">ĐƯỜNG ĐẶC TÍNH HỆ THỐNG ĐƯỜNG ỐNG ĐẨY (H – Q)</text>
    <line x1="${padL}" y1="${padB - hPlot}" x2="${padL}" y2="${padB}" stroke="#334155" stroke-width="1.8" />
    <line x1="${padL}" y1="${padB}" x2="${padL + wPlot}" y2="${padB}" stroke="#334155" stroke-width="1.8" />
    <text x="${padL - 8}" y="${padB - hPlot - 6}" fill="#334155" font-size="10.5" font-weight="700" text-anchor="end">H (m)</text>
    <text x="${padL + wPlot}" y="${padB + 18}" fill="#334155" font-size="10.5" font-weight="700" text-anchor="end">Q (m³/h)</text>

    <line x1="${padL}" y1="${toY(res.H_geo).toFixed(1)}" x2="${padL + wPlot}" y2="${toY(res.H_geo).toFixed(1)}" stroke="#94a3b8" stroke-dasharray="4,3" />
    <text x="${padL - 6}" y="${(toY(res.H_geo) + 3).toFixed(1)}" fill="#64748b" font-size="10" text-anchor="end">Hhh=${fmtNum(res.H_geo, 1)}</text>

    <path d="${pathD}" fill="none" stroke="#0284c7" stroke-width="2.5" />

    <line x1="${padL}" y1="${opY.toFixed(1)}" x2="${opX.toFixed(1)}" y2="${opY.toFixed(1)}" stroke="#be123c" stroke-dasharray="3,2" />
    <line x1="${opX.toFixed(1)}" y1="${opY.toFixed(1)}" x2="${opX.toFixed(1)}" y2="${padB}" stroke="#be123c" stroke-dasharray="3,2" />
    <circle cx="${opX.toFixed(1)}" cy="${opY.toFixed(1)}" r="5" fill="#be123c" stroke="#ffffff" stroke-width="1.5" />
    <text x="${(opX - 8).toFixed(1)}" y="${(opY - 10).toFixed(1)}" fill="#be123c" font-size="11" font-weight="700" text-anchor="end">Điểm làm việc (${fmtNum(res.Q_m3h, 0)} m³/h; ${fmtNum(res.H_total, 2)} m)</text>
    <text x="${opX.toFixed(1)}" y="${padB + 16}" fill="#be123c" font-size="10.5" font-weight="700" text-anchor="middle">${fmtNum(res.Q_m3h, 0)}</text>
    <text x="${padL - 6}" y="${(opY + 3).toFixed(1)}" fill="#be123c" font-size="10.5" font-weight="700" text-anchor="end">${fmtNum(res.H_total, 1)}</text>
  </svg>`;
}

export function renderWastewaterSvg(res) {
  if (res.unitType === 'clarifier') {
    return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
      <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">MẶT CẮT BỂ LẮNG ĐỢT II LY TÂM (${res.N} BỂ, D = ${fmtNum(res.D, 1)} m)</text>
      ${dimLine(90, 56, 470, 56, `D = ${fmtNum(res.D, 1)} m`, '#0f172a', -6)}
      <polygon points="90,88 470,88 470,195 310,232 250,232 90,195" fill="rgba(14, 165, 233, 0.14)" stroke="#0f172a" stroke-width="2.5" />
      <line x1="90" y1="104" x2="470" y2="104" stroke="#0284c7" stroke-width="2" />
      <rect x="255" y="78" width="50" height="78" fill="#ffffff" stroke="#334155" stroke-width="1.8" />
      ${arrow(280, 60, 280, 98, '#0284c7', 2.2)}
      ${arrow(262, 162, 210, 176, '#0284c7', 1.6)}
      ${arrow(298, 162, 350, 176, '#0284c7', 1.6)}
      ${arrow(105, 104, 70, 84, '#15803d', 1.8)}
      ${arrow(455, 104, 490, 84, '#15803d', 1.8)}
      <text x="58" y="76" fill="#15803d" font-size="10" font-weight="700" text-anchor="middle">Nước trong</text>
      <text x="502" y="76" fill="#15803d" font-size="10" font-weight="700" text-anchor="middle">Nước trong</text>
      ${arrow(280, 232, 280, 268, '#92400e', 2.2)}
      <text x="292" y="264" fill="#92400e" font-size="10.5" font-weight="700">Bùn tuần hoàn &amp; Bùn dư</text>
      ${dimLine(490, 104, 490, 195, `H = ${fmtNum(res.H_hx, 1)} m`, '#0284c7', 6)}
    </svg>`;
  }

  const title =
    res.unitType === 'aerotank'
      ? `MẶT CẮT DỌC BỂ AEROTANK (${res.N} ĐƠN NGUYÊN: ${fmtNum(res.L, 1)}×${fmtNum(res.B, 1)}×${fmtNum(res.H_total, 1)} m)`
      : `MẶT CẮT DỌC BỂ ĐIỀU HÒA (${res.N} ĐƠN NGUYÊN: ${fmtNum(res.L, 1)}×${fmtNum(res.B, 1)}×${fmtNum(res.H_total, 1)} m)`;

  return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
    <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">${title}</text>
    <polyline points="92,78 92,220 456,220 456,78" fill="none" stroke="#0f172a" stroke-width="3" />
    <rect x="93.5" y="102" width="361" height="116.5" fill="rgba(14, 165, 233, 0.16)" />
    <line x1="93" y1="102" x2="455" y2="102" stroke="#0284c7" stroke-width="2" />

    <!-- Flow in (left mid-upper, clear of right-side height dims) & out (right) -->
    ${arrow(28, 122, 91, 122, '#0284c7', 2.2)}
    <text x="58" y="112" fill="#0284c7" font-size="10.5" font-weight="700" text-anchor="middle">Nước vào</text>
    ${arrow(457, 102, 514, 102, '#15803d', 2.2)}
    <text x="488" y="92" fill="#15803d" font-size="10.5" font-weight="700" text-anchor="middle">Nước ra</text>

    <!-- Air diffusers -->
    <line x1="120" y1="204" x2="428" y2="204" stroke="#475569" stroke-width="2.5" />
    ${[145, 195, 245, 295, 345, 395]
      .map(
        (x) => `
        <circle cx="${x}" cy="204" r="4" fill="#e11d48" />
        <line x1="${x}" y1="196" x2="${x}" y2="120" stroke="#0284c7" stroke-width="1.2" stroke-dasharray="3,4" />`
      )
      .join('')}
    <text x="274" y="175" fill="#0369a1" font-size="11" font-weight="700" text-anchor="middle">Hệ đĩa phân phối khí: Qkhí = ${fmtNum(res.Q_air_m3h, 1)} m³/h</text>

    <!-- Dimensions placed cleanly on right & bottom -->
    ${dimLine(92, 244, 456, 244, `L = ${fmtNum(res.L, 1)} m (B = ${fmtNum(res.B, 1)} m)`, '#0f172a', 14)}
    ${dimLine(474, 122, 474, 220, `Hhx=${fmtNum(res.H_hx, 1)}m`, '#0284c7', 6)}
    ${dimLine(74, 78, 74, 102, `Hbv=${fmtNum(res.H_bv, 1)}m`, '#64748b', -6)}
  </svg>`;
}

export function renderWaterSupplySvg(res) {
  if (res.unitType === 'rapid_filter') {
    return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
      <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">MẶT CẮT BỂ LỌC NHANH TRỌNG LỰC (${res.N} BỂ: ${fmtNum(res.L, 1)}×${fmtNum(res.B, 1)} m)</text>
      <polyline points="104,70 104,225 446,225 446,70" fill="none" stroke="#0f172a" stroke-width="3" />
      <rect x="105.5" y="92" width="339" height="58" fill="rgba(14, 165, 233, 0.16)" />
      <rect x="105.5" y="150" width="339" height="44" fill="rgba(245, 158, 11, 0.25)" stroke="#d97706" stroke-width="1" />
      <text x="275" y="176" fill="#92400e" font-size="11" font-weight="700" text-anchor="middle">Cát lọc thạch anh (h = ${fmtNum(res.h_sand, 2)} m)</text>
      <rect x="105.5" y="194" width="339" height="22" fill="rgba(100, 116, 139, 0.25)" stroke="#475569" stroke-width="1" />
      <text x="275" y="209" fill="#334155" font-size="10" font-weight="700" text-anchor="middle">Sỏi đỡ (${fmtNum(res.h_gravel, 2)} m) + Hệ thống thu nước</text>

      ${arrow(26, 86, 102, 86, '#0284c7', 2.2)}
      <text x="60" y="75" fill="#0284c7" font-size="10" font-weight="700" text-anchor="middle">Nước lắng vào</text>
      ${arrow(448, 212, 520, 212, '#15803d', 2.2)}
      <text x="488" y="232" fill="#15803d" font-size="10" font-weight="700" text-anchor="middle">Nước sạch</text>

      ${dimLine(104, 248, 446, 248, `L = ${fmtNum(res.L, 1)} m (B = ${fmtNum(res.B, 1)} m)`, '#0f172a', 14)}
      ${dimLine(466, 92, 466, 195, `H ≈ ${fmtNum(res.H_total, 1)} m`, '#0f172a', 6)}
    </svg>`;
  }

  return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
    <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">CỤM BỂ TẠO BÔNG &amp; BỂ LẮNG NGANG (${res.N} ĐƠN NGUYÊN)</text>
    <rect x="65" y="88" width="110" height="130" fill="rgba(14, 165, 233, 0.12)" stroke="#0f172a" stroke-width="2.5" />
    <line x1="100" y1="88" x2="100" y2="185" stroke="#475569" stroke-width="2" />
    <line x1="135" y1="120" x2="135" y2="218" stroke="#475569" stroke-width="2" />
    <text x="120" y="78" fill="#0369a1" font-size="10.5" font-weight="700" text-anchor="middle">Tạo bông</text>

    <rect x="175" y="88" width="315" height="130" fill="rgba(14, 165, 233, 0.18)" stroke="#0f172a" stroke-width="2.5" />
    ${arrow(200, 140, 460, 140, '#0284c7', 2)}
    <text x="332" y="132" fill="#0369a1" font-size="11" font-weight="700" text-anchor="middle">v_ngang = ${fmtNum(res.v_actual_mms, 2)} mm/s</text>
    <polygon points="175,198 490,218 175,218" fill="rgba(146, 64, 14, 0.25)" />
    <text x="275" y="213" fill="#78350f" font-size="10" font-weight="700">Vùng nén bùn &amp; xả cặn</text>

    ${dimLine(175, 242, 490, 242, `L = ${fmtNum(res.L, 1)} m (B = ${fmtNum(res.B, 1)} m)`, '#0f172a', 14)}
    ${dimLine(508, 88, 508, 218, `H = ${fmtNum(res.H, 1)} m`, '#0284c7', 6)}
  </svg>`;
}

export function renderAirSolidSvg(res) {
  if (res.unitType === 'settling_chamber') {
    const bx = 95, by = 64, bw = 270, bh = 128;
    const trays = Math.max(1, res.N_trays || 1);
    const trayLines = [];
    for (let t = 1; t < trays; t++) {
      const ty = by + (bh * t) / trays;
      trayLines.push(`<line x1="${bx + 6}" y1="${ty.toFixed(1)}" x2="${bx + bw - 6}" y2="${ty.toFixed(1)}" stroke="#475569" stroke-width="1.6" stroke-dasharray="6,3" />`);
    }
    const targetH = by + Math.min(bh + 24, Math.max(18, bh * Math.pow(res.dMin_um / Math.max(1, res.d_particle_um), 2)));
    const targetX = res.d_particle_um >= res.dMin_um ? bx + bw * Math.max(0.28, (res.dMin_um / res.d_particle_um) ** 2) : bx + bw;
    const targetY = res.d_particle_um >= res.dMin_um ? by + bh : Math.min(by + bh - 8, by + bh * (res.d_particle_um / Math.max(1, res.dMin_um)) ** 2);

    return `<svg id="scheme-svg" viewBox="0 0 560 295" class="w-full h-auto select-none">
      <text x="14" y="20" fill="#0f172a" font-size="11.5" font-weight="700">BUỒNG LẮNG BỤI TRỌNG LỰC (${fmtNum(res.B, 1)}×${fmtNum(res.H, 1)}×${fmtNum(res.L, 1)} m${trays > 1 ? `, ${trays} tầng` : ''})</text>
      <text x="14" y="34" fill="#0369a1" font-size="10" font-weight="600">d_min = ${fmtNum(res.dMin_um, 1)} μm • η_dòng = ${fmtNum(res.eta_laminar, 1)}% • η_rối = ${fmtNum(res.eta_turbulent, 1)}%</text>

      <!-- Inlet transition & chamber box & outlet -->
      <polygon points="48,104 ${bx},${by} ${bx},${by + bh} 48,144" fill="rgba(148,163,184,0.12)" stroke="#0f172a" stroke-width="2" />
      <rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="rgba(14, 165, 233, 0.08)" stroke="#0f172a" stroke-width="2.4" />
      <polygon points="${bx + bw},${by} 412,104 412,144 ${bx + bw},${by + bh}" fill="rgba(148,163,184,0.10)" stroke="#0f172a" stroke-width="2" />

      <!-- 3 Dust collection hoppers -->
      <polygon points="${bx + 6},${by + bh} ${bx + 84},${by + bh} ${bx + 62},${by + bh + 38} ${bx + 28},${by + bh + 38}" fill="rgba(120,53,15,0.12)" stroke="#334155" stroke-width="1.8" />
      <polygon points="${bx + 96},${by + bh} ${bx + 174},${by + bh} ${bx + 152},${by + bh + 38} ${bx + 118},${by + bh + 38}" fill="rgba(120,53,15,0.12)" stroke="#334155" stroke-width="1.8" />
      <polygon points="${bx + 186},${by + bh} ${bx + 264},${by + bh} ${bx + 242},${by + bh + 38} ${bx + 208},${by + bh + 38}" fill="rgba(120,53,15,0.12)" stroke="#334155" stroke-width="1.8" />
      <text x="${bx + 135}" y="${by + bh + 52}" fill="#78350f" font-size="9.5" font-weight="700" text-anchor="middle">Phễu (Bunke) thu bụi</text>

      ${trayLines.join('\n')}

      <!-- Trajectories from top-left (Slide 37) -->
      <line x1="${bx}" y1="${by + 2}" x2="${bx + bw * 0.56}" y2="${by + bh}" stroke="#15803d" stroke-width="1.5" stroke-dasharray="5,3" />
      <line x1="${bx}" y1="${by + 2}" x2="${bx + bw}" y2="${by + bh}" stroke="#0284c7" stroke-width="1.8" stroke-dasharray="6,3" />
      <line x1="${bx}" y1="${by + 2}" x2="${bx + bw}" y2="${by + bh * 0.45}" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="2,3" />
      <!-- Target particle highlighted trajectory -->
      <circle cx="${targetX.toFixed(1)}" cy="${targetY.toFixed(1)}" r="4" fill="#be123c" />
      <text x="${(bx + bw + 4).toFixed(1)}" y="${(by + bh + 3).toFixed(1)}" fill="#0f172a" font-size="9.5" font-weight="800">N</text>

      <!-- Velocity vectors u & vgh on sample particle -->
      <circle cx="${bx + 42}" cy="${by + 24}" r="4.5" fill="#0f172a" />
      ${arrow(bx + 42, by + 24, bx + 84, by + 24, '#0284c7', 1.8)}
      <text x="${bx + 63}" y="${by + 18}" fill="#0284c7" font-size="9.5" font-weight="700" text-anchor="middle">u=${fmtNum(res.u_actual, 2)}m/s</text>
      ${arrow(bx + 42, by + 24, bx + 42, by + 58, '#be123c', 1.8)}
      <text x="${bx + 48}" y="${by + 54}" fill="#be123c" font-size="9.2" font-weight="700">vgh</text>

      <!-- Inlet / Outlet Gas Arrows -->
      ${arrow(16, 124, 52, 124, '#b45309', 2)}
      <text x="14" y="96" fill="#b45309" font-size="9.5" font-weight="700">Khí bụi</text>
      ${arrow(404, 124, 444, 124, '#15803d', 2)}
      <text x="418" y="96" fill="#15803d" font-size="9.5" font-weight="700">Khí ra</text>

      <!-- Dimensions -->
      ${dimLine(bx, by - 12, bx + bw, by - 12, `L = ${fmtNum(res.L, 2)} m (B = ${fmtNum(res.B, 2)} m)`, '#0f172a', -5)}
      ${dimLine(bx - 16, by, bx - 16, by + bh, `H=${fmtNum(res.H, 2)}m`, '#0f172a', -4)}

      <!-- Right Side Trajectory Legend & Summary -->
      <rect x="448" y="56" width="104" height="156" rx="6" fill="#f8fafc" stroke="#cbd5e1" />
      <text x="456" y="74" fill="#0f172a" font-size="9.5" font-weight="700">QUỸ ĐẠO HẠT</text>
      <line x1="456" y1="88" x2="478" y2="88" stroke="#15803d" stroke-width="1.6" stroke-dasharray="4,2" />
      <text x="482" y="91" fill="#334155" font-size="9">d &gt; d_min</text>
      <line x1="456" y1="106" x2="478" y2="106" stroke="#0284c7" stroke-width="1.8" stroke-dasharray="5,2" />
      <text x="482" y="109" fill="#334155" font-size="9">d = d_min</text>
      <line x1="456" y1="124" x2="478" y2="124" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="2,2" />
      <text x="482" y="127" fill="#334155" font-size="9">d &lt; d_min</text>
      <circle cx="467" cy="142" r="3.5" fill="#be123c" />
      <text x="482" y="145" fill="#be123c" font-size="9" font-weight="700">d=${fmtNum(res.d_particle_um, 0)}μm</text>
      <line x1="456" y1="158" x2="544" y2="158" stroke="#e2e8f0" />
      <text x="456" y="174" fill="#475569" font-size="9">t₁ = ${fmtNum(res.t1_s, 1)} s</text>
      <text x="456" y="189" fill="#475569" font-size="9">t₂ = ${fmtNum(res.t2_s, 1)} s</text>
      <text x="456" y="204" fill="#0369a1" font-size="9" font-weight="700">ΔP ≈ ${fmtNum(res.dP_Pa, 0)} Pa</text>
    </svg>`;
  }

  if (res.unitType === 'cyclone') {
    // Mini Grade-Efficiency Curve points eta(dp) = 100 / (1 + (d50/dp)^2)
    const gx = 376, gy = 216, gw = 166, gh = 132;
    const maxDp = Math.max(res.d50_um * 3.5, res.d_particle_um * 1.4, 20);
    const toGx = (dp) => gx + (dp / maxDp) * gw;
    const toGy = (eta) => gy - (eta / 100) * gh;
    const curvePts = [];
    for (let k = 0; k <= 24; k++) {
      const dp = (maxDp * k) / 24;
      const eta = dp > 0 ? 100 / (1 + Math.pow(res.d50_um / dp, 2)) : 0;
      curvePts.push(`${k === 0 ? 'M' : 'L'} ${toGx(dp).toFixed(1)} ${toGy(eta).toFixed(1)}`);
    }
    const d50x = toGx(res.d50_um), d50y = toGy(50);
    const tpx = toGx(res.d_particle_um), tpy = toGy(res.eta_d);

    return `<svg id="scheme-svg" viewBox="0 0 560 295" class="w-full h-auto select-none">
      <text x="14" y="20" fill="#0f172a" font-size="11.5" font-weight="700">CẤU TẠO XYCLON (Dc = ${res.D_mm} mm${res.N_parallel > 1 ? ` × ${res.N_parallel} nhánh` : ''}, η = ${fmtNum(res.eta_d, 1)}%)</text>

      <!-- Cyclone body & cone (Slide 57 nomenclature) -->
      <polygon points="154,68 258,68 258,148 222,238 190,238 154,148" fill="rgba(148, 163, 184, 0.14)" stroke="#0f172a" stroke-width="2.2" />
      <!-- Inlet duct Hc x Bc -->
      <rect x="92" y="68" width="62" height="34" fill="rgba(245, 158, 11, 0.2)" stroke="#0f172a" stroke-width="1.9" />
      ${arrow(60, 85, 128, 85, '#b45309', 2)}
      <text x="20" y="60" fill="#b45309" font-size="9.5" font-weight="700">Khí vào (v=${fmtNum(res.vIn_actual, 1)}m/s)</text>
      <text x="122" y="114" fill="#475569" font-size="8.8" font-weight="600" text-anchor="middle">Hc×Bc=${fmtNum(res.a * 1000, 0)}×${fmtNum(res.b * 1000, 0)}</text>

      <!-- Exit vortex finder tube De, Sc -->
      <rect x="180" y="38" width="52" height="72" fill="#ffffff" stroke="#0f172a" stroke-width="1.9" />
      ${arrow(206, 86, 206, 24, '#15803d', 2)}
      <text x="238" y="42" fill="#15803d" font-size="9.5" font-weight="700">Khí ra De=${fmtNum(res.Do * 1000, 0)}mm</text>

      <!-- Outer descending spiral & inner ascending spiral hint -->
      <path d="M 164 118 C 198 128, 248 126, 246 144 C 244 162, 168 164, 174 180 C 180 194, 232 192, 224 206" fill="none" stroke="#0284c7" stroke-width="1.3" stroke-dasharray="3,2" />
      <path d="M 206 206 C 194 188, 218 166, 206 144 C 196 126, 214 114, 206 96" fill="none" stroke="#15803d" stroke-width="1.3" stroke-dasharray="2,2" />

      <!-- Dust discharge -->
      ${arrow(206, 238, 206, 268, '#78350f', 2)}
      <text x="206" y="282" fill="#78350f" font-size="9.5" font-weight="700" text-anchor="middle">Bụi thu hồi (d₅₀ = ${fmtNum(res.d50_um, 2)} μm)</text>

      <!-- Slide 57 dimensions Lc, Zc, Dc, Sc -->
      ${dimLine(276, 68, 276, 148, `Lc=${fmtNum(res.H_cyl, 2)}m`, '#475569', 5)}
      ${dimLine(276, 148, 276, 238, `Zc=${fmtNum(res.H_cone, 2)}m`, '#475569', 5)}
      ${dimLine(326, 68, 326, 238, `H=${fmtNum(res.H_total, 2)}m`, '#0f172a', 5)}
      ${dimLine(154, 142, 258, 142, `Dc=${res.D_mm}`, '#0f172a', 12)}

      <!-- Right Panel: Size-Efficiency Curve (Slide 71) -->
      <rect x="352" y="54" width="200" height="202" rx="6" fill="#f8fafc" stroke="#cbd5e1" />
      <text x="452" y="70" fill="#0f172a" font-size="9.5" font-weight="700" text-anchor="middle">ĐƯỜNG CONG HIỆU SUẤT η(d)</text>
      <line x1="${gx}" y1="${gy - gh}" x2="${gx}" y2="${gy}" stroke="#334155" stroke-width="1.4" />
      <line x1="${gx}" y1="${gy}" x2="${gx + gw}" y2="${gy}" stroke="#334155" stroke-width="1.4" />
      <line x1="${gx}" y1="${toGy(100)}" x2="${gx + gw}" y2="${toGy(100)}" stroke="#94a3b8" stroke-dasharray="4,3" />
      <text x="${gx - 4}" y="${toGy(100) + 3}" fill="#475569" font-size="8.5" text-anchor="end">100%</text>
      <text x="${gx - 4}" y="${toGy(50) + 3}" fill="#475569" font-size="8.5" text-anchor="end">50%</text>
      <text x="${gx + gw}" y="${gy + 14}" fill="#475569" font-size="8.5" text-anchor="end">dp (μm)</text>
      <path d="${curvePts.join(' ')}" fill="none" stroke="#0284c7" stroke-width="2.2" />

      <!-- d50 cut point -->
      <line x1="${gx}" y1="${d50y.toFixed(1)}" x2="${d50x.toFixed(1)}" y2="${d50y.toFixed(1)}" stroke="#64748b" stroke-dasharray="2,2" />
      <line x1="${d50x.toFixed(1)}" y1="${d50y.toFixed(1)}" x2="${d50x.toFixed(1)}" y2="${gy}" stroke="#64748b" stroke-dasharray="2,2" />
      <circle cx="${d50x.toFixed(1)}" cy="${d50y.toFixed(1)}" r="3.5" fill="#0f172a" />
      <text x="${(d50x + 4).toFixed(1)}" y="${(d50y + 10).toFixed(1)}" fill="#0f172a" font-size="8.5" font-weight="700">d₅₀=${fmtNum(res.d50_um, 1)}</text>

      <!-- Target dp point -->
      <circle cx="${tpx.toFixed(1)}" cy="${tpy.toFixed(1)}" r="4" fill="#be123c" stroke="#ffffff" stroke-width="1" />
      <text x="${Math.min(gx + gw - 4, tpx).toFixed(1)}" y="${Math.max(gy - gh + 10, tpy - 7).toFixed(1)}" fill="#be123c" font-size="8.5" font-weight="700" text-anchor="middle">${fmtNum(res.eta_d, 1)}%</text>
      <text x="452" y="246" fill="#0369a1" font-size="9" font-weight="600" text-anchor="middle">ΔP = ${fmtNum(res.dP_Pa, 0)} Pa • η_rối = ${fmtNum(res.eta_turbulent, 1)}%</text>
    </svg>`;
  }

  if (res.unitType === 'absorber') {
    return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
      <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">THÁP HẤP THỤ ĐỆM (D = ${fmtNum(res.D, 1)} m, Hđệm = ${fmtNum(res.H_pack, 2)} m)</text>
      <rect x="235" y="55" width="145" height="192" rx="14" fill="rgba(14, 165, 233, 0.08)" stroke="#0f172a" stroke-width="2.5" />
      <rect x="237" y="108" width="141" height="88" fill="rgba(16, 185, 129, 0.2)" stroke="#059669" stroke-width="1.5" stroke-dasharray="4,2" />
      <text x="307" y="156" fill="#065f46" font-size="11" font-weight="700" text-anchor="middle">Lớp đệm (H = ${fmtNum(res.H_pack, 2)} m)</text>

      ${arrow(168, 86, 305, 86, '#0284c7', 2)}
      <text x="160" y="82" fill="#0284c7" font-size="10" font-weight="700" text-anchor="end">Dung dịch tưới (${fmtNum(res.Q_liq_m3h, 1)} m³/h)</text>

      ${arrow(175, 226, 235, 226, '#be123c', 2.2)}
      <text x="168" y="224" fill="#be123c" font-size="10" font-weight="700" text-anchor="end">Khí thải vào (${fmtNum(res.C_in, 0)} mg/Nm³)</text>

      ${arrow(307, 55, 307, 26, '#15803d', 2.2)}
      <text x="322" y="40" fill="#15803d" font-size="10.5" font-weight="700">Khí sạch (${fmtNum(res.C_out, 0)} mg/Nm³)</text>

      ${dimLine(402, 108, 402, 196, `Hđệm=${fmtNum(res.H_pack, 2)}m`, '#059669', 8)}
      ${dimLine(235, 264, 380, 264, `D = ${fmtNum(res.D, 1)} m`, '#0f172a', 14)}
    </svg>`;
  }

  return `<svg id="scheme-svg" viewBox="0 0 560 285" class="w-full h-auto select-none">
    <text x="16" y="22" fill="#0f172a" font-size="12" font-weight="700">MẶT CẮT Ô CHÔN LẤP HỢP VỆ SINH (F = ${fmtNum(res.Area_ha, 2)} ha)</text>
    <polygon points="80,210 140,100 420,100 480,210" fill="rgba(120, 53, 15, 0.16)" stroke="#0f172a" stroke-width="2.4" />
    <polyline points="72,216 488,216" fill="none" stroke="#be123c" stroke-width="3" />
    <text x="280" y="234" fill="#be123c" font-size="10.5" font-weight="700" text-anchor="middle">Lớp chống thấm HDPE + Thu gom nước rỉ rác (${fmtNum(res.Q_leachate_day, 1)} m³/ng)</text>
    <text x="195" y="152" fill="#78350f" font-size="11" font-weight="700" text-anchor="middle">Khối rác đầm nén</text>
    <text x="195" y="168" fill="#78350f" font-size="10.5" font-weight="600" text-anchor="middle">&amp; đất phủ (${fmtNum(res.years, 0)} năm)</text>
    <rect x="274" y="72" width="12" height="135" fill="#ffffff" stroke="#0f172a" stroke-width="1.5" />
    ${arrow(280, 72, 280, 44, '#d97706', 2)}
    <text x="298" y="60" fill="#b45309" font-size="10" font-weight="700">Thu khí bãi rác</text>
    ${dimLine(495, 100, 495, 210, `H=${fmtNum(res.H_fill, 1)}m`, '#0f172a', 6)}
  </svg>`;
}
