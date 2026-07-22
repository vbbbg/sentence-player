export default function EmptyState() {
  return (
    <div id="empty-state">
      <div className="icon">🎬</div>
      <h2>Sentence Player</h2>
      <p>
        点击底部 <strong>打开视频</strong> 开始播放。
        <br />
        加载 <code>.sentences.json</code> 以启用逐句导航。
        <br />
        <br />
        <kbd>O</kbd> 打开 &nbsp;·&nbsp; <kbd>←</kbd> / <kbd>→</kbd> 切换句子 &nbsp;·&nbsp;{' '}
        <kbd>Space</kbd> 播放/暂停
      </p>
    </div>
  );
}
