/**
 * Shared geometry, support reaction vectors, and load resultant helpers.
 */

export function memberGeometry(member, nodeMap) {
  const u = nodeMap.get(member.startNodeId);
  const v = nodeMap.get(member.endNodeId);
  if (!u || !v) return null;
  const dx = v.x - u.x;
  const dy = v.y - u.y;
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  const tx = dx / L;
  const ty = dy / L;
  // Canonical tension-side unit normal: 90 deg CW from tangent in (+X right, +Y up)
  // Horizontal left->right (1,0) => (0,-1) DOWN; Vertical up (0,1) => (1,0) RIGHT; Vertical down (0,-1) => (-1,0) LEFT
  const nx = ty;
  const ny = -tx;
  return { u, v, dx, dy, L, tx, ty, nx, ny };
}

/**
 * Compute support unknown descriptors for a node.
 * Convention for angleDeg:
 * - roller_v (0 deg): vertical reaction (+Y = (0, 1)). Rotating by angleDeg CCW rotates reaction vector (-sin a, cos a).
 *   Wait: at angleDeg = 90, (-sin 90, cos 90) = (-1, 0) pointing LEFT (matching DTool RC = 8kN <-)!
 * - roller_h (0 deg): horizontal reaction (+X = (1, 0)). Rotating by angleDeg CCW gives (cos a, sin a).
 */
export function getNodeSupportUnknowns(node) {
  if (!node.support) return [];
  const { type, angleDeg = 0 } = node.support;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  if (type === 'pin') {
    return [
      { id: `H_${node.id}`, tex: `H_{${node.id}}`, label: `H${node.id}`, nodeId: node.id, kind: 'force', fx: 1, fy: 0, m: 0 },
      { id: `V_${node.id}`, tex: `V_{${node.id}}`, label: `V${node.id}`, nodeId: node.id, kind: 'force', fx: 0, fy: 1, m: 0 }
    ];
  }
  if (type === 'roller_v') {
    const fx = Math.abs(sinA) < 1e-9 ? 0 : -sinA;
    const fy = Math.abs(cosA) < 1e-9 ? 0 : cosA;
    const isPureX = Math.abs(fy) < 1e-6;
    const isPureY = Math.abs(fx) < 1e-6;
    const tex = isPureY ? `V_{${node.id}}` : `R_{${node.id}}`;
    const label = isPureY ? `V${node.id}` : `R${node.id}`;
    return [
      { id: `${isPureY ? 'V' : 'R'}_${node.id}`, tex, label, nodeId: node.id, kind: 'force', fx, fy, m: 0, isPureX, isPureY }
    ];
  }
  if (type === 'roller_h') {
    const fx = Math.abs(cosA) < 1e-9 ? 0 : cosA;
    const fy = Math.abs(sinA) < 1e-9 ? 0 : sinA;
    const isPureX = Math.abs(fy) < 1e-6;
    const isPureY = Math.abs(fx) < 1e-6;
    const tex = isPureX ? `H_{${node.id}}` : `R_{${node.id}}`;
    const label = isPureX ? `H${node.id}` : `R${node.id}`;
    return [
      { id: `${isPureX ? 'H' : 'R'}_${node.id}`, tex, label, nodeId: node.id, kind: 'force', fx, fy, m: 0, isPureX, isPureY }
    ];
  }
  if (type === 'fixed') {
    return [
      { id: `H_${node.id}`, tex: `H_{${node.id}}`, label: `H${node.id}`, nodeId: node.id, kind: 'force', fx: 1, fy: 0, m: 0 },
      { id: `V_${node.id}`, tex: `V_{${node.id}}`, label: `V${node.id}`, nodeId: node.id, kind: 'force', fx: 0, fy: 1, m: 0 },
      { id: `M_${node.id}`, tex: `M_{${node.id}}`, label: `M${node.id}`, nodeId: node.id, kind: 'moment', fx: 0, fy: 0, m: 1 }
    ];
  }
  return [];
}

/**
 * Compute distributed load intensity (q1 at startNode, q2 at endNode) and vector direction.
 * Supports both uniform { q } and linear/trapezoidal/hydrostatic { q, qEnd }.
 */
export function getMemberDistributedLoad(member, geom) {
  const dl = member.distributedLoad;
  if (!dl) return null;
  const q1 = Number(dl.q ?? 0);
  const q2 = dl.qEnd !== undefined && dl.qEnd !== null ? Number(dl.qEnd) : q1;
  if (Math.abs(q1) < 1e-9 && Math.abs(q2) < 1e-9) return null;

  const dir = dl.direction || 'perp_down';
  let ux = 0;
  let uy = -1;
  if (dir === 'perp_down') {
    // Perpendicular to member pointing toward tension side (+nx, +ny)
    // Wait: for horizontal left->right (1,0), nx=0, ny=-1 (down).
    // For vertical up (0,1) or down (0,-1): if user picks perp_down, point along canonical normal (nx, ny)
    ux = geom.nx;
    uy = geom.ny;
  } else if (dir === 'perp_up') {
    ux = -geom.nx;
    uy = -geom.ny;
  } else if (dir === 'global_y') {
    ux = 0;
    uy = -1;
  } else if (dir === 'global_y_up') {
    ux = 0;
    uy = 1;
  } else if (dir === 'global_x') {
    ux = 1;
    uy = 0;
  } else if (dir === 'global_x_left') {
    ux = -1;
    uy = 0;
  }

  const L = geom.L;
  // Total load per unit direction vector: Q = (q1 + q2) * L / 2
  // Centroid distance from startNode: sBar = L * (q1 + 2*q2) / (3 * (q1 + q2)) when q1 + q2 != 0
  const sumQ = q1 + q2;
  const totalMag = 0.5 * sumQ * L;
  let centroidRatio = 0.5;
  if (Math.abs(sumQ) > 1e-9) {
    centroidRatio = (q1 + 2 * q2) / (3 * sumQ);
  }
  const cx = geom.u.x + centroidRatio * geom.dx;
  const cy = geom.u.y + centroidRatio * geom.dy;

  // Equivalent point loads if q1*q2 < 0 (split or direct algebraic moment):
  // Note: for ANY linear q(s) = q1 + (q2 - q1)*(s/L),
  // Integral_0^L q(s) ds = (q1+q2)*L/2,
  // Integral_0^L s*q(s) ds = (q1/6 + q2/3)*L^2.
  // So moment about any point P=(px,py) of distributed force vector q(s)*(ux, uy) is EXACTLY:
  // Fx = totalMag * ux, Fy = totalMag * uy,
  // M_about_P = ((x0 - px)*uy - (y0 - py)*ux)*totalMag + (dx*uy - dy*ux) * (q1/6 + q2/3) * L^2?
  // Wait: let r(s) = (x0 + s*tx - px, y0 + s*ty - py).
  // r(s) x (ux, uy) * q(s) = ((x0-px)*uy - (y0-py)*ux)*q(s) + (tx*uy - ty*ux)*s*q(s).
  // Integral_0^L = ((x0-px)*uy - (y0-py)*ux)*totalMag + (tx*uy - ty*ux) * L^2 * (q1/6 + q2/3).
  const isUniform = Math.abs(q1 - q2) < 1e-9;

  return {
    q1,
    q2,
    isUniform,
    direction: dir,
    ux,
    uy,
    totalMag,
    fxTotal: totalMag * ux,
    fyTotal: totalMag * uy,
    cx,
    cy,
    centroidRatio,
    momentAbout: (px, py) => {
      const baseCross = (geom.u.x - px) * uy - (geom.u.y - py) * ux;
      const lineCross = geom.tx * uy - geom.ty * ux;
      return baseCross * totalMag + lineCross * L * L * (q1 / 6 + q2 / 3);
    }
  };
}
