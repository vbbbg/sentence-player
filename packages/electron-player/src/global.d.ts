export {};

declare global {
  interface Window {
    electronAPI: {
      openVideo: () => Promise<{
        videoPath: string;
        metadata: any;
        metaPath?: string;
      } | null>;
      openMeta: () => Promise<any | null>;
      loadVideoByPath: (videoPath: string) => Promise<{
        videoPath: string;
        metadata: any;
        metaPath?: string;
      } | null>;
      getVersion: () => Promise<string>;
      toMediaUrl: (absolutePath: string) => string;
      transcribe: {
        openFile: () => Promise<string | null>;
        start: (opts: {
          videoPath: string;
          model: string;
          language: string | null;
          modelSource?: string;
        }) => Promise<{ ok: boolean; error?: string }>;
        cancel: () => Promise<void>;
        onProgress: (cb: (data: any) => void) => void;
        offProgress: () => void;
      };
    };
  }
}
