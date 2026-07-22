export {};

declare global {
  interface Window {
    electronAPI: {
      loadVideoByPath: (videoPath: string) => Promise<{
        videoPath: string;
        metadata: any;
        metaPath?: string;
        fileUrl?: string;
      } | null>;
      openVideo: () => Promise<{
        videoPath: string;
        metadata: any;
        metaPath?: string;
        fileUrl?: string;
      } | null>;
      openMeta: () => Promise<any | null>;
      getVersion: () => Promise<string>;
      toMediaUrl: (absolutePath: string) => string;
      transcribe: {
        openFile: () => Promise<string | null>;
        openModelsDir: () => Promise<{
          dir: string;
          models: { id: string; label: string; path: string }[];
          error: string | null;
        } | null>;
        scanModelsDir: (dirPath: string) => Promise<{
          dir: string;
          models: { id: string; label: string; path: string }[];
          error: string | null;
        }>;
        start: (opts: {
          videoPath: string;
          model: string;
          localModelsDir: string;
        }) => Promise<{ ok: boolean; error?: string }>;
        cancel: () => Promise<void>;
        onProgress: (cb: (data: any) => void) => void;
        offProgress: () => void;
      };
    };
  }
}
