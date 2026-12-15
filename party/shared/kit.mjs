// Small device helpers every party game wants. No UI, no styling: each game
// keeps its own look.

/** Keep the phone screen on while a game is open. Safe to call repeatedly. */
export function keepAwake() {
  let lock = null;
  // A frame without the permission logs a console error even when the
  // rejection is caught, so ask the policy first where the browser lets us.
  const policy = document.permissionsPolicy || document.featurePolicy;
  let allowed = true;
  try { if (policy?.allowsFeature) allowed = policy.allowsFeature('screen-wake-lock'); } catch { /* assume allowed */ }
  if (!allowed) return () => {};
  const request = async () => {
    try {
      if (document.visibilityState === 'visible' && !lock) {
        lock = await navigator.wakeLock?.request('screen');
        lock?.addEventListener('release', () => { lock = null; });
      }
    } catch { /* unsupported or refused: nothing to do */ }
  };
  document.addEventListener('visibilitychange', request);
  request();
  return () => { document.removeEventListener('visibilitychange', request); lock?.release?.().catch(() => {}); };
}

/**
 * Share an invite link with the native share sheet, falling back to the
 * clipboard. Resolves to 'shared', 'copied' or 'failed' so the caller can
 * label its own button. Call from a tap handler.
 */
export async function shareInvite({ url, title = 'Join my game', text = '' }) {
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return 'shared'; }
  } catch (error) {
    if (error?.name === 'AbortError') return 'failed';
  }
  try { await navigator.clipboard.writeText(url); return 'copied'; } catch { return 'failed'; }
}

/** Haptic tick where the device supports it (Android; iOS ignores it). */
export function buzz(pattern = 12) {
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}

/** Remembered display name shared by all party games on this device. */
export const savedName = {
  get() { try { return localStorage.getItem('party-name') || ''; } catch { return ''; } },
  set(name) { try { localStorage.setItem('party-name', String(name).slice(0, 16)); } catch { /* ignore */ } },
};
