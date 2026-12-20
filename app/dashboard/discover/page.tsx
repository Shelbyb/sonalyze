'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Wand2, CheckCircle2, ExternalLink, RefreshCw, Search } from 'lucide-react';
import {
  getUserPlaylists,
  getPlaylistTracks,
  createPlaylist,
  addTracksToPlaylist,
  getMe,
  searchTracks,
  getTopTracks,
} from '@/lib/spotify';
import { generateMix, type SeedTrack } from '@/lib/playlist-generator';
import { sanitizeSearchText } from '@/lib/spotify';
import type { SpotifyPlaylist, SpotifyTrack } from '@/types/spotify';
import PageHeader from '@/components/PageHeader';
import { LoadingState, ErrorState } from '@/components/StateViews';
import TrackRow from '@/components/TrackRow';
import { useSpotifyToken } from '@/hooks';

type Stage = 'pick' | 'tuning' | 'results' | 'saved';
type SeedMode = 'playlist' | 'song';

const MIX_SIZE = 25;

/** Seed tracks from a playlist, falling back to a catalog search, then the user's top tracks. */
async function loadPlaylistSeeds(
  token: string,
  playlistId: string,
  playlistName: string | undefined,
): Promise<SpotifyTrack[]> {
  let items: SpotifyTrack[] = [];

  try {
    const { items: rows } = await getPlaylistTracks(token, playlistId, 40);
    items = (rows || [])
      .map((r) => r?.track)
      .filter((t): t is SpotifyTrack => Boolean(t?.id));
  } catch {
    // Restricted playlists (e.g. Spotify editorial) can 403; fall through
  }

  if (items.length === 0 && playlistName) {
    try {
      const res = await searchTracks(token, sanitizeSearchText(playlistName), 20);
      items = (res?.tracks?.items || []).filter((t) => Boolean(t?.id));
    } catch {
      // Continue to next fallback
    }
  }

  if (items.length === 0) {
    try {
      const res = await getTopTracks(token, 'short_term', 20);
      items = (res?.items || []).filter((t) => Boolean(t?.id));
    } catch {
      // Ignore
    }
  }

  return items;
}

export default function DiscoverPage() {
  const { token } = useSpotifyToken();

  const [stage, setStage] = useState<Stage>('pick');
  const [seedMode, setSeedMode] = useState<SeedMode>('playlist');
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[] | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const [songQuery, setSongQuery] = useState('');
  const [songResults, setSongResults] = useState<SpotifyTrack[]>([]);
  const [searchingSongs, setSearchingSongs] = useState(false);
  const [selectedSong, setSelectedSong] = useState<SpotifyTrack | null>(null);

  const [energy, setEnergy] = useState(0.6);
  const [valence, setValence] = useState(0.6);
  const [danceability, setDanceability] = useState(0.6);

  const [loadingRecs, setLoadingRecs] = useState(false);
  const [recommendations, setRecommendations] = useState<SpotifyTrack[]>([]);
  const [mixTags, setMixTags] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [playlistName, setPlaylistName] = useState('');
  const [playlistDesc, setPlaylistDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    getUserPlaylists(token, 50)
      .then((res) => setPlaylists((res?.items || []).filter(Boolean)))
      .catch((e) => setError(e.message));
  }, [token]);

  async function searchSongs(e?: FormEvent) {
    e?.preventDefault();
    if (!token || !songQuery.trim()) return;
    setSearchingSongs(true);
    setError(null);
    try {
      const res = await searchTracks(token, sanitizeSearchText(songQuery), 6);
      setSongResults((res?.tracks?.items || []).filter((t) => Boolean(t?.id)));
    } catch (err: any) {
      setError(err.message || 'Song search failed.');
    } finally {
      setSearchingSongs(false);
    }
  }

  async function generate() {
    if (!token) return;
    setLoadingRecs(true);
    setError(null);
    try {
      let seedName: string;
      let seeds: SeedTrack[];

      if (seedMode === 'song') {
        if (!selectedSong) return;
        seedName = selectedSong.name;
        seeds = [
          {
            name: selectedSong.name,
            artist: selectedSong.artists?.[0]?.name ?? '',
            spotifyId: selectedSong.id,
          },
        ];
      } else {
        const seedPlaylist = playlists?.find((p) => p.id === selectedPlaylist);
        seedName = seedPlaylist?.name ?? 'My mix';
        const playable = await loadPlaylistSeeds(
          token,
          selectedPlaylist,
          seedPlaylist?.name,
        );
        if (playable.length === 0) {
          setError('That playlist has no playable tracks to use as a seed.');
          return;
        }
        seeds = [...playable]
          .sort(() => Math.random() - 0.5)
          .slice(0, 5)
          .map((t) => ({
            name: t.name,
            artist: t.artists?.[0]?.name ?? '',
            spotifyId: t.id,
          }));
      }

      const mix = await generateMix({
        token,
        seeds,
        targets: { energy, valence, danceability },
        limit: MIX_SIZE,
      });

      if (mix.tracks.length === 0) {
        setError(
          'No matches found for this seed and these settings. Try different sliders or another seed.',
        );
        return;
      }

      setRecommendations(mix.tracks);
      setMixTags(mix.tags);
      setSelected(new Set(mix.tracks.map((t) => t.id)));
      setPlaylistName(`${seedName} — Mix`);
      setPlaylistDesc(`Generated by Sonalyze from "${seedName}".`);
      setStage('results');
    } catch (e: any) {
      setError(e.message || 'Failed to generate a playlist.');
    } finally {
      setLoadingRecs(false);
    }
  }

  function toggleTrack(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function save() {
    if (!token) return;
    setSaving(true);
    setError(null);
    try {
      const me = await getMe(token);
      const chosen = recommendations.filter((t) => selected.has(t.id));
      const playlist = await createPlaylist(
        token,
        me.id,
        playlistName || 'My generated mix',
        playlistDesc,
        false,
      );
      await addTracksToPlaylist(
        token,
        playlist.id,
        chosen.map((t) => `spotify:track:${t.id}`),
      );
      setSavedUrl(
        playlist.external_urls?.spotify ||
          `https://open.spotify.com/playlist/${playlist.id}`,
      );
      setStage('saved');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setStage('pick');
    setSelectedPlaylist('');
    setSelectedSong(null);
    setSongResults([]);
    setSongQuery('');
    setRecommendations([]);
    setMixTags([]);
    setSelected(new Set());
    setSavedUrl(null);
    setError(null);
  }

  const canContinue =
    seedMode === 'song' ? Boolean(selectedSong) : Boolean(selectedPlaylist);

  return (
    <div>
      <PageHeader
        eyebrow="Create"
        title="Playlist generator"
        description="Start from a song or one of your playlists, tune the mood, and Sonalyze will build a new mix you can save straight to Spotify."
      />

      {error && <ErrorState message="Something went wrong." hint={error} />}

      {stage === 'pick' && (
        <div className="max-w-xl">
          {!playlists && !error && <LoadingState label="Loading your playlists" />}
          {playlists && (
            <div className="bg-panel/40 space-y-6 rounded-2xl border border-white/8 p-6">
              <div className="bg-elevated inline-flex rounded-full p-1 text-sm">
                {(['playlist', 'song'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSeedMode(mode)}
                    className={`rounded-full px-4 py-1.5 font-medium transition-colors ${
                      seedMode === mode
                        ? 'bg-accent text-black'
                        : 'text-muted hover:text-cream'
                    }`}
                  >
                    {mode === 'playlist' ? 'From a playlist' : 'From a song'}
                  </button>
                ))}
              </div>

              {seedMode === 'playlist' ? (
                <div>
                  <label className="text-cream mb-2 block text-sm font-medium">
                    Choose a seed playlist
                  </label>
                  <select
                    value={selectedPlaylist}
                    onChange={(e) => setSelectedPlaylist(e.target.value)}
                    className="bg-elevated text-cream focus:border-accent w-full rounded-lg border border-white/10 px-4 py-2.5 text-sm focus:outline-none"
                  >
                    <option value="">Select a playlist…</option>
                    {playlists.map((p) => {
                      const count = p.tracks?.total;
                      const countLabel = count !== undefined ? ` (${count} tracks)` : '';
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name || 'Untitled Playlist'}
                          {countLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="space-y-3">
                  <form onSubmit={searchSongs} className="flex gap-2">
                    <input
                      value={songQuery}
                      onChange={(e) => setSongQuery(e.target.value)}
                      placeholder="Search for a song or artist"
                      className="bg-elevated text-cream focus:border-accent w-full rounded-lg border border-white/10 px-4 py-2.5 text-sm focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={searchingSongs || !songQuery.trim()}
                      className="text-cream inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-sm font-medium disabled:opacity-40"
                    >
                      <Search className="h-4 w-4" />
                      {searchingSongs ? 'Searching…' : 'Search'}
                    </button>
                  </form>
                  {songResults.length > 0 && (
                    <div className="bg-elevated/40 rounded-xl p-1">
                      {songResults.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedSong(t)}
                          className={`flex w-full items-center rounded-lg px-3 py-1 text-left transition-colors ${
                            selectedSong?.id === t.id
                              ? 'bg-accent/15'
                              : 'hover:bg-elevated/60'
                          }`}
                        >
                          <TrackRow track={t} />
                        </button>
                      ))}
                    </div>
                  )}
                  {selectedSong && (
                    <p className="text-muted text-xs">
                      Seed: {selectedSong.name} — {selectedSong.artists?.[0]?.name}
                    </p>
                  )}
                </div>
              )}

              <button
                disabled={!canContinue}
                onClick={() => setStage('tuning')}
                className="bg-accent inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:scale-[1.03] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next: tune the mood
              </button>
            </div>
          )}
        </div>
      )}

      {stage === 'tuning' && (
        <div className="bg-panel/40 max-w-xl space-y-6 rounded-2xl border border-white/8 p-6">
          <Slider
            label="Energy"
            value={energy}
            onChange={setEnergy}
            lowLabel="Mellow"
            highLabel="Intense"
          />
          <Slider
            label="Mood"
            value={valence}
            onChange={setValence}
            lowLabel="Moody"
            highLabel="Upbeat"
          />
          <Slider
            label="Danceability"
            value={danceability}
            onChange={setDanceability}
            lowLabel="Freeform"
            highLabel="Groove-heavy"
          />

          <div className="flex gap-3">
            <button
              onClick={() => setStage('pick')}
              className="text-muted hover:text-cream rounded-full border border-white/10 px-5 py-2.5 text-sm font-medium"
            >
              Back
            </button>
            <button
              onClick={generate}
              disabled={loadingRecs}
              className="bg-accent inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:scale-[1.03] disabled:opacity-60"
            >
              <Wand2 className="h-4 w-4" />
              {loadingRecs ? 'Generating…' : 'Generate playlist'}
            </button>
          </div>
          {loadingRecs && <LoadingState label="Finding tracks that fit this mood" />}
        </div>
      )}

      {stage === 'results' && (
        <div className="space-y-6">
          <p className="text-muted max-w-xl text-xs">
            Built from Last.fm similarity
            {mixTags.length > 0 ? ` and the tags ${mixTags.join(', ')}` : ''}. Mood is
            estimated from those tags, not Spotify audio analysis.
          </p>
          <div className="bg-panel/40 rounded-2xl border border-white/8 p-2">
            {recommendations.map((t) => (
              <label
                key={t.id}
                className="hover:bg-elevated/40 flex cursor-pointer items-center gap-3 rounded-xl px-3 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={selected.has(t.id)}
                  onChange={() => toggleTrack(t.id)}
                  className="accent-accentDeep h-4 w-4 shrink-0"
                />
                <div className="flex-1">
                  <TrackRow track={t} />
                </div>
              </label>
            ))}
          </div>

          <div className="bg-panel/40 max-w-xl space-y-4 rounded-2xl border border-white/8 p-6">
            <div>
              <label className="text-cream mb-2 block text-sm font-medium">
                Playlist name
              </label>
              <input
                value={playlistName}
                onChange={(e) => setPlaylistName(e.target.value)}
                className="bg-elevated text-cream focus:border-accent w-full rounded-lg border border-white/10 px-4 py-2.5 text-sm focus:outline-none"
              />
            </div>
            <div>
              <label className="text-cream mb-2 block text-sm font-medium">
                Description
              </label>
              <input
                value={playlistDesc}
                onChange={(e) => setPlaylistDesc(e.target.value)}
                className="bg-elevated text-cream focus:border-accent w-full rounded-lg border border-white/10 px-4 py-2.5 text-sm focus:outline-none"
              />
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setStage('tuning')}
                className="text-muted hover:text-cream inline-flex items-center gap-2 rounded-full border border-white/10 px-5 py-2.5 text-sm font-medium"
              >
                <RefreshCw className="h-4 w-4" /> Adjust mood
              </button>
              <button
                onClick={save}
                disabled={saving || selected.size === 0}
                className="bg-accent inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:scale-[1.03] disabled:opacity-60"
              >
                {saving ? 'Saving…' : `Save ${selected.size} tracks to Spotify`}
              </button>
            </div>
          </div>
        </div>
      )}

      {stage === 'saved' && savedUrl && (
        <div className="border-accent/30 bg-accent/5 flex max-w-xl flex-col items-center gap-4 rounded-2xl border p-10 text-center">
          <CheckCircle2 className="text-accent h-10 w-10" />
          <h2 className="font-display text-xl font-semibold tracking-tight">
            Playlist saved
          </h2>
          <p className="text-muted text-sm">
            "{playlistName}" is now in your Spotify library.
          </p>
          <div className="flex gap-3">
            <a
              href={savedUrl}
              target="_blank"
              rel="noreferrer"
              className="bg-accent inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-black transition-transform hover:scale-[1.03]"
            >
              Open in Spotify <ExternalLink className="h-4 w-4" />
            </a>
            <button
              onClick={reset}
              className="text-muted hover:text-cream rounded-full border border-white/10 px-5 py-2.5 text-sm font-medium"
            >
              Make another
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Slider({
  label,
  value,
  onChange,
  lowLabel,
  highLabel,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  lowLabel: string;
  highLabel: string;
}) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-cream text-sm font-medium">{label}</span>
        <span className="text-subtle text-xs">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="accent-accentDeep w-full"
      />
      <div className="text-subtle mt-1 flex justify-between text-[11px]">
        <span>{lowLabel}</span>
        <span>{highLabel}</span>
      </div>
    </div>
  );
}
