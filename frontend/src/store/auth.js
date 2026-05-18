import { create } from 'zustand';
import { persist } from 'zustand/middleware';
export const useAuthStore = create()(persist((set) => ({
    accessToken: null,
    refreshToken: null,
    user: null,
    setTokens: (access, refresh) => set({ accessToken: access, refreshToken: refresh }),
    setUser: (user) => set({ user }),
    clear: () => set({ accessToken: null, refreshToken: null, user: null }),
}), {
    name: 'auth-store',
    partialize: (s) => ({ accessToken: s.accessToken, refreshToken: s.refreshToken, user: s.user }),
}));
export function hasPermission(code) {
    return useAuthStore.getState().user?.permissions.includes(code) ?? false;
}
export function hasRole(role) {
    return useAuthStore.getState().user?.roles.includes(role) ?? false;
}
