"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

interface WatchedRange {
  start: number;
  end: number;
}

interface YoutubePlayer {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getPlaylist(): string[];
  getVideoData(): { video_id: string; title: string };
  loadVideoById(videoId: string): void;
  destroy(): void;
}

interface YoutubeApi {
  PlayerState: { PLAYING: number };
  Player: new (
    element: HTMLElement,
    options: {
      videoId?: string;
      playerVars: {
        origin: string;
        rel: number;
        listType?: string;
        list?: string;
      };
      events: {
        onReady: () => void;
        onError: () => void;
        onStateChange?: () => void;
      };
    },
  ) => YoutubePlayer;
}

declare global {
  interface Window {
    YT?: YoutubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<void> | undefined;

function loadYoutubeApi(): Promise<void> {
  if (window.YT) return Promise.resolve();
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      resolve();
    };
    let script = document.getElementById("youtube-iframe-api") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "youtube-iframe-api";
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => reject(new Error("Could not load the YouTube video player."));
      document.head.appendChild(script);
    }
  });
  return youtubeApiPromise;
}

function getVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);
    const id =
      host === "youtu.be"
        ? parts[0]
        : parsed.pathname === "/watch"
          ? parsed.searchParams.get("v")
          : ["embed", "shorts", "live"].includes(parts[0]) && parts.length > 1
            ? parts[1]
            : null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function mergeRange(ranges: WatchedRange[], start: number, end: number): WatchedRange[] {
  const sorted = [...ranges, { start, end }].sort((a, b) => a.start - b.start);
  return sorted.reduce<WatchedRange[]>((merged, range) => {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end + 0.25) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
    return merged;
  }, []);
}

function watchedSeconds(ranges: WatchedRange[]): number {
  return ranges.reduce((total, range) => total + range.end - range.start, 0);
}

export function YoutubeVideoTracker({
  videoUrl,
  initialProgress,
  trackProgress = true,
  onProgress,
}: {
  videoUrl: string;
  initialProgress: number;
  trackProgress?: boolean;
  onProgress: (progress: number, durationSeconds: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rangesRef = useRef<WatchedRange[]>([]);
  const previousSampleRef = useRef<{ time: number; sampledAt: number } | null>(null);
  const lastReportedRef = useRef(Math.floor(initialProgress / 5) * 5);
  const initialProgressRef = useRef(initialProgress);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const [progress, setProgress] = useState(initialProgress);
  const [error, setError] = useState<string | null>(null);
  const videoId = getVideoId(videoUrl);

  useEffect(() => {
    if (!videoId || !containerRef.current) return;
    let player: YoutubePlayer | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let disposed = false;

    void loadYoutubeApi()
      .then(() => {
        if (disposed || !containerRef.current || !window.YT) return;
        player = new window.YT.Player(containerRef.current, {
          videoId,
          playerVars: { origin: window.location.origin, rel: 0 },
          events: {
            onReady: () => {
              if (!player || !trackProgress) return;
              timer = setInterval(() => {
                if (!player || !window.YT || player.getPlayerState() !== window.YT.PlayerState.PLAYING) {
                  previousSampleRef.current = null;
                  return;
                }

                const time = player.getCurrentTime();
                const duration = player.getDuration();
                const sampledAt = Date.now();
                const previous = previousSampleRef.current;
                if (previous) {
                  const elapsed = (sampledAt - previous.sampledAt) / 1000;
                  const advanced = time - previous.time;
                  if (advanced > 0 && advanced <= elapsed * 2.25 + 0.5) {
                    rangesRef.current = mergeRange(rangesRef.current, previous.time, time);
                  }
                }
                previousSampleRef.current = { time, sampledAt };

                if (duration > 0) {
                  const observedProgress = Math.min(
                    100,
                    (watchedSeconds(rangesRef.current) / duration) * 100,
                  );
                  const nextProgress = Math.max(
                    initialProgressRef.current,
                    Math.min(100, initialProgressRef.current + observedProgress),
                  );
                  setProgress(nextProgress);
                  const reportAt = Math.floor(nextProgress / 5) * 5;
                  if (reportAt > lastReportedRef.current) {
                    lastReportedRef.current = reportAt;
                    onProgressRef.current(reportAt, duration);
                  }
                }
              }, 1000);
            },
            onError: () => setError("This YouTube video cannot be embedded. Ask your teacher to check its sharing settings."),
          },
        });
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load the YouTube player.");
      });

    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      player?.destroy();
    };
  }, [trackProgress, videoId]);

  if (!videoId) {
    return <p className="mt-3 text-sm text-danger">This video link is not a supported YouTube URL.</p>;
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="aspect-video w-full max-w-full overflow-hidden rounded-lg bg-black">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {trackProgress && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-ink-muted">
            <span>Watched progress</span>
            <span>{Math.floor(progress)}% · 80% required</span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-cream-200"
            role="progressbar"
            aria-label="Video watched progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(progress)}
          >
            <div className="h-full rounded-full bg-green-700 transition-[width]" style={{ width: `${progress}%` }} />
          </div>
        </>
      )}
      {error && <p className="break-words text-xs text-danger">{error}</p>}
    </div>
  );
}

interface PlaylistVideoState {
  progress_percent: number;
  status?: "pending_review" | "completed" | "rejected" | "revoked" | null;
}

export function YoutubePlaylistTracker({
  playlistUrl,
  videoStates,
  onProgress,
  onSubmit,
  onVideoIds,
  submittingVideoId,
}: {
  playlistUrl: string;
  videoStates: Record<string, PlaylistVideoState>;
  onProgress: (videoId: string, progress: number, durationSeconds: number) => void;
  onSubmit: (videoId: string, title: string) => void;
  onVideoIds: (videoIds: string[]) => void;
  submittingVideoId?: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YoutubePlayer | null>(null);
  const rangesRef = useRef<Record<string, WatchedRange[]>>({});
  const previousSampleRef = useRef<{
    videoId: string;
    time: number;
    sampledAt: number;
  } | null>(null);
  const lastReportedRef = useRef<Record<string, number>>({});
  const initialProgressRef = useRef<Record<string, number>>({});
  const onProgressRef = useRef(onProgress);
  const onVideoIdsRef = useRef(onVideoIds);
  const videoStatesRef = useRef(videoStates);
  onProgressRef.current = onProgress;
  onVideoIdsRef.current = onVideoIds;
  videoStatesRef.current = videoStates;
  const [videoIds, setVideoIds] = useState<string[]>([]);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const activeVideoIdRef = useRef<string | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [localProgress, setLocalProgress] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  let playlistId: string | null = null;
  try {
    const parsedUrl = new URL(playlistUrl);
    if (
      ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(
        parsedUrl.hostname.toLowerCase(),
      )
    ) {
      playlistId = parsedUrl.searchParams.get("list");
    }
  } catch {
    playlistId = null;
  }
  if (!playlistId || !/^[A-Za-z0-9_-]{10,100}$/.test(playlistId)) {
    playlistId = null;
  }

  useEffect(() => {
    if (!playlistId || !containerRef.current) return;
    let player: YoutubePlayer | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let disposed = false;

    void loadYoutubeApi()
      .then(() => {
        if (disposed || !containerRef.current || !window.YT) return;
        player = new window.YT.Player(containerRef.current, {
          playerVars: {
            origin: window.location.origin,
            rel: 0,
            listType: "playlist",
            list: playlistId,
          },
          events: {
            onReady: () => {
              if (!player) return;
              const ids = (player.getPlaylist() ?? []).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
              setVideoIds(ids);
              onVideoIdsRef.current(ids);
              if (ids.length === 0) {
                setError("No videos were found. Check that the playlist is public or unlisted.");
              } else {
                setActiveVideoId(ids[0]);
                activeVideoIdRef.current = ids[0];
                timer = setInterval(() => {
                  if (
                    !player ||
                    !window.YT ||
                    player.getPlayerState() !== window.YT.PlayerState.PLAYING
                  ) {
                    previousSampleRef.current = null;
                    return;
                  }

                  const currentVideoId = player.getVideoData().video_id || activeVideoIdRef.current;
                  if (!currentVideoId) return;
                  const time = player.getCurrentTime();
                  const duration = player.getDuration();
                  const sampledAt = Date.now();
                  const previous = previousSampleRef.current;
                  if (previous?.videoId === currentVideoId) {
                    const elapsed = (sampledAt - previous.sampledAt) / 1000;
                    const advanced = time - previous.time;
                    if (advanced > 0 && advanced <= elapsed * 2.25 + 0.5) {
                      rangesRef.current[currentVideoId] = mergeRange(
                        rangesRef.current[currentVideoId] ?? [],
                        previous.time,
                        time,
                      );
                    }
                  }
                  previousSampleRef.current = {
                    videoId: currentVideoId,
                    time,
                    sampledAt,
                  };
                  if (duration <= 0) return;

                  const baseline =
                    initialProgressRef.current[currentVideoId] ??
                    (initialProgressRef.current[currentVideoId] =
                      videoStatesRef.current[currentVideoId]?.progress_percent ?? 0);
                  const observed = Math.min(
                    100,
                    (watchedSeconds(rangesRef.current[currentVideoId] ?? []) / duration) * 100,
                  );
                  const progress = Math.max(baseline, Math.min(100, baseline + observed));
                  setLocalProgress((current) => ({ ...current, [currentVideoId]: progress }));
                  const reportAt = Math.floor(progress / 5) * 5;
                  const submissionStatus = videoStatesRef.current[currentVideoId]?.status;
                  if (
                    submissionStatus !== "pending_review" &&
                    submissionStatus !== "completed" &&
                    reportAt > (lastReportedRef.current[currentVideoId] ?? Math.floor(baseline / 5) * 5)
                  ) {
                    lastReportedRef.current[currentVideoId] = reportAt;
                    onProgressRef.current(currentVideoId, reportAt, duration);
                  }
                }, 1000);
              }
            },
            onStateChange: () => {
              if (!player) return;
              const current = player.getVideoData();
              if (current.video_id) {
                activeVideoIdRef.current = current.video_id;
                setActiveVideoId(current.video_id);
                if (current.title) {
                  setTitles((existing) => ({ ...existing, [current.video_id]: current.title }));
                }
              }
            },
            onError: () =>
              setError("This YouTube playlist cannot be embedded. Ask your teacher to check its sharing settings."),
          },
        });
        playerRef.current = player;
      })
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : "Could not load the YouTube player.");
      });

    return () => {
      disposed = true;
      if (timer) clearInterval(timer);
      player?.destroy();
      playerRef.current = null;
    };
  }, [playlistId]);

  if (!playlistId) {
    return <p className="mt-3 text-sm text-danger">This is not a supported YouTube playlist URL.</p>;
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="aspect-video w-full max-w-full overflow-hidden rounded-lg bg-black">
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {videoIds.length > 0 && (
        <ol className="max-h-80 divide-y divide-cream-200 overflow-y-auto rounded-lg border border-cream-200">
          {videoIds.map((videoId, index) => {
            const state = videoStates[videoId];
            const progress = Math.max(
              state?.progress_percent ?? 0,
              localProgress[videoId] ?? 0,
            );
            const status = state?.status;
            return (
              <li key={videoId} className="flex flex-wrap items-center gap-2 p-2.5">
                <button
                  type="button"
                  aria-current={activeVideoId === videoId ? "true" : undefined}
                  onClick={() => {
                    setActiveVideoId(videoId);
                    activeVideoIdRef.current = videoId;
                    previousSampleRef.current = null;
                    setError(null);
                    playerRef.current?.loadVideoById(videoId);
                  }}
                  className="min-h-11 min-w-0 flex-1 truncate text-left text-sm font-semibold text-green-900 hover:text-green-700"
                >
                  {index + 1}. {titles[videoId] || `Video ${index + 1}`}
                  <span className="ml-2 text-xs font-normal text-ink-muted">
                    {Math.floor(progress)}% watched
                  </span>
                </button>
                {status === "completed" ? (
                  <span className="text-xs font-semibold text-green-800">Completed</span>
                ) : status === "pending_review" ? (
                  <span className="text-xs font-semibold text-ink-muted">Awaiting review</span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={
                      progress < 80 ||
                      submittingVideoId === videoId
                    }
                    onClick={() => onSubmit(videoId, titles[videoId] || `Video ${index + 1}`)}
                  >
                    {submittingVideoId === videoId
                      ? "Submitting…"
                      : status === "rejected"
                        ? "Resubmit"
                        : progress < 80
                          ? "Watch 80%"
                          : "Submit"}
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {videoIds.length === 0 && !error && (
        <p className="text-xs text-ink-muted">Loading playlist videos…</p>
      )}
      {error && <p role="alert" className="break-words text-xs text-danger">{error}</p>}
    </div>
  );
}
