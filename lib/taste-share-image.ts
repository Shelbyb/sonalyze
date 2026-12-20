import type { Archetype, FeatureAverages } from '@/lib/taste-metrics';

export interface ShareCardData {
  rangeLabel: string;
  archetype: Archetype;
  genres: { genre: string; count: number }[];
  artists: string[];
  averages: FeatureAverages;
}

const W = 1200;
const H = 630;
const GREEN = '#1ed760';
const CREAM = '#f2efe9';
const MUTED = '#9a9aa2';
const PANEL = '#161618';
const LINE = '#2a2a2e';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Shared plain-text version, used for "Copy text". */
export function shareText(d: ShareCardData): string {
  const genres =
    d.genres
      .slice(0, 3)
      .map((g) => g.genre)
      .join(', ') || 'Not enough data yet';
  return [
    `🎧 My Sonalyze taste profile (${d.rangeLabel})`,
    `• Sonic archetype: ${d.archetype.title}`,
    `• Top genres: ${genres}`,
    `• Energy ${d.averages.energy} · Dance ${d.averages.dance} · Positivity ${d.averages.positivity} · Acoustic ${d.averages.acoustic}`,
    'Generated with Sonalyze',
  ].join('\n');
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Renders the share card to a 1200×630 PNG (social-preview size). */
export function renderShareCard(d: ShareCardData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas is not available in this browser.'));

  // Background and accent glow
  ctx.fillStyle = '#0b0b0c';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W, 0, 0, W, 0, 620);
  glow.addColorStop(0, 'rgba(30,215,96,0.28)');
  glow.addColorStop(1, 'rgba(30,215,96,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = GREEN;
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText('SONALYZE · TASTE PROFILE', 64, 84);
  ctx.fillStyle = MUTED;
  ctx.font = `500 24px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText(d.rangeLabel, W - 64, 84);
  ctx.textAlign = 'left';

  // Archetype
  ctx.fillStyle = CREAM;
  ctx.font = `800 58px ${FONT}`;
  wrap(ctx, d.archetype.title, 1072)
    .slice(0, 2)
    .forEach((line, i) => {
      ctx.fillText(line, 64, 170 + i * 66);
    });
  const descY = 170 + (wrap(ctx, d.archetype.title, 1072).length > 1 ? 2 : 1) * 66 + 8;
  ctx.fillStyle = MUTED;
  ctx.font = `400 24px ${FONT}`;
  wrap(ctx, d.archetype.desc, 1000)
    .slice(0, 2)
    .forEach((line, i) => {
      ctx.fillText(line, 64, descY + i * 34);
    });

  // Panels
  const panelY = 340;
  const panelH = 220;
  const drawPanel = (x: number, w: number) => {
    ctx.fillStyle = PANEL;
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.roundRect(x, panelY, w, panelH, 20);
    ctx.fill();
    ctx.stroke();
  };
  drawPanel(64, 520);
  drawPanel(616, 520);

  // Genres (left)
  ctx.fillStyle = CREAM;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText('Top genres', 92, panelY + 46);
  const genres = d.genres.slice(0, 4);
  const maxCount = Math.max(1, ...genres.map((g) => g.count));
  if (genres.length === 0) {
    ctx.fillStyle = MUTED;
    ctx.font = `400 20px ${FONT}`;
    ctx.fillText('Not enough genre data yet', 92, panelY + 96);
  }
  genres.forEach((g, i) => {
    const y = panelY + 84 + i * 32;
    ctx.fillStyle = MUTED;
    ctx.font = `400 19px ${FONT}`;
    ctx.fillText(g.genre.slice(0, 22), 92, y + 16);
    ctx.fillStyle = LINE;
    ctx.fillRect(300, y + 4, 260, 14);
    ctx.fillStyle = GREEN;
    ctx.fillRect(300, y + 4, 260 * (g.count / maxCount), 14);
  });

  // Audio DNA bars (right)
  ctx.fillStyle = CREAM;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText('Audio DNA (estimated)', 644, panelY + 46);
  const stats: [string, number][] = [
    ['Energy', d.averages.energy],
    ['Dance', d.averages.dance],
    ['Positivity', d.averages.positivity],
    ['Acoustic', d.averages.acoustic],
  ];
  stats.forEach(([label, value], i) => {
    const y = panelY + 84 + i * 32;
    ctx.fillStyle = MUTED;
    ctx.font = `400 19px ${FONT}`;
    ctx.fillText(label, 644, y + 16);
    ctx.fillStyle = LINE;
    ctx.fillRect(780, y + 4, 260, 14);
    ctx.fillStyle = GREEN;
    ctx.fillRect(780, y + 4, 260 * (value / 100), 14);
    ctx.fillStyle = CREAM;
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText(String(value), 1054, y + 16);
  });

  // Footer: top artists
  ctx.fillStyle = MUTED;
  ctx.font = `400 22px ${FONT}`;
  const artists = d.artists.slice(0, 3).join('  ·  ');
  if (artists) ctx.fillText(`Top artists: ${artists}`, 64, 602);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not build the image'))),
      'image/png',
    );
  });
}
