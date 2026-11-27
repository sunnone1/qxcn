/**
 * Unit test fixtures (used exclusively by automated tests, never shipped in UI).
 */
export const FRAME_FIXTURES = [
  {
    id: 'portal_simple',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 0, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 20, fy: 0, m: 0 } },
      { id: 'C', x: 6, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'D', x: 6, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 10, qEnd: 10, direction: 'perp_down' } },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null }
    ]
  },
  {
    id: 'l_frame_chkc',
    nodes: [
      { id: 'A', x: 0, y: 4, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 4, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 8, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'D', x: 8, y: 2, support: null, hasInternalHinge: false, nodalLoad: { fx: 8, fy: 0, m: 0 } },
      { id: 'E', x: 8, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 20, qEnd: 20, direction: 'perp_down' } },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null },
      { id: 'DE', startNodeId: 'D', endNodeId: 'E', distributedLoad: null }
    ]
  },
  {
    id: 'compound_hinge_frame',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 0, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 16, fy: 0, m: 0 } },
      { id: 'C', x: 5, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'D', x: 5, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'E', x: 7, y: 4, support: null, hasInternalHinge: true, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'F', x: 11, y: 4, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 12, qEnd: 12, direction: 'perp_down' } },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null },
      { id: 'CE', startNodeId: 'C', endNodeId: 'E', distributedLoad: { q: 12, qEnd: 12, direction: 'perp_down' } },
      { id: 'EF', startNodeId: 'E', endNodeId: 'F', distributedLoad: { q: 18, qEnd: 18, direction: 'perp_down' } }
    ]
  },
  {
    id: 'env_aerotank_wall',
    nodes: [
      { id: 'A', x: 0, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 4, y: 4, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: { q: 0, qEnd: 40.8, direction: 'global_x' } },
      { id: 'AC', startNodeId: 'A', endNodeId: 'C', distributedLoad: { q: 12, qEnd: 12, direction: 'perp_down' } }
    ]
  },
  {
    id: 'env_pipe_rack',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 0, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 10, fy: 0, m: 0 } },
      { id: 'D', x: 2, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: -18, m: 0 } },
      { id: 'E', x: 4, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: -14, m: 0 } },
      { id: 'C', x: 6, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'F', x: 6, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: null },
      { id: 'BD', startNodeId: 'B', endNodeId: 'D', distributedLoad: { q: 3.5, qEnd: 3.5, direction: 'global_y' } },
      { id: 'DE', startNodeId: 'D', endNodeId: 'E', distributedLoad: { q: 3.5, qEnd: 3.5, direction: 'global_y' } },
      { id: 'EC', startNodeId: 'E', endNodeId: 'C', distributedLoad: { q: 3.5, qEnd: 3.5, direction: 'global_y' } },
      { id: 'CF', startNodeId: 'C', endNodeId: 'F', distributedLoad: null }
    ]
  },
  {
    id: 'env_3hinge_roof',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 0, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 4, y: 6, support: null, hasInternalHinge: true, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'D', x: 8, y: 4, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'E', x: 8, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: { q: 5, qEnd: 5, direction: 'global_x' } },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 8, qEnd: 8, direction: 'global_y' } },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: { q: 8, qEnd: 8, direction: 'global_y' } },
      { id: 'DE', startNodeId: 'D', endNodeId: 'E', distributedLoad: null }
    ]
  }
];

export const BEAM_FIXTURES = [
  {
    id: 'beam_video3',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 5, y: 0, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 7, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'D', x: 8, y: 0, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: -10 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: { q: 10, qEnd: 10, direction: 'perp_down' } },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: null }
    ]
  },
  {
    id: 'beam_gerber',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'fixed', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 4, y: 0, support: null, hasInternalHinge: true, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 6, y: 0, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: -20, m: 0 } },
      { id: 'D', x: 9, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: { q: 10, qEnd: 10, direction: 'perp_down' } },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: null },
      { id: 'CD', startNodeId: 'C', endNodeId: 'D', distributedLoad: { q: 12, qEnd: 12, direction: 'perp_down' } }
    ]
  },
  {
    id: 'env_beam_hydrostatic',
    nodes: [
      { id: 'A', x: 0, y: 0, support: { type: 'pin', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'B', x: 3.5, y: 0, support: null, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } },
      { id: 'C', x: 6, y: 0, support: { type: 'roller_v', angleDeg: 0 }, hasInternalHinge: false, nodalLoad: { fx: 0, fy: 0, m: 0 } }
    ],
    members: [
      { id: 'AB', startNodeId: 'A', endNodeId: 'B', distributedLoad: { q: 0, qEnd: 35, direction: 'perp_down' } },
      { id: 'BC', startNodeId: 'B', endNodeId: 'C', distributedLoad: { q: 35, qEnd: 35, direction: 'perp_down' } }
    ]
  }
];
