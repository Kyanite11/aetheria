# Aetheria

Living artworks for music, running in the browser. People once thought light traveled through something called the aether, which filled all of space. It turned out there’s no such thing, but it’s a good name for something that turns music into light.

**[Try it live at stefantilke.com/lab/aetheria](https://stefantilke.com/lab/aetheria/)**

![Aetheria with the gallery open and an artwork filling the screen](docs/preview.jpg)

## What's inside

- **55 real-time WebGL2 artworks** across 9 collections, with 326 named variants, 323 curated palettes, and live controls for shaping motion, color, and feel.
- **Zero runtime dependencies:** raw WebGL2 shaders, Web Audio API analysis, and TypeScript bundled with Vite.
- **Private and offline-ready:** no backend, no accounts, and no tracking. Audio stays on your device, and the app installs as a PWA that works offline after the first visit.
- **Desktop and phone UX:** full gallery with live previews, ambient fullscreen mode, live drift/auto-tour, and touch-friendly controls on mobile.

## Listening

Chrome or Edge on desktop can listen directly to a browser tab (Spotify, YouTube, SoundCloud) or system audio (Windows, ChromeOS, macOS 14.2+). Any browser can use the microphone or play a dropped audio file.

Built-in demo tracks:

- Bach, *Goldberg Variations*, Variation 1, played by Kimiko Ishizaka (CC0)
- Sixteen songs by Kyanite11 (Stefan Tilke), made with [Suno](https://suno.com): Let the Quiet Have Its Say, Wider Arc, Porch Light, This City Opens, One Honest Hour, Slow Glow, Night Taxi, Glass Elevator, Zero Hour Apartment, The Wrong Year, No Saints Left, The House Always Wins, Good for Business, Sweet Poison, Cut the Power, Delete Me Twice

## As a wallpaper

- **Lively Wallpaper:** add the `dist/` folder (includes `LivelyInfo.json` with `--audio`), or point it at the live site URL with `?wallpaper`. Lively passes system audio automatically.
- **Wallpaper Engine:** create a web wallpaper from `dist/index.html` (`project.json` is included). Wallpaper Engine's audio listener hooks in automatically.
- Jump straight to a specific artwork with `?wallpaper&art=fluid` (or any artwork ID).

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static bundle in dist/
```

## Docs

[BRIEF.md](BRIEF.md) · [RESEARCH.md](RESEARCH.md) · [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) · [ART-DIRECTION.md](ART-DIRECTION.md) · [NIGHT-LOG.md](NIGHT-LOG.md) · [CASE-STUDY.md](CASE-STUDY.md)

## License

The code is under the MIT License, see [LICENSE](LICENSE). The songs by Kyanite11 in `public/audio` are not: they are here for the demo, so please don’t reuse them elsewhere.

Designed and directed by [Stefan Tilke](https://stefantilke.com), built with Claude Code and Gemini.
