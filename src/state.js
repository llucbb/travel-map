// Gestión de estado de selección + persistencia en localStorage.
// Estado: { visited: Set<key>, desired: Set<key> }
// Una clave puede estar en visited o en desired, pero no en ambos.

const STORAGE_KEY = 'world-travel-map:v1';
const MODES = ['visited', 'desired'];

const state = {
  visited: new Set(),
  desired: new Set(),
  mode: 'visited'
};

const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Array.isArray(data.visited)) state.visited = new Set(data.visited);
    if (Array.isArray(data.desired)) state.desired = new Set(data.desired);
    if (MODES.includes(data.mode)) state.mode = data.mode;
  } catch (err) {
    console.warn('No se pudo cargar el estado guardado:', err);
  }
}

function save() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        visited: [...state.visited],
        desired: [...state.desired],
        mode: state.mode
      })
    );
  } catch (err) {
    console.warn('No se pudo guardar el estado:', err);
  }
}

export function getMode() {
  return state.mode;
}

export function setMode(mode) {
  if (!MODES.includes(mode) || mode === state.mode) return;
  state.mode = mode;
  save();
  emit();
}

// Alterna el país en el modo activo:
//  - si ya está en ese estado -> lo quita
//  - si está en el otro estado -> lo mueve a este
//  - si no está -> lo añade a este
export function toggle(key) {
  const other = state.mode === 'visited' ? 'desired' : 'visited';
  if (state[state.mode].has(key)) {
    state[state.mode].delete(key);
  } else {
    state[other].delete(key);
    state[state.mode].add(key);
  }
  save();
  emit();
}

export function getStatus(key) {
  if (state.visited.has(key)) return 'visited';
  if (state.desired.has(key)) return 'desired';
  return null;
}

export function getSets() {
  return {
    visited: new Set(state.visited),
    desired: new Set(state.desired)
  };
}

export function clearAll() {
  state.visited.clear();
  state.desired.clear();
  save();
  emit();
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

load();
