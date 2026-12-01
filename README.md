# PHYSICS FIGHT 2.0

A high-FPS **Full-Screen Screen-Scrolling Pixel + Vector** physics geometric brawler built with **Phaser 4.2.1**, **Matter.js** rigid-body physics, **TypeScript**, **Vite**, and zero-leak **Web Audio API** synthesis.

## Highlights

- **100% Full-Bleed Responsive Viewport + Fullscreen Toggle**: Uses `Phaser.Scale.RESIZE` (`fullscreenTarget: 'game-root'`) + in-game **Fullscreen (`F11`)** buttons so there are **zero letterbox black bars** on widescreen, split-pane, tablet, or mobile.
- **2600px Multi-Zone Screen-Scrolling Stages**: Smooth player-focused scrolling camera with velocity look-ahead, dynamic nearby-rival framing, multi-layer parallax skylines, scrolling pixel-art lava/ocean `TileSprite` hazards, and **off-screen directional radar arrows** (`m` distance).
- **Hybrid Chunky Pixel Art + Cel-Shaded Vector Atlas**: Pre-baked pixel-art weapons, hats, crates, TNT barrels, parachutes, and hazards paired with multi-layered cel-shaded vector geometric fighters and 40 pre-rendered expressive faces.
- **Locked High-FPS GPU Pipeline**: Zero per-frame `Graphics` triangulation, zero heavy full-screen WebGL glow filters, cached HUD `Text` updates, live `FPS` monitor, and pre-baked WebAudio buffers with voice throttling.
- **Explosive Asymmetric Physics Combat**:
  - **Mid-Air Meteor Slam** (`S`/`Down` + `Attack` in mid-air) with `2x` shockwave radius for **Blocky (Square)**
  - **Supersonic Dash-Ram Tackle** (`G`/`Shift`) with `1.85x` spearhead launch for **Spike (Triangle)**
  - **Wall-Slam Crits**, **Escalating Knockback Ragdoll**, **Overdrive Fever**, **Hitstop Freeze-Frames**, and **5 Ready-to-Grab Stage Weapons** on every scrolling map!

## Quick Start

```bash
npm install
npm run dev
```

## Production Build (< 500 KB Gzip Poki-Ready Bundle)

```bash
npm run build
```
