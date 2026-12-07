/**
 * Best-effort metered-connection check, used to warn before a multi-GB download.
 * Uses the Network Information API where the runtime provides it; platform
 * engines may supply a more accurate answer (Android, Phase 4).
 */
export function connectionInfo(nav = globalThis.navigator) {
  const c = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
  if (!c) return { known: false, metered: false };
  const cellular = c.type === 'cellular';
  return { known: Boolean(c.type || c.saveData !== undefined), metered: cellular || c.saveData === true, type: c.type };
}
