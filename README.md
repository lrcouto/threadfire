# Threadfire

A 3D third-person aerial combat game: dragons dogfighting in a canyon, with simple, retro, low-poly graphics inspired by PlayStation and Nintendo 64 era games. Built with [Three.js](https://threejs.org/) and TypeScript.

**Play the test build:** https://lrcouto.github.io/threadfire/

## Status: early test version

This is a flight prototype, shared to get feedback on how flying feels. What's there:

- Flying a placeholder dragon over a test arena of pillars and gates
- Bumping into obstacles slows you down (no damage yet)
- Hovering, a ram dash, and bolts fired from the dragon's head, which aims where you look

What isn't there yet: the canyon (it will be procedurally generated), opponents, damage, the real dragon model, customization, menus and multiplayer.

Expect debug overlays, placeholder art and things changing between versions.

## Controls

Click the game to capture the mouse; press Esc to release it.

| Action | Keyboard and mouse | Gamepad (Xbox names) |
|---|---|---|
| Pitch (nose down / up) | W / S | Left stick up / down |
| Yaw (turn) | A / D | Left stick left / right |
| Roll | Q / E | LB / RB |
| Boost | Left Shift | RT |
| Brake (hold to hover) | Space | LT |
| Look and aim | Mouse | Right stick |
| Fire bolts | Left mouse button | X |
| Ram dash | Right mouse button | Y |

A gamepad shows up after you press one of its buttons.

## Feedback on flight feel

Press <kbd>`</kbd> (the key left of 1) to open the tuning panel. Every slider changes the game live. If you find settings you like, press **copy flight params** and send the copied text along with your feedback.

## Running locally

Requires Node.js (the version is in `.nvmrc`; with [nvm](https://github.com/nvm-sh/nvm), run `nvm use`).

```bash
npm install
npm run dev     # dev server with hot reload
npm run build   # type-check and build into dist/
```
