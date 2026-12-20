import type { SpotifyTrack } from '@/types/spotify';
import { getArtistTopTags } from '@/lib/lastfm';
import { estimateAudioFeatures } from '@/lib/lastfm-acoustics';

/**
 * Audio DNA metrics built from Last.fm tags, because Spotify's audio-features
 * endpoint is restricted for new apps. Values are estimates on a 0–100 scale.
 */

export interface TrackPoint {
  id: string;
  name: string;
  artist: string;
  /** 0–100, mellow to intense */
  energy: number;
  /** 0–100, moody to upbeat */
  positivity: number;
  /** 0–100 */
  dance: number;
  /** 0–100 */
  acoustic: number;
  popularity: number;
}

export interface FeatureAverages {
  dance: number;
  energy: number;
  positivity: number;
  acoustic: number;
}

export interface TasteMetrics {
  points: TrackPoint[];
  averages: FeatureAverages;
}

const ARTIST_LIMIT = 20;

const pct = (v: number) => Math.round(v * 100);
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;

export async function buildTasteMetrics(tracks: SpotifyTrack[]): Promise<TasteMetrics> {
  const artists = [
    ...new Set(tracks.map((t) => t.artists?.[0]?.name).filter(Boolean)),
  ] as string[];
  const tagEntries = await Promise.all(
    artists.slice(0, ARTIST_LIMIT).map(async (name) => {
      const tags = await getArtistTopTags(name).catch(() => []);
      return [name, tags.map((t) => t.name)] as const;
    }),
  );
  const tagsByArtist = new Map(tagEntries);

  const points: TrackPoint[] = tracks.map((t) => {
    const artist = t.artists?.[0]?.name ?? '';
    const f = estimateAudioFeatures(
      { id: t.id, name: t.name, artists: t.artists ?? [], duration_ms: t.duration_ms },
      tagsByArtist.get(artist) ?? [],
    );
    return {
      id: t.id,
      name: t.name,
      artist,
      energy: pct(f.energy),
      positivity: pct(f.valence),
      dance: pct(f.danceability),
      acoustic: pct(f.acousticness),
      popularity: t.popularity ?? 0,
    };
  });

  return {
    points,
    averages: {
      dance: Math.round(mean(points.map((p) => p.dance))),
      energy: Math.round(mean(points.map((p) => p.energy))),
      positivity: Math.round(mean(points.map((p) => p.positivity))),
      acoustic: Math.round(mean(points.map((p) => p.acoustic))),
    },
  };
}

export interface Archetype {
  title: string;
  desc: string;
}

/** Sonic archetype from averaged features. */
export function archetypeFor(a: FeatureAverages): Archetype {
  if (a.energy > 65 && a.dance > 60) {
    return {
      title: 'High-Octane Party Catalyst',
      desc: 'Your listening is dominated by electrifying grooves, high BPMs, and dance-floor anthems.',
    };
  }
  if (a.acoustic > 50) {
    return {
      title: 'Organic & Introspective Connoisseur',
      desc: 'You gravitate toward unplugged acoustic textures, vocal depth, and raw emotional resonance.',
    };
  }
  if (a.positivity > 65) {
    return {
      title: 'Radiant Mood Uplifter',
      desc: 'Your catalog leans heavily into sunny harmonics, vibrant melodies, and infectious optimism.',
    };
  }
  if (a.energy < 40 && a.positivity < 45) {
    return {
      title: 'Nocturnal Melodic Dreamer',
      desc: 'You appreciate dark, atmospheric soundscapes, moody chords, and deep immersive production.',
    };
  }
  return {
    title: 'Eclectic Sonic Explorer',
    desc: 'A versatile ear that balances high-intensity bangers with nuanced, rhythmic diversity.',
  };
}
