import { cleanZero, evalPoly, findMomentExtrema, fmtTex, polyToKaTeX } from './math.js';
import { getMemberDistributedLoad, memberGeometry } from './modelUtils.js';

/**
 * Find isolated side (nodes, members, boundary hinges if closed loop) when cutting member `targetMember`.
 */
function isolateSide(targetMember, side, nodes, members, reactionResult) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const activeMembers = members.filter((m) => memberGeometry(m, nodeMap) !== null);
  const startId = side === 'start' ? targetMember.startNodeId : targetMember.endNodeId;
  const otherId = side === 'start' ? targetMember.endNodeId : targetMember.startNodeId;

  const adj = new Map();
  for (const n of nodes) adj.set(n.id, []);
  for (const m of activeMembers) {
    if (m.id === targetMember.id) continue;
    adj.get(m.startNodeId)?.push({ mem: m, to: m.endNodeId });
    adj.get(m.endNodeId)?.push({ mem: m, to: m.startNodeId });
  }

  // First try standard BFS without crossing targetMember
  const visitedNodes = new Set([startId]);
  const visitedMembers = new Set();
  const queue = [startId];

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const edge of adj.get(cur) || []) {
      visitedMembers.add(edge.mem.id);
      if (!visitedNodes.has(edge.to)) {
        visitedNodes.add(edge.to);
        queue.push(edge.to);
      }
    }
  }

  // If tree-like (start and end separated cleanly)
  if (!visitedNodes.has(otherId)) {
    return {
      nodes: [...visitedNodes].map((id) => nodeMap.get(id)),
      members: activeMembers.filter((m) => visitedMembers.has(m.id)),
      cutHinges: [],
      isLoopCut: false
    };
  }

  // Closed loop with internal hinge (e.g. 3-hinged frame): stop BFS at internal hinges
  const hingeNodes = new Set(nodes.filter((n) => n.hasInternalHinge).map((n) => n.id));
  const vNodes2 = new Set([startId]);
  const vMembers2 = new Set();
  const q2 = hingeNodes.has(startId) ? [] : [startId];

  while (q2.length > 0) {
    const cur = q2.shift();
    for (const edge of adj.get(cur) || []) {
      vMembers2.add(edge.mem.id);
      if (!vNodes2.has(edge.to)) {
        vNodes2.add(edge.to);
        if (!hingeNodes.has(edge.to)) {
          q2.push(edge.to);
        }
      }
    }
  }

  // Find which rigid component this targetMember belongs to
  const ownerComp = reactionResult.components.find((c) => c.members.some((m) => m.id === targetMember.id));
  const cutHinges = [];
  if (ownerComp && reactionResult.hingeForcesOnComp) {
    for (const nid of vNodes2) {
      if (hingeNodes.has(nid)) {
        const hf = reactionResult.hingeForcesOnComp.get(`${nid}:${ownerComp.id}`);
        if (hf) {
          cutHinges.push({ node: nodeMap.get(nid), hx: hf.hx, vy: hf.vy });
        }
      }
    }
  }

  return {
    nodes: [...vNodes2].map((id) => nodeMap.get(id)),
    members: activeMembers.filter((m) => vMembers2.has(m.id)),
    cutHinges,
    isLoopCut: true
  };
}

/**
 * Automatically pick lighter side ('start' or 'end') unless user explicitly toggled keepSide.
 */
export function resolveKeepSide(member, nodes, members, reactionResult, overrideKeepSide) {
  if (overrideKeepSide === 'start' || overrideKeepSide === 'end') return overrideKeepSide;
  const s = isolateSide(member, 'start', nodes, members, reactionResult);
  const e = isolateSide(member, 'end', nodes, members, reactionResult);
  if (s.nodes.length !== e.nodes.length) {
    return s.nodes.length <= e.nodes.length ? 'start' : 'end';
  }
  return 'start';
}

/**
 * Compute internal forces N(z), Q(z), M_canon(z) and KaTeX derivation for a member section cut.
 */
export function computeMemberSection(member, index, nodes, members, reactionResult, overrideKeepSide) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const geom = memberGeometry(member, nodeMap);
  if (!geom) return null;

  const keepSide = resolveKeepSide(member, nodes, members, reactionResult, overrideKeepSide);
  const s = keepSide === 'start' ? 1 : -1;
  const keepNode = keepSide === 'start' ? geom.u : geom.v;
  const cutEndNode = keepSide === 'start' ? geom.v : geom.u;

  const tCutX = s * geom.tx;
  const tCutY = s * geom.ty;
  const nCutX = s * geom.nx;
  const nCutY = s * geom.ny;

  const isolated = isolateSide(member, keepSide, nodes, members, reactionResult);
  const activeHingeSet = new Set((reactionResult.activeHinges || []).map((h) => h.node.id));

  // Collect all discrete force/moment items on the kept side (for both numeric poly and symbolic KaTeX)
  const items = [];

  for (const n of isolated.nodes) {
    // Support reactions at n
    if (!isolated.isLoopCut || !activeHingeSet.has(n.id)) {
      const nodeReactions = (reactionResult.reactions || []).filter((r) => r.nodeId === n.id);
      for (const r of nodeReactions) {
        if (Math.abs(r.value) < 1e-8) continue;
        items.push({
          sym: r.tex,
          symSigned: true,
          isReaction: true,
          x: n.x,
          y: n.y,
          fx: r.value * r.fx,
          fy: r.value * r.fy,
          m: r.value * r.m,
          unitFx: r.fx,
          unitFy: r.fy,
          unitM: r.m,
          val: r.value
        });
      }
      // Nodal external loads
      const nl = n.nodalLoad || {};
      if (Math.abs(nl.fx || 0) > 1e-8 || Math.abs(nl.fy || 0) > 1e-8 || Math.abs(nl.m || 0) > 1e-8) {
        items.push({
          sym: null,
          x: n.x,
          y: n.y,
          fx: nl.fx || 0,
          fy: nl.fy || 0,
          m: nl.m || 0
        });
      }
    }
  }

  // Cut boundary hinge forces if closed-loop cut
  for (const ch of isolated.cutHinges) {
    if (Math.abs(ch.hx) > 1e-8 || Math.abs(ch.vy) > 1e-8) {
      items.push({
        sym: null,
        x: ch.node.x,
        y: ch.node.y,
        fx: ch.hx,
        fy: ch.vy,
        m: 0
      });
    }
  }

  // Distributed loads on other members in the kept side
  for (const om of isolated.members) {
    const oGeom = memberGeometry(om, nodeMap);
    const dl = getMemberDistributedLoad(om, oGeom);
    if (!dl) continue;
    // Equivalent point force + moment offset if trapezoidal
    const exactMomAboutKeep = dl.momentAbout(keepNode.x, keepNode.y);
    const pointMomAboutKeep = (dl.cx - keepNode.x) * dl.fyTotal - (dl.cy - keepNode.y) * dl.fxTotal;
    items.push({
      sym: null,
      x: dl.cx,
      y: dl.cy,
      fx: dl.fxTotal,
      fy: dl.fyTotal,
      m: exactMomAboutKeep - pointMomAboutKeep
    });
  }

  // Accumulate polynomial coefficients [c0, c1, c2, c3]
  const N_poly = [0, 0, 0, 0];
  const Q_poly = [0, 0, 0, 0];
  const M_poly = [0, 0, 0, 0];

  for (const it of items) {
    const fDotT = it.fx * tCutX + it.fy * tCutY;
    const fDotN = it.fx * nCutX + it.fy * nCutY;
    N_poly[0] -= fDotT;
    Q_poly[0] -= fDotN;

    const dx = it.x - keepNode.x;
    const dy = it.y - keepNode.y;
    const mExt0 = dx * it.fy - dy * it.fx + it.m;
    const mExt1 = tCutY * it.fx - tCutX * it.fy; // = fDotN

    // M_canon = -s * M_ext
    M_poly[0] += -s * mExt0;
    M_poly[1] += -s * mExt1;
  }

  // Distributed load on the cut member itself
  const selfDl = getMemberDistributedLoad(member, geom);
  let selfLoadLocal = null;
  if (selfDl) {
    const qKeep = keepSide === 'start' ? selfDl.q1 : selfDl.q2;
    const qOther = keepSide === 'start' ? selfDl.q2 : selfDl.q1;
    const mq = (qOther - qKeep) / geom.L;
    const uDotT = selfDl.ux * tCutX + selfDl.uy * tCutY;
    const uDotN = selfDl.ux * nCutX + selfDl.uy * nCutY;

    N_poly[1] += -qKeep * uDotT;
    N_poly[2] += -0.5 * mq * uDotT;

    Q_poly[1] += -qKeep * uDotN;
    Q_poly[2] += -0.5 * mq * uDotN;

    // M_ext_q(z) = +(0.5*qKeep*z^2 + (1/6)*mq*z^3) * uDotN
    // M_canon_q(z) = -s * M_ext_q(z)
    M_poly[2] += -s * 0.5 * qKeep * uDotN;
    M_poly[3] += -s * (1 / 6) * mq * uDotN;

    selfLoadLocal = { qKeep, qOther, mq, uDotT, uDotN, isUniform: selfDl.isUniform };
  }

  // Clean floating point noise
  for (let i = 0; i < 4; i++) {
    N_poly[i] = cleanZero(N_poly[i], 1e-7);
    Q_poly[i] = cleanZero(Q_poly[i], 1e-7);
    M_poly[i] = cleanZero(M_poly[i], 1e-7);
  }

  const varName = `z_{${index}}`;
  const extrema = findMomentExtrema(M_poly, geom.L);

  const at0 = {
    N: evalPoly(N_poly, 0),
    Q: evalPoly(Q_poly, 0),
    M: evalPoly(M_poly, 0)
  };
  const atL = {
    N: evalPoly(N_poly, geom.L),
    Q: evalPoly(Q_poly, geom.L),
    M: evalPoly(M_poly, geom.L)
  };

  // Helper to evaluate M_canon, Q, N at parameter u in [0, 1] along start -> end
  const evalAtStartRatio = (uRatio) => {
    const z = keepSide === 'start' ? uRatio * geom.L : (1 - uRatio) * geom.L;
    return {
      N: evalPoly(N_poly, z),
      Q: evalPoly(Q_poly, z),
      M: evalPoly(M_poly, z)
    };
  };

  // Build symbolic + numeric KaTeX formulas
  const katex = buildSectionKaTeX({
    index,
    varName,
    L: geom.L,
    s,
    keepNode,
    cutEndNode,
    tCutX,
    tCutY,
    nCutX,
    nCutY,
    items,
    selfLoadLocal,
    N_poly,
    Q_poly,
    M_poly,
    extrema,
    at0,
    atL
  });

  return {
    index,
    memberId: member.id,
    label: `${member.startNodeId}${member.endNodeId}`,
    L: geom.L,
    geom,
    keepSide,
    keepNode,
    cutEndNode,
    s,
    tCutX,
    tCutY,
    nCutX,
    nCutY,
    isolated,
    selfLoadLocal,
    N_poly,
    Q_poly,
    M_poly,
    extrema,
    at0,
    atL,
    evalAtStartRatio,
    katex
  };
}

function buildSectionKaTeX({
  index,
  varName,
  L,
  s,
  keepNode,
  cutEndNode,
  tCutX,
  tCutY,
  nCutX,
  nCutY,
  items,
  selfLoadLocal,
  N_poly,
  Q_poly,
  M_poly,
  extrema,
  at0,
  atL
}) {
  const N_str = polyToKaTeX(N_poly, varName);
  const Q_str = polyToKaTeX(Q_poly, varName);
  const M_str = polyToKaTeX(M_poly, varName);

  // Build pedagogical symbolic line for N, Q, M when reactions are present
  const symN = [];
  const symQ = [];
  const symM = [];

  const pushSym = (arr, coef, sym) => {
    if (Math.abs(coef) < 1e-6) return;
    const absC = Math.abs(coef);
    const body = Math.abs(absC - 1) < 1e-6 ? sym : `${fmtTex(absC)} \\cdot ${sym}`;
    arr.push((arr.length === 0 ? (coef < 0 ? '-' : '') : (coef < 0 ? ' - ' : ' + ')) + body);
  };

  for (const it of items) {
    if (it.isReaction) {
      const unitT = it.unitFx * tCutX + it.unitFy * tCutY;
      const unitN = it.unitFx * nCutX + it.unitFy * nCutY;
      pushSym(symN, -unitT, it.sym);
      pushSym(symQ, -unitN, it.sym);

      const dx = it.x - keepNode.x;
      const dy = it.y - keepNode.y;
      const uExt0 = dx * it.unitFy - dy * it.unitFx + it.unitM;
      const uExt1 = tCutY * it.unitFx - tCutX * it.unitFy;
      pushSym(symM, -s * uExt0, it.sym);
      pushSym(symM, -s * uExt1, `${it.sym} \\cdot ${varName}`);
    } else {
      const fDotT = it.fx * tCutX + it.fy * tCutY;
      const fDotN = it.fx * nCutX + it.fy * nCutY;
      if (Math.abs(fDotT) > 1e-6) pushSym(symN, -fDotT, '');
      if (Math.abs(fDotN) > 1e-6) pushSym(symQ, -fDotN, '');
      // Fix empty sym body for numeric constants
      const cleanLast = (arr, val) => {
        if (Math.abs(val) < 1e-6) return;
        const absV = Math.abs(val);
        arr.pop();
        arr.push((arr.length === 0 ? (val < 0 ? '-' : '') : (val < 0 ? ' - ' : ' + ')) + fmtTex(absV));
      };
      if (Math.abs(fDotT) > 1e-6) cleanLast(symN, -fDotT);
      if (Math.abs(fDotN) > 1e-6) cleanLast(symQ, -fDotN);

      const dx = it.x - keepNode.x;
      const dy = it.y - keepNode.y;
      const m0 = -s * (dx * it.fy - dy * it.fx + it.m);
      const m1 = -s * (tCutY * it.fx - tCutX * it.fy);
      if (Math.abs(m0) > 1e-6) {
        symM.push((symM.length === 0 ? (m0 < 0 ? '-' : '') : (m0 < 0 ? ' - ' : ' + ')) + fmtTex(Math.abs(m0)));
      }
      if (Math.abs(m1) > 1e-6) {
        const absM1 = Math.abs(m1);
        const body = Math.abs(absM1 - 1) < 1e-6 ? varName : `${fmtTex(absM1)}${varName}`;
        symM.push((symM.length === 0 ? (m1 < 0 ? '-' : '') : (m1 < 0 ? ' - ' : ' + ')) + body);
      }
    }
  }

  if (selfLoadLocal) {
    const { qKeep, mq, uDotT, uDotN, isUniform } = selfLoadLocal;
    if (isUniform) {
      if (Math.abs(qKeep * uDotT) > 1e-6) {
        const c = -qKeep * uDotT;
        const body = `${fmtTex(Math.abs(uDotT) === 1 ? '' : Math.abs(uDotT))} q \\cdot ${varName}`.trim();
        symN.push((symN.length === 0 ? (c < 0 ? '-' : '') : (c < 0 ? ' - ' : ' + ')) + (Math.abs(Math.abs(uDotT) - 1) < 1e-6 ? `q ${varName}` : `${fmtTex(Math.abs(uDotT))}q ${varName}`));
      }
      if (Math.abs(qKeep * uDotN) > 1e-6) {
        const c = -qKeep * uDotN;
        symQ.push((symQ.length === 0 ? (c < 0 ? '-' : '') : (c < 0 ? ' - ' : ' + ')) + (Math.abs(Math.abs(uDotN) - 1) < 1e-6 ? `q ${varName}` : `${fmtTex(Math.abs(uDotN))}q ${varName}`));
        const mc = -s * 0.5 * qKeep * uDotN;
        symM.push((symM.length === 0 ? (mc < 0 ? '-' : '') : (mc < 0 ? ' - ' : ' + ')) + (Math.abs(Math.abs(uDotN) - 1) < 1e-6 ? `q \\frac{${varName}^2}{2}` : `${fmtTex(Math.abs(uDotN))}q \\frac{${varName}^2}{2}`));
      }
    } else {
      // Trapezoidal / triangular self load -> show direct polynomial
      if (Math.abs(N_poly[1]) > 1e-6 || Math.abs(N_poly[2]) > 1e-6) {
        // Fallback cleanly to numeric poly
        symN.length = 0;
      }
      if (Math.abs(Q_poly[1]) > 1e-6 || Math.abs(Q_poly[2]) > 1e-6) {
        symQ.length = 0;
      }
      if (Math.abs(M_poly[2]) > 1e-6 || Math.abs(M_poly[3]) > 1e-6) {
        symM.length = 0;
      }
    }
  }

  const hasSymN = symN.length > 0 && symN.join('') !== N_str && items.some((i) => i.isReaction);
  const hasSymQ = symQ.length > 0 && symQ.join('') !== Q_str && items.some((i) => i.isReaction);
  const hasSymM = symM.length > 0 && symM.join('') !== M_str && items.some((i) => i.isReaction);

  // Axis labels depending on member orientation
  const isHoriz = Math.abs(tCutY) < 0.05;
  const isVert = Math.abs(tCutX) < 0.05;
  const sumNLabel = isVert ? '\\sum Y = 0' : isHoriz ? '\\sum X = 0' : `\\sum F_{t} = 0`;
  const sumQLabel = isVert ? '\\sum X = 0' : isHoriz ? '\\sum Y = 0' : `\\sum F_{n} = 0`;

  const nLine = `${sumNLabel} \\rightarrow N_{${index}} = ${hasSymN ? `${symN.join('')} = ` : ''}\\mathbf{${N_str}} \\; (\\text{kN})`;
  const qLine = `${sumQLabel} \\rightarrow Q_{${index}} = ${hasSymQ ? `${symQ.join('')} = ` : ''}\\mathbf{${Q_str}} \\; (\\text{kN})`;
  const mLine = `\\sum M_{O_${index}} = 0 \\rightarrow M_{${index}} = ${hasSymM ? `${symM.join('')} = ` : ''}\\mathbf{${M_str}} \\; (\\text{kN.m})`;

  const eqSystem = `\\begin{cases} ${nLine} \\\\ ${qLine} \\\\ ${mLine} \\end{cases}`;

  const dM_poly = [M_poly[1] || 0, 2 * (M_poly[2] || 0), 3 * (M_poly[3] || 0)];
  const dMStr = polyToKaTeX(dM_poly, varName);

  const extremumLines = extrema.map((ex) => {
    return `\\text{Cực trị: } \\frac{dM_{${index}}}{d${varName}} = ${dMStr} = 0 \\Rightarrow ${varName} = ${fmtTex(ex.z)}\\text{ m} \\in [0; ${fmtTex(L)}] \\\\ \\longrightarrow \\mathbf{M_{${index}}^{ct} = ${fmtTex(ex.val)}\\text{ kN.m}}`;
  });

  const eval0Tex = `\\text{Với } ${varName} = 0 \\; (${keepNode.id}) \\rightarrow \\begin{cases} N_{${index}} = ${fmtTex(at0.N)}\\text{ kN}, \\; Q_{${index}} = ${fmtTex(at0.Q)}\\text{ kN} \\\\ M_{${index}} = ${fmtTex(at0.M)}\\text{ kN.m} \\end{cases}`;
  const evalLTex = `\\text{Với } ${varName} = ${fmtTex(L)}\\text{ m} \\; (${cutEndNode.id}) \\rightarrow \\begin{cases} N_{${index}} = ${fmtTex(atL.N)}\\text{ kN}, \\; Q_{${index}} = ${fmtTex(atL.Q)}\\text{ kN} \\\\ M_{${index}} = ${fmtTex(atL.M)}\\text{ kN.m} \\end{cases}`;

  return {
    eqSystem,
    extremumLines,
    eval0Tex,
    evalLTex
  };
}
