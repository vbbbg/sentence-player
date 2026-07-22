import { useEffect, useMemo, useRef } from 'react';
import { fmtTime } from '../../lib/format';

/** Avoid painting hundreds of ticks as a solid “waveform”. */
function visibleTicks(segments, duration) {
  if (!duration || !segments?.length) return [];
  const maxTicks = 48;
  if (segments.length <= maxTicks) return segments;
  const step = Math.ceil(segments.length / maxTicks);
  return segments.filter((_, i) => i % step === 0);
}

export default function ProgressBar({
  progressPct,
  currentTime,
  duration,
  segments,
  thumbJump,
  draggingRef,
  seekToRatio,
}) {
  const wrapRef = useRef(null);
  const ticks = useMemo(
    () => visibleTicks(segments, duration),
    [segments, duration],
  );

  useEffect(() => {
    const onMove = (e) => {
      if (!draggingRef.current || !wrapRef.current) return;
      const rect = wrapRef.current.getBoundingClientRect();
      const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      seekToRatio(pct);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [draggingRef, seekToRatio]);

  const seekFromEvent = (e) => {
    if (!wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    seekToRatio(pct);
  };

  return (
    <div id="progress-row">
      <span id="time-current" className="time-chip">{fmtTime(currentTime)}</span>
      <div
        id="progress-bar-wrap"
        ref={wrapRef}
        onMouseDown={(e) => {
          draggingRef.current = true;
          seekFromEvent(e);
        }}
      >
        <div id="progress-bg">
          <div id="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div id="segment-ticks">
          {ticks.map((seg) => (
            <div
              key={`${seg.id}-${seg.start}`}
              className="seg-tick"
              style={{ left: `${(seg.start / duration) * 100}%` }}
              title={`${fmtTime(seg.start)}: ${String(seg.text || '').slice(0, 60)}`}
            />
          ))}
        </div>
        <div
          id="progress-thumb"
          className={thumbJump ? 'jump' : ''}
          style={{ left: `${progressPct}%` }}
        />
      </div>
      <span id="time-duration" className="time-chip">{fmtTime(duration)}</span>
    </div>
  );
}
