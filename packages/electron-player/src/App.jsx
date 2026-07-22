import { useEffect, useRef } from 'react';
import TitleBar from './components/TitleBar/TitleBar';
import VideoPlayer from './components/VideoArea/VideoPlayer';
import ControlsBar from './components/Controls/ControlsBar';
import SentencesPanel from './components/SentencesPanel/SentencesPanel';
import LibraryPopover from './components/Library/LibraryPopover';
import TranscribeDrawer from './components/Transcribe/TranscribeDrawer';
import { usePlayer } from './hooks/usePlayer';
import { useLibrary } from './hooks/useLibrary';
import { useTranscribe } from './hooks/useTranscribe';

export default function App() {
  const player = usePlayer();
  const hideTranscribeRef = useRef(() => {});

  const library = useLibrary({
    currentVideoPath: player.currentVideoPath,
    loadVideoFromPath: player.loadVideoFromPath,
    onOpenChange: (opening) => {
      if (opening) hideTranscribeRef.current();
    },
  });

  const transcribe = useTranscribe({
    hideLibrary: library.hide,
    onHistory: library.recordHistory,
    onGoPlay: player.loadVideoFromPath,
  });

  hideTranscribeRef.current = transcribe.hide;

  useEffect(() => {
    library.refresh();
  }, [player.playlistVersion, library.refresh]);

  return (
    <div id="app">
      <TitleBar />
      <div id="main-row">
        <div id="player-column">
          <VideoPlayer videoRef={player.videoRef} hasVideo={player.hasVideo} />
          <ControlsBar
            player={player}
            libraryOpen={library.open}
            onToggleLibrary={library.toggle}
            onToggleTranscribe={transcribe.toggle}
            isTranscribing={transcribe.isTranscribing}
          />
          <TranscribeDrawer transcribe={transcribe} />
        </div>
        <SentencesPanel
          segments={player.segments}
          currentSegIdx={player.currentSegIdx}
          onJump={player.jumpToSegment}
          onOpenMeta={player.openMeta}
        />
      </div>
      <LibraryPopover
        open={library.open}
        tab={library.tab}
        setTab={library.setTab}
        playlist={library.playlist}
        history={library.history}
        currentVideoPath={player.currentVideoPath}
        onClose={library.hide}
        onPlay={library.playItem}
        onRemovePlaylist={library.removePlaylistItem}
        onRemoveHistory={library.removeHistoryItem}
      />
    </div>
  );
}
