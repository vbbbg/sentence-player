export {};

type VideoLoadOpts = {
  model?: string;
  metaPath?: string;
};

type VideoPayload = {
  videoPath: string;
  metadata: any;
  metaPath?: string | null;
  model?: string | null;
  fileUrl?: string;
} | null;

type TranscriptResolveResult = {
  metaPath: string | null;
  metadata: any;
  model: string | null;
} | null;

declare global {
  interface Window {
    electronAPI: {
      loadVideoByPath: (videoPath: string, opts?: VideoLoadOpts) => Promise<VideoPayload>;
      loadVideo: (videoPath: string, opts?: VideoLoadOpts) => Promise<VideoPayload>;
      openVideo: () => Promise<VideoPayload>;
      getVersion: () => Promise<string>;
      getPaths: () => Promise<{
        userData: string;
        transcriptCache: string;
        appState: string;
        isPackaged: boolean;
        appName: string;
      }>;
      appState: {
        get: (key: string) => unknown;
        set: (key: string, value: unknown) => boolean;
      };
      toMediaUrl: (absolutePath: string) => string;
      transcript: {
        delete: (metaPath: string) => Promise<{ ok: boolean; deleted?: boolean; error?: string }>;
        list: (videoPath: string) => Promise<{ model: string; metaPath: string; mtime: number }[]>;
        resolve: (videoPath: string, opts?: VideoLoadOpts) => Promise<TranscriptResolveResult>;
      };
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
        }) => Promise<{
          ok: boolean;
          error?: string;
          reused?: boolean;
          outputPath?: string;
          total_segments?: number;
          language?: string;
          model?: string;
          videoPath?: string;
        }>;
        cancel: () => Promise<void>;
        onProgress: (cb: (data: any) => void) => void;
        offProgress: () => void;
      };
    };
  }
}
