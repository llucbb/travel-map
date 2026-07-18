// Polo de inaccesibilidad (polylabel) en coordenadas de pantalla.
// Devuelve el punto interior de un polígono más alejado de su contorno:
// el mejor anclaje para una etiqueta, garantizado dentro del polígono
// (salvo polígonos degenerados). Resuelve el problema del centroide
// geométrico, que para formas cóncavas (Chile, Vietnam, Croacia, etc.)
// cae fuera del polígono.

// Distancia de un punto al contorno (array de [x,y]). Negativa si el punto
// está fuera del polígono (ray-casting), positiva si está dentro.
function pointToRingDistance(px, py, ring) {
  let inside = false;
  let minDistSq = Infinity;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    // Test punto-en-polígono (ray casting)
    if (yi > py !== yj > py) {
      const xInt = xi + ((py - yi) / (yj - yi)) * (xj - xi);
      if (px < xInt) inside = !inside;
    }
    // Distancia al segmento (xi,yi)-(xj,yj)
    const dx = xj - xi, dy = yj - yi;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : ((px - xi) * dx + (py - yi) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const cx = xi + t * dx, cy = yi + t * dy;
    const ddx = px - cx, ddy = py - cy;
    const distSq = ddx * ddx + ddy * ddy;
    if (distSq < minDistSq) minDistSq = distSq;
  }
  const dist = Math.sqrt(minDistSq);
  return inside ? dist : -dist;
}

class Cell {
  constructor(x, y, h, ring) {
    this.x = x;
    this.y = y;
    this.h = h; // mitad del tamaño de la celda
    this.d = pointToRingDistance(x, y, ring); // distancia al contorno
    this.far = this.d + h; // cota superior de distancia alcanzable en esta celda
  }
}

// polylabel(ring, precision) -> [x, y]
// ring: array de [x, y] en coordenadas de pantalla (anillo exterior).
// precision: precisión deseada en las mismas unidades (px).
export function polylabel(ring, precision = 1) {
  if (ring.length < 3) return [ring[0][0], ring[0][1]];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  const cellSize = Math.min(width, height);
  if (cellSize <= 0) return [(minX + maxX) / 2, (minY + maxY) / 2];

  const h = cellSize / 2;

  // Cola de prioridad (array simple ordenado por `far` descendente).
  // Lo suficientemente pequeño para estos polígonos; evita dependencias.
  const queue = [];
  // Rejilla inicial que cubre el bounding box.
  for (let x = minX; x <= maxX; x += cellSize) {
    for (let y = minY; y <= maxY; y += cellSize) {
      queue.push(new Cell(x + h, y + h, h, ring));
    }
  }
  queue.sort((a, b) => b.far - a.far);

  let best = queue[0]; // mejor celda procesada (mayor d)
  // Refinamiento tipo quad-tree: se subdivide la mejor celda de la cola
  // mientras su cota superior supere al mejor encontrado + precisión.
  while (queue.length) {
    const cell = queue.shift();
    if (cell.far - best.d <= precision) break;
    const nh = cell.h / 2;
    queue.push(
      new Cell(cell.x - nh, cell.y - nh, nh, ring),
      new Cell(cell.x + nh, cell.y - nh, nh, ring),
      new Cell(cell.x - nh, cell.y + nh, nh, ring),
      new Cell(cell.x + nh, cell.y + nh, nh, ring)
    );
    queue.sort((a, b) => b.far - a.far);
    if (cell.d > best.d) best = cell;
  }

  return [best.x, best.y];
}
