import { useEffect, useState } from 'react';
import { authedFetch } from '@/lib/householdAuth';
import {
  stripShareLocation,
  type IncomingShare,
} from '@/lib/hermesShareTarget';

interface NativePayload {
  title: string;
  text: string;
  imageBase64?: string;
  mediaType?: string;
}

interface Props {
  incoming: IncomingShare | null;
  nativePayload?: NativePayload | null;
  onDone?: () => void;
}

/**
 * Lands a share-sheet item or a photo. The text is sent to our API.
 * The picture is sent once to be read, then dropped. Location is not collected.
 */
export default function HermesShareTarget({ incoming, nativePayload, onDone }: Props) {
  const [status, setStatus] = useState('Saving…');
  const [title, setTitle] = useState(nativePayload?.title || incoming?.title || '');
  const [text, setText] = useState(nativePayload?.text || incoming?.text || '');
  const [barcode, setBarcode] = useState('');

  useEffect(() => {
    stripShareLocation();
    let cancelled = false;
    void (async () => {
      const native = nativePayload;
      if (cancelled) return;
      if (native?.imageBase64) {
        const res = await authedFetch('/api/hermes-capture', {
          method: 'POST',
          body: JSON.stringify({
            kind: 'photo',
            imageBase64: native.imageBase64,
            mediaType: native.mediaType || 'image/jpeg',
          }),
        });
        if (!cancelled) setStatus(res.ok ? 'Saved for tomorrow morning.' : 'Could not read that photo.');
        return;
      }
      const nextText = native?.text || incoming?.text || '';
      const nextTitle = native?.title || incoming?.title || '';
      if (native?.text) {
        setText(nextText);
        setTitle(nextTitle);
      }
      if (!nextText && !incoming?.url) {
        if (!cancelled) setStatus('');
        return;
      }
      const res = await authedFetch('/api/hermes-capture', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'share',
          title: nextTitle,
          text: nextText,
          url: incoming?.url || '',
        }),
      });
      if (!cancelled) setStatus(res.ok ? 'Saved for tomorrow morning.' : 'Could not save that share.');
    })();
    return () => {
      cancelled = true;
    };
  }, [incoming, nativePayload]);

  const sendTyped = async () => {
    setStatus('Saving…');
    const res = await authedFetch('/api/hermes-capture', {
      method: 'POST',
      body: JSON.stringify({ kind: 'share', title, text, url: '' }),
    });
    setStatus(res.ok ? 'Saved for tomorrow morning.' : 'Could not save that note.');
  };

  const onAudio = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_500_000) {
      setStatus('That recording is too big.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    setStatus('Transcribing…');
    const mediaType = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/wav'].includes(file.type) ? file.type : 'audio/webm';
    const res = await authedFetch('/api/hermes-capture', {
      method: 'POST',
      body: JSON.stringify({ kind: 'voice', audioBase64: btoa(binary), mediaType }),
    });
    setStatus(res.ok ? 'Saved for tomorrow morning. The recording was not kept.' : 'Could not transcribe that recording.');
  };

  const onBarcode = async () => {
    setStatus('Looking up…');
    const res = await authedFetch('/api/hermes-barcode', {
      method: 'POST',
      body: JSON.stringify({ code: barcode }),
    });
    const data = await res.json().catch(() => ({})) as { name?: string; error?: string };
    setStatus(res.ok ? `Added ${data.name} to the pantry.` : (data.error || 'No product found.'));
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_500_000) {
      setStatus('That photo is too big. Try a smaller one.');
      return;
    }
    const dataUrl = await file.arrayBuffer();
    const bytes = new Uint8Array(dataUrl);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    const imageBase64 = btoa(binary);
    setStatus('Reading…');
    const res = await authedFetch('/api/hermes-capture', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'photo',
        imageBase64,
        mediaType: file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg',
      }),
    });
    setStatus(res.ok ? 'Saved for tomorrow morning. The photo was not kept.' : 'Could not read that photo.');
  };

  return (
    <main className="min-h-screen supports-[height:100dvh]:min-h-dvh bg-surface-canvas text-ink-primary p-6 max-w-lg mx-auto space-y-4">
      <h1 className="text-lg font-semibold font-display">Send to Hermes</h1>
      <p className="text-sm text-ink-muted">
        A text or a photo of a flyer lands on tomorrow&apos;s morning card. Photos are read and not saved.
        This screen does not use your location.
      </p>
      <p role="status" aria-live="polite" className={status ? 'text-sm text-amber-300 font-medium' : 'sr-only'}>{status}</p>
      <label className="block text-sm space-y-1">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg bg-surface-card border border-line-strong px-3 py-2 text-ink-primary focus-ring" />
      </label>
      <label className="block text-sm space-y-1">
        <span>Note or link</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} className="w-full rounded-lg bg-surface-card border border-line-strong px-3 py-2 text-ink-primary focus-ring" />
      </label>
      <div className="flex gap-2">
        <input aria-label="Barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Barcode" className="flex-1 rounded-lg bg-surface-card border border-line-strong px-3 py-2 text-ink-primary placeholder:text-ink-muted focus-ring" />
        <button type="button" onClick={() => void onBarcode()} className="min-h-10 px-3 py-2 rounded-lg border border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary text-sm transition focus-ring">Add to pantry</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void sendTyped()} className="min-h-10 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-semibold text-sm transition focus-ring">
          Save note
        </button>
        <label className="min-h-10 inline-flex items-center px-3 py-2 rounded-lg border border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary text-sm cursor-pointer transition focus-within:ring-2 focus-within:ring-amber-500/50">
          Voice memo
          <input
            type="file"
            accept="audio/*"
            className="sr-only"
            onChange={(e) => void onAudio(e.target.files?.[0])}
          />
        </label>
        <label className="min-h-10 inline-flex items-center px-3 py-2 rounded-lg border border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary text-sm cursor-pointer transition focus-within:ring-2 focus-within:ring-amber-500/50">
          Photo of a flyer
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => void onPhoto(e.target.files?.[0])}
          />
        </label>
        {onDone && (
          <button type="button" onClick={onDone} className="min-h-10 px-3 py-2 rounded-lg border border-line-strong bg-surface-card hover:bg-surface-subtle text-ink-primary text-sm transition focus-ring">
            Back
          </button>
        )}
      </div>
    </main>
  );
}
