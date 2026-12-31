import type { ArtworkDef } from './types';
import { scope } from './scope';
import { strings } from './strings';
import { wave } from './wave';
import { wisp } from './wisp';
import { harmonics } from './harmonics';
import { loom } from './loom';
import { currents } from './currents';
import { ferrofluid } from './ferrofluid';
import { slipstream } from './slipstream';
import { bounce } from './bounce';
import { fluid } from './fluid';
import { paint } from './paint';
import { medusa } from './medusa';
import { mesh } from './meshgrid';
import { hallway } from './hallway';
import { crystals } from './crystals';
import { spectrum } from './spectrum';
import { studio } from './studio';
import { vinyl } from './vinyl';
import { orbits } from './orbits';
import { slinky } from './slinky';
import { lattice } from './lattice';
import { solstice } from './solstice';
import { deco } from './deco';
import { orb } from './orb';
import { cymatics } from './cymatics';
import { contours } from './contours';
import { tunnel } from './tunnel';
import { singularity } from './singularity';
import { ridges } from './waterfall';
import { lanterns } from './lanterns';
import { caustics } from './caustics';
import { aurora } from './aurora';
import { nightdrive } from './nightdrive';
import { embers } from './embers';
import { rings } from './rings';
import { warp } from './warp';
import { corona } from './corona';
import { binary } from './binary';
import { iris } from './iris';
import { silk } from './silk';
import { kaleido } from './kaleido';
import { julia } from './julia';
import { lava } from './lava';
import { lightfall } from './lightfall';
import { mandala } from './mandala';
import { horizon } from './horizon';
import { impression } from './impression';
import { nocturne } from './nocturne';
import { sumi } from './sumi';
import { watercolor } from './watercolor';
import { attractor } from './attractor';
import { phyllo } from './phyllo';
import { marble } from './marble';
import { comb } from './comb';
import { sparkle } from './sparkle';

// Retired (code kept): bloom and wash (round 14: they never read well), calligraphy, codex, murmuration (round 3), harmonograph (round 5), corridor (round 10 → Tunnel), terrain (round 11 → Ridges Terrain Mesh), feathers (round 12: thin, and the music barely showed), rain (round 17 → Lanterns; file removed, see git history).
// Gallery order: groups from the most loved and most alive down to the analyzers; favourites lead each group.
export const ARTWORKS: ArtworkDef[] = [
  // Flow
  fluid, paint, lightfall, silk, kaleido, julia, mandala, attractor, phyllo, cymatics, embers,
  // Living Light
  medusa, comb, sparkle,
  // Line
  harmonics, loom, currents, wisp, strings, slipstream, wave, ridges, contours, mesh, scope,
  // Cosmos
  tunnel, rings, singularity, binary, corona, warp,
  // Form
  orb, crystals, iris, lava, ferrofluid, bounce, hallway,
  // Painterly
  impression, nocturne, marble, watercolor, sumi,
  // Poster
  slinky, deco, solstice, orbits, lattice,
  // Landscape
  horizon, aurora, caustics, nightdrive, lanterns,
  // Meters
  spectrum, vinyl, studio,
];
// Pieces with depth get a slow camera drift (a Drift camera control), unless they already steer their own
for (const a of ARTWORKS) {
  if (a.drift === undefined || a.controls.some((c) => c.label === 'Drift' || c.id === 'camDrift')) continue;
  a.controls.push({ id: 'camDrift', label: 'Drift', hint: 'The camera drifts slowly around the scene. Drag to look around yourself', min: 0, max: 1, step: 0.01, default: a.drift, group: 'camera' });
}
export const COLLECTIONS = ['Flow', 'Living Light', 'Line', 'Cosmos', 'Form', 'Painterly', 'Poster', 'Landscape', 'Meters'] as const;
export const byId = (id: string) => ARTWORKS.find((a) => a.id === id);
