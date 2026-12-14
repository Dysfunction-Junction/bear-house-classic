import { Capacitor, registerPlugin } from '@capacitor/core';

export interface IncomingShare {
  title: string;
  text: string;
  url: string;
}

interface NativeSharePlugin {
  consume(): Promise<{ text?: string; subject?: string; imageBase64?: string; mediaType?: string }>;
}

const NativeShare = registerPlugin<NativeSharePlugin>('HermesShare');

/** Phone share sheet. No-ops on the web, and never sends location. */
export async function consumeNativeShare(): Promise<{
  title: string;
  text: string;
  imageBase64?: string;
  mediaType?: string;
} | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const result = await NativeShare.consume();
    if (!result?.text && !result?.imageBase64) return null;
    return {
      title: result.subject || '',
      text: result.text || '',
      imageBase64: result.imageBase64,
      mediaType: result.mediaType,
    };
  } catch {
    return null;
  }
}

/** Read a web share-target URL. Returns null unless this navigation is /share-target. */
export function readShareFromLocation(loc: { pathname: string; search: string }): IncomingShare | null {
  if (loc.pathname !== '/share-target') return null;
  const params = new URLSearchParams(loc.search);
  const title = (params.get('title') || '').slice(0, 300);
  const text = (params.get('text') || '').slice(0, 8_000);
  const url = (params.get('url') || '').slice(0, 500);
  if (!title && !text && !url) return null;
  return { title, text, url };
}

/** Drop the shared text from the address bar so it is not left in history. */
export function stripShareLocation(): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState({}, '', '/');
}
