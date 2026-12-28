# Tectonic Slide

A planet you can see into. Plates move and the mantle convects at real speed; time warp runs from real time to 10¹³ and doubles from there to about 10¹⁵; and a small craft anchored to a plate is carried wherever the rock takes it, down a trench and into the deep mantle.

    npm start          # serves http://localhost:5180 and opens it (Node 24+, no dependencies)
    npm test           # physics and craft checks

Needs a browser with WebGL 2 and `Float16Array` (Chrome 135+, Firefox 129+). Detail drops automatically on slower GPUs.

## The voyage

You choose where to drop a ship that has no engine. The goal is the centre of the planet. How to get there is for you to work out. The density slider reaches only a little past the densest place the ship has been; leave it at the end and it follows as more unlocks. Reaching the centre opens the sandbox: every density, any spot, new planets. (`/?sandbox` opens it without the trip.)

## Controls

| | |
|---|---|
| Density ruler, `[` `]` | Everything lighter than the chosen density becomes clear |
| True density / Uncompressed | Compare rock as it is, or with the squeeze of depth removed so only hot and cold differ |
| `,` `.` / Space | Warp down, up / pause |
| Drag, scroll | Orbit, zoom |
| Anchor beside a trench / Choose a spot | Place the craft; `F` follows it (also from inside) |
| Drag the navigation ball, or hold W, A, S, D | Steer towards that side of the screen |
| Arrow keys, or the ballast slider | Up lighter, down heavier; left and right turn the heading |
| G | Orange glow where the rock at the ship's depth is rising |
| Go inside, `C` | Ride in the craft: drag to look around, scroll to zoom, `Esc` to leave |
| Sinking crust, `X` | The surface of each plate after it goes down a trench, until heat dissolves it |
| Volcanoes and quakes | Show or hide a sample of where they are likely |

## How it works

`src/engine` has no browser dependencies and runs in a worker, in 0.5-million-year steps (1 or 2 million at the highest warps; `test/fast.test.js` checks that the planet behaves the same). When the page is served by `npm start`, the heavy loops are shared over up to 8 threads (`pool.js`). The renderer plays each step back continuously, so motion is smooth and exact at any warp (at ×1 the craft's odometer counts nanometres).

- **Flow** (`stokes.js`, `sphharm.js`): creeping flow of a spherical shell with depth-dependent viscosity, solved per spherical-harmonic degree (to 32).
- **Plate speeds** (`solvePlates`): not scripted. Each step finds the rotations for which every plate feels zero net torque from slab pull, mantle drag, ridge push and boundary friction. Viscosity and friction were tuned so the result is Earth-like (average 2–4 cm/yr).
- **Boundaries** (`resolve`): each plate is a rigid raster in its own frame. Overlaps subduct, or pile up where continents meet; gaps become new sea floor. Small plates weld and large ones rift; a patch under 1% of the globe that a single other plate surrounds joins that plate. Mountains wear down, and the rock settles along the shores and can grow into new land.
- **Craft** (`slabVel`, `updateCraft`): rigid with its plate; past the trench it uses the same velocity function as the slab rock around it, bending to a 55° dip and handing over to mantle flow between 250 and 700 km; it can freeze into a plate again if an upwelling returns it to about 135 km depth.
- **Renderer** (`src/render`): tracers are splatted into a density volume and plates into a world cube map on the GPU, then one ray-marcher finds where density first exceeds the threshold. The cabin is a second small ray-marcher over the finished image.
- **Sinking crust** (`crustmesh.js`): every patch of sea floor that subducts is tracked with the same velocity function as the slab and joined to its old neighbours, so the sheet stays attached to its plate. It is only a display: `test/display.test.js` checks that the planet evolves identically without it.
- **Volcanoes and quakes** (`hazards.js`, `fx.js`): likely places come from the physics (behind trenches, above upwellings, along plate edges and inside slabs down to 700 km). There would be far too many to draw at high warp, so a small steady number is shown.
- **The lower voyage** (`doors.js`, `core.js`): reading these spoils it.

## Simplifications

The voyage bends the truth more than the planet does: no real ship could move through mantle rock like this, and some of what lies below is enlarged or rests on published ideas that are not settled. The comments in the two files above say which. None of it touches the planet: `test/voyage.test.js` checks it evolves identically.


Viscosity varies with depth only. Slab dip is prescribed. The sheet fades over 55 million years; real crust is not erased so neatly. Rock is opaque: the glow and drifting sparks outside the windows are artistic, coloured by the temperature at that depth. The core does not convect as part of the planet's physics. Below the crust, average density follows PREM (the standard reference Earth). Relief and crust thickness are exaggerated for visibility. "Uncompressed" leaves out the plates' own cold lids, which would otherwise hide the slabs. The planet is fictional; `npm run spinup -- <seed> <Myr>` builds a different starting one.
