import { cleanZero, fmtTex, solveLinearSystem } from './math.js';
import { getMemberDistributedLoad, getNodeSupportUnknowns, memberGeometry } from './modelUtils.js';

/**
 * Decompose structure into rigid components separated at internal hinge nodes.
 * Each member belongs to exactly one rigid component.
 */
export function buildRigidComponents(nodes, members) {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const activeMembers = members.filter((m) => memberGeometry(m, nodeMap) !== null);

  // Build member-to-member adjacency ONLY through non-hinge nodes
  const nodeToMembers = new Map();
  for (const n of nodes) nodeToMembers.set(n.id, []);
  for (const m of activeMembers) {
    nodeToMembers.get(m.startNodeId)?.push(m);
    nodeToMembers.get(m.endNodeId)?.push(m);
  }

  const visitedMember = new Set();
  const components = [];

  for (const m of activeMembers) {
    if (visitedMember.has(m.id)) continue;
    const compMembers = [];
    const compNodeIds = new Set();
    const queue = [m];
    visitedMember.add(m.id);

    while (queue.length > 0) {
      const cur = queue.shift();
      compMembers.push(cur);
      compNodeIds.add(cur.startNodeId);
      compNodeIds.add(cur.endNodeId);

      for (const nid of [cur.startNodeId, cur.endNodeId]) {
        const node = nodeMap.get(nid);
        // Only propagate through non-hinge nodes
        if (node && !node.hasInternalHinge) {
          for (const nb of nodeToMembers.get(nid) || []) {
            if (!visitedMember.has(nb.id)) {
              visitedMember.add(nb.id);
              queue.push(nb);
            }
          }
        }
      }
    }

    components.push({
      id: components.length + 1,
      members: compMembers,
      nodeIds: compNodeIds,
      hingeNodeIds: [...compNodeIds].filter((nid) => nodeMap.get(nid)?.hasInternalHinge)
    });
  }

  // Active hinge nodes: nodes marked hasInternalHinge that touch >= 2 rigid components
  const hingeNodeComps = new Map();
  for (const comp of components) {
    for (const hid of comp.hingeNodeIds) {
      if (!hingeNodeComps.has(hid)) hingeNodeComps.set(hid, []);
      hingeNodeComps.get(hid).push(comp);
    }
  }
  const activeHinges = [];
  for (const [hid, comps] of hingeNodeComps.entries()) {
    if (comps.length >= 2) {
      activeHinges.push({ node: nodeMap.get(hid), comps });
    }
  }

  return { nodeMap, activeMembers, components, activeHinges };
}

/**
 * Solve external reactions (and internal hinge forces if present) for any frame or beam.
 * Also attempts topological subsystem decomposition (like Hệ (1), Hệ (2)...) for KaTeX display.
 */
export function solveStructureReactions(nodes, members) {
  const { nodeMap, activeMembers, components, activeHinges } = buildRigidComponents(nodes, members);

  if (nodes.length < 2 || activeMembers.length < 1) {
    return {
      ok: false,
      reason: 'Khung cần ít nhất 2 nút và 1 thanh.',
      reactionCount: 0,
      equationCount: 3,
      components,
      activeHinges
    };
  }

  // Check if all nodes are connected to at least one member
  const connectedNodeIds = new Set();
  for (const m of activeMembers) {
    connectedNodeIds.add(m.startNodeId);
    connectedNodeIds.add(m.endNodeId);
  }
  if (connectedNodeIds.size !== nodes.length) {
    return {
      ok: false,
      reason: 'Có nút rời chưa được nối vào hệ thanh.',
      reactionCount: 0,
      equationCount: 3,
      components,
      activeHinges
    };
  }

  // Gather external support unknowns
  const supportUnknowns = [];
  for (const n of nodes) {
    supportUnknowns.push(...getNodeSupportUnknowns(n));
  }

  const activeHingeSet = new Set(activeHinges.map((h) => h.node.id));

  // Map non-hinge node -> single owning rigid component; hinge nodes connect to pin equations
  const nodeOwnerComp = new Map();
  for (const comp of components) {
    for (const nid of comp.nodeIds) {
      if (!activeHingeSet.has(nid)) {
        nodeOwnerComp.set(nid, comp);
      }
    }
  }

  // Count internal hinge coupling unknowns: each (hinge, comp) pair has (Hx, Hy) exerted BY comp ON pin
  const hingeCouplings = [];
  for (const h of activeHinges) {
    for (const comp of h.comps) {
      hingeCouplings.push({
        hingeId: h.node.id,
        hingeNode: h.node,
        compId: comp.id,
        comp
      });
    }
  }

  const numSupport = supportUnknowns.length;
  const numExtEq = 3 * components.length + 2 * activeHinges.length - 2 * hingeCouplings.length;

  if (numSupport !== numExtEq) {
    return {
      ok: false,
      reason: `Số ẩn phản lực = ${numSupport}, Số phương trình cân bằng = ${numExtEq}.`,
      reactionCount: numSupport,
      equationCount: numExtEq,
      components,
      activeHinges
    };
  }

  // Build full linear system A * unknowns = b
  // Unknown ordering: [supportUnknowns..., (Hx_{h,c}, Hy_{h,c}) for each hingeCoupling]
  const totalUnknowns = numSupport + 2 * hingeCouplings.length;
  const totalEquations = 3 * components.length + 2 * activeHinges.length;

  if (totalUnknowns !== totalEquations) {
    return {
      ok: false,
      reason: `Số ẩn (${totalUnknowns}) ≠ Số phương trình (${totalEquations}).`,
      reactionCount: numSupport,
      equationCount: numExtEq,
      components,
      activeHinges
    };
  }

  const A = Array.from({ length: totalEquations }, () => new Array(totalUnknowns).fill(0));
  const b = new Array(totalEquations).fill(0);

  // Component moment centers: first supported node in component, else first node in component
  const compRefNode = new Map();
  for (const comp of components) {
    const sortedIds = [...comp.nodeIds].sort();
    const withSup = sortedIds.find((id) => (nodeMap.get(id)?.support ? true : false));
    compRefNode.set(comp.id, nodeMap.get(withSup || sortedIds[0]));
  }

  const compRowBase = new Map();
  components.forEach((comp, idx) => compRowBase.set(comp.id, idx * 3));

  const hingeRowBase = new Map();
  activeHinges.forEach((h, idx) => hingeRowBase.set(h.node.id, 3 * components.length + idx * 2));

  // 1. Add external support unknowns into owning component OR hinge pin equations
  supportUnknowns.forEach((unk, colIdx) => {
    const node = nodeMap.get(unk.nodeId);
    if (activeHingeSet.has(unk.nodeId)) {
      const r = hingeRowBase.get(unk.nodeId);
      A[r][colIdx] += unk.fx;
      A[r + 1][colIdx] += unk.fy;
    } else {
      const comp = nodeOwnerComp.get(unk.nodeId);
      if (comp) {
        const r = compRowBase.get(comp.id);
        const ref = compRefNode.get(comp.id);
        A[r][colIdx] += unk.fx;
        A[r + 1][colIdx] += unk.fy;
        A[r + 2][colIdx] += unk.m + (node.x - ref.x) * unk.fy - (node.y - ref.y) * unk.fx;
      }
    }
  });

  // 2. Add internal hinge force couplings:
  // Variable H_{h,c}, V_{h,c} = force exerted BY pin h ON component c!
  // So on component c: +H_{h,c}, +V_{h,c}, + moment about ref_c.
  // On pin h: -H_{h,c}, -V_{h,c}.
  hingeCouplings.forEach((hc, idx) => {
    const colH = numSupport + idx * 2;
    const colV = colH + 1;
    const rc = compRowBase.get(hc.compId);
    const ref = compRefNode.get(hc.compId);
    A[rc][colH] += 1;
    A[rc + 1][colV] += 1;
    A[rc + 2][colH] += -(hc.hingeNode.y - ref.y);
    A[rc + 2][colV] += hc.hingeNode.x - ref.x;

    const rh = hingeRowBase.get(hc.hingeId);
    A[rh][colH] -= 1;
    A[rh + 1][colV] -= 1;
  });

  // 3. Move known external loads (nodal & distributed) to RHS b (A*x = -loads)
  for (const n of nodes) {
    const { fx = 0, fy = 0, m = 0 } = n.nodalLoad || {};
    if (Math.abs(fx) < 1e-12 && Math.abs(fy) < 1e-12 && Math.abs(m) < 1e-12) continue;
    if (activeHingeSet.has(n.id)) {
      const rh = hingeRowBase.get(n.id);
      b[rh] -= fx;
      b[rh + 1] -= fy;
      // Note: external moment applied directly on an internal hinge node has nowhere rigid to go unless attached to a branch;
      // if attached to first component, include there if needed.
    } else {
      const comp = nodeOwnerComp.get(n.id);
      if (comp) {
        const rc = compRowBase.get(comp.id);
        const ref = compRefNode.get(comp.id);
        b[rc] -= fx;
        b[rc + 1] -= fy;
        b[rc + 2] -= m + (n.x - ref.x) * fy - (n.y - ref.y) * fx;
      }
    }
  }

  for (const comp of components) {
    const rc = compRowBase.get(comp.id);
    const ref = compRefNode.get(comp.id);
    for (const mem of comp.members) {
      const geom = memberGeometry(mem, nodeMap);
      const dl = getMemberDistributedLoad(mem, geom);
      if (!dl) continue;
      b[rc] -= dl.fxTotal;
      b[rc + 1] -= dl.fyTotal;
      b[rc + 2] -= dl.momentAbout(ref.x, ref.y);
    }
  }

  const solved = solveLinearSystem(A, b);
  if (!solved.ok) {
    return {
      ok: false,
      reason: 'Hệ kết cấu biến hình hoặc liên kết không hợp lệ (ma trận cân bằng suy biến).',
      reactionCount: numSupport,
      equationCount: numExtEq,
      components,
      activeHinges
    };
  }

  // Extract results
  const reactions = supportUnknowns.map((u, idx) => ({
    ...u,
    value: cleanZero(solved.x[idx], 1e-7)
  }));

  const hingeForcesOnComp = new Map(); // key `${hingeId}:${compId}` -> { hx, vy }
  hingeCouplings.forEach((hc, idx) => {
    const hx = cleanZero(solved.x[numSupport + idx * 2], 1e-7);
    const vy = cleanZero(solved.x[numSupport + idx * 2 + 1], 1e-7);
    hingeForcesOnComp.set(`${hc.hingeId}:${hc.compId}`, { hx, vy });
  });

  // Build reaction vectors per node
  const nodeReactionVectors = new Map();
  for (const r of reactions) {
    if (!nodeReactionVectors.has(r.nodeId)) {
      nodeReactionVectors.set(r.nodeId, { fx: 0, fy: 0, m: 0 });
    }
    const acc = nodeReactionVectors.get(r.nodeId);
    acc.fx += r.value * r.fx;
    acc.fy += r.value * r.fy;
    acc.m += r.value * r.m;
  }

  // Build KaTeX equilibrium equations for global or subsystem display
  const subsystemSteps = buildSubsystemExplanations({
    nodes,
    nodeMap,
    components,
    activeHinges,
    activeHingeSet,
    reactions,
    hingeForcesOnComp,
    compRefNode
  });

  return {
    ok: true,
    reactionCount: numSupport,
    equationCount: numExtEq,
    reactions,
    nodeReactionVectors,
    hingeForcesOnComp,
    components,
    activeHinges,
    subsystemSteps
  };
}

/**
 * Generates clean KaTeX equilibrium equations either for a single rigid system
 * or decomposed subsystems (Hệ (1), Hệ (2)...) when internal hinges exist.
 */
function buildSubsystemExplanations({
  nodes,
  nodeMap,
  components,
  activeHinges,
  activeHingeSet,
  reactions,
  hingeForcesOnComp,
  compRefNode
}) {
  if (components.length === 1) {
    const comp = components[0];
    const ref = compRefNode.get(comp.id);
    return [
      buildSingleComponentEquations({
        title: null,
        comp,
        ref,
        nodes,
        nodeMap,
        reactions,
        extraHingeTerms: []
      })
    ];
  }

  // Topological peel of leaf components (each leaf has <= 3 unknown reactions + 1 hinge)
  const compList = components.map((c) => ({ ...c }));
  const solvedComps = new Set();
  const steps = [];

  // Map hinge -> list of touching compIds
  const hingeToCompIds = new Map();
  for (const h of activeHinges) {
    hingeToCompIds.set(h.node.id, h.comps.map((c) => c.id));
  }

  // Order components from leaves inward (Hệ phụ -> Hệ chính)
  const ordered = [];
  while (ordered.length < compList.length) {
    let picked = null;
    for (const c of compList) {
      if (solvedComps.has(c.id)) continue;
      const unsolvedHinges = c.hingeNodeIds.filter((hid) => {
        const others = (hingeToCompIds.get(hid) || []).filter((cid) => cid !== c.id && !solvedComps.has(cid));
        return others.length > 0;
      });
      if (unsolvedHinges.length <= 1) {
        picked = { comp: c, parentHingeId: unsolvedHinges[0] || null };
        break;
      }
    }
    if (!picked) {
      // Fallback (e.g. 3-hinged arch where 2 components share 1 hinge and each has 2 reactions): add remaining
      for (const c of compList) {
        if (!solvedComps.has(c.id)) {
          ordered.push({ comp: c, parentHingeId: null, isCoupled: true });
          solvedComps.add(c.id);
        }
      }
      break;
    }
    solvedComps.add(picked.comp.id);
    ordered.push(picked);
  }

  ordered.forEach((item, idx) => {
    const c = item.comp;
    const ref = item.parentHingeId ? nodeMap.get(item.parentHingeId) : compRefNode.get(c.id);
    const compNodes = [...c.nodeIds].map((id) => nodeMap.get(id));
    const compReactions = reactions.filter((r) => c.nodeIds.has(r.nodeId) && !activeHingeSet.has(r.nodeId));
    const extraHingeTerms = c.hingeNodeIds.map((hid) => {
      const hNode = nodeMap.get(hid);
      const val = hingeForcesOnComp.get(`${hid}:${c.id}`) || { hx: 0, vy: 0 };
      return {
        node: hNode,
        hx: val.hx,
        vy: val.vy,
        isKnownFromChild: hid !== item.parentHingeId && !item.isCoupled
      };
    });

    const roleLabel = item.parentHingeId ? 'Hệ phụ' : 'Hệ chính';
    const memList = c.members.map((m) => `${m.startNodeId}${m.endNodeId}`).join(', ');
    steps.push(
      buildSingleComponentEquations({
        title: `Hệ (${idx + 1}) (${roleLabel}) — Thanh ${memList}`,
        comp: c,
        ref,
        nodes: compNodes,
        nodeMap,
        reactions: compReactions,
        extraHingeTerms,
        excludeHingeIds: activeHingeSet
      })
    );
  });

  return steps;
}

function buildSingleComponentEquations({
  title,
  comp,
  ref,
  nodes,
  nodeMap,
  reactions,
  extraHingeTerms,
  excludeHingeIds = new Set()
}) {
  const sumXTerms = [];
  const sumYTerms = [];
  const sumMTerms = [];

  const pushSignedTerm = (arr, coef, sym) => {
    if (Math.abs(coef) < 1e-7) return;
    const absC = Math.abs(coef);
    const isOne = Math.abs(absC - 1) < 1e-7;
    const body = sym ? (isOne ? sym : `${fmtTex(absC)} \\cdot ${sym}`) : fmtTex(absC);
    if (arr.length === 0) {
      arr.push(coef < 0 ? `-${body}` : body);
    } else {
      arr.push(coef < 0 ? `- ${body}` : `+ ${body}`);
    }
  };

  // Reaction unknowns
  for (const r of reactions) {
    const node = nodeMap.get(r.nodeId);
    pushSignedTerm(sumXTerms, r.fx, r.tex);
    pushSignedTerm(sumYTerms, r.fy, r.tex);
    const momArm = r.m + (node.x - ref.x) * r.fy - (node.y - ref.y) * r.fx;
    pushSignedTerm(sumMTerms, momArm, r.tex);
  }

  // Internal hinge forces acting on this component
  for (const ht of extraHingeTerms) {
    const hId = ht.node.id;
    const dx = ht.node.x - ref.x;
    const dy = ht.node.y - ref.y;
    if (ht.isKnownFromChild) {
      pushSignedTerm(sumXTerms, ht.hx, null);
      pushSignedTerm(sumYTerms, ht.vy, null);
      pushSignedTerm(sumMTerms, dx * ht.vy - dy * ht.hx, null);
    } else {
      pushSignedTerm(sumXTerms, 1, `H_{${hId}}`);
      pushSignedTerm(sumYTerms, 1, `V_{${hId}}`);
      pushSignedTerm(sumMTerms, -dy, `H_{${hId}}`);
      pushSignedTerm(sumMTerms, dx, `V_{${hId}}`);
    }
  }

  // Nodal loads
  for (const n of nodes) {
    if (excludeHingeIds.has(n.id)) continue;
    const { fx = 0, fy = 0, m = 0 } = n.nodalLoad || {};
    pushSignedTerm(sumXTerms, fx, null);
    pushSignedTerm(sumYTerms, fy, null);
    const dx = n.x - ref.x;
    const dy = n.y - ref.y;
    if (Math.abs(m) > 1e-7) pushSignedTerm(sumMTerms, m, null);
    if (Math.abs(dx * fy) > 1e-7) {
      const sign = dx * fy < 0 ? '-' : '+';
      const str = `${fmtTex(Math.abs(fy))} \\cdot ${fmtTex(Math.abs(dx))}`;
      sumMTerms.push(sumMTerms.length === 0 ? (sign === '-' ? `-${str}` : str) : `${sign} ${str}`);
    }
    if (Math.abs(-dy * fx) > 1e-7) {
      const val = -dy * fx;
      const sign = val < 0 ? '-' : '+';
      const str = `${fmtTex(Math.abs(fx))} \\cdot ${fmtTex(Math.abs(dy))}`;
      sumMTerms.push(sumMTerms.length === 0 ? (sign === '-' ? `-${str}` : str) : `${sign} ${str}`);
    }
  }

  // Distributed loads on component members
  for (const mem of comp.members) {
    const geom = memberGeometry(mem, nodeMap);
    const dl = getMemberDistributedLoad(mem, geom);
    if (!dl) continue;
    pushSignedTerm(sumXTerms, dl.fxTotal, null);
    pushSignedTerm(sumYTerms, dl.fyTotal, null);
    const momVal = dl.momentAbout(ref.x, ref.y);
    if (Math.abs(momVal) > 1e-7) {
      const sign = momVal < 0 ? '-' : '+';
      if (dl.isUniform) {
        // Show resultant * lever arm nicely when possible
        const dist = Math.abs(momVal) / Math.abs(dl.totalMag);
        const str = `${fmtTex(Math.abs(dl.totalMag))} \\cdot ${fmtTex(dist)}`;
        sumMTerms.push(sumMTerms.length === 0 ? (sign === '-' ? `-${str}` : str) : `${sign} ${str}`);
      } else {
        pushSignedTerm(sumMTerms, momVal, null);
      }
    }
  }

  const eqX = `\\sum X = ${sumXTerms.length ? sumXTerms.join(' ') : '0'} = 0`;
  const eqY = `\\sum Y = ${sumYTerms.length ? sumYTerms.join(' ') : '0'} = 0`;
  const eqM = `\\sum M_{${ref.id}} = ${sumMTerms.length ? sumMTerms.join(' ') : '0'} = 0`;

  const resultLines = reactions.map((r) => {
    let dirHint = '';
    if (r.kind === 'moment') {
      dirHint = r.value >= 0 ? '(\\circlearrowleft)' : '(\\circlearrowright)';
    } else if (Math.abs(r.fy) > 0.99) {
      dirHint = r.value >= 0 ? '(\\uparrow)' : '(\\downarrow)';
    } else if (Math.abs(r.fx) > 0.99) {
      const effFx = r.value * r.fx;
      dirHint = effFx >= 0 ? '(\\rightarrow)' : '(\\leftarrow)';
    } else {
      dirHint = `(\\perp \\text{ gối } ${fmtTex(r.angleDeg || 0)}^\\circ)`;
    }
    if (r.nodeId && nodeMap.get(r.nodeId)?.support?.angleDeg) {
      const ang = nodeMap.get(r.nodeId).support.angleDeg;
      if (Math.abs(ang) > 1e-6) {
        dirHint = `(\\perp \\text{ gối } ${fmtTex(ang)}^\\circ)`;
      }
    }
    const unit = r.kind === 'moment' ? '\\text{ kN.m}' : '\\text{ kN}';
    return `${r.tex} = ${fmtTex(r.value)}${unit} \\; ${dirHint}`;
  });

  // Include hinge force summary if this is a subsystem with an unknown parent hinge
  for (const ht of extraHingeTerms) {
    if (!ht.isKnownFromChild) {
      resultLines.push(`H_{${ht.node.id}} = ${fmtTex(ht.hx)}\\text{ kN},\\; V_{${ht.node.id}} = ${fmtTex(ht.vy)}\\text{ kN}`);
    }
  }

  return {
    title,
    refNodeId: ref.id,
    eqX,
    eqY,
    eqM,
    resultLines
  };
}
