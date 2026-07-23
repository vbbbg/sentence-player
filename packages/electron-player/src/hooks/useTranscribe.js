import { useCallback, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../lib/electron';
import { basename } from '../lib/format';

const MODELS_DIR_KEY = 'sp.modelsDir';
const JOBS_KEY = 'sp.transcribeJobs';
const APP_STATE_JOBS = 'transcribeJobs';
const APP_STATE_MODELS_DIR = 'modelsDir';
const JOBS_LIMIT = 50;

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function formatElapsed(ms) {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function hasAppState() {
  try {
    const api = getElectronAPI();
    return !!(api.appState && typeof api.appState.get === 'function');
  } catch {
    return false;
  }
}

function normalizeJobs(data) {
  if (!Array.isArray(data)) return [];
  return data.slice(0, JOBS_LIMIT).map((job) => {
    if (job.status === 'running' || job.status === 'queued') {
      return {
        ...job,
        status: 'cancelled',
        statusText: '已中断',
        preview: '应用重启，未完成的任务已中断',
        previewError: false,
        percent: job.percent || 0,
      };
    }
    return job;
  });
}

function loadPersistedJobs() {
  try {
    if (hasAppState()) {
      const fromDisk = getElectronAPI().appState.get(APP_STATE_JOBS);
      if (Array.isArray(fromDisk)) return normalizeJobs(fromDisk);
      // Migrate legacy localStorage once.
      const raw = localStorage.getItem(JOBS_KEY);
      if (raw) {
        const legacy = normalizeJobs(JSON.parse(raw));
        getElectronAPI().appState.set(APP_STATE_JOBS, legacy);
        try {
          localStorage.removeItem(JOBS_KEY);
        } catch {
          // ignore
        }
        return legacy;
      }
      return [];
    }
    const raw = localStorage.getItem(JOBS_KEY);
    if (!raw) return [];
    return normalizeJobs(JSON.parse(raw));
  } catch {
    return [];
  }
}

function persistJobs(jobs) {
  const capped = jobs.slice(0, JOBS_LIMIT);
  try {
    if (hasAppState()) {
      getElectronAPI().appState.set(APP_STATE_JOBS, capped);
    }
    localStorage.setItem(JOBS_KEY, JSON.stringify(capped));
  } catch {
    // ignore quota / private mode
  }
}

function loadPersistedModelsDir() {
  try {
    if (hasAppState()) {
      const settings = getElectronAPI().appState.get(APP_STATE_MODELS_DIR);
      // Stored as `{ modelsDir }` so we can tell "cleared" from "never written".
      if (settings && typeof settings === 'object' && 'modelsDir' in settings) {
        const dir = settings.modelsDir;
        return typeof dir === 'string' && dir ? dir : null;
      }
      const legacy = localStorage.getItem(MODELS_DIR_KEY);
      if (legacy) {
        getElectronAPI().appState.set(APP_STATE_MODELS_DIR, { modelsDir: legacy });
        try {
          localStorage.removeItem(MODELS_DIR_KEY);
        } catch {
          // ignore
        }
        return legacy;
      }
      return null;
    }
    return localStorage.getItem(MODELS_DIR_KEY) || null;
  } catch {
    return null;
  }
}

function persistModelsDir(dir) {
  try {
    if (hasAppState()) {
      getElectronAPI().appState.set(APP_STATE_MODELS_DIR, { modelsDir: dir || null });
    }
    if (dir) localStorage.setItem(MODELS_DIR_KEY, dir);
    else localStorage.removeItem(MODELS_DIR_KEY);
  } catch {
    // ignore
  }
}

export function useTranscribe({ onHistory, onGoPlay, onOpenChange, hideLibrary } = {}) {
  const [open, setOpen] = useState(false);
  const [filePath, setFilePath] = useState(null);
  const [modelsDir, setModelsDir] = useState(() => loadPersistedModelsDir());
  const [availableModels, setAvailableModels] = useState([]);
  const [modelsError, setModelsError] = useState(null);
  const [model, setModel] = useState('');
  const [jobs, setJobs] = useState(() => loadPersistedJobs());

  const jobsRef = useRef(jobs);
  const runningIdRef = useRef(null);
  const timerRef = useRef(null);
  const startedAtRef = useRef(null);
  const pumpingRef = useRef(false);

  const syncJobs = useCallback((updater) => {
    const prev = jobsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    const capped = next.slice(0, JOBS_LIMIT);
    jobsRef.current = capped;
    setJobs(capped);
    persistJobs(capped);
  }, []);

  const patchJob = useCallback((id, patch) => {
    syncJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, [syncJobs]);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback((jobId) => {
    startedAtRef.current = Date.now();
    stopTimer();
    timerRef.current = setInterval(() => {
      if (runningIdRef.current !== jobId) return;
      patchJob(jobId, { elapsed: formatElapsed(Date.now() - startedAtRef.current) });
    }, 1000);
  }, [patchJob, stopTimer]);

  const applyModelsScan = useCallback((result) => {
    if (!result) return;
    const models = result.models || [];
    // Only keep a userDir that actually contributed to a successful merge.
    const userDir = result.userDir || null;

    if (!models.length) {
      setModelsDir(null);
      setAvailableModels([]);
      setModel('');
      setModelsError(result.error || '没有可用模型');
      persistModelsDir(null);
      return;
    }

    setModelsDir(userDir);
    setAvailableModels(models);
    setModelsError(null);
    persistModelsDir(userDir);

    setModel((prev) => {
      if (prev && models.some((m) => m.id === prev)) return prev;
      const preferred = models.find((m) => m.id === 'small') || models[0];
      return preferred?.id || '';
    });
  }, []);

  const refreshModelsDir = useCallback(async (dir) => {
    const api = getElectronAPI().transcribe;
    const result = typeof api.listModels === 'function'
      ? await api.listModels(dir || null)
      : await api.scanModelsDir(dir || null);
    applyModelsScan(result);
  }, [applyModelsScan]);

  const openModelsDir = useCallback(async () => {
    try {
      const api = getElectronAPI().transcribe;
      if (typeof api.openModelsDir !== 'function') {
        setModelsError('接口未就绪：请关掉应用后重新运行 pnpm player:dev');
        return;
      }
      const result = await api.openModelsDir();
      if (result) applyModelsScan(result);
    } catch (err) {
      setModelsError(err?.message || String(err));
    }
  }, [applyModelsScan]);

  const clearModelsDir = useCallback(() => {
    // Only drop the extra user folder; built-in Small remains.
    persistModelsDir(null);
    setModelsDir(null);
    setModelsError(null);
    void refreshModelsDir(null);
  }, [refreshModelsDir]);

  useEffect(() => {
    const saved = loadPersistedModelsDir();
    void refreshModelsDir(saved || null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- restore once on mount

  const show = useCallback(() => {
    hideLibrary?.();
    onOpenChange?.(true);
    setOpen(true);
  }, [hideLibrary, onOpenChange]);

  const hide = useCallback(() => {
    setOpen(false);
    onOpenChange?.(false);
  }, [onOpenChange]);

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        hideLibrary?.();
        onOpenChange?.(true);
      } else {
        onOpenChange?.(false);
      }
      return next;
    });
  }, [hideLibrary, onOpenChange]);

  const setFile = useCallback((path) => {
    if (!path) return;
    setFilePath(path);
  }, []);

  const clearFile = useCallback(() => {
    setFilePath(null);
  }, []);

  const runNext = useCallback(async () => {
    if (pumpingRef.current || runningIdRef.current) return;
    const next = jobsRef.current.find((j) => j.status === 'queued');
    if (!next) return;

    pumpingRef.current = true;
    runningIdRef.current = next.id;
    patchJob(next.id, {
      status: 'running',
      statusText: '加载模型中…',
      percent: 0,
      preview: '正在初始化…',
      previewError: false,
      elapsed: '0:00',
    });
    startTimer(next.id);

    const onProgress = (msg) => {
      if (runningIdRef.current !== next.id) return;
      switch (msg.type) {
        case 'start':
          patchJob(next.id, {
            statusText: '准备中…',
            preview: '正在启动转录引擎…',
            previewError: false,
          });
          break;
        case 'status':
          patchJob(next.id, {
            statusText: '加载模型中…',
            preview: msg.message || '加载模型中…',
          });
          break;
        case 'segment':
          patchJob(next.id, {
            statusText: '转录中…',
            percent: msg.percent || 0,
            preview: msg.segment?.text || '',
            previewError: false,
          });
          break;
        case 'done': {
          stopTimer();
          getElectronAPI().transcribe.offProgress();
          const segCount = msg.total_segments ?? '?';
          const lang = msg.language ? ` · ${msg.language}` : '';
          let elapsedText = '';
          if (!msg.reused && msg.elapsed != null) {
            const m = Math.floor(msg.elapsed / 60);
            const s = Math.round(msg.elapsed % 60);
            elapsedText = ` · 用时 ${m > 0 ? `${m}m ` : ''}${s}s`;
          }
          const reusedPrefix = msg.reused ? '复用缓存 · ' : '';
          const doneVideoPath = msg.video_path || next.videoPath;
          patchJob(next.id, {
            status: 'done',
            statusText: msg.reused ? '已复用' : '完成',
            percent: 100,
            preview: '',
            previewError: false,
            videoPath: doneVideoPath,
            resultMeta: `${reusedPrefix}${segCount} 个句子${lang}${elapsedText}`,
            resultPath: msg.output_path ? basename(msg.output_path) : '',
            resultModel: msg.model || next.model,
            resultOutputPath: msg.output_path || null,
          });
          onHistory?.({
            videoPath: doneVideoPath,
            outputPath: msg.output_path || null,
            language: msg.language || '',
            segments: msg.total_segments ?? null,
            model: msg.model || next.model,
            elapsed: msg.elapsed ?? null,
            reused: !!msg.reused,
          });
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            const n = new Notification('转录完成', {
              body: `视频《${next.name}》已转录完成。`,
            });
            n.onclick = () => show();
          }
          runningIdRef.current = null;
          pumpingRef.current = false;
          // Let main release the child lock before starting the next job.
          window.setTimeout(() => runNext(), 80);
          break;
        }
        case 'error':
          stopTimer();
          getElectronAPI().transcribe.offProgress();
          patchJob(next.id, {
            status: 'error',
            statusText: '出错了',
            preview: msg.message || '未知错误',
            previewError: true,
          });
          runningIdRef.current = null;
          pumpingRef.current = false;
          window.setTimeout(() => runNext(), 80);
          break;
        default:
          break;
      }
    };

    getElectronAPI().transcribe.offProgress();
    getElectronAPI().transcribe.onProgress(onProgress);

    const result = await getElectronAPI().transcribe.start({
      videoPath: next.videoPath,
      model: next.model,
      localModelsDir: next.modelsDir,
    });

    if (!result.ok) {
      stopTimer();
      getElectronAPI().transcribe.offProgress();
      patchJob(next.id, {
        status: 'error',
        statusText: '出错了',
        preview: result.error || '无法启动转录进程',
        previewError: true,
      });
      runningIdRef.current = null;
      pumpingRef.current = false;
      runNext();
      return;
    }

    // Cache hit: complete immediately from the invoke result (don't wait on the
    // delayed progress event — avoids a stuck "running" progress job).
    if (result.reused) {
      stopTimer();
      getElectronAPI().transcribe.offProgress();
      const segCount = result.total_segments ?? '?';
      const lang = result.language ? ` · ${result.language}` : '';
      const doneVideoPath = result.videoPath || next.videoPath;
      patchJob(next.id, {
        status: 'done',
        statusText: '已复用',
        percent: 100,
        preview: '',
        previewError: false,
        videoPath: doneVideoPath,
        resultMeta: `复用缓存 · ${segCount} 个句子${lang}`,
        resultPath: result.outputPath ? basename(result.outputPath) : '',
        resultModel: result.model || next.model,
        resultOutputPath: result.outputPath || null,
      });
      onHistory?.({
        videoPath: doneVideoPath,
        outputPath: result.outputPath || null,
        language: result.language || '',
        segments: result.total_segments ?? null,
        model: result.model || next.model,
        elapsed: 0,
        reused: true,
      });
      runningIdRef.current = null;
      pumpingRef.current = false;
      window.setTimeout(() => runNext(), 80);
      return;
    }

    if (result.videoPath && result.videoPath !== next.videoPath) {
      patchJob(next.id, { videoPath: result.videoPath });
      next.videoPath = result.videoPath;
    }

    pumpingRef.current = false;
  }, [onHistory, patchJob, show, startTimer, stopTimer]);

  const enqueue = useCallback(() => {
    if (!filePath || !model) return;
    const selected = availableModels.find((m) => m.id === model);
    const jobModelsDir = selected?.root || modelsDir || null;
    const job = {
      id: uid(),
      videoPath: filePath,
      name: basename(filePath),
      model,
      modelsDir: jobModelsDir,
      status: 'queued',
      statusText: '排队中…',
      percent: 0,
      preview: '',
      previewError: false,
      elapsed: '0:00',
      resultMeta: '',
      resultPath: '',
    };
    syncJobs((prev) => [job, ...prev]);
    setFilePath(null);
    // kick queue on next tick so jobsRef is updated
    queueMicrotask(() => runNext());
  }, [availableModels, filePath, model, modelsDir, runNext, syncJobs]);

  const cancelJob = useCallback(async (jobId) => {
    const job = jobsRef.current.find((j) => j.id === jobId);
    if (!job) return;

    if (job.status === 'queued') {
      patchJob(jobId, { status: 'cancelled', statusText: '已取消', preview: '已从队列移除' });
      return;
    }

    if (job.status === 'running' && runningIdRef.current === jobId) {
      await getElectronAPI().transcribe.cancel();
      stopTimer();
      getElectronAPI().transcribe.offProgress();
      patchJob(jobId, {
        status: 'cancelled',
        statusText: '已取消',
        preview: '转录已取消',
        previewError: false,
      });
      runningIdRef.current = null;
      pumpingRef.current = false;
      runNext();
    }
  }, [patchJob, runNext, stopTimer]);

  const dismissJob = useCallback((jobId) => {
    const job = jobsRef.current.find((j) => j.id === jobId);
    if (job?.status === 'running') return;
    syncJobs((prev) => prev.filter((j) => j.id !== jobId));
  }, [syncJobs]);

  const goPlay = useCallback(async (videoPath, opts = {}) => {
    if (!videoPath) return;
    hide();
    // Let the drawer close paint before swapping the video source.
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    await onGoPlay?.(videoPath, {
      model: opts.model || undefined,
      metaPath: opts.metaPath || undefined,
    });
  }, [hide, onGoPlay]);

  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'KeyT') {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [toggle]);

  useEffect(() => () => stopTimer(), [stopTimer]);

  const isTranscribing = jobs.some((j) => j.status === 'running' || j.status === 'queued');
  const canStart = Boolean(filePath && model && availableModels.some((m) => m.id === model));

  return {
    open,
    show,
    hide,
    toggle,
    filePath,
    setFile,
    clearFile,
    modelsDir,
    availableModels,
    modelsError,
    openModelsDir,
    clearModelsDir,
    model,
    setModel,
    jobs,
    isTranscribing,
    canStart,
    enqueue,
    cancelJob,
    dismissJob,
    goPlay,
  };
}
