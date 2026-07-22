import { useEffect, useRef } from 'react';
import { fmtTime } from '../../lib/format';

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

  return (
    <div style={{ position: 'relative', paddingBottom: 4 }}>
      <span id="time-display">
        {fmtTime(currentTime)} / {fmtTime(duration)}
      </span>
      <div
        id="progress-bar-wrap"
        ref={wrapRef}
        onMouseDown={(e) => {
          draggingRef.current = true;
          const rect = wrapRef.current.getBoundingClientRect();
          const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
          seekToRatio(pct);
        }}
      >
        <div id="progress-bg">
          <div id="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div id="segment-ticks">
          {duration > 0 &&
            segments.map((seg) => (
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
    </div>
  );
}
