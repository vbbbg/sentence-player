import EmptyState from './EmptyState';

export default function VideoPlayer({ videoRef, hasVideo }) {
  return (
    <div id="video-container">
      <video id="video" ref={videoRef} preload="auto" />
      {!hasVideo && <EmptyState />}
    </div>
  );
}
