# COASTER RUSH — Rail Ride Edition

A 3D single-rail riding game. The rider slides on a magnetic board aligned to the rail instead of running on foot.

## Controls
- Left / Right Arrow: shift sideways along the rail
- Up Arrow / Space: jump
- Down Arrow: crouch under overhead obstacles
- P: pause; M: mute
- Touch devices: use the four on-screen directional buttons

## Stability improvements
- Rider position and jump height are calculated in the rail's local coordinate frame, including on curves and banked sections.
- Side-to-side movement uses frame-rate-independent easing and a capped lateral velocity to reduce snapping and animation spikes.
- Character animation easing is also frame-rate independent.

## Run locally
Open a terminal in this folder and run `python -m http.server 8080`, then visit `http://localhost:8080`.

All project files are in this folder's root; there are no nested project folders.
