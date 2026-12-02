import { create } from 'zustand';
import type { UserRole, UserVerificationBadges } from '@autodey/shared';

export interface AuthUser {
  id: string;
  phone: string;
  phoneMasked: string;
  email?: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  state?: string;
  lga?: string;
  whatsappNumber?: string;
  roles: UserRole[];
  verification: UserVerificationBadges;
  strikes: number;
}

interface AppState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  theme: 'light' | 'dark';
  dataSaver: boolean;
  serverClockOffsetMs: number;
  compareIds: string[];
  setSession: (payload: { accessToken: string; refreshToken?: string; user: AuthUser }) => void;
  updateUser: (partial: Partial<AuthUser>) => void;
  clearSession: () => void;
  toggleTheme: () => void;
  toggleDataSaver: () => void;
  setServerClockOffset: (serverTimeMs: number) => void;
  toggleCompareId: (id: string) => { added: boolean; full: boolean; nextIds: string[] };
  setCompareIds: (ids: string[]) => void;
  clearCompareIds: () => void;
}

const savedTheme =
  (typeof window !== 'undefined' && (localStorage.getItem('autodey_theme') as 'light' | 'dark')) ||
  'light';
const savedDataSaver =
  typeof window !== 'undefined' && localStorage.getItem('autodey_datasaver') === 'true';
const savedToken =
  typeof window !== 'undefined' ? localStorage.getItem('autodey_access_token') : null;
const savedRefresh =
  typeof window !== 'undefined' ? localStorage.getItem('autodey_refresh_token') : null;
const savedUserRaw =
  typeof window !== 'undefined' ? localStorage.getItem('autodey_user') : null;
const savedCompareRaw =
  typeof window !== 'undefined' ? localStorage.getItem('autodey_compare_ids') : null;

function parseSavedCompareIds(): string[] {
  if (!savedCompareRaw) return [];
  try {
    const parsed = JSON.parse(savedCompareRaw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 4) : [];
  } catch {
    return [];
  }
}

if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('dark', savedTheme === 'dark');
}

export const useAppStore = create<AppState>((set) => ({
  accessToken: savedToken,
  refreshToken: savedRefresh,
  user: savedUserRaw ? (JSON.parse(savedUserRaw) as AuthUser) : null,
  theme: savedTheme,
  dataSaver: savedDataSaver,
  serverClockOffsetMs: 0,
  compareIds: parseSavedCompareIds(),

  setSession: ({ accessToken, refreshToken, user }) => {
    localStorage.setItem('autodey_access_token', accessToken);
    if (refreshToken) {
      localStorage.setItem('autodey_refresh_token', refreshToken);
    }
    localStorage.setItem('autodey_user', JSON.stringify(user));
    set((state) => ({
      accessToken,
      refreshToken: refreshToken ?? state.refreshToken,
      user,
    }));
  },

  updateUser: (partial) =>
    set((state) => {
      if (!state.user) return state;
      const updated = { ...state.user, ...partial };
      localStorage.setItem('autodey_user', JSON.stringify(updated));
      return { user: updated };
    }),

  clearSession: () => {
    localStorage.removeItem('autodey_access_token');
    localStorage.removeItem('autodey_refresh_token');
    localStorage.removeItem('autodey_user');
    set({ accessToken: null, refreshToken: null, user: null });
  },

  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('autodey_theme', next);
      document.documentElement.classList.toggle('dark', next === 'dark');
      return { theme: next };
    }),

  toggleDataSaver: () =>
    set((state) => {
      const next = !state.dataSaver;
      localStorage.setItem('autodey_datasaver', String(next));
      return { dataSaver: next };
    }),

  setServerClockOffset: (serverTimeMs: number) =>
    set({ serverClockOffsetMs: serverTimeMs - Date.now() }),

  toggleCompareId: (id: string) => {
    let outcome = { added: false, full: false, nextIds: [] as string[] };
    set((state) => {
      if (state.compareIds.includes(id)) {
        const nextIds = state.compareIds.filter((item) => item !== id);
        if (typeof window !== 'undefined') {
          localStorage.setItem('autodey_compare_ids', JSON.stringify(nextIds));
        }
        outcome = { added: false, full: false, nextIds };
        return { compareIds: nextIds };
      }
      if (state.compareIds.length >= 4) {
        outcome = { added: false, full: true, nextIds: state.compareIds };
        return state;
      }
      const nextIds = [...state.compareIds, id];
      if (typeof window !== 'undefined') {
        localStorage.setItem('autodey_compare_ids', JSON.stringify(nextIds));
      }
      outcome = { added: true, full: false, nextIds };
      return { compareIds: nextIds };
    });
    return outcome;
  },

  setCompareIds: (ids: string[]) => {
    const clean = Array.from(new Set(ids.filter(Boolean))).slice(0, 4);
    if (typeof window !== 'undefined') {
      localStorage.setItem('autodey_compare_ids', JSON.stringify(clean));
    }
    set({ compareIds: clean });
  },

  clearCompareIds: () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('autodey_compare_ids');
    }
    set({ compareIds: [] });
  },
}));

