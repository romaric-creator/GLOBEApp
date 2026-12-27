interface PersistedSession {
  accessToken: string | null;
  refreshToken: string | null;
  user: unknown;
}

interface ElectronSessionApi {
  getSession?: () => Promise<PersistedSession | null>;
  saveSession?: (data: PersistedSession) => Promise<boolean>;
  clearSession?: () => Promise<boolean>;
}

function electronApi(): ElectronSessionApi | undefined {
  return (window as any).electronAPI as ElectronSessionApi | undefined;
}

export function readStoredUser(): unknown {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function syncSessionToDisk(): void {
  const api = electronApi();
  if (!api?.saveSession) return;
  const accessToken = localStorage.getItem('accessToken');
  const refreshToken = localStorage.getItem('refreshToken');
  if (!accessToken && !refreshToken) {
    api.clearSession?.().catch(() => {});
    return;
  }
  api
    .saveSession({ accessToken, refreshToken, user: readStoredUser() })
    .catch(() => {});
}

export function clearPersistedSession(): void {
  const api = electronApi();
  if (!api?.clearSession) return;
  api.clearSession().catch(() => {});
}

export async function hydrateSessionFromDisk(): Promise<void> {
  const api = electronApi();
  if (!api?.getSession) return;
  try {
    const saved = await api.getSession();
    if (!saved) return;
    if (!localStorage.getItem('accessToken') && saved.accessToken) {
      localStorage.setItem('accessToken', saved.accessToken);
    }
    if (!localStorage.getItem('refreshToken') && saved.refreshToken) {
      localStorage.setItem('refreshToken', saved.refreshToken);
    }
    if (!localStorage.getItem('user') && saved.user) {
      localStorage.setItem('user', JSON.stringify(saved.user));
    }
  } catch {
    // Ignore storage read failures — user will simply log in again
  }
}
