'use client';

import React, { Suspense, startTransition, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Share2, Sparkles } from 'lucide-react';
import { getTopArtists, getTopTracks } from '@/lib/spotify';
import type { TimeRange } from '@/types/spotify';
import PageHeader from '@/components/PageHeader';
import TimeRangeTabs from '@/components/TimeRangeTabs';
import TasteShareModal from '@/components/TasteShareModal';
import ChartBoundary, { ChartSkeleton } from '@/components/ChartBoundary';
import { useSpotifyToken, useUserStore } from '@/hooks';
import { getArtistTopTags } from '@/lib/lastfm';
import {
  archetypeFor,
  buildTasteMetrics,
  type FeatureAverages,
  type TasteMetrics,
  type TrackPoint,
} from '@/lib/taste-metrics';
import { createResource, type Resource } from '@/lib/suspense-resource';
import type { ShareCardData } from '@/lib/taste-share-image';

const GREEN_SHADES = ['#1ed760', '#1db954', '#17a34a', '#0f7a37', '#0a5c2a', '#083f1c'];
const AMBER = '#f5a524';
const BLUE = '#7ab8ff';
const PINK = '#e879a6';

const RANGES: { key: TimeRange; label: string; short: string }[] = [
  { key: 'short_term', label: 'Last 4 Weeks', short: '4 wks' },
  { key: 'medium_term', label: 'Last 6 Months', short: '6 mo' },
  { key: 'long_term', label: 'All Time', short: 'All time' },
];

const FEATURES: { key: keyof FeatureAverages; label: string }[] = [
  { key: 'energy', label: 'Energy' },
  { key: 'dance', label: 'Dance' },
  { key: 'positivity', label: 'Positivity' },
  { key: 'acoustic', label: 'Acoustic' },
];

const rangeLabel = (r: TimeRange) => RANGES.find((x) => x.key === r)?.label ?? '';

type GenreData = { genres: { genre: string; count: number }[]; artistNames: string[] };
type AllMetrics = Record<TimeRange, TasteMetrics>;

/** Top genres for one range. Spotify has deprecated artist genres, so gaps are filled from Last.fm tags. */
async function loadGenres(token: string, range: TimeRange): Promise<GenreData> {
  const res = await getTopArtists(token, range, 50);
  const counts: Record<string, number> = {};
  const missing: string[] = [];
  res.items.forEach((artist) => {
    if (artist.genres?.length) {
      artist.genres.forEach((g) => {
        counts[g] = (counts[g] ?? 0) + 1;
      });
    } else {
      missing.push(artist.name);
    }
  });
  if (missing.length) {
    const lastFmTags = await Promise.all(
      missing.slice(0, 25).map((name) => getArtistTopTags(name)),
    );
    lastFmTags.forEach((tags) => {
      tags.slice(0, 5).forEach((t) => {
        counts[t.name] = (counts[t.name] ?? 0) + 1;
      });
    });
  }
  const genres = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, count]) => ({ genre, count }));
  return { genres, artistNames: res.items.slice(0, 5).map((a) => a.name) };
}

/** Audio DNA for all three ranges, so the trend and overlay charts can draw together. */
async function loadAllMetrics(token: string): Promise<AllMetrics> {
  const entries = await Promise.all(
    RANGES.map(async ({ key }) => {
      const res = await getTopTracks(token, key, 30);
      return [key, await buildTasteMetrics(res.items)] as const;
    }),
  );
  return Object.fromEntries(entries) as AllMetrics;
}

function MoodTooltip({ active, payload }: { active?: boolean; payload?: any[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload as TrackPoint;
  return (
    <div className="bg-elevated rounded-lg border border-white/10 px-3 py-2 text-xs shadow-lg">
      <p className="text-cream font-semibold">{p.name}</p>
      <p className="text-muted">{p.artist}</p>
      <p className="text-muted mt-1">
        Energy {Math.round(p.energy)} · Positivity {Math.round(p.positivity)}
      </p>
    </div>
  );
}

/* ---------- Chart components: each suspends on its resource ---------- */

function GenreChart({ res }: { res: Resource<GenreData> }) {
  const { genres } = res.read();
  if (genres.length === 0) {
    return (
      <p className="text-muted py-10 text-center text-sm">
        Not enough genre data yet — keep listening and check back.
      </p>
    );
  }
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={genres} layout="vertical" margin={{ left: 8, right: 16 }}>
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="genre"
            width={120}
            tick={{ fill: '#a7a7a7', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <Bar dataKey="count" radius={[0, 6, 6, 0]}>
            {genres.map((_, i) => (
              <Cell key={i} fill={GREEN_SHADES[i % GREEN_SHADES.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MoodMap({ res, range }: { res: Resource<AllMetrics>; range: TimeRange }) {
  const metrics = res.read()[range];
  const data = useMemo(
    () =>
      metrics.points.map((p) => ({
        ...p,
        x: p.energy,
        y: p.positivity,
        z: Math.max(p.popularity, 5),
      })),
    [metrics],
  );
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 8 }}>
          <CartesianGrid stroke="#282828" strokeDasharray="3 3" />
          <XAxis
            type="number"
            dataKey="x"
            domain={[0, 100]}
            name="Energy"
            tick={{ fill: '#a7a7a7', fontSize: 11 }}
            label={{
              value: 'Energy →',
              position: 'insideBottom',
              offset: -12,
              fill: '#a7a7a7',
              fontSize: 11,
            }}
          />
          <YAxis
            type="number"
            dataKey="y"
            domain={[0, 100]}
            name="Positivity"
            tick={{ fill: '#a7a7a7', fontSize: 11 }}
            label={{
              value: 'Positivity →',
              angle: -90,
              position: 'insideLeft',
              fill: '#a7a7a7',
              fontSize: 11,
            }}
          />
          <ZAxis type="number" dataKey="z" range={[30, 240]} />
          <Tooltip cursor={{ strokeDasharray: '3 3' }} content={<MoodTooltip />} />
          <Scatter data={data} fill="#1ed760" fillOpacity={0.6} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

function OverlayRadar({ res, range }: { res: Resource<AllMetrics>; range: TimeRange }) {
  const all = res.read();
  const data = FEATURES.map(({ key, label }) => ({
    stat: label,
    current: all[range].averages[key],
    allTime: all.long_term.averages[key],
  }));
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} outerRadius="72%">
          <PolarGrid stroke="#282828" />
          <PolarAngleAxis dataKey="stat" tick={{ fill: '#a7a7a7', fontSize: 11 }} />
          <Radar
            name="All time"
            dataKey="allTime"
            stroke={AMBER}
            fill={AMBER}
            fillOpacity={0.15}
          />
          <Radar
            name={rangeLabel(range)}
            dataKey="current"
            stroke="#1ed760"
            fill="#1ed760"
            fillOpacity={0.35}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: '#a7a7a7' }} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

function TrendLines({ res }: { res: Resource<AllMetrics> }) {
  const all = res.read();
  const data = RANGES.map(({ key, short }) => ({
    name: short,
    Energy: all[key].averages.energy,
    Dance: all[key].averages.dance,
    Positivity: all[key].averages.positivity,
    Acoustic: all[key].averages.acoustic,
  }));
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
          <CartesianGrid stroke="#282828" strokeDasharray="3 3" />
          <XAxis dataKey="name" tick={{ fill: '#a7a7a7', fontSize: 11 }} />
          <YAxis domain={[0, 100]} tick={{ fill: '#a7a7a7', fontSize: 11 }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12, color: '#a7a7a7' }} />
          <Line
            type="monotone"
            dataKey="Energy"
            stroke="#1ed760"
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="Dance"
            stroke={AMBER}
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="Positivity"
            stroke={BLUE}
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="Acoustic"
            stroke={PINK}
            strokeWidth={2.5}
            dot={{ r: 3 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Archetype banner and Share button. Reads both resources, so it only appears once its data is ready. */
function ArchetypeBanner({
  metrics,
  genres,
  range,
}: {
  metrics: Resource<AllMetrics>;
  genres: Resource<GenreData>;
  range: TimeRange;
}) {
  const [shareOpen, setShareOpen] = useState(false);
  const averages = metrics.read()[range].averages;
  const { genres: genreList, artistNames } = genres.read();
  const archetype = archetypeFor(averages);
  const shareData: ShareCardData = {
    rangeLabel: rangeLabel(range),
    archetype,
    genres: genreList,
    artists: artistNames,
    averages,
  };

  return (
    <>
      <div className="border-accent/30 bg-accent/5 flex flex-col justify-between gap-4 rounded-2xl border p-6 backdrop-blur sm:flex-row sm:items-center">
        <div className="flex items-center gap-4">
          <div className="bg-accent flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-black">
            <Sparkles className="h-6 w-6" />
          </div>
          <div>
            <span className="text-accent text-xs font-semibold tracking-[0.1em] uppercase">
              Sonic Archetype
            </span>
            <h3 className="font-display text-cream text-lg font-bold">
              {archetype.title}
            </h3>
            <p className="text-muted mt-0.5 text-xs">{archetype.desc}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShareOpen(true)}
          className="bg-elevated text-cream hover:border-accent/40 hover:text-accent inline-flex items-center gap-2 self-start rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold transition-colors sm:self-center"
        >
          <Share2 className="h-3.5 w-3.5" />
          <span>Share Summary</span>
        </button>
      </div>
      {shareOpen && (
        <TasteShareModal data={shareData} onClose={() => setShareOpen(false)} />
      )}
    </>
  );
}

function BannerSkeleton() {
  return (
    <div className="bg-panel/40 h-24 w-full animate-pulse rounded-2xl border border-white/8" />
  );
}

/* ---------- Page ---------- */

export default function TasteProfilePage() {
  const { token } = useSpotifyToken();

  const defaultRange = useUserStore((s) => s.preferences.defaultTimeRange);
  const setDefaultTimeRange = useUserStore((s) => s.setDefaultTimeRange);
  const [range, setRange] = useState<TimeRange>(defaultRange);

  // Created once per token, so all three time ranges load together.
  const metricsRes = useMemo(
    () => (token ? createResource(loadAllMetrics(token)) : null),
    [token],
  );
  // Re-created per range. Suspense shows the fallback for new ranges only.
  const genresRes = useMemo(
    () => (token ? createResource(loadGenres(token, range)) : null),
    [token, range],
  );

  const changeRange = (r: TimeRange) => {
    // Transition: keep the current charts on screen until the new range is ready.
    startTransition(() => setRange(r));
    setDefaultTimeRange(r);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Analysis"
        title="Taste profile"
        description="Your genre spread and sonic tendencies, analyzed from your top artists and tracks."
        action={<TimeRangeTabs value={range} onChange={changeRange} />}
      />

      {metricsRes && genresRes ? (
        <Suspense fallback={<BannerSkeleton />}>
          <ArchetypeBanner metrics={metricsRes} genres={genresRes} range={range} />
        </Suspense>
      ) : (
        <BannerSkeleton />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Top genres */}
        <div className="bg-panel/40 rounded-2xl border border-white/8 p-6 shadow-sm">
          <h2 className="font-display text-cream mb-4 flex items-center justify-between text-sm font-semibold tracking-tight">
            <span>Top genres</span>
            <span className="text-subtle text-xs font-normal">
              Ranked by artist frequency
            </span>
          </h2>
          <ChartBoundary label="Analyzing top genres">
            {genresRes ? (
              <GenreChart res={genresRes} />
            ) : (
              <ChartSkeleton label="Analyzing top genres" />
            )}
          </ChartBoundary>
        </div>

        {/* D: Mood map */}
        <div className="bg-panel/40 rounded-2xl border border-white/8 p-6 shadow-sm">
          <h2 className="font-display text-cream mb-1 flex items-center justify-between text-sm font-semibold tracking-tight">
            <span>Mood map</span>
            <span className="text-subtle text-xs font-normal">
              Estimated · {rangeLabel(range)}
            </span>
          </h2>
          <p className="text-muted mb-3 text-xs">
            Each dot is a top track. Across: energy. Up: positivity. Bigger dots are more
            popular.
          </p>
          <ChartBoundary label="Mapping your tracks">
            {metricsRes ? (
              <MoodMap res={metricsRes} range={range} />
            ) : (
              <ChartSkeleton label="Mapping your tracks" />
            )}
          </ChartBoundary>
        </div>

        {/* B: Overlay radar */}
        <div className="bg-panel/40 rounded-2xl border border-white/8 p-6 shadow-sm">
          <h2 className="font-display text-cream mb-1 flex items-center justify-between text-sm font-semibold tracking-tight">
            <span>Audio DNA: now vs all time</span>
            <span className="text-subtle text-xs font-normal">Estimated</span>
          </h2>
          <p className="text-muted mb-3 text-xs">
            {range === 'long_term'
              ? 'You are viewing all time, so both shapes match. Pick a shorter range to compare.'
              : `${rangeLabel(range)} against your all-time profile.`}
          </p>
          <ChartBoundary label="Computing audio feature averages">
            {metricsRes ? (
              <OverlayRadar res={metricsRes} range={range} />
            ) : (
              <ChartSkeleton label="Computing audio feature averages" />
            )}
          </ChartBoundary>
        </div>

        {/* E: Trends */}
        <div className="bg-panel/40 rounded-2xl border border-white/8 p-6 shadow-sm">
          <h2 className="font-display text-cream mb-1 flex items-center justify-between text-sm font-semibold tracking-tight">
            <span>Trends over time</span>
            <span className="text-subtle text-xs font-normal">Estimated</span>
          </h2>
          <p className="text-muted mb-3 text-xs">
            Average of each feature across the three time ranges.
          </p>
          <ChartBoundary label="Loading time ranges">
            {metricsRes ? (
              <TrendLines res={metricsRes} />
            ) : (
              <ChartSkeleton label="Loading time ranges" />
            )}
          </ChartBoundary>
        </div>
      </div>
    </div>
  );
}
