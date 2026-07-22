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
      getVersion: () => Promise<string>;
      toMediaUrl: (absolutePath: string) => string;
      transcribe: {
        openFile: () => Promise<string | null>;
        openModelsDir: () => Promise<{
          dir: string | null;
          userDir?: string | null;
          models: { id: string; label: string; path: string; root?: string; builtin?: boolean }[];
          error: string | null;
        } | null>;
        scanModelsDir: (dirPath: string | null) => Promise<{
          dir: string | null;
          userDir?: string | null;
          models: { id: string; label: string; path: string; root?: string; builtin?: boolean }[];
          error: string | null;
        }>;
        listModels: (dirPath: string | null) => Promise<{
          dir: string | null;
          userDir?: string | null;
          models: { id: string; label: string; path: string; root?: string; builtin?: boolean }[];
          error: string | null;
        }>;
        start: (opts: {
          videoPath: string;
          model: string;
          localModelsDir?: string | null;
        }) => Promise<{ ok: boolean; error?: string }>;
        cancel: () => Promise<void>;
        onProgress: (cb: (data: any) => void) => void;
        offProgress: () => void;
      };
    };
  }
}
