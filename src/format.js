export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatPercent(part, whole) {
  if (!whole) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

export function ratingBand(rating) {
  if (!rating) return "unrated";
  if (rating < 1200) return "newbie";
  if (rating < 1400) return "pupil";
  if (rating < 1600) return "specialist";
  if (rating < 1900) return "expert";
  if (rating < 2100) return "candidate master";
  if (rating < 2300) return "master";
  if (rating < 2400) return "international master";
  if (rating < 2600) return "grandmaster";
  if (rating < 3000) return "international grandmaster";
  return "legendary grandmaster";
}

export function relativeDay(iso, now = new Date()) {
  if (!iso) return "unknown";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "unknown";
  const days = Math.floor((now.getTime() - then.getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "a month ago" : `${months} months ago`;
}

export function ratingHistogram(byRating, bucket = 100) {
  const buckets = new Map();
  for (const [rating, count] of Object.entries(byRating ?? {})) {
    const value = Number(rating);
    if (!value) continue;
    const key = Math.floor(value / bucket) * bucket;
    buckets.set(key, (buckets.get(key) ?? 0) + Number(count));
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([rating, count]) => ({ rating, count }));
}
