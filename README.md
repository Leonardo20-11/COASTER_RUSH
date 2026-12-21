# COASTER RUSH — Rail Grind Edition

A 3D rail-grinding game set in a tropical archipelago. The rider grinds a single
narrow metallic rail suspended high above the ocean, in the style of classic
3D platformer rail sections (Ratchet & Clank: Quest for Booty / Crash Bandicoot).

## Controls
- Left / Right Arrow: lean / dodge sideways on the rail (also grabs offset coins)
- Up Arrow / Space: jump (gaps, barriers, cargo)
- Down Arrow: duck under overhead gates
- P: pause; M: mute
- Touch devices: use the four on-screen buttons (LEAN / JUMP / DUCK)

## Gameplay
- The rail is a single narrow steel beam with a glowing grind strip; it breaks
  at gaps that must be jumped.
- Central hazards: low barriers and cargo stacks (jump), overhead gates (duck).
- Side hazards: spinning saw arms mounted on the rail's flanks — lean to the
  opposite side (or jump) to dodge them.
- Coins come in centered lines, "lean lines" on one side, and arcs over gaps.

## World
- Animated ocean far below, distant misty island mountains, drifting cloud
  clusters, low sea mist, wind turbines, rocky spires, wooden footbridges,
  palm islets and supply docks — all recycled along the endless track.
- The character grinds with magnetic boots that emit glowing sparks.

## Hero & presentation
- Detailed sci-fi adventurer: aviator goggles, mohawk crest, oversized mechanical
  jetpack with glowing vents and thrusters, armored grind boots with magnetic soles.
- Procedural animation: weight shift, dynamic knee bend, arm-balancing wave,
  360° air flip on jumps, aerodynamic crouch when ducking, and spring-driven
  secondary motion on the scarf, straps and antenna.
- Camera juice: speed-scaled FOV, shake on landing/near-miss/boost, speed lines.

## Audio (fully procedural Web Audio, no files)
- Continuous metallic grind loop: pitch/volume track speed, cuts out mid-air.
- SFX: jump whoosh, landing clank, duck hydraulics, hazard zap, turbine roar
  on speed milestones.
- Ambience: ocean waves and rushing wind.

## Stability improvements
- Rider position and jump height are calculated in the rail's local coordinate frame, including on curves and banked sections.
- Lean movement uses frame-rate-independent easing and a capped lateral velocity.
- Character animation easing is also frame-rate independent.

## Run locally
Open a terminal in this folder and run `python -m http.server 8080`, then visit `http://localhost:8080`.

All project files are in this folder's root; there are no nested project folders.
