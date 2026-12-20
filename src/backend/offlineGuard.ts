import { ipcMain, type Session } from "electron";

/**
 * Offline guard (brief rule 1: fully offline at runtime). Any request that would leave this
 * machine is cancelled and recorded; e2e tests assert the record stays empty.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const LOCAL_SCHEMES = new Set(["file:", "devtools:", "data:", "blob:", "chrome:", "chrome-extension:", "electron:"]);

export function isLocalUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (LOCAL_SCHEMES.has(u.protocol)) return true;
  return LOCAL_HOSTS.has(u.hostname);
}

declare global {
  // eslint-disable-next-line no-var
  var __b12Blocked: string[] | undefined;
}

export function installOfflineGuard(ses: Session): string[] {
  const blocked: string[] = [];
  globalThis.__b12Blocked = blocked;
  ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] }, (details, callback) => {
    if (isLocalUrl(details.url)) return callback({});
    blocked.push(details.url);
    console.warn(`[offline-guard] blocked ${details.url}`);
    callback({ cancel: true });
  });
  return blocked;
}

/**
 * The desktop viewer always creates an ElectronRendererAuthorization (client id ""). This app never
 * signs in, so answer its IPC calls locally with "no token" instead of leaving them unhandled.
 */
export function installOfflineAuthStubs(clientId = ""): void {
  for (const name of ["signIn", "signOut", "signInSilent"]) ipcMain.handle(`itwin.electron.auth.${name}-${clientId}`, async () => undefined);
  ipcMain.handle(`itwin.electron.auth.getAccessToken-${clientId}`, async () => "");
}
