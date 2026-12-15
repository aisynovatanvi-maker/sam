export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "sam.theme";

export function getSystemTheme(): Theme {
  return "light";
}

export function getStoredTheme(): Theme | null {
  return "light";
}

export function resolveTheme(): Theme {
  return "light";
}

export function applyTheme(_theme?: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = "light";
  document.documentElement.style.colorScheme = "light";
}

export function setTheme(_theme?: Theme): void {
  applyTheme("light");
}

export function initializeTheme(): void {
  applyTheme("light");
}

export function toggleTheme(): Theme {
  return "light";
}