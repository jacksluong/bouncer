export function formatHour(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return h + ':00 ' + (hour < 12 ? 'am' : 'pm');
}

// "45 s", "12 min", "1 h 5 min".
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' min';
  const rest = minutes % 60;
  return Math.floor(minutes / 60) + ' h' + (rest ? ' ' + rest + ' min' : '');
}

// Whole minutes left, rounded up, for the toolbar badge.
export function badgeMinutes(ms: number): string {
  return String(Math.ceil(Math.max(0, ms) / 60_000));
}
