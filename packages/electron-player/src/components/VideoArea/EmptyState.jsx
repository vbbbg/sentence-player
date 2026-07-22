export default function EmptyState() {
  return (
    <div id="empty-state">
      <div className="icon">🎬</div>
      <h2>Sentence Player</h2>
      <p>
        点击底部 <strong>打开视频</strong> 开始播放。
        <br />
        若已有字幕会自动显示句子；也可先转录生成。
        <br />
        <br />
        <kbd>O</kbd> 打开 &nbsp;·&nbsp; <kbd>←</kbd> / <kbd>→</kbd> 切换句子 &nbsp;·&nbsp;{' '}
        <kbd>Space</kbd> 播放/暂停
      </p>
    </div>
  );
}
