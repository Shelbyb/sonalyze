import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearLastFmCache } from '@/lib/lastfm';
import {
  clearSpotifyCache,
  createPlaylist,
  addTracksToPlaylist,
  SpotifyApiError,
} from '@/lib/spotify';
import { generateMix, moodFit } from '@/lib/playlist-generator';
import { LastFmUnavailableError } from '@/lib/lastfm';

const CALM_ARTIST = 'Calm Act';
const LOUD_ARTIST = 'Loud Act';

function lastFmResponse(method: string, params: URLSearchParams): unknown {
  switch (method) {
    case 'track.getsimilar':
      return {
        similartracks: {
          track: [
            { name: 'Drift', artist: { name: CALM_ARTIST }, match: '0.9' },
            { name: 'Shred', artist: { name: LOUD_ARTIST }, match: '0.9' },
            { name: 'Seed Song', artist: { name: 'Seed Artist' }, match: '1' },
          ],
        },
      };
    case 'track.gettoptags':
      return { toptags: { tag: [{ name: 'ambient', count: 50 }] } };
    case 'artist.gettoptags': {
      const artist = params.get('artist');
      if (artist === CALM_ARTIST) {
        return {
          toptags: {
            tag: [
              { name: 'ambient' },
              { name: 'drone' },
              { name: 'sleep' },
              { name: 'relax' },
            ],
          },
        };
      }
      if (artist === LOUD_ARTIST) {
        return {
          toptags: {
            tag: [
              { name: 'metal' },
              { name: 'edm' },
              { name: 'techno' },
              { name: 'dance' },
              { name: 'hardcore' },
            ],
          },
        };
      }
      return {};
    }
    default:
      return {};
  }
}

function installFetchMock() {
  const mock = vi.fn().mockImplementation((url: string) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'ws.audioscrobbler.com') {
      const method = parsed.searchParams.get('method') ?? '';
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => lastFmResponse(method, parsed.searchParams),
      });
    }
    if (parsed.pathname === '/v1/search') {
      const q = parsed.searchParams.get('q') ?? '';
      const items: unknown[] = [];
      if (q.includes('Drift')) {
        items.push({
          id: 'sp_drift',
          name: 'Drift',
          artists: [{ id: 'a1', name: CALM_ARTIST }],
        });
      }
      if (q.includes('Shred')) {
        items.push({
          id: 'sp_shred',
          name: 'Shred',
          artists: [{ id: 'a2', name: LOUD_ARTIST }],
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ tracks: { items } }),
      });
    }
    return Promise.reject(new Error(`Unhandled URL: ${url}`));
  });
  global.fetch = mock as unknown as typeof fetch;
  return mock;
}

const seeds = [{ name: 'Seed Song', artist: 'Seed Artist', spotifyId: 'sp_seed' }];

describe('playlist generator (Last.fm based)', () => {
  beforeEach(() => {
    process.env.LASTFM_API_KEY = 'test-key';
    clearLastFmCache();
    clearSpotifyCache();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ranks candidates by the mood sliders, not only by similarity', async () => {
    installFetchMock();

    const calm = await generateMix({
      token: 'token',
      seeds,
      targets: { energy: 0.05, valence: 0.5, danceability: 0.2 },
      limit: 2,
    });
    expect(calm.tracks.map((t) => t.id)).toEqual(['sp_drift', 'sp_shred']);

    clearLastFmCache();
    clearSpotifyCache();
    const loud = await generateMix({
      token: 'token',
      seeds,
      targets: { energy: 0.95, valence: 0.5, danceability: 0.8 },
      limit: 2,
    });
    expect(loud.tracks[0].id).toBe('sp_shred');
  });

  it('never returns the seed track and respects the limit', async () => {
    installFetchMock();

    const mix = await generateMix({
      token: 'token',
      seeds: [{ name: 'Seed Song', artist: 'Seed Artist', spotifyId: 'sp_drift' }],
      targets: { energy: 0.5, valence: 0.5, danceability: 0.5 },
      limit: 1,
    });
    expect(mix.tracks).toHaveLength(1);
    expect(mix.tracks[0].id).toBe('sp_shred');
    expect(mix.tags).toContain('ambient');
  });

  it('reports a Last.fm key rejection instead of returning no matches', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (new URL(url).hostname === 'ws.audioscrobbler.com') {
        return Promise.resolve({
          ok: false,
          status: 403,
          json: async () => ({ error: 10, message: 'Invalid API key' }),
        });
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    }) as unknown as typeof fetch;

    await expect(
      generateMix({
        token: 'token',
        seeds,
        targets: { energy: 0.5, valence: 0.5, danceability: 0.5 },
      }),
    ).rejects.toBeInstanceOf(LastFmUnavailableError);
  });

  it('returns an empty mix when there are no seeds with names', async () => {
    const mix = await generateMix({
      token: 'token',
      seeds: [{ name: '', artist: '' }],
      targets: { energy: 0.5, valence: 0.5, danceability: 0.5 },
    });
    expect(mix).toEqual({ tracks: [], tags: [] });
  });

  it('scores mood fit as 1 for exact matches and lower for distant tracks', () => {
    const targets = { energy: 0.2, valence: 0.8, danceability: 0.5 };
    expect(moodFit({ energy: 0.2, valence: 0.8, danceability: 0.5 }, targets)).toBe(1);
    expect(
      moodFit({ energy: 0.9, valence: 0.1, danceability: 0.5 }, targets),
    ).toBeLessThan(0.6);
  });
});

describe('Spotify playlist writes', () => {
  beforeEach(() => {
    clearSpotifyCache();
  });

  it('creates playlists on /me/playlists and adds items via /items', async () => {
    const calls: string[] = [];
    global.fetch = vi.fn().mockImplementation((url: string) => {
      calls.push(url);
      return Promise.resolve({
        ok: true,
        status: 201,
        json: async () => ({
          id: 'pl1',
          external_urls: { spotify: 'https://open.spotify.com/playlist/pl1' },
        }),
      });
    }) as unknown as typeof fetch;

    await createPlaylist('token', 'user1', 'Mix', 'desc', false);
    await addTracksToPlaylist('token', 'pl1', ['spotify:track:x']);

    expect(calls[0]).toContain('/v1/me/playlists');
    expect(calls[1]).toContain('/v1/playlists/pl1/items');
  });

  it('falls back to the older endpoints when the current ones are refused', async () => {
    const calls: string[] = [];
    global.fetch = vi.fn().mockImplementation((url: string) => {
      calls.push(url);
      const refused = url.includes('/me/playlists') || url.includes('/items');
      return Promise.resolve({
        ok: !refused,
        status: refused ? 404 : 201,
        text: async () => 'not found',
        json: async () => ({ id: 'pl2', snapshot_id: 's' }),
      });
    }) as unknown as typeof fetch;

    const playlist = await createPlaylist('token', 'user1', 'Mix', 'desc', false);
    await addTracksToPlaylist('token', playlist.id, ['spotify:track:x']);

    expect(calls).toContain('https://api.spotify.com/v1/users/user1/playlists');
    expect(calls).toContain('https://api.spotify.com/v1/playlists/pl2/tracks');
  });

  it('does not fall back on errors that are not endpoint refusals', async () => {
    const calls: string[] = [];
    global.fetch = vi.fn().mockImplementation((url: string) => {
      calls.push(url);
      return Promise.resolve({
        ok: false,
        status: 401,
        text: async () => 'expired',
        json: async () => ({}),
      });
    }) as unknown as typeof fetch;

    await expect(
      createPlaylist('token', 'user1', 'Mix', '', false),
    ).rejects.toBeInstanceOf(SpotifyApiError);
    expect(calls).toHaveLength(1);
  });
});
