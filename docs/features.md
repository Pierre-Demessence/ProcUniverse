# Features

Shipped features. Planned work is in [backlog.md](backlog.md).

## Navigation and view

| Feature | Description |
| ------- | ----------- |
| Pan and zoom camera | Left-drag pans; scroll zooms toward the cursor, with rapid scrolls accelerating so the full zoom range is a quick flick. Trackpad scrolling zooms in proportion to the distance scrolled, and a trackpad pinch follows the fingers. Zoom reaches ~150 m per pixel, so even the smallest moon can fill the screen. |
| 3D system view | Three.js (WebGPU with WebGL2 fallback) draws each planetary system in 3D — lit rotating spheres and inclined orbits; right-drag orbits and tilts the view freely (trackball style — over the poles and under the disk, no stops). The "Flatten" button snaps straight top-down and back to the prior angle. |
| Renderer | Three.js renders every tier; labels, the selection reticle and the HUD draw on a transparent 2D overlay. If neither WebGPU nor WebGL is available, a notice says so. |
| LOD streaming | Tiers chosen by the camera's distance from its focus (systems → star field → galaxy glow → galaxy field → cosmic web) with sector streaming and a floating render origin that rebases in all three axes. |
| One 3D camera | Every tier is seen through the same perspective camera: right-drag orbits and tilts, left-drag pans along the reference plane (a system's disk, the host galaxy's disk, or the universe's +z plane), the wheel zooms onto the point under the cursor, and Flatten looks straight down that plane, at any zoom. Zooming out never swings the view to a mirrored top-down image. |
| 3D star field | Zoomed out of a system (~300 AU to ~16 ly of camera distance), each system is a bloomed star sprite in a true 3D neighbourhood, seen through the same orbit / tilt camera as the system view. Brightness follows luminosity and distance, the brightest stars get diffraction spikes and name labels. Hovering a star names it; clicking flies into its system and selects the star; the wheel zooms onto the star under the cursor. |
| System ↔ star cross-fade | Zooming out of a system is one continuous camera move: over a zoom band planets, moons and orbit lines fade away while neighbouring stars fade in, the view swings from the system's own disk plane to the host galaxy's disk plane, and the system's star hands over from its sphere to its sprite. |
| Reference grid | Adaptive world grid and axes for spatial feedback. |
| Scale bar | A map-style bar one grid-cell wide labels the current view scale, auto-selecting km / AU / ly. |
| Coordinate readout | Bottom-left readout of the view-centre world position in x, y, z (auto-scaled AU / ly / kly / Mly) plus the current galaxy and the offset from its centre. |
| Location tree | A top-left panel shows where the camera is as a hierarchy (Universe → Galaxy → System → Planet → Moon), growing as you zoom in. Clicking a node pins it in the inspector; the current selection is highlighted. |
| Camera focus and lock | "Zoom to" in the inspector frames the selected body and its satellites (a system wider than the system view is framed to its edge, so the body stays selected); "Lock" (planets and moons) keeps the body centred while you zoom, releasing on pan, re-select, or zooming out past it. |
| Bookmarks | ☆ in the inspector bookmarks any body, galaxy, or the universe. A bookmark panel offers Zoom-to and Inspect; bookmarks persist with the universe save. |
| Return to origin | A bottom-centre button reframes the home galaxy. |
| FPS HUD | Frame-time / FPS overlay via the engine `stats` module. |

## Universe generation

| Feature | Description |
| ------- | ----------- |
| Deterministic universe | The whole universe is a pure function of the world seed and coordinates; reloading regenerates it identically. |
| Galaxy structure | 3D galaxies of varied morphology (spiral, barred, elliptical, lenticular, dwarfs), each a thin disk with a bulge and a faint halo (or a triaxial ellipsoid) pointing its own way, cluster into a 3D cosmic web of filaments and voids; star placement follows each galaxy's density at realistic stellar densities. |
| Stellar populations | Star colours follow galactic position: star-forming arms skew hot and blue, old cores and elliptical / lenticular galaxies cool and red. |
| Central black holes | Each galaxy hosts a supermassive black hole (M–σ-style mass, Schwarzschild radius, AGN activity), inspectable like any body. |
| Physical star data | Each star's seeded mass (Kroupa IMF) derives luminosity, radius, temperature, spectral class, lifetime, and a blackbody colour. |
| Planet physics | Per-planet mass, type, radius, density, temperatures, atmosphere, rotation, obliquity, rings, and habitability, derived from the seed. |
| Moons | Major moons per planet, with counts that follow planet mass and Hill-sphere size; pickable, inspectable, and listed in the location tree. |
| Keplerian orbits | Elliptical, gently inclined orbits whose period follows the host mass and semi-major axis, faster at periapsis. |
| Realistic scale | AU within systems, light-years between stars; orbital periods are real years. A "usable" body-scale option floors body sizes so they stay visible. |
| Body naming | Deterministic, seed-derived names (human-readable by default, catalogue style in Options), shown in the inspector and as labels that track each body. |

## System visuals (3D)

| Feature | Description |
| ------- | ----------- |
| Star shading | Grainy, slowly boiling plasma in the false-colour style of ultraviolet Sun photos (fine granulation with darker speckled patches, colour from the star's temperature), a bright rim, gentle flicker, a haze round the disc and a few wispy prominences drifting on the limb; the hottest grains bloom, and a distant star stays a flat glare dot. The star is the scene's point light. |
| Background starfield | A galaxy-aware sky dome whose density and colour follow the local galaxy: a patchy Milky-Way band (star clouds, dark dust lanes, a warm bulge toward the core) that the stars follow, open clusters, mostly faint stars with a few bright, larger ones (the brightest glow via bloom) and per-star colours mixed around white. |
| Planet rings | Translucent, star-lit rings with a planet-shadow band, colour by temperature, and per-planet gaps, ringlets, and opacity. |
| Oblateness | Fast-rotating planets bulge at the equator. |
| Rocky surfaces | Rocky and super-Earth planets show terrain coloured by surface temperature, craters (softened under an atmosphere), oceans on liquid-water worlds, ice caps that grow as they cool, glowing lava on molten worlds, and relief that catches the star light. |
| Moon surfaces | Moons show heavily cratered grey regolith or ice (small, cold, low-density moons are icy) at their planet's temperature; tidally locked moons keep one face toward their planet. |
| Cloud layer | Rocky worlds that keep an atmosphere wear a lit cloud layer: broken white swirls on Earth-like worlds, a Venus-like overcast on runaway-greenhouse worlds, sparse wisps under thin air. |
| Atmosphere glow | Planets that keep an atmosphere show a soft halo at the sunlit limb, tinted by atmosphere type and the star's colour, wrapping faintly into the night side. |

## Data, time, and persistence

| Feature | Description |
| ------- | ----------- |
| Body inspector | Click a body to pin a panel of its seed-derived physics, with tooltips and unit conversions; Escape or an empty-space click dismisses. |
| Time controls | Simulation-date readout (epoch 2100-01-01 UTC) and a stepped speed slider from pause up to fast-forward. |
| Options menu | Temperature, distance, and number display units; value mode; detail level; body scale; naming style; renderer. |
| Universe save | Seed, camera view (including 3D orbit angle), sim clock and speed, and bookmarks are saved together; a new universe resets them as a unit. |
| Preferences | Display options persist separately so they survive a new universe. |
