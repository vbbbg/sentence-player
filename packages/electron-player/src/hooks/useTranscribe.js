import { useCallback, useEffect, useRef, useState } from 'react';
import { getElectronAPI } from '../lib/electron';
import { basename } from '../lib/format';

const MODELS_DIR_KEY = 'sp.modelsDir';

export function useTranscribe({ onHistory, onGoPlay, onOpenChange, hideLibrary } = {}) {
  const [open, setOpen] = useState(false);
  const [filePath, setFilePath] = useState(null);
  const [modelsDir, setModelsDir] = useState(() => localStorage.getItem(MODELS_DIR_KEY) || null);
  const [availableModels, setAvailableModels] = useState([]);
  const [modelsError, setModelsError] = useState(null);
  const [model, setModel] = useState('');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [progressVisible, setProgressVisible] = useState(false);
  const [resultVisible, setResultVisible] = useState(false);
  const [status, setStatus] = useState('转录中…');
  const [percent, setPercent] = useState(0);
  const [preview, setPreview] = useState('初始化中…');
  const [previewError, setPreviewError] = useState(false);
  const [elapsed, setElapsed] = useState('0:00');
  const [resultMeta, setResultMeta] = useState('');
  const [resultPath, setResultPath] = useState('');
  const [resultVideoPath, setResultVideoPath] = useState(null);
  const timerRef = useRef(null);
  const startRef = useRef(null);

  const applyModelsScan = useCallback((result) => {
    if (!result) return;
    if (result.error && !result.models?.length) {
      setModelsDir(result.dir || null);
      setAvailableModels([]);
      setModel('');
      setModelsError(result.error);
      return;
    }
    setModelsDir(result.dir);
    setAvailableModels(result.models);
    setModelsError(result.error || null);
    localStorage.setItem(MODELS_DIR_KEY, result.dir);
    setModel((prev) => {
      if (prev && result.models.some((m) => m.id === prev)) return prev;
      const preferred = result.models.find((m) => m.id === 'small') || result.models[0];
      return preferred?.id || '';
    });
  }, []);

  const refreshModelsDir = useCallback(async (dir) => {
    if (!dir) return;
    const result = await getElectronAPI().transcribe.scanModelsDir(dir);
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
    setModelsDir(null);
    setAvailableModels([]);
    setModel('');
    setModelsError(null);
    localStorage.removeItem(MODELS_DIR_KEY);
  }, []);

  useEffect(() => {
    if (modelsDir) refreshModelsDir(modelsDir);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- restore once on mount

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    startRef.current = Date.now();
    stopTimer();
    timerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - startRef.current) / 1000);
      const m = Math.floor(secs / 60);
      const s = secs % 60;
      setElapsed(`${m}:${String(s).padStart(2, '0')}`);
    }, 1000);
  }, [stopTimer]);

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
    setProgressVisible(false);
    setResultVisible(false);
    setPercent(0);
    setPreview('初始化中…');
    setPreviewError(false);
  }, []);

  const clearFile = useCallback(() => {
    setFilePath(null);
    setProgressVisible(false);
    setResultVisible(false);
  }, []);

  const handleProgress = useCallback((msg) => {
    switch (msg.type) {
      case 'start':
        setStatus('准备中…');
        setPreview('正在启动转录引擎…');
        setPreviewError(false);
        break;
      case 'status':
        setStatus('加载模型中…');
        if (msg.message) setPreview(msg.message);
        break;
      case 'segment':
        setStatus('转录中…');
        setPercent(msg.percent || 0);
        if (msg.segment?.text) setPreview(msg.segment.text);
        break;
      case 'done': {
        stopTimer();
        setIsTranscribing(false);
        getElectronAPI().transcribe.offProgress();
        setPercent(100);
        setStatus('完成');
        setProgressVisible(true);
        setResultVisible(true);
        const segCount = msg.total_segments ?? '?';
        const lang = msg.language ? ` · ${msg.language}` : '';
        let elapsedText = '';
        if (msg.elapsed != null) {
          const m = Math.floor(msg.elapsed / 60);
          const s = Math.round(msg.elapsed % 60);
          elapsedText = ` · 用时 ${m > 0 ? `${m}m ` : ''}${s}s`;
        }
        setResultMeta(`${segCount} 个句子${lang}${elapsedText}`);
        setResultPath(msg.output_path ? basename(msg.output_path) : '');
        setResultVideoPath(filePath);
        if (filePath) {
          onHistory?.({
            videoPath: filePath,
            outputPath: msg.output_path || null,
            language: msg.language || '',
            segments: msg.total_segments ?? null,
            model,
            elapsed: msg.elapsed ?? null,
          });
        }
        if (!open && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const n = new Notification('转录完成', {
            body: `视频《${basename(filePath)}》已转录完成。点击播放。`,
          });
          n.onclick = () => show();
        }
        break;
      }
      case 'error':
        stopTimer();
        setIsTranscribing(false);
        getElectronAPI().transcribe.offProgress();
        setStatus('出错了');
        setPreview(`错误：${msg.message}`);
        setPreviewError(true);
        break;
      default:
        break;
    }
  }, [filePath, model, onHistory, open, show, stopTimer]);

  const start = useCallback(async () => {
    if (!filePath || !modelsDir || !model || isTranscribing) return;
    setIsTranscribing(true);
    setProgressVisible(true);
    setResultVisible(false);
    setStatus('加载模型中…');
    setPercent(0);
    setPreview('正在初始化…');
    setPreviewError(false);
    setElapsed('0:00');
    startTimer();
    getElectronAPI().transcribe.offProgress();
    getElectronAPI().transcribe.onProgress(handleProgress);
    const result = await getElectronAPI().transcribe.start({
      videoPath: filePath,
      model,
      localModelsDir: modelsDir,
    });
    if (!result.ok) {
      stopTimer();
      setIsTranscribing(false);
      getElectronAPI().transcribe.offProgress();
      setStatus('出错了');
      setPreview(`错误：${result.error || '无法启动转录进程'}`);
      setPreviewError(true);
    }
  }, [filePath, handleProgress, isTranscribing, model, modelsDir, startTimer, stopTimer]);

  const cancel = useCallback(async () => {
    if (!isTranscribing) return;
    await getElectronAPI().transcribe.cancel();
    stopTimer();
    setIsTranscribing(false);
    getElectronAPI().transcribe.offProgress();
    setStatus('已取消');
    setPreview('转录已取消');
    setPreviewError(false);
  }, [isTranscribing, stopTimer]);

  const goPlay = useCallback(async () => {
    if (!resultVideoPath) return;
    hide();
    await onGoPlay?.(resultVideoPath);
  }, [hide, onGoPlay, resultVideoPath]);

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
    isTranscribing,
    progressVisible,
    resultVisible,
    status,
    percent,
    preview,
    previewError,
    elapsed,
    resultMeta,
    resultPath,
    start,
    cancel,
    goPlay,
  };
}
