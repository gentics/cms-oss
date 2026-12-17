/**
 * Safe logging helpers.
 * In some React Native environments (e.g. release builds or certain JS engines),
 * the global `console` (or individual methods on it) may not be available.
 * These helpers check for their existence before printing, so logging can never crash the app.
 */

type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug';

function safeConsole(method: ConsoleMethod, ...args: any[]): void {
  if (typeof console === 'undefined' || console == null) {
    return;
  }

  const fn = console[method] ?? console.log;
  if (typeof fn !== 'function') {
    return;
  }

  try {
    fn.apply(console, args);
  } catch {
    // Logging must never break the application
  }
}

export function logInfo(...args: any[]): void {
  safeConsole('info', ...args);
}

export function logWarning(...args: any[]): void {
  safeConsole('warn', ...args);
}

export function logError(...args: any[]): void {
  safeConsole('error', ...args);
}
