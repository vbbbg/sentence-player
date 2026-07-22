import { useEffect, useRef } from 'react';
import { fmtTime } from '../../lib/format';

function hasTextSelection() {
  const sel = window.getSelection();
  return Boolean(sel && String(sel).length > 0);
}

export default function SentencesPanel({ segments, currentSegIdx, onJump }) {
  const listRef = useRef(null);

  useEffect(() => {
    if (currentSegIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-seg-idx="${currentSegIdx}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentSegIdx]);

  return (
    <aside id="sentences-panel">
      {!segments.length ? (
        <div id="sentences-empty" className="panel-empty">
          <p>打开视频后，若有字幕会显示句子；也可先转录生成</p>
        </div>
      ) : (
        <div id="sentences-list" className="panel-list" ref={listRef}>
          {segments.map((seg, idx) => (
            <div
              key={`${seg.id ?? idx}-${seg.start}`}
              role="button"
              tabIndex={0}
              className={`sentence-item${idx === currentSegIdx ? ' active' : ''}`}
              data-seg-idx={idx}
              onClick={() => {
                if (hasTextSelection()) return;
                onJump(idx);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onJump(idx);
                }
              }}
            >
              <span className="sentence-time">
                {fmtTime(seg.start)} – {fmtTime(seg.end)}
              </span>
              <span className="sentence-text">{seg.text || ''}</span>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
