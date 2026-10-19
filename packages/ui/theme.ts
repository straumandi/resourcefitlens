import { useSyncExternalStore } from 'react';

export type ThemeName = 'light' | 'dark';

const KEY = 'resourcefitlens-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
let current: ThemeName | null = null;

// Storage can be unavailable (private windows, blocked site data, sandboxed frames).
// A missing or unreadable preference falls back to the system setting; it never throws.
function stored(): ThemeName | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function persist(theme: ThemeName): boolean {
  try {
    window.localStorage.setItem(KEY, theme);
    return true;
  } catch {
    return false;
  }
}

export function resolveTheme(): ThemeName {
  return stored() ?? (media().matches ? 'dark' : 'light');
}

function apply(theme: ThemeName) {
  const root = document.documentElement;
  current = theme;
  // Switch every color at once. Without this, transitioned backgrounds lag behind
  // instantly switched text colors and briefly drop below readable contrast.
  root.dataset.themeSwitching = '';
  root.dataset.theme = theme;
  for (const listener of listeners) listener();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      delete root.dataset.themeSwitching;
    }),
  );
}

/** Call once before rendering so the first paint already uses the right theme. */
export function initTheme() {
  apply(resolveTheme());
  // Follow system changes until the visitor picks a theme explicitly.
  media().addEventListener('change', () => {
    if (!stored()) apply(resolveTheme());
  });
}

export function setTheme(theme: ThemeName) {
  // The choice applies for this page view even when it cannot be stored.
  persist(theme);
  apply(theme);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme(): ThemeName {
  return useSyncExternalStore(subscribe, () => current ?? resolveTheme());
}
