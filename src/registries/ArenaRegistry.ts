export type ArenaSpec = ArenaDef;
export type ArenaBlockDef = ArenaBlockSpawn;

export interface ArenaBlockSpawn {
  id?: string;
  materialId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  isStatic?: boolean;
  isConveyor?: boolean;
  conveyorSpeed?: number;
  isSpringPad?: boolean;
  springImpulse?: number;
  isFloodgate?: boolean;
  floodgatePoolIndex?: number;
  isCoreCrystal?: boolean;
  coreTeamId?: number;
  teamId?: number;
}

export interface ArenaJointSpawn {
  blockIndexA: number; // -1 = static world anchor at (anchorWorldX, anchorWorldY)
  blockIndexB: number;
  jointType: 'bridge' | 'rope';
  anchorA: [number, number];
  anchorB: [number, number];
  restLength?: number;
  stiffness?: number;
  damping?: number;
  breakForce?: number;
  maxStretchM?: number;
}

export interface ArenaFluidSpawn {
  fluidType: 'water' | 'magma' | 'slime';
  x: number;
  y: number;
  width: number;
  height: number;
  floodgateCount?: number;
}

export interface ArenaWindSpawn {
  x: number;
  y: number;
  width: number;
  height: number;
  dirX: number;
  dirY: number;
  forceN: number;
}

export interface ArenaPropSpawn {
  propId: string;
  x: number;
  y: number;
}

export interface ArenaWeaponPedestal {
  weaponId: string;
  x: number;
  y: number;
}

export interface ArenaDef {
  id: string;
  displayName: string;
  biomeId: string;
  widthM: number;
  heightM: number;
  gravityY: number;
  killY: number;
  hasCeiling?: boolean;
  hasSideWalls?: boolean;
  spawnPoints: Array<[number, number]>;
  blocks: ArenaBlockSpawn[];
  joints: ArenaJointSpawn[];
  fluids: ArenaFluidSpawn[];
  winds: ArenaWindSpawn[];
  props: ArenaPropSpawn[];
  pedestals: ArenaWeaponPedestal[];
}

function buildClassicTimber(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    // Central steel core platform
    { materialId: 'steel_girder', x: 16.0, y: 14.5, width: 8.0, height: 1.0, isStatic: true },
    // Left & right 2-row pine wood bridge extensions
    { materialId: 'pine_wood', x: 9.0, y: 14.2, width: 5.5, height: 0.6, isStatic: true },
    { materialId: 'pine_wood', x: 23.0, y: 14.2, width: 5.5, height: 0.6, isStatic: true },
    // Elevated middle glass/wood canopy
    { materialId: 'steel_girder', x: 16.0, y: 9.8, width: 5.0, height: 0.45, isStatic: true },
    { materialId: 'tempered_glass', x: 13.7, y: 11.9, width: 0.4, height: 3.6, isStatic: false },
    { materialId: 'tempered_glass', x: 18.3, y: 11.9, width: 0.4, height: 3.6, isStatic: false },
    // Outer Nitro barrels
    { materialId: 'nitro_barrel', x: 6.8, y: 13.2, width: 0.9, height: 1.15, isStatic: false },
    { materialId: 'nitro_barrel', x: 25.2, y: 13.2, width: 0.9, height: 1.15, isStatic: false }
  ];
  // Flanking 7-tall unpinned crate stacks
  for (let i = 0; i < 7; i++) {
    blocks.push({ materialId: 'pine_wood', x: 10.6, y: 13.3 - i * 1.02, width: 1.0, height: 1.0, isStatic: false });
    blocks.push({ materialId: 'pine_wood', x: 21.4, y: 13.3 - i * 1.02, width: 1.0, height: 1.0, isStatic: false });
  }
  return {
    id: 'classic_timber',
    displayName: 'Classic Timber Platform',
    biomeId: 'dusk_teal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    spawnPoints: [
      [8.2, 11.5],
      [23.8, 11.5],
      [14.2, 7.8],
      [17.8, 7.8]
    ],
    blocks,
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'granite_boulder', x: 16.0, y: 8.4 }
    ],
    pedestals: [
      { weaponId: 'matter_staff', x: 16.0, y: 13.4 },
      { weaponId: 'l40_rail_sniper', x: 12.2, y: 13.4 },
      { weaponId: 'b88_bazooka', x: 19.8, y: 13.4 }
    ]
  };
}

function buildSuspensionBridge(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    // Left granite pier (index 0)
    { materialId: 'granite_stone', x: 4.5, y: 13.5, width: 6.0, height: 4.0, isStatic: true },
    // Right granite pier (index 1)
    { materialId: 'granite_stone', x: 35.5, y: 13.5, width: 6.0, height: 4.0, isStatic: true },
    // Upper stone side towers
    { materialId: 'granite_stone', x: 3.2, y: 9.8, width: 1.6, height: 3.2, isStatic: true },
    { materialId: 'granite_stone', x: 36.8, y: 9.8, width: 1.6, height: 3.2, isStatic: true }
  ];
  const joints: ArenaJointSpawn[] = [];
  const plankCount = 22;
  const startX = 7.8;
  const endX = 32.2;
  const stepX = (endX - startX) / plankCount;
  const baseIndex = blocks.length;

  for (let i = 0; i < plankCount; i++) {
    const px = startX + (i + 0.5) * stepX;
    const sag = Math.sin(((i + 0.5) / plankCount) * Math.PI) * 0.45;
    blocks.push({
      materialId: 'bridge_plank',
      x: px,
      y: 11.7 + sag,
      width: stepX * 0.94,
      height: 0.42,
      isStatic: false
    });
  }

  // Link left pier to plank 0
  joints.push({
    blockIndexA: 0,
    blockIndexB: baseIndex,
    jointType: 'bridge',
    anchorA: [3.0, -1.8],
    anchorB: [-stepX * 0.46, 0],
    breakForce: 320,
    maxStretchM: 1.2
  });
  for (let i = 0; i < plankCount - 1; i++) {
    joints.push({
      blockIndexA: baseIndex + i,
      blockIndexB: baseIndex + i + 1,
      jointType: 'bridge',
      anchorA: [stepX * 0.46, 0],
      anchorB: [-stepX * 0.46, 0],
      breakForce: 220,
      maxStretchM: 1.1
    });
  }
  // Link last plank to right pier
  joints.push({
    blockIndexA: baseIndex + plankCount - 1,
    blockIndexB: 1,
    jointType: 'bridge',
    anchorA: [stepX * 0.46, 0],
    anchorB: [-3.0, -1.8],
    breakForce: 320,
    maxStretchM: 1.2
  });

  // Overhead suspension cables to tower tops
  joints.push({
    blockIndexA: 2,
    blockIndexB: baseIndex + 5,
    jointType: 'rope',
    anchorA: [0.8, -1.2],
    anchorB: [0, -0.15],
    restLength: 6.2,
    breakForce: 220,
    maxStretchM: 8.5
  });
  joints.push({
    blockIndexA: 3,
    blockIndexB: baseIndex + plankCount - 6,
    jointType: 'rope',
    anchorA: [-0.8, -1.2],
    anchorB: [0, -0.15],
    restLength: 6.2,
    breakForce: 220,
    maxStretchM: 8.5
  });

  // Crates & nitro on bridge
  blocks.push({ materialId: 'pine_wood', x: 17.5, y: 10.9, width: 1.0, height: 1.0, isStatic: false });
  blocks.push({ materialId: 'nitro_barrel', x: 20.0, y: 10.9, width: 0.9, height: 1.15, isStatic: false });
  blocks.push({ materialId: 'pine_wood', x: 22.5, y: 10.9, width: 1.0, height: 1.0, isStatic: false });

  return {
    id: 'suspension_bridge',
    displayName: 'Suspension Bridge Canyon',
    biomeId: 'sunset_amber',
    widthM: 40,
    heightM: 22,
    gravityY: 24,
    killY: 23,
    spawnPoints: [
      [5.5, 9.8],
      [34.5, 9.8],
      [13.0, 9.5],
      [27.0, 9.5]
    ],
    blocks,
    joints,
    fluids: [],
    winds: [],
    props: [],
    pedestals: [
      { weaponId: 'grand_piano', x: 5.5, y: 11.0 },
      { weaponId: 'winch_harpoon', x: 34.5, y: 11.0 },
      { weaponId: 'thermite_torch', x: 20.0, y: 9.4 }
    ]
  };
}

function buildSteppedPyramid(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    { materialId: 'granite_stone', x: 16.0, y: 15.6, width: 24.0, height: 1.2, isStatic: true }
  ];
  // 6-layer Wood pyramid with inner Glass windows and buried core Nitro Barrel
  const baseY = 14.4;
  for (let row = 0; row < 6; row++) {
    const count = 7 - row;
    const startX = 16.0 - ((count - 1) * 1.05) / 2;
    for (let col = 0; col < count; col++) {
      const bx = startX + col * 1.05;
      const by = baseY - row * 1.02;
      if (row === 1 && col === 3) {
        blocks.push({ materialId: 'nitro_barrel', x: bx, y: by, width: 0.9, height: 1.0, isStatic: false });
      } else if ((row === 2 || row === 3) && (col === 1 || col === count - 2)) {
        blocks.push({ materialId: 'tempered_glass', x: bx, y: by, width: 1.0, height: 1.0, isStatic: false });
      } else {
        blocks.push({ materialId: 'pine_wood', x: bx, y: by, width: 1.0, height: 1.0, isStatic: false });
      }
    }
  }
  return {
    id: 'stepped_pyramid',
    displayName: 'Stepped Crate Pyramid',
    biomeId: 'dusk_teal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    spawnPoints: [
      [6.5, 13.0],
      [25.5, 13.0],
      [9.5, 13.0],
      [22.5, 13.0]
    ],
    blocks,
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'granite_boulder', x: 16.0, y: 8.2 }
    ],
    pedestals: [
      { weaponId: 'b88_bazooka', x: 6.2, y: 14.3 },
      { weaponId: 'prism_mirror_laser', x: 25.8, y: 14.3 },
      { weaponId: 'seismic_piledriver', x: 16.0, y: 7.5 }
    ]
  };
}

function buildPinballFoundry(): ArenaDef {
  return {
    id: 'pinball_foundry',
    displayName: 'Pinball Rubber Foundry',
    biomeId: 'foundry_charcoal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    hasSideWalls: true,
    hasCeiling: true,
    spawnPoints: [
      [8.0, 12.0],
      [24.0, 12.0],
      [14.0, 8.0],
      [18.0, 8.0]
    ],
    blocks: [
      // U-shape Steel base
      { materialId: 'steel_girder', x: 16.0, y: 16.2, width: 28.0, height: 1.0, isStatic: true },
      { materialId: 'steel_girder', x: 2.0, y: 9.0, width: 1.0, height: 14.0, isStatic: true },
      { materialId: 'steel_girder', x: 30.0, y: 9.0, width: 1.0, height: 14.0, isStatic: true },
      { materialId: 'steel_girder', x: 16.0, y: 1.4, width: 28.0, height: 1.0, isStatic: true },
      // 4 angled Vulcanized Rubber bumpers
      { materialId: 'rubber_bumper', x: 9.5, y: 11.2, width: 3.4, height: 0.7, angle: 0.42, isStatic: true },
      { materialId: 'rubber_bumper', x: 22.5, y: 11.2, width: 3.4, height: 0.7, angle: -0.42, isStatic: true },
      { materialId: 'rubber_bumper', x: 12.0, y: 6.2, width: 2.8, height: 0.7, angle: -0.35, isStatic: true },
      { materialId: 'rubber_bumper', x: 20.0, y: 6.2, width: 2.8, height: 0.7, angle: 0.35, isStatic: true },
      // Corner Spring Pads
      { materialId: 'spring_pad', x: 4.5, y: 15.4, width: 2.2, height: 0.5, isStatic: true, isSpringPad: true, springImpulse: 22.0 },
      { materialId: 'spring_pad', x: 27.5, y: 15.4, width: 2.2, height: 0.5, isStatic: true, isSpringPad: true, springImpulse: 22.0 },
      // Breakable glass center
      { materialId: 'tempered_glass', x: 16.0, y: 13.5, width: 1.6, height: 2.2, isStatic: false },
      { materialId: 'slime_cube', x: 16.0, y: 15.0, width: 1.4, height: 1.4, isStatic: false }
    ],
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'green_orb', x: 16.0, y: 5.0 }
    ],
    pedestals: [
      { weaponId: 'green_orb', x: 11.0, y: 15.0 },
      { weaponId: 'ricochet_ripper', x: 21.0, y: 15.0 },
      { weaponId: 'bouncy_gel_lobber', x: 16.0, y: 11.0 }
    ]
  };
}

function buildGlassCathedral(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    // Foundation
    { materialId: 'granite_stone', x: 16.0, y: 16.2, width: 24.0, height: 1.0, isStatic: true },
    // 3 Steel tiers supported by shatterable Glass pillars!
    { materialId: 'tempered_glass', x: 8.5, y: 14.0, width: 0.55, height: 3.3, isStatic: false },
    { materialId: 'tempered_glass', x: 23.5, y: 14.0, width: 0.55, height: 3.3, isStatic: false },
    { materialId: 'tempered_glass', x: 16.0, y: 14.0, width: 0.55, height: 3.3, isStatic: false },
    { materialId: 'steel_girder', x: 16.0, y: 12.1, width: 18.0, height: 0.45, isStatic: false },
    // Tier 2 glass pillars + steel deck
    { materialId: 'tempered_glass', x: 10.5, y: 10.2, width: 0.5, height: 3.2, isStatic: false },
    { materialId: 'tempered_glass', x: 21.5, y: 10.2, width: 0.5, height: 3.2, isStatic: false },
    { materialId: 'steel_girder', x: 16.0, y: 8.3, width: 13.0, height: 0.45, isStatic: false },
    // Rope-hung overhead chandeliers (index 8, 9)
    { materialId: 'steel_girder', x: 12.0, y: 5.2, width: 1.6, height: 0.5, isStatic: false },
    { materialId: 'steel_girder', x: 20.0, y: 5.2, width: 1.6, height: 0.5, isStatic: false }
  ];
  const joints: ArenaJointSpawn[] = [
    {
      blockIndexA: -1,
      blockIndexB: 8,
      jointType: 'rope',
      anchorA: [12.0, 1.5],
      anchorB: [0, -0.2],
      restLength: 3.5,
      breakForce: 180,
      maxStretchM: 5.0
    },
    {
      blockIndexA: -1,
      blockIndexB: 9,
      jointType: 'rope',
      anchorA: [20.0, 1.5],
      anchorB: [0, -0.2],
      restLength: 3.5,
      breakForce: 180,
      maxStretchM: 5.0
    }
  ];
  return {
    id: 'glass_cathedral',
    displayName: 'Glass Sky-Cathedral',
    biomeId: 'sky_cyan',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    spawnPoints: [
      [7.0, 14.5],
      [25.0, 14.5],
      [12.0, 10.8],
      [20.0, 10.8]
    ],
    blocks,
    joints,
    fluids: [],
    winds: [],
    props: [],
    pedestals: [
      { weaponId: 'sonic_megaphone', x: 16.0, y: 7.4 },
      { weaponId: 'prism_mirror_laser', x: 10.0, y: 15.0 },
      { weaponId: 'wrecking_flail', x: 22.0, y: 15.0 }
    ]
  };
}

function buildGlacialConveyor(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    // Reversing center Plasma Conveyor Belt
    { materialId: 'conveyor_belt', x: 16.0, y: 14.8, width: 10.0, height: 0.8, isStatic: true, isConveyor: true, conveyorSpeed: 6.5 },
    // Frictionless Ice ramps sliding inward
    { materialId: 'glacial_ice', x: 8.2, y: 13.0, width: 6.8, height: 0.7, angle: 0.28, isStatic: true },
    { materialId: 'glacial_ice', x: 23.8, y: 13.0, width: 6.8, height: 0.7, angle: -0.28, isStatic: true },
    // Breakable ice blocks & hanging nitro cranes (index 3, 4)
    { materialId: 'nitro_barrel', x: 11.5, y: 6.5, width: 0.9, height: 1.15, isStatic: false },
    { materialId: 'nitro_barrel', x: 20.5, y: 6.5, width: 0.9, height: 1.15, isStatic: false },
    { materialId: 'glacial_ice', x: 14.5, y: 13.5, width: 1.0, height: 1.0, isStatic: false },
    { materialId: 'glacial_ice', x: 17.5, y: 13.5, width: 1.0, height: 1.0, isStatic: false }
  ];
  const joints: ArenaJointSpawn[] = [
    { blockIndexA: -1, blockIndexB: 3, jointType: 'rope', anchorA: [11.5, 2.0], anchorB: [0, -0.5], restLength: 4.0, breakForce: 150, maxStretchM: 6.0 },
    { blockIndexA: -1, blockIndexB: 4, jointType: 'rope', anchorA: [20.5, 2.0], anchorB: [0, -0.5], restLength: 4.0, breakForce: 150, maxStretchM: 6.0 }
  ];
  return {
    id: 'glacial_conveyor',
    displayName: 'Glacial Conveyor Rig',
    biomeId: 'sky_cyan',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    spawnPoints: [
      [6.5, 10.5],
      [25.5, 10.5],
      [14.0, 12.5],
      [18.0, 12.5]
    ],
    blocks,
    joints,
    fluids: [],
    winds: [
      { x: 16.0, y: 9.5, width: 3.2, height: 7.0, dirX: 0, dirY: -1, forceN: 115 }
    ],
    props: [],
    pedestals: [
      { weaponId: 'ln2_frost_blaster', x: 7.0, y: 11.2 },
      { weaponId: 'thermite_torch', x: 25.0, y: 11.2 },
      { weaponId: 'vortex_wind_cannon', x: 16.0, y: 13.6 }
    ]
  };
}

function buildConductiveScaffold(): ArenaDef {
  return {
    id: 'conductive_scaffold',
    displayName: 'Conductive Steel Scaffold',
    biomeId: 'foundry_charcoal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 20,
    spawnPoints: [
      [7.0, 9.0],
      [25.0, 9.0],
      [16.0, 6.0],
      [16.0, 13.0]
    ],
    blocks: [
      // 3 riveted Steel towers
      { materialId: 'steel_girder', x: 7.0, y: 14.5, width: 4.5, height: 0.7, isStatic: true },
      { materialId: 'steel_girder', x: 16.0, y: 14.5, width: 5.5, height: 0.7, isStatic: true },
      { materialId: 'steel_girder', x: 25.0, y: 14.5, width: 4.5, height: 0.7, isStatic: true },
      // Conductive catwalk connectors touching all 3 towers
      { materialId: 'steel_girder', x: 11.5, y: 14.5, width: 4.5, height: 0.35, isStatic: true },
      { materialId: 'steel_girder', x: 20.5, y: 14.5, width: 4.5, height: 0.35, isStatic: true },
      // Upper steel platforms
      { materialId: 'steel_girder', x: 7.0, y: 10.5, width: 3.8, height: 0.45, isStatic: true },
      { materialId: 'steel_girder', x: 16.0, y: 8.5, width: 4.4, height: 0.45, isStatic: true },
      { materialId: 'steel_girder', x: 25.0, y: 10.5, width: 3.8, height: 0.45, isStatic: true },
      // Loose conductive steel crates & nitro
      { materialId: 'steel_girder', x: 16.0, y: 13.4, width: 1.0, height: 1.0, isStatic: false },
      { materialId: 'nitro_barrel', x: 16.0, y: 7.4, width: 0.9, height: 1.15, isStatic: false }
    ],
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'containment_cage', x: 11.5, y: 13.2 }
    ],
    pedestals: [
      { weaponId: 'tesla_arc_cannon', x: 16.0, y: 12.2 },
      { weaponId: 'polarity_inductor', x: 7.0, y: 9.6 },
      { weaponId: 'flux_katana', x: 25.0, y: 9.6 }
    ]
  };
}

function buildZeroGOrbital(): ArenaDef {
  return {
    id: 'zero_g_orbital',
    displayName: 'Zero-G Orbital Box',
    biomeId: 'deep_space',
    widthM: 32,
    heightM: 18,
    gravityY: 3.5,
    killY: 22,
    spawnPoints: [
      [8.0, 9.0],
      [24.0, 9.0],
      [16.0, 5.0],
      [16.0, 12.0]
    ],
    blocks: [
      // Containment chamber with twin side airlock breach gaps
      { materialId: 'steel_girder', x: 16.0, y: 16.0, width: 24.0, height: 0.8, isStatic: true },
      { materialId: 'steel_girder', x: 16.0, y: 2.0, width: 24.0, height: 0.8, isStatic: true },
      // Left wall with middle gap
      { materialId: 'rubber_bumper', x: 4.0, y: 4.5, width: 0.8, height: 4.2, isStatic: true },
      { materialId: 'rubber_bumper', x: 4.0, y: 13.5, width: 0.8, height: 4.2, isStatic: true },
      // Right wall with middle gap
      { materialId: 'rubber_bumper', x: 28.0, y: 4.5, width: 0.8, height: 4.2, isStatic: true },
      { materialId: 'rubber_bumper', x: 28.0, y: 13.5, width: 0.8, height: 4.2, isStatic: true },
      // Floating crates & glass dividers
      { materialId: 'pine_wood', x: 13.5, y: 9.0, width: 1.0, height: 1.0, isStatic: false },
      { materialId: 'pine_wood', x: 18.5, y: 9.0, width: 1.0, height: 1.0, isStatic: false },
      { materialId: 'tempered_glass', x: 16.0, y: 9.0, width: 0.4, height: 3.0, isStatic: false }
    ],
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'green_orb', x: 16.0, y: 6.0 },
      { propId: 'granite_boulder', x: 16.0, y: 12.0 }
    ],
    pedestals: [
      { weaponId: 'portal_gun', x: 9.5, y: 14.5 },
      { weaponId: 'singularity_grenade', x: 22.5, y: 14.5 },
      { weaponId: 'gravity_tether', x: 16.0, y: 14.5 }
    ]
  };
}

function buildHydroDam(): ArenaDef {
  return {
    id: 'hydro_dam',
    displayName: 'Hydro-Dam Spillway',
    biomeId: 'dusk_teal',
    widthM: 38,
    heightM: 20,
    gravityY: 24,
    killY: 22,
    spawnPoints: [
      [8.0, 12.5],
      [30.0, 12.5],
      [15.5, 5.5],
      [22.5, 5.5]
    ],
    blocks: [
      // Lower spillway floor
      { materialId: 'granite_stone', x: 19.0, y: 16.8, width: 30.0, height: 1.2, isStatic: true },
      // Elevated central reservoir floor
      { materialId: 'steel_girder', x: 19.0, y: 11.2, width: 10.0, height: 0.7, isStatic: true },
      // Left & Right Tempered Glass floodgates holding back the reservoir!
      { materialId: 'tempered_glass', x: 14.2, y: 9.2, width: 0.45, height: 3.3, isStatic: false, isFloodgate: true, floodgatePoolIndex: 0 },
      { materialId: 'tempered_glass', x: 23.8, y: 9.2, width: 0.45, height: 3.3, isStatic: false, isFloodgate: true, floodgatePoolIndex: 0 },
      // Floating wood crates in spillway
      { materialId: 'pine_wood', x: 10.0, y: 15.2, width: 1.1, height: 1.1, isStatic: false },
      { materialId: 'pine_wood', x: 28.0, y: 15.2, width: 1.1, height: 1.1, isStatic: false }
    ],
    joints: [],
    fluids: [
      // Elevated central reservoir (drains when glass floodgates shatter!)
      { fluidType: 'water', x: 19.0, y: 9.4, width: 9.2, height: 3.0, floodgateCount: 2 },
      // Lower shallow water basin
      { fluidType: 'water', x: 19.0, y: 15.6, width: 28.0, height: 1.4 }
    ],
    winds: [],
    props: [],
    pedestals: [
      { weaponId: 'tesla_arc_cannon', x: 7.0, y: 15.3 },
      { weaponId: 'ln2_frost_blaster', x: 31.0, y: 15.3 },
      { weaponId: 'polymer_mortar', x: 19.0, y: 15.0 }
    ]
  };
}

function buildVolcanicCrucible(): ArenaDef {
  const blocks: ArenaBlockSpawn[] = [
    // Left & Right granite cliff ledges
    { materialId: 'granite_stone', x: 5.5, y: 12.5, width: 6.5, height: 1.4, isStatic: true },
    { materialId: 'granite_stone', x: 32.5, y: 12.5, width: 6.5, height: 1.4, isStatic: true },
    // 3 rope-suspended Steel cages/platforms over magma (indices 2, 3, 4)
    { materialId: 'steel_girder', x: 13.0, y: 11.2, width: 3.2, height: 0.45, isStatic: false },
    { materialId: 'steel_girder', x: 19.0, y: 10.4, width: 3.6, height: 0.45, isStatic: false },
    { materialId: 'steel_girder', x: 25.0, y: 11.2, width: 3.2, height: 0.45, isStatic: false },
    // Floating granite stepping stones in magma
    { materialId: 'granite_stone', x: 15.5, y: 14.5, width: 2.2, height: 1.1, isStatic: false },
    { materialId: 'granite_stone', x: 22.5, y: 14.5, width: 2.2, height: 1.1, isStatic: false }
  ];
  const joints: ArenaJointSpawn[] = [
    { blockIndexA: -1, blockIndexB: 2, jointType: 'rope', anchorA: [13.0, 2.0], anchorB: [0, -0.2], restLength: 8.8, breakForce: 280, maxStretchM: 11.0 },
    { blockIndexA: -1, blockIndexB: 3, jointType: 'rope', anchorA: [19.0, 2.0], anchorB: [0, -0.2], restLength: 8.0, breakForce: 280, maxStretchM: 10.5 },
    { blockIndexA: -1, blockIndexB: 4, jointType: 'rope', anchorA: [25.0, 2.0], anchorB: [0, -0.2], restLength: 8.8, breakForce: 280, maxStretchM: 11.0 }
  ];
  return {
    id: 'volcanic_crucible',
    displayName: 'Volcanic Magma Crucible',
    biomeId: 'foundry_charcoal',
    widthM: 38,
    heightM: 20,
    gravityY: 24,
    killY: 22,
    spawnPoints: [
      [5.5, 10.5],
      [32.5, 10.5],
      [13.0, 9.5],
      [25.0, 9.5]
    ],
    blocks,
    joints,
    fluids: [
      { fluidType: 'magma', x: 19.0, y: 16.5, width: 34.0, height: 3.2 }
    ],
    winds: [
      { x: 19.0, y: 12.0, width: 3.0, height: 6.5, dirX: 0, dirY: -1, forceN: 105 }
    ],
    props: [],
    pedestals: [
      { weaponId: 'gravity_mallet', x: 19.0, y: 9.4 },
      { weaponId: 'cluster_mine_layer', x: 5.5, y: 11.0 },
      { weaponId: 'portal_gun', x: 32.5, y: 11.0 }
    ]
  };
}

function buildTitlePlayground(): ArenaDef {
  return {
    id: 'title_playground',
    displayName: 'Title Sandbox',
    biomeId: 'dusk_teal',
    widthM: 32,
    heightM: 18,
    gravityY: 24,
    killY: 22,
    hasSideWalls: true,
    spawnPoints: [
      [10.0, 11.5],
      [22.0, 11.5]
    ],
    blocks: [
      { materialId: 'steel_girder', x: 16.0, y: 15.2, width: 28.0, height: 1.2, isStatic: true },
      { materialId: 'steel_girder', x: 1.2, y: 9.0, width: 1.2, height: 14.0, isStatic: true },
      { materialId: 'steel_girder', x: 30.8, y: 9.0, width: 1.2, height: 14.0, isStatic: true },
      // Destructible pine wood stack
      { materialId: 'pine_wood', x: 19.5, y: 14.0, width: 1.05, height: 1.05, isStatic: false },
      { materialId: 'pine_wood', x: 19.5, y: 12.9, width: 1.05, height: 1.05, isStatic: false },
      { materialId: 'pine_wood', x: 20.6, y: 14.0, width: 1.05, height: 1.05, isStatic: false },
      // Tempered glass panes
      { materialId: 'tempered_glass', x: 22.8, y: 13.5, width: 0.45, height: 2.1, isStatic: false },
      { materialId: 'tempered_glass', x: 24.0, y: 13.5, width: 0.45, height: 2.1, isStatic: false },
      // Volatile nitro barrel
      { materialId: 'nitro_barrel', x: 26.2, y: 13.9, width: 0.9, height: 1.15, isStatic: false },
      // Slime bounce block on left
      { materialId: 'slime_cube', x: 5.5, y: 13.8, width: 1.5, height: 1.5, isStatic: false }
    ],
    joints: [],
    fluids: [],
    winds: [],
    props: [
      { propId: 'granite_boulder', x: 16.0, y: 13.8 }
    ],
    pedestals: [
      { weaponId: 'matter_staff', x: 13.5, y: 13.8 },
      { weaponId: 'b88_bazooka', x: 7.8, y: 13.8 }
    ]
  };
}

export const TITLE_PLAYGROUND_ARENA = buildTitlePlayground();

export const ARENA_REGISTRY: Record<string, ArenaDef> = {
  classic_timber: buildClassicTimber(),
  suspension_bridge: buildSuspensionBridge(),
  stepped_pyramid: buildSteppedPyramid(),
  pinball_foundry: buildPinballFoundry(),
  glass_cathedral: buildGlassCathedral(),
  glacial_conveyor: buildGlacialConveyor(),
  conductive_scaffold: buildConductiveScaffold(),
  zero_g_orbital: buildZeroGOrbital(),
  hydro_dam: buildHydroDam(),
  volcanic_crucible: buildVolcanicCrucible()
};

export const ARENA_LIST: ArenaDef[] = Object.values(ARENA_REGISTRY);
