import { useCallback, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../lib/electron';
import { findSegmentAt, fmtTime } from '../lib/format';
import * as libraryStore from '../lib/libraryStore';

const PREV_THRESHOLD = 1.5;
const SEEK_EXTRA = 0.05;

export function usePlayer() {
  const videoRef = useRef(null);
  const draggingRef = useRef(false);

  const [segments, setSegments] = useState([]);
  const [currentSegIdx, setCurrentSegIdx] = useState(-1);
  const [currentVideoPath, setCurrentVideoPath] = useState(null);
  const [hasVideo, setHasVideo] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [thumbJump, setThumbJump] = useState(false);
  const [playlistVersion, setPlaylistVersion] = useState(0);

  const bumpPlaylist = useCallback(() => {
    setPlaylistVersion((v) => v + 1);
  }, []);

  const loadMetadata = useCallback((meta, videoPath) => {
    if (!meta || !Array.isArray(meta.segments) || meta.segments.length === 0) {
      setSegments([]);
      setCurrentSegIdx(-1);
      return;
    }
    setSegments(meta.segments);
    setCurrentSegIdx(-1);
    if (videoPath) {
      libraryStore.markHasMeta(videoPath);
      bumpPlaylist();
    }
  }, [bumpPlaylist]);

  const applyVideoResult = useCallback((result) => {
    if (!result || !videoRef.current) return;
    const { videoPath, metadata, metaPath, fileUrl } = result;
    const api = getElectronAPI();
    const url = fileUrl || api.toMediaUrl(videoPath);
    setCurrentVideoPath(videoPath);
    setHasVideo(false);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    videoRef.current.pause();
    videoRef.current.src = url;
    videoRef.current.load();
    // Autoplay after load so "播放" after transcription actually starts
    const playWhenReady = () => {
      videoRef.current?.play?.().catch(() => {});
    };
    videoRef.current.addEventListener('loadeddata', playWhenReady, { once: true });
    libraryStore.upsertPlaylistItem({
      videoPath,
      hasMeta: !!metadata,
      metaPath,
    });
    bumpPlaylist();
    loadMetadata(metadata, videoPath);
  }, [bumpPlaylist, loadMetadata]);

  const openVideo = useCallback(async () => {
    const result = await getElectronAPI().openVideo();
    if (result) applyVideoResult(result);
  }, [applyVideoResult]);

  const openMeta = useCallback(async () => {
    const meta = await getElectronAPI().openMeta();
    if (meta) loadMetadata(meta, currentVideoPath);
  }, [currentVideoPath, loadMetadata]);

  const loadVideoFromPath = useCallback(async (videoPath) => {
    const result = await getElectronAPI().loadVideoByPath(videoPath);
    if (result) applyVideoResult(result);
  }, [applyVideoResult]);

  const jumpToSegment = useCallback((idx, flash = true) => {
    const video = videoRef.current;
    if (!video || !segments.length) return;
    const next = Math.max(0, Math.min(segments.length - 1, idx));
    const target = Number(segments[next].start) + SEEK_EXTRA;
    if (!Number.isFinite(target)) return;

    const apply = () => {
      // Some custom protocols ignore the first seek; retry once on seeked/timeupdate.
      video.currentTime = target;
      window.setTimeout(() => {
        if (Math.abs((video.currentTime || 0) - target) > 0.35) {
          video.currentTime = target;
        }
      }, 50);
    };

    if (video.readyState >= 1) apply();
    else video.addEventListener('loadedmetadata', apply, { once: true });

    setCurrentSegIdx(next);
    if (flash) {
      setThumbJump(true);
      window.setTimeout(() => setThumbJump(false), 350);
    }
  }, [segments]);

  const prevSentence = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!segments.length) {
      video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
      return;
    }
    let idx = currentSegIdx;
    if (idx < 0) idx = findSegmentAt(segments, video.currentTime || 0);
    // Before the first sentence — go to sentence 1
    if (idx < 0) {
      jumpToSegment(0);
      return;
    }
    const seg = segments[idx];
    if ((video.currentTime || 0) > seg.start + PREV_THRESHOLD) jumpToSegment(idx);
    else jumpToSegment(Math.max(0, idx - 1));
  }, [currentSegIdx, jumpToSegment, segments]);

  const nextSentence = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!segments.length) {
      const dur = Number.isFinite(video.duration) ? video.duration : (video.currentTime || 0) + 5;
      video.currentTime = Math.min(dur, (video.currentTime || 0) + 5);
      return;
    }
    let idx = currentSegIdx;
    if (idx < 0) idx = findSegmentAt(segments, video.currentTime || 0);
    // Before the first sentence — jump to it (this was a no-op before)
    if (idx < 0) {
      jumpToSegment(0);
      return;
    }
    if (idx >= segments.length - 1) return;
    jumpToSegment(idx + 1);
  }, [currentSegIdx, jumpToSegment, segments]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play();
    else video.pause();
  }, []);

  const seekBy = useCallback((delta) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.min(
      video.duration || 0,
      Math.max(0, video.currentTime + delta)
    );
  }, []);

  const seekToRatio = useCallback((ratio) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.min(1, Math.max(0, ratio)) * (video.duration || 0);
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    setIsMuted(next);
  }, []);

  const changeVolume = useCallback((value) => {
    const video = videoRef.current;
    if (!video) return;
    const v = Number(value);
    video.volume = v;
    setVolume(v);
    if (v === 0) {
      setIsMuted(true);
    } else {
      video.muted = false;
      setIsMuted(false);
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    const el = document.getElementById('video-container');
    if (!el) return;
    if (!document.fullscreenElement) el.requestFullscreen();
    else document.exitFullscreen();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    const onTimeUpdate = () => {
      if (draggingRef.current) return;
      setCurrentTime(video.currentTime || 0);
      setDuration(video.duration || 0);
      if (!segments.length) return;
      const idx = findSegmentAt(segments, video.currentTime);
      setCurrentSegIdx((prev) => (prev === idx ? prev : idx));
    };
    const onLoaded = () => {
      setHasVideo(true);
      setDuration(video.duration || 0);
      setCurrentTime(video.currentTime || 0);
    };
    const onError = () => {
      const err = video.error;
      console.error('[player] video load error', {
        code: err?.code,
        message: err?.message,
        src: video.currentSrc || video.src,
      });
      setHasVideo(false);
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onError);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);
    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
    };
  }, [segments]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      switch (e.code) {
        case 'Space':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
        case 'KeyJ':
          e.preventDefault();
          prevSentence();
          break;
        case 'ArrowRight':
        case 'KeyL':
          e.preventDefault();
          nextSentence();
          break;
        case 'ArrowUp':
          e.preventDefault();
          changeVolume(Math.min(1, volume + 0.05));
          break;
        case 'ArrowDown':
          e.preventDefault();
          changeVolume(Math.max(0, volume - 0.05));
          break;
        case 'KeyM':
          toggleMute();
          break;
        case 'KeyF':
          toggleFullscreen();
          break;
        case 'KeyO':
          openVideo();
          break;
        default:
          break;
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [
    changeVolume,
    nextSentence,
    openVideo,
    prevSentence,
    toggleFullscreen,
    toggleMute,
    togglePlay,
    volume,
  ]);

  const progressPct = duration ? (currentTime / duration) * 100 : 0;
  const segLabel = segments.length
    ? (currentSegIdx >= 0 ? `${currentSegIdx + 1} / ${segments.length}` : `— / ${segments.length}`)
    : '— / —';
  const metaLabel = segments.length ? `${segments.length} 句` : '无字幕';

  return {
    videoRef,
    draggingRef,
    segments,
    currentSegIdx,
    currentVideoPath,
    hasVideo,
    isPlaying,
    isMuted,
    volume,
    currentTime,
    duration,
    progressPct,
    thumbJump,
    segLabel,
    metaLabel,
    metaLoaded: segments.length > 0,
    playlistVersion,
    fmtTime,
    openVideo,
    openMeta,
    loadVideoFromPath,
    jumpToSegment,
    prevSentence,
    nextSentence,
    togglePlay,
    seekBy,
    seekToRatio,
    toggleMute,
    changeVolume,
    toggleFullscreen,
    bumpPlaylist,
  };
}
