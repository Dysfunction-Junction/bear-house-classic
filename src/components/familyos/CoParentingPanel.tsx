// src/components/familyos/CoParentingPanel.tsx
import { useId } from 'react';
import { useState, useEffect, useCallback } from 'react';
import { Eye, EyeOff, Users, AlertTriangle, Check, Loader } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { authedFetch, getAccessToken, getHouseholdRoster } from '@/lib/householdAuth';
import { apiUrl } from '@/lib/api';
import { CoParentAddressForm } from './CoParentAddressForm';

interface CoparentStatus {
  mode: 'single' | 'coparent';
  primaryHouseholdId: string;
  secondaryHouseholdId: string | null;
  consentedHouseholdIds: string[];
  initiatedBy: string | null;
  initiatedAt: string | null;
  ready: boolean;
}

interface HouseholdMember {
  id: string;
  name: string;
  role: string;
  household_id: string;
}

export function CoParentingPanel() {
  const formFieldId = useId();
  const { currentUser, currentRole, householdId } = useAppContext();
  const [status, setStatus] = useState<CoparentStatus | null>(null);
  const [members, setMembers] = useState<HouseholdMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [phrase, setPhrase] = useState('');
  const [showConsentForm, setShowConsentForm] = useState(false);
  const [transitioningMemberId, setTransitioningMemberId] = useState('');

  const isAdmin = currentRole === 'admin' || currentRole === 'superadmin';

  const refreshStatus = useCallback(async (isActive: () => boolean = () => true) => {
    if (!householdId) return;
    try {
      const token = await getAccessToken();
      if (!token || !isActive()) return;
      const res = await authedFetch(apiUrl('/api/coparent-merge-consent'), {
        method: 'POST',
        body: JSON.stringify({ action: 'status' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && isActive()) setStatus(data);
      }
    } catch {
      // ignore
    }
  }, [householdId]);

  // Same RLS-scoped roster read AppContext uses. (This used to POST to
  // /api/members, a route that was never written — so the list stayed empty.)
  const refreshMembers = useCallback(async (isActive: () => boolean = () => true) => {
    if (!householdId) return;
    try {
      const roster = await getHouseholdRoster(householdId);
      if (isActive()) {
        setMembers(roster.map((m) => ({ id: m.id, name: m.name, role: m.role, household_id: m.householdId })));
      }
    } catch (e: any) {
      if (isActive()) setError(e?.message || 'Failed to load household members');
    }
  }, [householdId]);

  const toggleCoparenting = async (isCurrentlyCoparent: boolean) => {
    if (!isAdmin) return;
    if (!isCurrentlyCoparent && !transitioningMemberId) {
      setError('Pick which household member is moving to the new home first.');
      return;
    }
    setActionLoading('toggle');
    setError('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await authedFetch(apiUrl('/api/coparent-toggle'), {
        method: 'POST',
        body: JSON.stringify(isCurrentlyCoparent ? {} : { transitioningMemberId }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          setStatus((prev) => (prev ? { ...prev, mode: data.mode as any } : null));
          await refreshStatus();
        } else {
          setError(data.error || 'Failed to toggle co-parenting');
        }
      } else {
        const text = await res.text();
        setError(text || 'Request failed');
      }
    } catch (e: any) {
      setError(e.message || 'Network error');
    } finally {
      setActionLoading(null);
    }
  };

  const requestMerge = async () => {
    if (!isAdmin || !status?.ready) return;
    setActionLoading('request');
    setError('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await authedFetch(apiUrl('/api/coparent-merge-consent'), {
        method: 'POST',
        body: JSON.stringify({ action: 'request' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          await refreshStatus();
        } else {
          setError(data.error || 'Failed to request merge');
        }
      } else {
        const text = await res.text();
        setError(text || 'Request failed');
      }
    } catch (e: any) {
      setError(e.message || 'Network error');
    } finally {
      setActionLoading(null);
    }
  };

  const submitConsent = async () => {
    if (!phrase.trim() || !status) return;
    setActionLoading('consent');
    setError('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await authedFetch(apiUrl('/api/coparent-merge-consent'), {
        method: 'POST',
        body: JSON.stringify({ action: 'consent', phrase: phrase.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          setShowConsentForm(false);
          setPhrase('');
          await refreshStatus();
          if (data.status === 'merged') {
            // Merge happened — refresh everything.
            await refreshMembers();
          }
        } else {
          setError(data.error || 'Consent failed');
        }
      } else {
        const text = await res.text();
        setError(text || 'Request failed');
      }
    } catch (e: any) {
      setError(e.message || 'Network error');
    } finally {
      setActionLoading(null);
    }
  };

  const cancelMerge = async () => {
    if (!isAdmin) return;
    setActionLoading('cancel');
    setError('');
    try {
      const token = await getAccessToken();
      if (!token) return;
      const res = await authedFetch(apiUrl('/api/coparent-merge-consent'), {
        method: 'POST',
        body: JSON.stringify({ action: 'cancel' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          await refreshStatus();
          await refreshMembers();
        } else {
          setError(data.error || 'Cancel failed');
        }
      } else {
        const text = await res.text();
        setError(text || 'Request failed');
      }
    } catch (e: any) {
      setError(e.message || 'Network error');
    } finally {
      setActionLoading(null);
    }
  };

  // Load status + members on mount and when household changes.
  useEffect(() => {
    let active = true;
    const isActive = () => active;
    if (householdId) {
      void refreshStatus(isActive);
      void refreshMembers(isActive);
    }
    return () => { active = false; };
  }, [householdId, refreshStatus, refreshMembers]);

  if (!isAdmin) return null;

  if (!status) {
    return (
      <div className="bg-surface-card rounded-xl border border-line-subtle p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
          <Users className="w-4 h-4 text-blue-300" /> Co-Parenting
        </div>
        <div className="text-xs text-ink-muted">Loading…</div>
      </div>
    );
  }

  const isCoparent = status.mode === 'coparent';
  const myHouseholdId = householdId;
  const isPrimary = status.primaryHouseholdId === myHouseholdId;
  const isSecondary = status.secondaryHouseholdId === myHouseholdId;
  const hasConsented = status.consentedHouseholdIds.includes(myHouseholdId);
  const otherHouseholdId = isPrimary ? status.secondaryHouseholdId : status.primaryHouseholdId;
  const otherHasConsented = otherHouseholdId ? status.consentedHouseholdIds.includes(otherHouseholdId) : false;
  const bothConsented = status.ready;
  const pendingMerge = status.initiatedBy && !bothConsented;

  return (
    <div className="bg-surface-card rounded-xl border border-line-subtle p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
        <Users className="w-4 h-4 text-blue-300" /> Co-Parenting
      </div>

      {/* Status banner */}
      <div className="text-xs space-y-1">
        {isCoparent ? (
          <div className="flex items-center gap-2 text-emerald-300">
            <Check className="w-3.5 h-3.5" />
            <span>Two-home mode active — {isPrimary ? 'you are in the primary household' : 'you are in the secondary household'}</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-ink-muted">
            <EyeOff className="w-3.5 h-3.5" />
            <span>Single household — co-parenting not enabled</span>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div role="alert" className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-lg px-3 py-2">{error}</div>
      )}

      {/* Member picker — required before enabling co-parenting. This person
          becomes superadmin of the new secondary household (and their own
          data follows them there) the next time they sign in. */}
      {!isCoparent && (
        <div className="space-y-1">
          <label htmlFor={formFieldId + '-who-is-moving-to-1'} className="text-xs text-ink-muted">Who is moving to the new home?</label>
          <select id={formFieldId + '-who-is-moving-to-1'}
            value={transitioningMemberId}
            onChange={(e) => setTransitioningMemberId(e.target.value)}
            className="w-full text-xs bg-surface-subtle border border-line-strong rounded-lg px-2.5 py-1.5 text-ink-primary focus-ring [color-scheme:light] dark:[color-scheme:dark]"
          >
            <option value="">Select a household member…</option>
            {members
              .filter((m) => m.role === 'admin' || m.role === 'superadmin')
              .map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
          </select>
        </div>
      )}

      {/* Address + phone — required before enabling; the other home's is shown
          here once co-parenting is on. */}
      <CoParentAddressForm isCoparent={isCoparent} />

      {/* Toggle button */}
      <button
        onClick={() => toggleCoparenting(isCoparent)}
        disabled={actionLoading !== null}
        className={`min-h-10 w-full text-xs rounded-lg px-3 py-2 transition flex items-center justify-center gap-2 focus-ring ${
          isCoparent
            ? 'bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary font-medium'
            : 'bg-blue-500 hover:bg-blue-400 text-black font-semibold'
        } disabled:opacity-50`}
      >
        {actionLoading === 'toggle' ? (
          <Loader className="w-3.5 h-3.5 motion-safe:animate-spin" />
        ) : isCoparent ? (
          <>
            <EyeOff className="w-3.5 h-3.5" />
            {bothConsented ? 'Merge households' : 'Disable co-parenting'}
          </>
        ) : (
          <>
            <Eye className="w-3.5 h-3.5" />
            Enable co-parenting
          </>
        )}
      </button>

      {/* Merge consent section — only visible in co-parent mode */}
      {isCoparent && (
        <div className="space-y-2 pt-2 border-t border-line-subtle">
          <div className="text-xs text-ink-muted font-medium">Merge back to one household</div>

          {/* Pending merge indicator */}
          {pendingMerge && (
            <div className="flex items-start gap-2 text-xs bg-amber-500/15 border border-amber-500/35 rounded-lg px-3 py-2 text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
              <div>
                <div>Merge requested — waiting for the other household to consent.</div>
                <div className="mt-0.5 text-ink-secondary">
                  {isPrimary
                    ? 'The secondary household needs to type the consent phrase.'
                    : 'The primary household needs to type the consent phrase.'}
                </div>
                {actionLoading === 'cancel' ? (
                  <div className="mt-1 text-ink-muted">Cancelling…</div>
                ) : (
                  <button
                    onClick={cancelMerge}
                    disabled={actionLoading !== null}
                    className="mt-1 min-h-8 text-xs text-amber-300 hover:text-ink-primary underline disabled:opacity-50 focus-ring rounded"
                  >
                    Cancel request
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Consent form */}
          {showConsentForm ? (
            <div className="space-y-2">
              <div className="text-xs text-ink-muted">
                Type the consent phrase exactly to record your agreement.
              </div>
              <input
                type="text"
                aria-label="Consent phrase"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                placeholder="Make my family whole again"
                className="w-full bg-surface-subtle border border-line-strong rounded-lg px-3 py-2 text-xs text-ink-primary placeholder:text-ink-muted focus-ring"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => setShowConsentForm(false)}
                  className="min-h-9 flex-1 text-xs bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-secondary hover:text-ink-primary rounded-lg px-3 py-1.5 transition focus-ring"
                >
                  Cancel
                </button>
                <button
                  onClick={submitConsent}
                  disabled={actionLoading !== null || !phrase.trim()}
                  className="min-h-9 flex-1 text-xs bg-emerald-500 hover:bg-emerald-400 text-black font-semibold rounded-lg px-3 py-1.5 disabled:opacity-50 transition focus-ring"
                >
                  {actionLoading === 'consent' ? 'Submitting…' : 'Submit consent'}
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs space-y-2">
              {bothConsented ? (
                <div className="flex items-center gap-2 text-emerald-300">
                  <Check className="w-3.5 h-3.5" />
                  <span>Both households have consented. Click "Merge households" above to complete.</span>
                </div>
              ) : hasConsented ? (
                <div className="flex items-center gap-2 text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>You have consented. Waiting for the other household…</span>
                </div>
              ) : otherHasConsented ? (
                <div className="flex items-center gap-2 text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>The other household has consented. You need to type the phrase too.</span>
                </div>
              ) : (
                <div className="text-ink-muted">No merge request yet.</div>
              )}

              {!bothConsented && (
                <button
                  onClick={() => setShowConsentForm(true)}
                  disabled={actionLoading !== null}
                  className="min-h-9 text-xs bg-surface-subtle hover:bg-surface-elevated border border-line-strong text-ink-primary font-medium rounded-lg px-3 py-1.5 disabled:opacity-50 w-full transition focus-ring"
                >
                  {hasConsented ? 'Update consent' : 'Type consent phrase'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
