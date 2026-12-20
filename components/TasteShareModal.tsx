'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import { renderShareCard, shareText, type ShareCardData } from '@/lib/taste-share-image';

interface Props {
  data: ShareCardData;
  onClose: () => void;
}

type Status = { kind: 'ok' | 'error'; text: string } | null;

export default function TasteShareModal({ data, onClose }: Props) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const fileName = 'sonalyze-taste-profile.png';

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    renderShareCard(data)
      .then((b) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
      })
      .catch((e) => setStatus({ kind: 'error', text: e.message }));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const download = () => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setStatus({ kind: 'ok', text: 'Image downloaded.' });
  };

  const share = async () => {
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({
          files: [file],
          title: 'My Sonalyze taste profile',
          text: shareText(data),
        });
        setStatus({ kind: 'ok', text: 'Shared.' });
      } catch (e) {
        // The user cancelling the share sheet is not an error.
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setStatus({
          kind: 'error',
          text: 'Sharing failed. Try downloading the image instead.',
        });
      }
      return;
    }
    download();
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(shareText(data));
      setStatus({ kind: 'ok', text: 'Summary copied to clipboard.' });
    } catch {
      setStatus({
        kind: 'error',
        text: 'Copy was blocked by the browser. Download the image instead.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share your taste profile"
        className="bg-panel w-full max-w-3xl space-y-4 rounded-2xl border border-white/10 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-cream text-base font-semibold">
            Share your taste profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-cream rounded-lg p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="bg-elevated/40 overflow-hidden rounded-xl border border-white/8">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="Your taste profile card" className="h-auto w-full" />
          ) : (
            <div className="text-muted flex h-64 items-center justify-center text-sm">
              {status?.kind === 'error' ? status.text : 'Building your card…'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={share}
            disabled={!blob}
            className="bg-accent inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-black transition-opacity disabled:opacity-50"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </button>
          <button
            type="button"
            onClick={download}
            disabled={!blob}
            className="bg-elevated text-cream hover:text-accent inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download PNG
          </button>
          <button
            type="button"
            onClick={copyText}
            className="bg-elevated text-cream hover:text-accent inline-flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy text
          </button>
          {status && (
            <span
              role="status"
              className={`ml-auto inline-flex items-center gap-1.5 text-xs ${
                status.kind === 'ok' ? 'text-accent' : 'text-red-400'
              }`}
            >
              {status.kind === 'ok' && <Check className="h-3.5 w-3.5" />}
              {status.text}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
