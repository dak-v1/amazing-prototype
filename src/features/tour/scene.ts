import * as THREE from "three";
import type { Site } from "../../content/types";
import type { TourHotspot } from "./config";

const material = (color: number, roughness = 0.85, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const palette = {
  earth: material(0xb5a082), sand: material(0x9f8769), road: material(0x827364),
  granite: material(0xa89882), stone: material(0xc6b89f), plaster: material(0xe1cdae),
  shadow: material(0x3f3028), wood: material(0x60352b), red: material(0xa13e2a),
  tile: material(0x4c6653), glaze: material(0x77916a), terra: material(0xab5d40),
  ridge: material(0x314e45), trim: material(0xe4bc67), ochre: material(0xbe965f),
  water: material(0x648580, 0.62), ripple: material(0x86a19b, 0.62),
  leaves: material(0x667652), bark: material(0x775641),
  ivory: material(0xeadabe), mosqueTrim: material(0xb59465), roof: material(0x696761),
  gold: material(0xe4a92e, 0.4, 0.34), goldDark: material(0xa86d20, 0.49, 0.26),
  glass: material(0x3b3023, 0.36, 0.15), glassLight: material(0x69563b, 0.36, 0.15),
};

type Point = [number, number, number];

function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, surface: THREE.Material, position: Point = [0, 0, 0]) {
  const object = new THREE.Mesh(geometry, surface);
  object.position.set(...position);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

function box(parent: THREE.Object3D, x: number, y: number, z: number, width: number, height: number, depth: number, surface: THREE.Material) {
  return mesh(parent, new THREE.BoxGeometry(width, height, depth), surface, [x, y + height / 2, z]);
}

function column(parent: THREE.Object3D, x: number, y: number, z: number, top: number, base: number, height: number, surface: THREE.Material, sides = 12) {
  return mesh(parent, new THREE.CylinderGeometry(top, base, height, sides), surface, [x, y + height / 2, z]);
}

function curve(parent: THREE.Object3D, points: Point[], radius: number, surface: THREE.Material) {
  const path = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  return mesh(parent, new THREE.TubeGeometry(path, points.length * 4, radius, 6, false), surface);
}

function strokes(parent: THREE.Object3D, segments: Array<[THREE.Vector3, THREE.Vector3]>, radius: number, surface: THREE.Material, sides = 5) {
  const batch = new THREE.InstancedMesh(new THREE.CylinderGeometry(radius, radius, 1, sides), surface, segments.length);
  const transform = new THREE.Object3D();
  const direction = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  segments.forEach(([start, end], index) => {
    direction.subVectors(end, start);
    transform.position.addVectors(start, end).multiplyScalar(0.5);
    transform.scale.set(1, direction.length(), 1);
    transform.quaternion.setFromUnitVectors(up, direction.normalize());
    transform.updateMatrix();
    batch.setMatrixAt(index, transform.matrix);
  });
  batch.receiveShadow = true;
  parent.add(batch);
  return batch;
}

function steps(parent: THREE.Object3D, width: number, front: number, count: number, rise: number, surface: THREE.Material) {
  for (let index = 0; index < count; index += 1) {
    box(parent, 0, index * rise, front - index * 0.26, width, rise, (count - index) * 0.26 + 0.35, surface);
  }
}

function setGround(parent: THREE.Object3D, width: number, roadZ: number) {
  box(parent, 0, -0.15, roadZ, width, 0.15, 6, palette.road).castShadow = false;
  box(parent, 0, -0.07, roadZ - 3.2, width, 0.08, 0.45, palette.stone).castShadow = false;
}

function tree(parent: THREE.Object3D, x: number, z: number, size: number) {
  column(parent, x, 0, z, 0.09 * size, 0.18 * size, 2.8 * size, palette.bark, 8);
  const foliage: Array<[number, number, number, number]> = [[0, 3.2, 0, 0.95], [-0.43, 2.8, 0.08, 0.72], [0.5, 2.9, -0.18, 0.68], [0.14, 3.7, -0.04, 0.6]];
  for (const [dx, y, dz, radius] of foliage) {
    mesh(parent, new THREE.IcosahedronGeometry(radius * size, 1), palette.leaves, [x + dx * size, y * size, z + dz * size]);
  }
}

function hokkienRoof(parent: THREE.Object3D, x: number, y: number, z: number, width: number, depth: number, height: number) {
  function point(u: number, slope: number, side: number) {
    const tip = Math.pow(Math.abs(u), 6);
    return new THREE.Vector3(
      x + u * width * (0.42 + 0.08 * slope),
      y + height * Math.pow(1 - slope, 1.45) + tip * (0.24 + 0.22 * (1 - slope)),
      z + side * depth * 0.5 * slope,
    );
  }

  const positions: number[] = [];
  const ribs: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const warmRibs: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const bands = 2 * Math.ceil(width * 4);
  for (const side of [-1, 1]) {
    for (let across = 0; across < bands; across += 1) {
      const u = (2 * across) / bands - 1;
      const nextU = (2 * (across + 1)) / bands - 1;
      for (let row = 0; row < 8; row += 1) {
        const slope = row / 8;
        const nextSlope = (row + 1) / 8;
        const a = point(u, slope, side);
        const b = point(nextU, slope, side);
        const c = point(u, nextSlope, side);
        const d = point(nextU, nextSlope, side);
        const face = side > 0 ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
        for (const vertex of face) positions.push(...vertex.toArray());
        if (across % 2 === 0) {
          a.y += 0.021;
          c.y += 0.021;
          (across % 6 === 0 ? warmRibs : ribs).push([a, c]);
        }
      }
    }
    const eave = [-1, -0.8, -0.5, 0, 0.5, 0.8, 1].map((u) => point(u, 1, side).toArray());
    curve(parent, eave, 0.085, palette.ridge);
    curve(parent, eave.map(([ex, ey, ez]): Point => [ex, ey - 0.07, ez]), 0.045, palette.trim);
    for (const end of [-1, 1]) {
      const edge = [0, 0.25, 0.5, 0.75, 1].map((slope) => point(end, slope, side).toArray());
      curve(parent, edge, 0.065, palette.ridge);
    }
  }

  const roof = new THREE.BufferGeometry();
  roof.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  roof.computeVertexNormals();
  mesh(parent, roof, palette.tile);
  strokes(parent, ribs, 0.034, palette.glaze);
  strokes(parent, warmRibs, 0.033, palette.terra);

  // The raised ends continue the ceramic ridge and are supported by the roof.
  const ridgePoints: Point[] = [-1, -0.87, -0.6, 0, 0.6, 0.87, 1].map((u) => point(u, 0, 1).toArray());
  curve(parent, ridgePoints, 0.09, palette.ridge);
  curve(parent, ridgePoints.map(([rx, ry, rz]): Point => [rx, ry + 0.08, rz]), 0.036, palette.trim);
  for (const side of [-1, 1]) {
    const end = x + side * width * 0.42;
    curve(parent, [
      [end - side * 0.39, y + height + 0.2, z],
      [end - side * 0.11, y + height + 0.36, z],
      [end + side * 0.12, y + height + 0.62, z],
      [end + side * 0.18, y + height + 0.77, z],
      [end + side * 0.35, y + height + 0.84, z],
    ], 0.052, palette.ridge);
    curve(parent, [
      [end - side * 0.18, y + height + 0.34, z],
      [end + side * 0.06, y + height + 0.37, z],
      [end + side * 0.2, y + height + 0.53, z],
    ], 0.031, palette.terra);
    const gable = new THREE.BufferGeometry();
    const eave = point(side, 1, 1);
    const vertices: number[] = [];
    for (const direction of [-1, 1]) {
      for (let segment = 0; segment < 8; segment += 1) {
        const a = point(side, segment / 8, direction);
        const b = point(side, (segment + 1) / 8, direction);
        const lower = new THREE.Vector3(eave.x, y - 0.05, a.z);
        const nextLower = new THREE.Vector3(eave.x, y - 0.05, b.z);
        const face = side * direction < 0 ? [a, lower, b, b, lower, nextLower] : [a, b, lower, b, nextLower, lower];
        for (const vertex of face) vertices.push(...vertex.toArray());
      }
    }
    gable.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    gable.computeVertexNormals();
    mesh(parent, gable, palette.wood);
  }
  const pearl = mesh(parent, new THREE.SphereGeometry(0.1, 10, 8), palette.trim, [x, y + height + 0.25, z]);
  pearl.scale.y = 1.15;
  column(parent, x, y + height, z, 0.035, 0.12, 0.18, palette.terra);
}

function thianHockKeng(parent: THREE.Object3D) {
  // Three halls on the central axis, with open courts between their rooflines.
  const halls = [
    { z: 3.35, width: 8.15, depth: 2.95, eave: 3.16 },
    { z: -1.35, width: 7.4, depth: 3.35, eave: 3.8 },
    { z: -5.6, width: 5.8, depth: 2.5, eave: 3.05 },
  ];
  for (const { z, width, depth, eave } of halls) {
    const front = z + depth / 2;
    box(parent, 0, 0, z, width + 0.25, 0.29, depth + 0.45, palette.granite);
    box(parent, 0, 0.29, z - depth * 0.31, width - 0.38, eave - 0.43, 0.16, palette.shadow);
    for (const side of [-1, 1]) {
      box(parent, side * (width / 2 - 0.18), 0.29, z - 0.15, 0.27, eave - 0.43, depth - 0.22, palette.granite);
    }
    for (const x of [-0.46, -0.22, 0.22, 0.46].map((offset) => offset * width)) {
      box(parent, x, 0.29, front - 0.17, 0.43, 0.19, 0.43, palette.stone);
      column(parent, x, 0.48, front - 0.17, 0.132, 0.156, eave - 0.73, palette.granite);
      box(parent, x, eave - 0.52, front - 0.14, 0.45, 0.18, 0.47, palette.red);
      box(parent, x, eave - 0.36, front - 0.11, 0.59, 0.13, 0.57, palette.wood);
    }
    box(parent, 0, eave - 0.27, front - 0.16, width, 0.26, 0.34, palette.wood);
    box(parent, 0, eave - 0.14, z, width, 0.13, depth, palette.wood);
    box(parent, 0, eave - 0.085, front + 0.014, width * 0.96, 0.042, 0.035, palette.trim);
    if (z === halls[0].z) {
      // Three interlocking roof sections give the street elevation its stepped silhouette.
      for (const side of [-1, 1]) {
        hokkienRoof(parent, side * 2.77, eave - 0.035, z + 0.03, 3.02, depth + 0.62, 0.74);
      }
      hokkienRoof(parent, 0, eave + 0.09, z + 0.1, 3.45, depth + 0.86, 0.98);
    } else {
      hokkienRoof(parent, 0, eave, z, width + 0.54, depth + 0.77, 0.96);
    }
  }

  // Timber door leaves are recessed behind the open front colonnade.
  for (const side of [-1, 1]) {
    box(parent, side * 2.87, 0.29, 4.31, 1.15, 2.19, 0.16, palette.granite);
    const window = mesh(parent, new THREE.CircleGeometry(0.31, 24), palette.shadow, [side * 2.87, 1.56, 4.40]);
    window.castShadow = false;
    for (const offset of [-0.12, 0, 0.12]) {
      box(parent, side * 2.87 + offset, 1.31, 4.44, 0.036, 0.49, 0.05, palette.wood);
    }
    box(parent, side * 1.12, 0.31, 3.35, 0.91, 2.31, 0.16, palette.red);
    box(parent, side * 1.12, 0.49, 3.44, 0.72, 1.83, 0.035, palette.wood);
    for (const x of [1.06, 1.36, 1.65, 3.45, 3.78]) {
      box(parent, side * x, 2.93, 4.75, 0.1, 0.105, 0.09, palette.ochre);
    }
    box(parent, side * 4.45, 0.09, -1.26, 0.22, 1.85, 8.15, palette.granite);
    box(parent, side * 4.45, 1.94, -1.26, 0.39, 0.15, 8.29, palette.tile);
  }
  box(parent, 0, 2.56, 4.52, 2.13, 0.29, 0.13, palette.red);
  box(parent, 0, 2.59, 4.595, 1.89, 0.035, 0.035, palette.trim);
  steps(parent, 5.25, 5.64, 3, 0.09, palette.stone);

  // Broad waterfront approach. A broken waterline reads as a shore from the tour camera.
  box(parent, 0, -0.085, 6.73, 31, 0.077, 2.65, palette.sand).castShadow = false;
  box(parent, 0, -0.085, 14.15, 32, 0.09, 12.56, palette.water).castShadow = false;
  const waveSegments: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let row = 0; row < 5; row += 1) {
    for (let index = 0; index < 12; index += 1) {
      const x = -14 + index * 2.4 + (row % 2) * 0.62;
      const z = 8.05 + row * 0.86 + Math.sin(index * 1.64 + row) * 0.13;
      waveSegments.push([new THREE.Vector3(x, 0.025, z), new THREE.Vector3(x + 1.25, 0.025, z + 0.04)]);
    }
  }
  strokes(parent, waveSegments, 0.013, palette.ripple);

  tree(parent, -7.15, -3.45, 0.95);
  tree(parent, 6.6, -5.1, 1.06);
}

function archPath(path: THREE.Path, width: number, height: number, bottom: number) {
  const half = width / 2;
  const spring = bottom + height * 0.61;
  const crown = bottom + height;
  path.moveTo(-half, bottom);
  path.lineTo(-half, spring);
  path.bezierCurveTo(-half, spring + height * 0.19, -half * 0.32, crown - height * 0.13, 0, crown);
  path.bezierCurveTo(half * 0.32, crown - height * 0.13, half, spring + height * 0.19, half, spring);
  path.lineTo(half, bottom);
  path.closePath();
}

function archBay(parent: THREE.Object3D, x: number, y: number, front: number, width: number, height: number, openingWidth: number, openingHeight: number, wall: THREE.Material, trim: THREE.Material) {
  const panel = new THREE.Shape();
  panel.moveTo(-width / 2, 0);
  panel.lineTo(width / 2, 0);
  panel.lineTo(width / 2, height);
  panel.lineTo(-width / 2, height);
  panel.closePath();
  const opening = new THREE.Path();
  archPath(opening, openingWidth, openingHeight, 0.09);
  panel.holes.push(opening);
  mesh(parent, new THREE.ExtrudeGeometry(panel, { depth: 0.16, bevelEnabled: false, curveSegments: 10 }), wall, [x, y, front - 0.16]);

  const rim = new THREE.Shape();
  archPath(rim, openingWidth + 0.2, openingHeight + 0.13, 0.025);
  const clear = new THREE.Path();
  archPath(clear, openingWidth, openingHeight, 0.09);
  rim.holes.push(clear);
  mesh(parent, new THREE.ExtrudeGeometry(rim, { depth: 0.075, bevelEnabled: false, curveSegments: 10 }), trim, [x, y, front]);
}

const templePaint = {
  stone: material(0x5b5d5d),
  moulding: material(0x777775),
  joints: material(0x4e4d49),
  green: material(0x498478),
  blue: material(0x4e7286),
  coral: material(0xa75d4a),
  yellow: material(0xc79a4e),
  door: material(0x69412a),
  doorPanel: material(0x8b6038),
};

function gopuramFigure(parent: THREE.Object3D, x: number, y: number, z: number, scale: number, garment: THREE.Material, seated: boolean) {
  const figure = new THREE.Group();
  figure.position.set(x, y, z);
  figure.scale.setScalar(scale);
  parent.add(figure);

  const shoulders = mesh(figure, new THREE.SphereGeometry(0.106, 10, 7), garment, [0, 0.255, 0]);
  shoulders.scale.set(1, 1.2, 0.67);
  const skirt = mesh(figure, new THREE.SphereGeometry(0.103, 10, 7), garment, [0, 0.115, 0.009]);
  skirt.scale.set(seated ? 1.4 : 0.77, seated ? 0.5 : 1.03, seated ? 0.88 : 0.63);
  mesh(figure, new THREE.SphereGeometry(0.055, 10, 7), palette.stone, [0, 0.402, 0.013]);
  column(figure, 0, 0.441, 0.012, 0.026, 0.054, 0.067, templePaint.yellow, 8);
  const arms: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (const side of [-1, 1]) {
    arms.push(
      [new THREE.Vector3(side * 0.082, 0.31, 0.006), new THREE.Vector3(side * 0.141, 0.222, 0.009)],
      [new THREE.Vector3(side * 0.141, 0.222, 0.009), new THREE.Vector3(side * 0.095, seated ? 0.15 : 0.208, 0.075)],
    );
  }
  strokes(figure, arms, 0.032, palette.stone, 7);
  box(figure, 0, 0, 0, seated ? 0.34 : 0.27, 0.055, 0.23, templePaint.moulding);
}

function gopuram(parent: THREE.Object3D, front: number) {
  const center = front - 0.8;
  for (const side of [-1, 1]) {
    const x = side * 1.44;
    box(parent, x, 0.15, center, 0.96, 2.73, 1.72, templePaint.stone);
    box(parent, x, 0.15, front + 0.05, 1.15, 0.28, 0.32, templePaint.moulding);
    box(parent, x, 0.43, front + 0.12, 1.05, 0.13, 0.23, templePaint.stone);
    for (const relief of [-0.33, 0.33]) {
      box(parent, x + relief, 0.56, front + 0.14, 0.099, 2.13, 0.14, templePaint.moulding);
    }
    for (let row = 0; row < 9; row += 1) {
      box(parent, x, 0.58 + row * 0.227, front + 0.067, 0.94, 0.013, 0.012, templePaint.joints);
    }
    const leaf = new THREE.Group();
    leaf.position.set(side * 0.74, 0.18, front - 0.84);
    leaf.rotation.y = side * -0.28;
    parent.add(leaf);
    box(leaf, 0, 0, 0, 0.51, 2.37, 0.14, templePaint.door);
    for (let row = 0; row < 5; row += 1) {
      for (const panelX of [-0.12, 0.12]) {
        box(leaf, panelX, 0.13 + row * 0.43, 0.073, 0.184, 0.33, 0.034, templePaint.doorPanel);
        mesh(leaf, new THREE.SphereGeometry(0.021, 7, 5), templePaint.yellow, [panelX, 0.295 + row * 0.43, 0.11]);
      }
    }
  }
  box(parent, 0, 2.68, center, 3.86, 0.2, 1.86, templePaint.moulding);
  box(parent, 0, 2.87, center, 4.11, 0.13, 2.05, templePaint.stone);
  box(parent, 0, 3, center, 4, 0.075, 1.98, templePaint.moulding);

  const tiers = [
    { width: 3.77, depth: 1.68, y: 3.075, height: 0.92 },
    { width: 3.12, depth: 1.46, y: 3.995, height: 0.83 },
    { width: 2.51, depth: 1.23, y: 4.825, height: 0.74 },
  ];
  const garments = [templePaint.coral, templePaint.green, templePaint.blue, templePaint.yellow];
  for (const [index, { width, depth, y, height }] of tiers.entries()) {
    const middle = 0.61 - index * 0.077;
    const bayHeight = height - 0.19;
    const wingWidth = (width - middle) / 2;
    box(parent, 0, y, center, width + 0.15, 0.11, depth + 0.2, templePaint.green);
    for (const side of [-1, 1]) {
      box(parent, side * (middle + wingWidth) / 2, y + 0.11, center, wingWidth, bayHeight, depth, palette.plaster);
    }
    box(parent, 0, y + 0.11, center, middle, bayHeight, 0.14, palette.shadow);
    box(parent, 0, y + height - 0.079, center, width + 0.17, 0.079, depth + 0.18, templePaint.coral);
    box(parent, 0, y + height - 0.101, center, width + 0.21, 0.026, depth + 0.21, templePaint.yellow);

    for (const facing of [-1, 1]) {
      const face = center + facing * depth * 0.5;
      for (const side of [-1, 1]) {
        const jamb = box(parent, side * middle * 0.55, y + 0.11, face, 0.11, bayHeight, 0.11, templePaint.yellow);
        jamb.castShadow = false;
        box(parent, side * width * 0.414, y + 0.11, face, 0.14, bayHeight, 0.12, templePaint.coral);
      }
      for (const [slot, fraction] of [-0.335, -0.218, 0.218, 0.335].entries()) {
        const x = fraction * width;
        const relief = new THREE.Group();
        relief.position.set(x, y + 0.11, face);
        relief.rotation.y = facing === 1 ? 0 : Math.PI;
        parent.add(relief);
        const panel = box(relief, 0, 0.07, 0.005, width * 0.105, bayHeight - 0.12, 0.065, slot % 2 ? templePaint.green : templePaint.blue);
        panel.castShadow = false;
        gopuramFigure(relief, 0, 0.015, 0.106, 1.13 - index * 0.12, garments[(slot + index) % garments.length], slot === 0 || slot === 3);
      }
    }
  }
  const crown = mesh(parent, new THREE.CylinderGeometry(0.46, 0.46, 2.24, 22, 1, false, 0, Math.PI), templePaint.coral, [0, 5.565, center]);
  crown.rotation.set(0, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    curve(parent, [[-1.05, 5.59, center + side * 0.48], [-0.63, 5.65, center + side * 0.49], [0, 5.98, center + side * 0.25], [0.63, 5.65, center + side * 0.49], [1.05, 5.59, center + side * 0.48]], 0.047, templePaint.green);
  }
  for (const x of [-0.85, -0.42, 0, 0.42, 0.85]) {
    lathedDome(parent, x, 5.99, center, 0.082, x === 0 ? 0.28 : 0.19, templePaint.yellow);
  }
}

function sriMariamman(parent: THREE.Object3D) {
  setGround(parent, 37, 9);
  const front = 4.45;
  steps(parent, 3.35, 5.1, 2, 0.095, templePaint.moulding);
  box(parent, 0, 0.03, front - 0.82, 3.85, 0.17, 2.3, palette.stone);
  gopuram(parent, front);

  // Street wall and temple compound. The later elaborate gateway and 1915 walkway are omitted.
  for (const side of [-1, 1]) {
    box(parent, side * 4.37, 0, 4.3, 4.97, 1.49, 0.35, palette.plaster);
    box(parent, side * 4.37, 1.41, 4.3, 4.97, 0.09, 0.47, templePaint.coral);
    box(parent, side * 4.37, 1.49, 4.3, 4.97, 0.115, 0.55, templePaint.coral);
    box(parent, side * 6.73, 0, -0.7, 0.32, 1.36, 10.1, palette.plaster);
    box(parent, side * 6.73, 1.33, -0.7, 0.46, 0.14, 10.19, templePaint.coral);
    for (const x of [2.1, 6.7]) {
      box(parent, side * x, 0, 4.29, 0.39, 1.53, 0.51, palette.stone);
    }
  }
  box(parent, 0, 0.19, -3.25, 7.6, 2.44, 3.5, palette.plaster);
  box(parent, 0, 2.63, -3.25, 8.1, 0.25, 4, palette.terra);
  box(parent, 0, 2.87, -3.25, 3.1, 0.17, 2.22, palette.stone);
  const shrineCap = mesh(parent, new THREE.SphereGeometry(0.68, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), palette.ochre, [0, 3.05, -3.25]);
  shrineCap.scale.set(1, 0.7, 1);
  column(parent, 0, 3.48, -3.25, 0.06, 0.135, 0.22, palette.terra, 8);

  // The paired towers mark neighbouring Jamae Mosque on the same road.
  const neighbour = new THREE.Group();
  neighbour.position.set(9.2, 0, -1.35);
  parent.add(neighbour);
  archBay(neighbour, 0, 0.12, 0.45, 2.21, 3.63, 1.17, 2.1, palette.ivory, palette.granite);
  box(neighbour, 0, 3.6, 0.29, 2.48, 0.27, 0.63, palette.stone);
  for (const x of [-1.25, 1.25]) {
    box(neighbour, x, 0, 0, 0.94, 0.29, 0.91, palette.stone);
    column(neighbour, x, 0.29, 0, 0.34, 0.46, 3.78, palette.ivory, 8);
    column(neighbour, x, 3.96, 0, 0.5, 0.38, 0.28, palette.stone, 8);
    column(neighbour, x, 4.24, 0, 0.22, 0.29, 0.8, palette.ivory, 8);
    lathedDome(neighbour, x, 5.01, 0, 0.36, 0.64, palette.stone);
  }
  tree(parent, -8, -4.5, 0.78);
}

function lathedDome(parent: THREE.Object3D, x: number, y: number, z: number, radius: number, height: number, surface: THREE.Material) {
  const profile = new THREE.SplineCurve([
    new THREE.Vector2(0.67, 0), new THREE.Vector2(0.89, 0.15),
    new THREE.Vector2(1, 0.35), new THREE.Vector2(0.93, 0.53),
    new THREE.Vector2(0.63, 0.72), new THREE.Vector2(0.27, 0.88),
    new THREE.Vector2(0.05, 1),
  ]).getPoints(24).map(({ x: width, y: level }) => new THREE.Vector2(width * radius, level * height));
  mesh(parent, new THREE.LatheGeometry(profile, 40), surface, [x, y, z]);
}

function mosqueDome(parent: THREE.Object3D, z: number, base: number, radius: number, height: number) {
  column(parent, 0, base - 0.35, z, radius * 0.73, radius * 0.86, 0.25, palette.mosqueTrim, 24);
  column(parent, 0, base - 0.12, z, radius * 0.7, radius * 0.73, 0.34, palette.glass, 32);
  const bottles: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let row = 0; row < 2; row += 1) {
    for (let index = 0; index < 60; index += 1) {
      const angle = (index + row * 0.5) * Math.PI / 30;
      const x = Math.cos(angle);
      const depth = Math.sin(angle);
      const y = base + row * 0.092;
      // The bottle necks point inward, with the circular bases facing the street.
      bottles.push([
        new THREE.Vector3(x * radius * 0.69, y, z + depth * radius * 0.69),
        new THREE.Vector3(x * radius * 0.735, y, z + depth * radius * 0.735),
      ]);
    }
  }
  strokes(parent, bottles, 0.04, palette.glassLight, 8);
  column(parent, 0, base + 0.2, z, radius * 0.69, radius * 0.76, 0.12, palette.goldDark, 32);
  lathedDome(parent, 0, base + 0.29, z, radius, height, palette.gold);
  const tip = base + 0.29 + height;
  column(parent, 0, tip - 0.04, z, 0.035, 0.11, 0.24, palette.goldDark);
  const finial = mesh(parent, new THREE.TorusGeometry(0.12, 0.027, 7, 18, Math.PI * 1.55), palette.gold, [0, tip + 0.25, z]);
  finial.rotation.z = Math.PI * 0.23;
}

function sultanMosque(parent: THREE.Object3D) {
  setGround(parent, 37, 10);
  const front = 4.1;
  box(parent, 0, 0, -0.7, 10.35, 0.31, 9.55, palette.granite);
  steps(parent, 5.0, 5.05, 3, 0.099, palette.stone);
  box(parent, 0, 0.31, -0.96, 9.35, 4.04, 7.9, palette.ivory);
  box(parent, 0, 4.32, -0.7, 10.25, 0.25, 9.5, palette.mosqueTrim);
  box(parent, 0, 4.57, -0.7, 9.98, 0.21, 9.09, palette.ivory);
  box(parent, 0, 4.78, -0.72, 8.7, 0.24, 7.86, palette.roof);
  box(parent, 0, 0.37, front - 0.63, 9.26, 3.84, 0.14, palette.shadow);
  for (const x of [-3.8, -1.9, 0, 1.9, 3.8]) {
    const central = x === 0;
    archBay(parent, x, 0.37, front, 1.9, 3.88, central ? 1.42 : 1.18, central ? 3.38 : 2.69, palette.ivory, palette.mosqueTrim);
    if (!central) {
      archBay(parent, x, 3.19, front + 0.075, 0.88, 0.76, 0.35, 0.49, palette.ivory, palette.mosqueTrim);
      box(parent, x, 3.28, front + 0.023, 0.36, 0.49, 0.03, palette.shadow);
    }
    box(parent, x - 0.93, 0.34, front + 0.05, 0.17, 3.7, 0.19, palette.stone);
  }
  box(parent, 0, 4.2, front + 0.035, 9.83, 0.19, 0.27, palette.mosqueTrim);
  for (const side of [-1, 1]) {
    for (let index = 0; index < 6; index += 1) {
      const z = 2.78 - index * 1.49;
      const panel = new THREE.Group();
      panel.position.set(side * 4.67, 0, z);
      panel.rotation.y = side * Math.PI / 2;
      parent.add(panel);
      // Backing is recessed behind the relief opening.
      box(panel, 0, 1.02, 0.017, 0.78, 2.52, 0.03, palette.shadow);
      archBay(panel, 0, 0.95, 0.17, 1.14, 2.55, 0.73, 2.17, palette.ivory, palette.mosqueTrim);
    }
  }

  box(parent, 0, 4.82, 0.48, 5.0, 0.61, 4.25, palette.ivory);
  mosqueDome(parent, 1.0, 5.62, 2.12, 2.13);
  mosqueDome(parent, -3.35, 5.19, 1.77, 1.88);
  for (const x of [-5.2, 5.2]) {
    for (const z of [-4.65, 3.47]) {
      box(parent, x, 0, z, 1.08, 0.4, 1.08, palette.granite);
      column(parent, x, 0.4, z, 0.42, 0.53, 4.38, palette.ivory, 8);
      column(parent, x, 4.62, z, 0.65, 0.47, 0.29, palette.mosqueTrim, 12);
      column(parent, x, 4.91, z, 0.56, 0.56, 0.19, palette.ivory, 12);
      column(parent, x, 5.1, z, 0.27, 0.38, 1.25, palette.ivory, 8);
      column(parent, x, 6.31, z, 0.45, 0.28, 0.17, palette.mosqueTrim, 12);
      lathedDome(parent, x, 6.48, z, 0.38, 0.58, palette.gold);
      column(parent, x, 7.05, z, 0.025, 0.065, 0.25, palette.goldDark, 8);
    }
  }
  tree(parent, -8.4, -5.15, 0.77);
}

export function createHeritageScene(site: Site, hotspots: TourHotspot[]) {
  const waterfront = site.id === "thian-hock-keng";
  const sky = waterfront ? 0xcfdad1 : 0xd6d9cc;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, 29, 66);
  scene.add(new THREE.HemisphereLight(0xfff5e7, 0x625c52, 1.95));

  const sun = new THREE.DirectionalLight(0xffe7c8, 2.65);
  sun.position.set(-11, 17, 13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 16, bottom: -15, near: 1, far: 43 });
  sun.shadow.normalBias = 0.035;
  sun.shadow.bias = -0.0002;
  scene.add(sun);

  if (waterfront) thianHockKeng(scene);
  else if (site.id === "sri-mariamman-temple") sriMariamman(scene);
  else sultanMosque(scene);

  const ground = mesh(scene, new THREE.PlaneGeometry(170, 170), palette.earth, [0, -0.16, 0]);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  return { scene, positions: new Map(hotspots.map(({ id, position }) => [id, new THREE.Vector3(...position)])) };
}
