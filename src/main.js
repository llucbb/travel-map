import * as d3 from 'd3';
import { feature as topojsonFeature } from 'topojson-client';
import worldData from 'world-atlas/countries-110m.json';
import { featureKey, countryMeta } from './countries.js';
import { subscribe, toggle, getStatus } from './state.js';
import { initUI, setSelectionInfo } from './ui.js';
import { polylabel } from './polylabel.js';

// --- Datos base ---
const features = topojsonFeature(worldData, worldData.objects.countries).features;
const allCountries = features.map((f) => {
  const key = featureKey(f);
  const meta = countryMeta(key);
  return { key, nameEs: meta.nameEs, continent: meta.continent };
});

// --- Estado del render (module-level para usar en suscripciones) ---
let svg, g, gCountries, gLabels, projection, pathGen, zoom;
let countrySelection, labelSelection, labelData;
let width = 0;
let height = 0;
let currentK = 1;
let highlightedKey = null;
let highlightTimer = null;

// Parámetros de tipografía para etiquetas adaptativas.
const LABEL_MAX_FS = 11;    // tamaño máximo en pantalla (px)
const LABEL_MIN_FS = 7;     // por debajo de esto se oculta la etiqueta
const LABEL_CHAR = 0.56;    // ancho aprox. de un carácter relativo al tamaño de fuente
const LABEL_OVERFLOW = 1.25; // cuánto puede desbordar la etiqueta sobre el país (1 = justo)
const LABEL_HEIGHT_RATIO = 1.0; // fracción de la altura del país que puede ocupar

const tooltipEl = document.getElementById('tooltip');
const container = document.getElementById('map-container');
const DEFAULT_INFO = 'Selecciona un país en el mapa.';

function statusText(status) {
  return status === 'visited' ? 'Visitado' : status === 'desired' ? 'Deseado' : 'No marcado';
}

// Devuelve un feature equivalente al de entrada pero reducido a su polígono de
// mayor área. Para países con un único polígono (la mayoría) es idéntico al
// original. Para MultiPolygons (Francia con Guayana, archipiélagos, etc.)
// devuelve solo el trozo principal, de modo que el centroide y los límites
// usados para la etiqueta caigan dentro del territorio principal en lugar de
// en medio del océano o sobre otro país.
function largestPolygonFeature(feature) {
  const geom = feature.geometry;
  let polygons;
  if (geom.type === 'Polygon') {
    polygons = [geom.coordinates];
  } else if (geom.type === 'MultiPolygon') {
    polygons = geom.coordinates;
  } else {
    return feature;
  }
  if (polygons.length === 1) {
    return feature;
  }
  let bestIdx = 0;
  let bestArea = -1;
  for (let i = 0; i < polygons.length; i++) {
    const area = d3.geoArea({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: polygons[i] }
    });
    if (area > bestArea) {
      bestArea = area;
      bestIdx = i;
    }
  }
  return {
    type: 'Feature',
    id: feature.id,
    properties: feature.properties,
    geometry: { type: 'Polygon', coordinates: polygons[bestIdx] }
  };
}

// Anclaje óptimo para la etiqueta: proyecta el anillo exterior del polígono a
// coordenadas de pantalla y calcula el polo de inaccesibilidad (punto interior
// más alejado del borde), que siempre cae dentro del polígono incluso para
// formas cóncavas (Chile, Vietnam, Croacia...). Si la proyección recorta el
// polígono (puntos nulos) o este es degenerado, se usa el centroide como
// respaldo.
function labelAnchor(feature, projection, pathGen) {
  const geom = feature.geometry;
  const outer = geom.type === 'Polygon' ? geom.coordinates[0] : geom.type === 'MultiPolygon' ? geom.coordinates[0][0] : null;
  if (outer) {
    const ring = [];
    for (const pt of outer) {
      const p = projection(pt);
      if (p) ring.push(p);
    }
    if (ring.length >= 3) {
      return polylabel(ring, 0.5);
    }
  }
  return pathGen.centroid(feature);
}

function render() {
  width = container.clientWidth;
  height = container.clientHeight;
  if (width === 0 || height === 0) return;

  svg = d3
    .select('#map')
    .attr('viewBox', `0 0 ${width} ${height}`)
    .attr('preserveAspectRatio', 'xMidYMid meet');

  svg.selectAll('*').remove();

  projection = d3
    .geoNaturalEarth1()
    .fitExtent(
      [
        [12, 12],
        [width - 12, height - 12]
      ],
      { type: 'Sphere' }
    );
  pathGen = d3.geoPath(projection);

  g = svg.append('g');

  // Esfera (océano)
  g.append('path').datum({ type: 'Sphere' }).attr('class', 'sphere').attr('d', pathGen);

  // Graticule (líneas de referencia)
  const graticule = d3.geoGraticule().step([20, 20]);
  g.append('path').datum(graticule()).attr('class', 'graticule').attr('d', pathGen);

  // Países
  gCountries = g.append('g').attr('class', 'countries');
  countrySelection = gCountries
    .selectAll('path.country')
    .data(features)
    .enter()
    .append('path')
    .attr('class', (f) => countryClass(f))
    .attr('d', pathGen)
    .attr('data-key', (f) => featureKey(f))
    .on('click', (event, d) => {
      const key = featureKey(d);
      toggle(key);
    })
    .on('mouseover', (event, d) => {
      const key = featureKey(d);
      const meta = countryMeta(key);
      const status = getStatus(key);
      const name = meta.nameEs || d.properties.name;
      showTooltip(event, name, status);
      setSelectionInfo(`${name} — ${statusText(status)}`);
    })
    .on('mousemove', (event) => positionTooltip(event))
    .on('mouseout', () => {
      hideTooltip();
      setSelectionInfo(DEFAULT_INFO);
    });

  // Etiquetas de países (visitados/deseados) — capa por encima de los países.
  // Se precalculan centroide y dimensiones de cada país en coordenadas de
  // proyección (sin zoom); la visibilidad y el tamaño se recalculan en
  // updateLabels() según el nivel de zoom actual.
  //
  // Para países con varios polígonos (p. ej. Francia incluye la Guayana
  // Francesa, Japón/Indonesia/Filipinas son archipiélagos), usar el
  // centroide y los límites de TODO el feature coloca la etiqueta fuera del
  // territorio principal. Por eso se usa el polígono de mayor área.
  labelData = features.map((f) => {
    const key = featureKey(f);
    const meta = countryMeta(key);
    const name = meta.nameEs || f.properties.name;
    const labelFeature = largestPolygonFeature(f);
    const [[x0, y0], [x1, y1]] = pathGen.bounds(labelFeature);
    const anchor = labelAnchor(labelFeature, projection, pathGen);
    return { key, name, cx: anchor[0], cy: anchor[1], w: x1 - x0, h: y1 - y0 };
  });

  gLabels = g.append('g').attr('class', 'labels');
  labelSelection = gLabels
    .selectAll('text.country-label')
    .data(labelData)
    .enter()
    .append('text')
    .attr('class', 'country-label')
    .attr('x', (d) => d.cx)
    .attr('y', (d) => d.cy)
    .attr('display', 'none')
    .text((d) => d.name);

  // Zoom / pan
  zoom = d3
    .zoom()
    .scaleExtent([1, 14])
    .translateExtent([
      [-Infinity, -Infinity],
      [Infinity, Infinity]
    ])
    .on('zoom', (event) => {
      currentK = event.transform.k;
      g.attr('transform', event.transform);
      updateLabels();
    });

  svg.call(zoom);

  recolor();
  updateLabels();
}

function countryClass(f) {
  const key = featureKey(f);
  const status = getStatus(key) || '';
  const highlight = key === highlightedKey ? 'search-highlight' : '';
  return ['country', status, highlight].filter(Boolean).join(' ');
}

function recolor() {
  if (!countrySelection) return;
  countrySelection.attr('class', countryClass);
}

// Tamaño de fuente en pantalla para una etiqueta dado el nivel de zoom k.
// Devuelve 0 si el país es tan pequeño que la etiqueta no cabe ni al mínimo.
function labelFontSize(d, k) {
  const byW = (d.w * k * LABEL_OVERFLOW) / Math.max(1, d.name.length * LABEL_CHAR);
  const byH = (d.h * k * LABEL_OVERFLOW) / LABEL_HEIGHT_RATIO;
  return Math.min(LABEL_MAX_FS, byW, byH);
}

// Recalcula qué etiquetas se muestran y su tamaño según el estado y el zoom.
// Solo se muestran las de países visitados/deseados que quepan en pantalla.
// El tamaño en SVG se divide por k para que, tras el escalado del zoom, el
// tamaño visible en pantalla sea el deseado (independiente del zoom).
function updateLabels() {
  if (!labelSelection) return;
  labelSelection
    .attr('display', (d) => {
      if (!getStatus(d.key)) return 'none';
      return labelFontSize(d, currentK) >= LABEL_MIN_FS ? null : 'none';
    })
    .attr('font-size', (d) => {
      const fs = labelFontSize(d, currentK);
      return Math.max(fs, LABEL_MIN_FS) / currentK;
    });
}

function showTooltip(event, name, status) {
  let html = escapeHtml(name);
  if (status) {
    html += `<span class="tooltip-status ${status}">● ${statusText(status)}</span>`;
  }
  tooltipEl.innerHTML = html;
  tooltipEl.hidden = false;
  positionTooltip(event);
}

function positionTooltip(event) {
  const rect = container.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  tooltipEl.style.left = x + 'px';
  tooltipEl.style.top = y + 'px';
}

function hideTooltip() {
  tooltipEl.hidden = true;
}

function zoomToCountry(key) {
  const f = features.find((x) => featureKey(x) === key);
  if (!f || !pathGen) return;

  const [[x0, y0], [x1, y1]] = pathGen.bounds(f);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const scale = Math.max(
    1,
    Math.min(14, 0.7 / Math.max(dx / width, dy / height))
  );
  const transform = d3.zoomIdentity
    .translate(width / 2 - cx * scale, height / 2 - cy * scale)
    .scale(scale);

  svg.transition().duration(750).call(zoom.transform, transform);

  highlightedKey = key;
  recolor();
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => {
    if (highlightedKey === key) {
      highlightedKey = null;
      recolor();
    }
  }, 2600);
}

function zoomBy(factor) {
  svg.transition().duration(250).call(zoom.scaleBy, factor);
}

function zoomReset() {
  svg.transition().duration(500).call(zoom.transform, d3.zoomIdentity);
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

// --- Init ---
render();

initUI({
  allCountries,
  onSearchSelect: zoomToCountry,
  onZoomIn: () => zoomBy(1.5),
  onZoomOut: () => zoomBy(1 / 1.5),
  onZoomReset: zoomReset
});

subscribe(() => {
  recolor();
  updateLabels();
});
setSelectionInfo(DEFAULT_INFO);

// --- Resize (re-render con debounce) ---
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const newW = container.clientWidth;
    const newH = container.clientHeight;
    if (newW === width && newH === height) return;
    render();
  }, 200);
});
