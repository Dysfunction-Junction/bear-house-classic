import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { apiUrl } from './api';
import { getAccessToken } from './householdAuth';

export interface HermesPickupLine {
  kind: 'action' | 'reconnect';
  actionId?: string;
  actionType?: string;
  decision?: 'auto' | 'proposal' | 'approved' | 'rejected' | 'undone';
  visibility?: 'owner' | 'household' | 'parents';
  text: string;
  canShare?: boolean;
  evidence?: {
    quote?: string;
    link?: string | null;
  };
}

export interface HermesPickupDigest {
  id?: string;
  headline: string;
  lines: HermesPickupLine[];
  push_after: string | null;
  pushed_at: string | null;
}

export interface HermesChatRunStepSummary {
  id: string;
  stepIndex: number;
  toolName: string | null;
  label: string | null;
  status: 'planned' | 'awaiting_approval' | 'executing' | 'verified' | 'rejected' | 'failed' | 'skipped';
  actionId: string | null;
  targetKey: string | null;
  targetItemId: string | null;
  undoable: boolean;
  errorCode: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface HermesChatRunSummary {
  id: string;
  goal: string;
  status: 'active' | 'waiting' | 'completed' | 'failed' | 'cancelled';
  waitReason: string | null;
  currentStep: number;
  iterationCount: number;
  toolCallCount: number;
  lastError: string | null;
  visibility: 'owner' | 'household' | 'parents';
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  steps: HermesChatRunStepSummary[];
}

export interface HermesPickupsResponse {
  digest: HermesPickupDigest | null;
  actions: unknown[];
  chatRuns?: HermesChatRunSummary[];
  pushDue: boolean;
}

export async function fetchHermesPickups(deliver = false): Promise<HermesPickupsResponse | null> {
  const token = await getAccessToken().catch(() => null);
  if (!token) return null;
  const path = deliver ? '/api/hermes-actions?deliver=1' : '/api/hermes-actions';
  const res = await fetch(apiUrl(path), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as HermesPickupsResponse;
}

export type HermesActionOpResult = { ok: true } | { ok: false; error: string };

const ACTION_OP_FAILED = 'That did not go through. Please try again.';

/** Never throws. On failure, `error` is a message to show to the person. */
export async function postHermesActionOp(
  op: 'undo' | 'approve' | 'reject' | 'share',
  actionId: string,
): Promise<HermesActionOpResult> {
  const token = await getAccessToken().catch(() => null);
  if (!token) return { ok: false, error: 'Please sign in again.' };
  const res = await fetch(apiUrl('/api/hermes-actions'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ op, actionId }),
  }).catch(() => null);
  if (res?.ok) return { ok: true };
  const body = (await res?.json().catch(() => null)) as { error?: unknown } | null | undefined;
  // A 401 says only "Unauthorized", also when the member lookup failed on the server.
  const error = res?.status !== 401 && typeof body?.error === 'string' && body.error ? body.error : ACTION_OP_FAILED;
  return { ok: false, error };
}

export async function deliverMorningNotificationIfAllowed(
  headline: string,
  body: string,
): Promise<boolean> {
  try {
    const capPlugins = (
      Capacitor as unknown as {
        Plugins?: {
          LocalNotifications?: {
            schedule?: (opts: {
              notifications: Array<{ id: number; title: string; body: string }>;
            }) => Promise<void>;
          };
        };
      }
    ).Plugins;
    if (Capacitor.isNativePlatform() && capPlugins?.LocalNotifications?.schedule) {
      await capPlugins.LocalNotifications.schedule({
        notifications: [{ id: Date.now() % 100_000, title: headline, body }],
      });
      return true;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(headline, { body });
      return true;
    }
  } catch {
    // Best-effort only.
  }
  return false;
}

export function subscribeHermesForegroundDelivery(
  onData: (res: HermesPickupsResponse) => void,
): () => void {
  const check = async () => {
    const res = await fetchHermesPickups(true).catch(() => null);
    if (!res) return;
    onData(res);
    if (res.pushDue && res.digest) {
      const summary = res.digest.lines.map((l) => l.text).slice(0, 3).join(' · ');
      await deliverMorningNotificationIfAllowed(res.digest.headline, summary);
    }
  };

  const onVisibility = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void check();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility);
  }

  let removeAppListener: (() => void) | undefined;
  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void check();
    }).then((handle) => {
      removeAppListener = () => void handle.remove();
    });
  }

  return () => {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility);
    }
    removeAppListener?.();
  };
}
