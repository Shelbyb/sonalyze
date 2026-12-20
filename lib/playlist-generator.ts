import type { SpotifyTrack } from '@/types/spotify';
import {
  clearLastFmFailure,
  estimateAudioFeatures,
  getArtistTopTags,
  getArtistTopTracks,
  getLastFmFailure,
  getSimilarArtists,
  getSimilarTracks,
  getTagTopTracks,
  getTrackTopTags,
  LastFmUnavailableError,
  type LastFmTag,
  type LastFmTrack,
} from '@/lib/lastfm';
import { searchTrack } from '@/lib/spotify';

/**
 * Playlist generator that does not depend on Spotify's recommendations or
 * audio-features endpoints (both restricted for new apps). Candidates come from
 * Last.fm's similarity graph, mood is estimated from Last.fm tags, and only the
 * final picks are resolved against the Spotify catalog.
 */

export interface MoodTargets {
  /** 0..1, mellow to intense */
  energy: number;
  /** 0..1, moody to upbeat */
  valence: number;
  /** 0..1, freeform to groove-heavy */
  danceability: number;
}

export interface SeedTrack {
  name: string;
  artist: string;
  spotifyId?: string;
}

export interface GenerateMixOptions {
  token: string;
  seeds: SeedTrack[];
  targets: MoodTargets;
  limit?: number;
}

export interface GeneratedMix {
  tracks: SpotifyTrack[];
  /** Top Last.fm tags across the seeds, used to explain the mix. */
  tags: string[];
}

const MAX_SEEDS = 5;
const MAX_CANDIDATES = 90;
const MAX_PER_ARTIST = 2;
const RESOLVE_BATCH = 6;
const ARTIST_TAG_CONCURRENCY = 6;

const keyOf = (name: string, artist: string) =>
  `${name.toLowerCase().trim()}:::${artist.toLowerCase().trim()}`;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

const safe = <T>(p: Promise<T[]>): Promise<T[]> => p.catch(() => [] as T[]);

async function mapInBatches<T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  }
  return out;
}

/** 1 = perfectly matches the sliders, 0 = as far away as possible. */
export function moodFit(
  features: { energy: number; valence: number; danceability: number },
  targets: MoodTargets,
): number {
  const distance =
    (Math.abs(features.energy - targets.energy) +
      Math.abs(features.valence - targets.valence) +
      Math.abs(features.danceability - targets.danceability)) /
    3;
  return 1 - distance;
}

export async function generateMix({
  token,
  seeds,
  targets,
  limit = 25,
}: GenerateMixOptions): Promise<GeneratedMix> {
  const seedList = seeds.filter((s) => s.name && s.artist).slice(0, MAX_SEEDS);
  console.info('[playlist-generator] start', {
    seeds: seedList.map((s) => `${s.artist} - ${s.name}`),
    targets,
    limit,
  });
  if (seedList.length === 0) return { tracks: [], tags: [] };
  clearLastFmFailure();

  const seedKeys = new Set(seedList.map((s) => keyOf(s.name, s.artist)));
  const seedArtists = [...new Set(seedList.map((s) => s.artist))];

  // 1. Describe the seeds with Last.fm tags (falls back to artist tags).
  const seedTagLists = await Promise.all(
    seedList.map((s) => safe(getTrackTopTags(s.artist, s.name))),
  );
  const tagWeight = new Map<string, number>();
  for (const t of seedTagLists.flat()) {
    tagWeight.set(t.name, (tagWeight.get(t.name) ?? 0) + t.count);
  }
  let topTags = [...tagWeight.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name]) => name);
  if (topTags.length === 0) {
    const artistTags = await safe<LastFmTag>(getArtistTopTags(seedArtists[0]));
    topTags = artistTags.slice(0, 3).map((t) => t.name);
  }

  // 2. Gather candidates from similar tracks, tag charts and similar artists.
  const candidates = new Map<
    string,
    { name: string; artist: string; similarity: number }
  >();
  const addCandidate = (
    track: LastFmTrack | { name: string; artist: string },
    sim: number,
  ) => {
    if (!track.name || !track.artist) return;
    const key = keyOf(track.name, track.artist);
    if (seedKeys.has(key)) return;
    const prev = candidates.get(key);
    if (!prev || prev.similarity < sim) {
      candidates.set(key, { name: track.name, artist: track.artist, similarity: sim });
    }
  };

  await Promise.all([
    ...seedList.map(async (s) => {
      const similar = await safe(getSimilarTracks(s.artist, s.name, 40));
      similar.forEach((t) => addCandidate(t, clamp01(t.match ?? 0.5)));
    }),
    ...topTags.map(async (tag, i) => {
      const tagged = await safe(getTagTopTracks(tag, 30));
      tagged.forEach((t) => addCandidate(t, clamp01(0.45 - i * 0.05)));
    }),
    ...seedArtists.slice(0, 3).map(async (artist) => {
      const similarArtists = await safe(getSimilarArtists(artist, 5));
      await Promise.all(
        similarArtists.map(async (sa) => {
          const top = await safe(getArtistTopTracks(sa.name, 3));
          top.forEach((t) => addCandidate(t, clamp01(0.6 * (sa.match ?? 0.5))));
        }),
      );
    }),
  ]);

  const pool = [...candidates.values()]
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, MAX_CANDIDATES);
  console.info('[playlist-generator] candidates', {
    tags: topTags,
    found: candidates.size,
    pool: pool.length,
  });
  if (pool.length === 0) {
    const failure = getLastFmFailure();
    if (failure) throw new LastFmUnavailableError(failure);
    return { tracks: [], tags: topTags };
  }

  // 3. Estimate mood for each candidate from its artist's Last.fm tags
  //    (one lookup per artist keeps the request count down).
  const uniqueArtists = [...new Set(pool.map((c) => c.artist))];
  const artistTagEntries = await mapInBatches(
    uniqueArtists,
    ARTIST_TAG_CONCURRENCY,
    async (artist) => [artist, await safe(getArtistTopTags(artist))] as const,
  );
  const artistTags = new Map(artistTagEntries);

  const ranked = pool
    .map((c) => {
      const tags = (artistTags.get(c.artist) ?? []).map((t) => t.name);
      const features = estimateAudioFeatures(
        { id: keyOf(c.name, c.artist), name: c.name, artists: [{ name: c.artist }] },
        tags,
      );
      const fit = moodFit(features, targets);
      return { ...c, score: 0.4 * c.similarity + 0.6 * fit };
    })
    .sort((a, b) => b.score - a.score);

  // 4. Resolve the best candidates to Spotify tracks, keeping order and
  //    limiting how many tracks any one artist contributes.
  const seenIds = new Set(
    seedList.map((s) => s.spotifyId).filter((id): id is string => Boolean(id)),
  );
  const perArtist = new Map<string, number>();
  const tracks: SpotifyTrack[] = [];
  let unmatched = 0;

  for (let i = 0; i < ranked.length && tracks.length < limit; i += RESOLVE_BATCH) {
    const batch = ranked.slice(i, i + RESOLVE_BATCH);
    const found = await Promise.all(
      batch.map((c) => searchTrack(token, c.name, c.artist)),
    );
    for (const track of found) {
      if (!track) {
        unmatched++;
        continue;
      }
      if (seenIds.has(track.id)) continue;
      const artistKey = track.artists?.[0]?.name?.toLowerCase() ?? '';
      const count = perArtist.get(artistKey) ?? 0;
      if (count >= MAX_PER_ARTIST) continue;
      seenIds.add(track.id);
      perArtist.set(artistKey, count + 1);
      tracks.push(track);
      if (tracks.length >= limit) break;
    }
  }

  console.info('[playlist-generator] resolved', {
    resolved: tracks.length,
    unmatchedOnSpotify: unmatched,
    topScores: ranked.slice(0, 3).map((c) => ({
      track: `${c.artist} - ${c.name}`,
      score: Number(c.score.toFixed(3)),
    })),
  });

  return { tracks, tags: topTags };
}
