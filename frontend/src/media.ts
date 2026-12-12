const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "www.youtube-nocookie.com",
]);

function extractYouTubeId(parsed: URL): string | null {
  if (parsed.hostname === "youtu.be") {
    return parsed.pathname.slice(1);
  }
  if (!YOUTUBE_HOSTS.has(parsed.hostname)) {
    return null;
  }
  const queryId = parsed.searchParams.get("v");
  if (queryId) {
    return queryId;
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length >= 2 && (segments[0] === "embed" || segments[0] === "shorts")) {
    return segments[1];
  }
  return null;
}

export function youtubeEmbed(
  url: string,
  start?: number | null,
  end?: number | null
): string | null {
  try {
    const parsed = new URL(url);
    const id = extractYouTubeId(parsed);
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return null;
    }
    const params = new URLSearchParams();
    if (start != null) {
      params.set("start", String(start));
    }
    if (end != null) {
      params.set("end", String(end));
    }
    return `https://www.youtube-nocookie.com/embed/${id}?${params}`;
  } catch {
    return null;
  }
}
