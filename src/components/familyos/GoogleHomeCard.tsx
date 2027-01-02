import React from 'react';
import { Home } from 'lucide-react';

/** How to link Google Assistant / Google Home. Linking itself happens inside
 * the Google Home app, which then sends the user through the consent screen
 * (src/pages/GoogleHomeLink.tsx). Unlinking is also done there. */
export const GoogleHomeCard: React.FC = () => (
  <div className="bg-surface-card rounded-xl border border-line-subtle p-4 space-y-2">
    <div className="flex items-center gap-2 text-sm font-medium text-ink-primary">
      <Home className="w-4 h-4 text-amber-300" /> Google Home &amp; Assistant
    </div>
    <p className="text-xs text-ink-muted">Control your smart-home devices by voice through Google Assistant. It uses the devices connected to Home Assistant.</p>
    <ol className="text-xs text-ink-secondary list-decimal ml-4 space-y-0.5">
      <li>Open the Google Home app on your phone.</li>
      <li>Tap <b>+</b> &rarr; <b>Set up device</b> &rarr; <b>Works with Google</b>.</li>
      <li>Search for <b>FamilyOS</b> and sign in with your parent account.</li>
    </ol>
    <p className="text-[11px] text-ink-muted">To unlink, remove FamilyOS from the Google Home app. Only parent (admin) accounts can link.</p>
  </div>
);
