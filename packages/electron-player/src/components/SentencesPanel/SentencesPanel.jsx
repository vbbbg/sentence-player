import { useEffect, useRef } from 'react';
import { fmtTime } from '../../lib/format';

export default function SentencesPanel({ segments, currentSegIdx, onJump }) {
  const listRef = useRef(null);

  useEffect(() => {
    if (currentSegIdx < 0 || !listRef.current) return;
    const el = listRef.current.querySelector(`[data-seg-idx="${currentSegIdx}"]`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentSegIdx]);

  return (
    <aside id="sentences-panel">
      <div className="panel-header">
        <span className="panel-title">句子</span>
        <span id="sentences-count" className="panel-meta">{segments.length}</span>
      </div>
      {!segments.length ? (
        <div id="sentences-empty" className="panel-empty">
          <p>打开视频后，若有字幕会显示句子；也可先转录生成</p>
        </div>
      ) : (
        <div id="sentences-list" className="panel-list" ref={listRef}>
          {segments.map((seg, idx) => (
            <button
              key={`${seg.id ?? idx}-${seg.start}`}
              type="button"
              className={`sentence-item${idx === currentSegIdx ? ' active' : ''}`}
              data-seg-idx={idx}
              onClick={() => onJump(idx)}
            >
              <span className="sentence-time">
                {fmtTime(seg.start)} – {fmtTime(seg.end)}
              </span>
              <span className="sentence-text">{seg.text || ''}</span>
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
