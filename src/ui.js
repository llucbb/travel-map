// Lógica del panel lateral: modo, buscador, estadísticas y controles.
import { getMode, setMode, getSets, clearAll, subscribe } from './state.js';

let allCountries = []; // [{ key, nameEs, continent }]
let onSearchSelectKey = null;
let activeResultIndex = -1;
let currentResults = [];

const accentFold = (s) =>
  (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function $(id) {
  return document.getElementById(id);
}

export function initUI({ allCountries: countries, onSearchSelect, onZoomIn, onZoomOut, onZoomReset }) {
  allCountries = countries;
  onSearchSelectKey = onSearchSelect;

  // --- Botones de modo ---
  const modeBtns = document.querySelectorAll('.mode-btn');
  const syncModeBtns = () => {
    const mode = getMode();
    modeBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === mode));
    $('mode-hint').textContent =
      mode === 'visited'
        ? 'Haz clic en un país para marcarlo como visitado.'
        : 'Haz clic en un país para marcarlo como deseado.';
  };
  modeBtns.forEach((btn) =>
    btn.addEventListener('click', () => {
      setMode(btn.dataset.mode);
      syncModeBtns();
    })
  );
  syncModeBtns();

  // --- Buscador ---
  const search = $('search');
  const results = $('search-results');
  search.addEventListener('input', () => renderResults(search.value));
  search.addEventListener('keydown', (e) => onSearchKeydown(e));
  search.addEventListener('focus', () => {
    if (search.value) renderResults(search.value);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrap')) results.hidden = true;
  });

  // --- Controles del mapa ---
  $('zoom-in').addEventListener('click', onZoomIn);
  $('zoom-out').addEventListener('click', onZoomOut);
  $('zoom-reset').addEventListener('click', onZoomReset);

  // --- Borrar todo ---
  $('clear-all').addEventListener('click', () => {
    const sets = getSets();
    if (sets.visited.size === 0 && sets.desired.size === 0) return;
    if (confirm('¿Borrar todos los países marcados?')) clearAll();
  });

  subscribe(updateStats);
  updateStats();
}

function renderResults(query) {
  const results = $('search-results');
  const q = accentFold(query.trim());
  if (!q) {
    results.hidden = true;
    results.innerHTML = '';
    currentResults = [];
    return;
  }
  currentResults = allCountries
    .filter((c) => accentFold(c.nameEs).includes(q))
    .sort((a, b) => {
      const aStarts = accentFold(a.nameEs).startsWith(q) ? 0 : 1;
      const bStarts = accentFold(b.nameEs).startsWith(q) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return a.nameEs.localeCompare(b.nameEs, 'es');
    })
    .slice(0, 8);

  if (currentResults.length === 0) {
    results.innerHTML = '<li class="no-results">Sin resultados</li>';
    results.hidden = false;
    activeResultIndex = -1;
    return;
  }

  results.innerHTML = currentResults
    .map(
      (c, i) =>
        `<li data-index="${i}" data-key="${c.key}"><span>${escapeHtml(c.nameEs)}</span><span class="result-continent">${c.continent}</span></li>`
    )
    .join('');
  results.hidden = false;
  activeResultIndex = -1;

  results.querySelectorAll('li[data-key]').forEach((li) => {
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const key = li.dataset.key;
      selectResult(key);
    });
  });
}

function onSearchKeydown(e) {
  const results = $('search-results');
  if (results.hidden || currentResults.length === 0) {
    if (e.key === 'Enter' && currentResults.length) selectResult(currentResults[0].key);
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    activeResultIndex = (activeResultIndex + 1) % currentResults.length;
    highlightResult();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    activeResultIndex = (activeResultIndex - 1 + currentResults.length) % currentResults.length;
    highlightResult();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const idx = activeResultIndex >= 0 ? activeResultIndex : 0;
    selectResult(currentResults[idx].key);
  } else if (e.key === 'Escape') {
    results.hidden = true;
  }
}

function highlightResult() {
  const items = $('search-results').querySelectorAll('li[data-key]');
  items.forEach((li, i) => li.classList.toggle('active', i === activeResultIndex));
  const active = items[activeResultIndex];
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function selectResult(key) {
  const meta = allCountries.find((c) => c.key === key);
  $('search').value = meta ? meta.nameEs : '';
  $('search-results').hidden = true;
  $('search').blur();
  if (onSearchSelectKey) onSearchSelectKey(key);
}

function updateStats() {
  const { visited, desired } = getSets();
  const total = allCountries.length;
  const visitedCount = visited.size;
  const desiredCount = desired.size;
  const pct = total > 0 ? (visitedCount / total) * 100 : 0;

  $('stat-visited').textContent = visitedCount;
  $('stat-desired').textContent = desiredCount;
  $('stat-percent').textContent = formatPercent(pct);

  // Desglose por continente
  const byContinent = {};
  for (const c of allCountries) {
    byContinent[c.continent] = byContinent[c.continent] || { total: 0, visited: 0, desired: 0 };
    byContinent[c.continent].total++;
  }
  for (const key of visited) {
    const c = allCountries.find((x) => x.key === key);
    if (c) byContinent[c.continent].visited++;
  }
  for (const key of desired) {
    const c = allCountries.find((x) => x.key === key);
    if (c) byContinent[c.continent].desired++;
  }

  const list = $('continent-stats');
  list.innerHTML = Object.entries(byContinent)
    .sort((a, b) => a[0].localeCompare(b[0], 'es'))
    .map(([name, d]) => {
      const totalPct = d.total > 0 ? (d.visited / d.total) * 100 : 0;
      const desiredPct = d.total > 0 ? (d.desired / d.total) * 100 : 0;
      return (
        `<li>` +
        `<span class="continent-name">${name}</span>` +
        `<span class="continent-bar">` +
        `<span class="continent-bar-fill" style="width:${totalPct}%; background:var(--visited);"></span>` +
        `<span class="continent-bar-fill" style="left:${totalPct}%; width:${desiredPct}%; background:var(--desired);"></span>` +
        `</span>` +
        `<span class="continent-count">${d.visited}/${d.total}</span>` +
        `</li>`
      );
    })
    .join('');
}

export function setSelectionInfo(text) {
  $('selection-info').textContent = text;
}

function formatPercent(p) {
  const s = p.toFixed(1).replace(/\.0$/, '');
  return s + '%';
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}
