/** A regular grid of heights. Vertex (i, j) is at x = originX + i·cellSize, z = originZ + j·cellSize. */
export interface HeightField {
  originX: number;
  originZ: number;
  cellSize: number;
  /** Number of cells along x and z (vertices are one more). */
  cellsX: number;
  cellsZ: number;
  /** Row-major by z: index = j * (cellsX + 1) + i. */
  heights: Float32Array;
}

/**
 * Height of the terrain surface at (x, z), exactly as the mesh and the collider
 * see it: each cell is two triangles split along its (i, j)–(i+1, j+1) diagonal.
 * Outside the grid: clamped to the edge.
 */
export function sampleHeight(field: HeightField, x: number, z: number): number {
  const fx = Math.min(Math.max((x - field.originX) / field.cellSize, 0), field.cellsX);
  const fz = Math.min(Math.max((z - field.originZ) / field.cellSize, 0), field.cellsZ);
  const i = Math.min(Math.floor(fx), field.cellsX - 1);
  const j = Math.min(Math.floor(fz), field.cellsZ - 1);
  const u = fx - i, v = fz - j;
  const row = field.cellsX + 1;
  const h = field.heights;
  const h00 = h[j * row + i], h10 = h[j * row + i + 1];
  const h01 = h[(j + 1) * row + i], h11 = h[(j + 1) * row + i + 1];
  return v >= u
    ? h00 + (h11 - h01) * u + (h01 - h00) * v // triangle (i,j) (i,j+1) (i+1,j+1)
    : h00 + (h10 - h00) * u + (h11 - h10) * v; // triangle (i,j) (i+1,j+1) (i+1,j)
}

export function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

/** Eases heights into flat ledges `step` tall with steep risers between. */
export function terrace(h: number, step: number): number {
  if (step <= 0) return h;
  const level = Math.floor(h / step), f = h / step - level;
  const k = 4; // riser steepness
  return (level + f ** k / (f ** k + (1 - f) ** k)) * step;
}

export function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1);
}
