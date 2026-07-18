# AGENTS.md — World Travel Map

## Project Overview

Interactive world map for marking visited and desired countries. Built with Vite + vanilla JavaScript, using D3.js and TopoJSON for map rendering from world-atlas data.

## Key Files

- `src/main.js` — Entry point: map rendering, zoom/pan, labels, tooltips
- `src/state.js` — State management with localStorage persistence
- `src/ui.js` — Sidebar UI: mode selection, search, statistics
- `src/countries.js` — Country metadata (Spanish names, continents, ISO codes)
- `src/polylabel.js` — Label placement algorithm (pole of inaccessibility)
- `src/styles.css` — All styling (dark theme, responsive layout)
- `index.html` — HTML structure with sidebar and map container

## Architecture

### Data Flow
1. `countries-110m.json` (from world-atlas) provides TopoJSON geometry
2. `featureKey()` converts feature IDs to string keys (ISO numeric or "name:" prefix for non-standard entities like Kosovo)
3. State stores Sets of country keys for visited/desired status
4. D3 renders SVG paths with zoom/pan via `d3.zoom()`

### Module Responsibilities
- **main.js**: SVG rendering, projection (NaturalEarth1), path generation, zoom handling, label sizing/visibility based on zoom level
- **state.js**: Pure state management, localStorage serialization, pub/sub for UI updates
- **ui.js**: DOM manipulation for sidebar controls, search with accent-folding, continent statistics
- **countries.js**: Static country data lookup, feature key extraction

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Start dev server (port 5173)
npm run build        # Production build to dist/
npm run preview      # Preview production build
```

## Critical Implementation Details

### Country Key System
- Standard countries use ISO 3166-1 numeric codes as strings ("076" for Brazil)
- Non-standard entities (Kosovo, N. Cyprus, Somaliland) use "name:" + English name from TopoJSON
- `featureKey()` handles this conversion; `countryMeta()` looks up metadata

### Label Placement
- Uses polylabel algorithm (pole of inaccessibility) for optimal label positioning
- Labels only appear for visited/desired countries when zoom level allows
- Font size adapts to country size and zoom level with configurable thresholds
- Multi-polygon countries (France, Japan) use largest polygon for label anchor

### Zoom Behavior
- Scale extent: 1x to 14x
- Labels recalculate visibility and size on every zoom event
- Search results trigger animated zoom to country with temporary highlight

### State Persistence
- localStorage key: "world-travel-map:v1"
- Stores: visited array, desired array, current mode
- Toggle logic: removes from other set when switching modes

## UI Structure

- Left sidebar (340px) with mode toggle, search, stats, legend, controls
- Main area: SVG map with tooltip overlay
- Responsive: stacks vertically below 760px width

## Styling Notes

- Dark theme with CSS custom properties
- Color scheme: visited=emerald, desired=amber, unvisited=slate
- Country hover effects and search highlight (white stroke)

## Common Pitfalls

1. **Feature IDs**: Not all countries have numeric IDs; always use `featureKey()` not raw `feature.id`
2. **Multi-polygon countries**: Centroid calculations must use `largestPolygonFeature()` to avoid ocean placement
3. **Label visibility**: Depends on both zoom level and country screen size
4. **Accent handling**: Search uses NFD normalization for Spanish diacritics

## No Build Steps Beyond Vite

- No TypeScript, no testing framework, no linting configured
- Pure vanilla JS with ES modules
- Static assets in `public/` directory