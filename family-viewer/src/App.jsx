import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Network, UsersRound, Upload, Search, ChevronDown, ChevronLeft, ChevronRight, ArrowUpLeft, FileText, ShieldCheck, X, Menu, MapPin, CalendarDays, BriefcaseBusiness, Heart, GitFork, HelpCircle, Printer, Download, Share2, Mail, Check, AlertTriangle, LoaderCircle, Home, Layers3, Leaf, Sprout, LockKeyhole, Info, RotateCcw, Baby, Flower2, CornerDownLeft, MousePointer2, ArrowRight, ArrowLeft, Clock3, Wrench, ImagePlus, Cloud } from 'lucide-react';
import { createPortal } from 'react-dom';
import FamilyView from './FamilyExperience.jsx';
import PedigreeDialog from './PedigreeDialog.jsx';
const CloudAccess = lazy(() => import('./CloudAccess.jsx'));
import { DEMO_TEXT, DEMO_ROOT } from './demo.js';
import { DEMO_PHOTOS } from './demo-photos.js';
import { importGedcomFile, MAX_FILE_BYTES } from './import-gedcom.js';
import { saveSharedExport, loadSharedExport, clearSharedExport, clearSharedExportForBundle, hasSharedExport, formatSharedSummary } from './baobab-shared-storage.js';
import { parseGedcom, parseGedcomAsync, getRelations, formatDate, lifeLabel, initials, normalize, getYear, pedigreeLabel } from './gedcom.js';
import { isWindowAiAvailable } from './ai-service.js';
import { useI18n } from './i18n/I18nContext.jsx';
import LangToggle from './i18n/LangToggle.jsx';
import { PersonPhotoContext, usePersonPhoto } from './PersonPhotoContext.jsx';
import { addPersonPhotos, deleteBundlePhotos, deletePersonPhoto, getPersonPhotos, resolveGedcomPhotos, savePersonPhotos, validatePhotoFile } from './photo-storage.js';
import { listSavedFiles, getActiveSavedFile, saveStoredFile, deleteStoredFile, setActiveStoredFileId, hasSavedFilesSync } from './file-storage.js';
import { hasRememberedVaultSync } from './vault-device-key.js';
import { getMonthlyMilestones, analyzeTreeHealth } from './tree-insights.js';
import { acquireBodyScrollLock, forceUnlockBodyScroll, syncBodyScrollLock, restoreFocusSafely } from './scroll-lock.js';

const STORAGE_FILES_KEY = 'anafim-saved-files-v1';
const STORAGE_ACTIVE_ID_KEY = 'anafim-active-file-id-v1';

function pushToBaobabShared(bundle) {
  if (!bundle || bundle.isDemo || !bundle.raw) return;
  try {
    saveSharedExport({
      source: 'anafim',
      bundleId: bundle.remembered ? bundle.id : bundle.sharedBundleId,
      filename: bundle.filename || 'family.ged',
      gedcom: bundle.raw,
      encoding: bundle.encoding || 'utf-8',
      meta: {
        personCount: bundle.data?.stats?.people,
        familyCount: bundle.data?.stats?.families,
        title: bundle.filename,
      },
    });
  } catch (err) {
    console.warn('baobab shared save skipped', err);
  }
}

function loadFromBaobabShared(onImport) {
  const shared = loadSharedExport();
  if (!shared?.gedcom) return null;
  try {
    const data = parseGedcom(shared.gedcom);
    const bundle = {
      id: 'shared-' + Date.now(),
      sharedBundleId: shared.source === 'anafim' ? shared.bundleId : undefined,
      data,
      raw: shared.gedcom,
      filename: shared.filename || 'shared.ged',
      encoding: shared.encoding || 'utf-8',
      isDemo: false,
      remembered: false,
      importedAt: shared.exportedAt || new Date().toISOString(),
    };
    if (typeof onImport === 'function') onImport(bundle);
    return bundle;
  } catch (err) {
    console.error('baobab shared parse failed', err);
    return null;
  }
}

const OLD_CACHE_KEY = 'anafim-gedcom-v1';
const APP_VERSION = '2.0.1';
const createFileId = () => `file-${Date.now()}-${globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)}`;

function getUrlDeepLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = (params.get('id') || '').trim();
    const q = (params.get('q') || params.get('person') || params.get('name') || '').trim();
    return { id, q };
  } catch {
    return { id: '', q: '' };
  }
}

/** Resolve a person id from deep-link id or name query. */
function findPersonIdFromDeepLink(data, { id, q }) {
  if (!data?.people) return null;
  if (id && data.people[id]) return id;
  if (!q) return null;
  const nq = normalize(q);
  const terms = nq.split(/\s+/).filter(Boolean);
  if (!terms.length) return null;
  for (const pid of data.order) {
    const person = data.people[pid];
    if (normalize(person.name) === nq) return pid;
  }
  const hits = data.order.filter(pid => terms.every(t => data.people[pid].search.includes(t)));
  if (!hits.length) return null;
  if (hits.length === 1) return hits[0];
  const preferred = hits.find(pid => normalize(data.people[pid].name).startsWith(nq));
  if (preferred) return preferred;
  hits.sort((a, b) => data.people[a].name.length - data.people[b].name.length);
  return hits[0];
}

const number = n => n.toLocaleString((typeof document !== 'undefined' && document.documentElement.lang === 'en') ? 'en-GB' : 'he-IL');

function demoBundle() {
  return { id:'demo', data:parseGedcom(DEMO_TEXT), raw:DEMO_TEXT, filename:'משפחת-לוין.ged', encoding:'utf-8', isDemo:true, remembered:false, photos:DEMO_PHOTOS };
}

export function getSavedFilesList() {
  try {
    const rawList = localStorage.getItem(STORAGE_FILES_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) return parsed;
    }
    // Migration check: check if old single file exists in localStorage
    const oldSaved = localStorage.getItem(OLD_CACHE_KEY);
    if (oldSaved) {
      const parsedOld = JSON.parse(oldSaved);
      if (parsedOld?.raw) {
        const migratedItem = {
          id: 'file-' + (parsedOld.importedAt ? new Date(parsedOld.importedAt).getTime() : Date.now()),
          filename: parsedOld.filename || 'קובץ שמור.ged',
          raw: parsedOld.raw,
          encoding: parsedOld.encoding || 'utf-8',
          encodingInfo: parsedOld.encodingInfo,
          importedAt: parsedOld.importedAt || new Date().toISOString()
        };
        const newList = [migratedItem];
        localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(newList));
        localStorage.setItem(STORAGE_ACTIVE_ID_KEY, migratedItem.id);
        localStorage.removeItem(OLD_CACHE_KEY);
        return newList;
      }
    }
  } catch { /* Local storage unavailable or disabled */ }
  return [];
}

export function saveFileToLocalStorage(fileItem) {
  try {
    const list = getSavedFilesList();
    const existingIndex = list.findIndex(f => f.id === fileItem.id || (f.filename === fileItem.filename && f.raw === fileItem.raw));
    const newItem = {
      id: fileItem.id || ('file-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5)),
      filename: fileItem.filename,
      raw: fileItem.raw,
      encoding: fileItem.encoding || 'utf-8',
      encodingInfo: fileItem.encodingInfo,
      importedAt: fileItem.importedAt || new Date().toISOString()
    };
    if (existingIndex >= 0) {
      list[existingIndex] = newItem;
    } else {
      list.push(newItem);
    }
    localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(list));
    localStorage.setItem(STORAGE_ACTIVE_ID_KEY, newItem.id);
    return newItem;
  } catch (err) {
    console.error('Failed to save file to localStorage:', err);
    return null;
  }
}

export function removeFileFromLocalStorage(fileId) {
  try {
    const list = getSavedFilesList().filter(f => f.id !== fileId);
    localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(list));
    const activeId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
    if (activeId === fileId) {
      if (list.length > 0) {
        localStorage.setItem(STORAGE_ACTIVE_ID_KEY, list[0].id);
      } else {
        localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
      }
    }
    return list;
  } catch (err) {
    console.error('Failed to remove file from localStorage:', err);
    return [];
  }
}

export function setActiveFileIdInStorage(fileId) {
  try {
    if (fileId) {
      localStorage.setItem(STORAGE_ACTIVE_ID_KEY, fileId);
    } else {
      localStorage.removeItem(STORAGE_ACTIVE_ID_KEY);
    }
  } catch { /* storage disabled */ }
}

function initialBundle() {
  try {
    const savedList = getSavedFilesList();
    if (savedList.length > 0) {
      const activeId = localStorage.getItem(STORAGE_ACTIVE_ID_KEY);
      const activeFile = savedList.find(f => f.id === activeId) || savedList[0];
      return {
        id: activeFile.id,
        filename: activeFile.filename,
        raw: activeFile.raw,
        data: parseGedcom(activeFile.raw),
        encoding: activeFile.encoding || 'utf-8',
        encodingInfo: activeFile.encodingInfo,
        importedAt: activeFile.importedAt,
        isDemo: false,
        remembered: true
      };
    }
  } catch { /* A blocked or full local store never prevents opening the viewer. */ }
  return demoBundle();
}

function Brand({ compact = false }) {
  const { t } = useI18n();
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}><span className="brand-mark"><svg viewBox="0 0 44 44" fill="none" aria-hidden="true"><path d="M22 34V17m0 9L12 16m10 7L32 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/><path d="M12 18C4 17 5 9 5 9s9 0 9 7m18-1c8-1 7-9 7-9s-9 1-9 8M22 19c-7-4-4-12-4-12s8 3 6 10" fill="currentColor"/></svg></span><div><span className="brand-name">{t('brand.name')}<span className="brand-dot">.</span></span>{!compact && <span className="brand-tagline">{t('brand.tagline')}</span>}</div></div>;
}
function Avatar({ person, size = 'md', className = '' }) {
  const tone = person?.sex === 'F' ? 'clay' : person?.sex === 'M' ? 'sage' : 'sand';
  const photoUrl = usePersonPhoto(person?.id);
  return <span className={`avatar avatar-${size} avatar-${tone} ${className}`} aria-hidden="true">{photoUrl ? <img src={photoUrl} alt=""/> : initials(person)}</span>;
}
function MiniTree() {
  return <svg className="mini-tree" viewBox="0 0 170 110" fill="none" aria-hidden="true"><path d="M85 102V55M85 78 55 49M85 63l28-28M55 49V27M112 35V18M55 39 36 25" stroke="#789084" strokeWidth="1.5" strokeLinecap="round"/><path d="M49 30C32 28 36 11 36 11s18 3 17 17M58 51c-1-16 15-20 15-20s4 18-12 22M112 35c-3-17 13-24 13-24s7 18-10 26M82 63C66 56 72 39 72 39s20 8 13 24M88 79c1-18 21-20 21-20s1 20-19 22" fill="#c3d0c2"/><circle cx="36" cy="24" r="4" fill="#b57d5d"/><circle cx="56" cy="18" r="5" fill="#b57d5d"/><circle cx="113" cy="12" r="4" fill="#b57d5d"/><path d="M64 103h42" stroke="#a6b4a3" strokeLinecap="round"/></svg>;
}

function Dialog({title, subtitle, children, onClose, className = '', backdropClassName = '', icon = null }) {
  const { t } = useI18n();
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const releaseScrollLock = acquireBodyScrollLock();
    const handleKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); }
      if (e.key === 'Tab') {
        const list = [...ref.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href], [tabindex="0"]')].filter(el => el.offsetParent !== null);
        if (!list.length) { e.preventDefault(); return; }
        const first = list[0], last = list.at(-1);
        if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current || !ref.current.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !ref.current.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', handleKey);
    ref.current?.focus?.({ preventScroll: true });
    return () => { releaseScrollLock(); document.removeEventListener('keydown', handleKey); restoreFocusSafely(previous); };
  }, []);
  return createPortal(<div className={`modal-backdrop ${backdropClassName}`.trim()} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className={`dialog ${className}`.trim()} role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1} ref={ref}><button className="icon-button dialog-close" onClick={onClose} aria-label={t('common.close')}><X size={20}/></button><div className="dialog-heading"><span className="dialog-icon">{icon || <Sprout size={26}/>}</span><div className="dialog-heading-copy"><h2 id="dialog-title">{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div><div className="dialog-body">{children}</div></section></div>, document.body);
}

function UploadDialog({ onClose, onImport, onDemo, cloudStatus, onOpenCloud }) {
  const { t } = useI18n();
  const [file, setFile] = useState(null), [mediaFiles, setMediaFiles] = useState([]), [preparedImport, setPreparedImport] = useState(null), [encoding, setEncoding] = useState('auto'), [remember, setRemember] = useState(true), [error, setError] = useState(''), [dragging, setDragging] = useState(false), [busy, setBusy] = useState(false), [progress, setProgress] = useState(0), [phase, setPhase] = useState('reading');
  const inputRef = useRef(null), mediaInputRef = useRef(null), abortRef = useRef(null);
  useEffect(() => () => { abortRef.current?.abort(); }, []);
  const pickFiles = fileList => {
    setError('');
    setPreparedImport(null);
    const selected = [...(fileList || [])];
    if (!selected.length) return;
    if (selected.length === 1 && /\.pdf$/i.test(selected[0].name)) {
      setError({ message:'זהו קובץ PDF. יש לבחור קובץ GEDCOM בסיומת ‎.ged או ‎.gedcom.', code:'PDF_NOT_GEDCOM' });
      setFile(null); setMediaFiles([]);
      return;
    }
    const gedcomFiles = selected.filter(f => /\.(ged|gedcom|txt)$/i.test(f.name));
    if (gedcomFiles.length !== 1) {
      setError({ message:'יש לבחור קובץ GEDCOM אחד, ואפשר לצרף אליו קובצי תמונה.', code:'INVALID_FILE_SELECTION' });
      setFile(null); setMediaFiles([]);
      return;
    }
    const f = gedcomFiles[0];
    if (/\.pdf$/i.test(f.name)) { setError({ message:'זהו קובץ PDF. יש לבחור קובץ GEDCOM בסיומת ‎.ged או ‎.gedcom.', code:'PDF_NOT_GEDCOM' }); setFile(null); setMediaFiles([]); return; }
    if (f.size > MAX_FILE_BYTES) { setError({ message:'הקובץ גדול מ־30MB. נסו לייצא אילן מצומצם יותר מתוכנת המקור.', code:'FILE_TOO_LARGE' }); setFile(null); setMediaFiles([]); return; }
    if (!f.size) { setError({ message:'הקובץ שבחרתם ריק.', code:'EMPTY_FILE' }); setFile(null); setMediaFiles([]); return; }
    const images = selected.filter(item => item !== f);
    try {
      for (const image of images) validatePhotoFile(image);
    } catch (validationError) {
      setError({ message:validationError.message, code:'INVALID_IMAGE' });
      setFile(null); setMediaFiles([]);
      return;
    }
    setFile(f);
    setMediaFiles(images);
  };
  const addMediaFiles = fileList => {
    setError('');
    setPreparedImport(null);
    const selected = [...(fileList || [])];
    if (!selected.length) return;
    try {
      for (const image of selected) validatePhotoFile(image);
    } catch (validationError) {
      setError({ message:validationError.message, code:'INVALID_IMAGE' });
      return;
    }
    setMediaFiles(current => {
      const existing = new Set(current.map(image => `${image.name}:${image.size}:${image.lastModified}`));
      return [...current, ...selected.filter(image => {
        const key = `${image.name}:${image.size}:${image.lastModified}`;
        if (existing.has(key)) return false;
        existing.add(key);
        return true;
      })];
    });
  };
  const importFile = async () => {
    if (!file || busy) return;
    if (preparedImport) {
      setBusy(true); setError('');
      const imported = { ...preparedImport, remembered:remember };
      try {
        await onImport(imported);
      } catch (error) {
        setBusy(false);
        setError({ message:error.message || 'לא הצלחנו לפתוח את האילן.', code:error.code || 'IMPORT_FAILED' });
      }
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true); setError(''); setProgress(1); setPhase('reading');
    try {
      const result = await importGedcomFile(file, {
        encoding,
        signal: controller.signal,
        onProgress: setProgress,
        onPhase: setPhase,
        workerFactory: () => new Worker(new URL('./gedcom.worker.js', import.meta.url), { type:'module' }),
      });
      if (!controller.signal.aborted) {
        const media = resolveGedcomPhotos(result.data, mediaFiles);
        const imported = { ...result, photos:media.photos, mediaStats:{ matched:media.matched, unmatched:media.unmatched }, id:createFileId(), filename:file.name, isDemo:false, remembered:remember, importedAt:new Date().toISOString() };
        if (mediaFiles.length) {
          setPreparedImport(imported);
          setProgress(100);
          setBusy(false);
        } else {
          await onImport(imported);
        }
      }
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      setBusy(false);
      setError({ message:error.message || 'לא הצלחנו לקרוא את הקובץ.', code:error.code || 'IMPORT_FAILED' });
    }
  };
  const phaseLabels = {
    reading:t('upload.reading'),
    background:t('upload.decoding'),
    parsing:t('upload.linking'),
    compatibility:t('upload.compat'),
  };
  return <Dialog title={t('upload.title')} subtitle={t('upload.subtitle')} onClose={onClose} className="upload-dialog">
    {onOpenCloud && cloudStatus?.configured && !cloudStatus?.unlocked && (
      <button
        type="button"
        className={`upload-cloud-banner ${cloudStatus.connected ? 'is-connected' : ''}`}
        disabled={busy}
        onClick={onOpenCloud}
      >
        <span className="upload-cloud-icon">
          {cloudStatus.connected ? <LockKeyhole size={18} /> : <Cloud size={18} />}
        </span>
        <span className="upload-cloud-copy">
          <strong>{cloudStatus.connected ? 'הכספת שלכם מחוברת בענן' : 'יש לכם אילן שמור בכספת בענן?'}</strong>
          <span>{cloudStatus.connected ? 'פתחו את הכספת כדי לטעון את האילן בלי לבחור קובץ מחדש' : 'התחברו ופתחו את האילן המוצפן שלכם'}</span>
        </span>
        <span className="upload-cloud-cta">
          {cloudStatus.connected ? t('cloud.openVault') : t('cloud.connecting')}
          <ChevronLeft size={14} />
        </span>
      </button>
    )}
    <div className="upload-step">
      <div className="upload-step-heading"><span>1</span><div><h3>{t('upload.fileStep')}</h3><p>{t('upload.fileStepHint')}</p></div></div>
      <div
        className={`drop-zone ${dragging ? 'is-dragging' : ''} ${file ? 'has-file' : ''}`}
        onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) pickFiles(event.dataTransfer.files); }}
      >
        <span className="drop-icon">{file ? <FileText size={24}/> : <Upload size={24}/>}</span>
        <div className="upload-file-copy">
          {file
            ? <><strong dir="auto">{file.name}</strong><span>{number(Math.max(1, Math.round(file.size / 1024)))} KB · {t('upload.fileReady')}</span></>
            : <><strong>{t('upload.drag')}</strong><span>{t('upload.dragHint')}</span></>}
        </div>
        <button type="button" className="button button-white button-small" disabled={busy} onClick={() => inputRef.current?.click()}>
          {file ? t('upload.chooseOther') : t('upload.choose')}<ChevronLeft size={15}/>
        </button>
        <input ref={inputRef} type="file" multiple accept=".ged,.gedcom,.txt,.jpg,.jpeg,.png,.gif,.webp,.avif,.bmp,image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp,application/x-gedcom,text/plain,application/octet-stream" aria-label="בחירת קובץ GEDCOM" onChange={event => { pickFiles(event.target.files); event.target.value = ''; }} className="visually-hidden" disabled={busy}/>
      </div>
    </div>
    <div className="upload-step upload-media-step">
      <div className="upload-step-heading"><span>2</span><div><h3>{t('upload.photosStep')} <small>{t('upload.optional')}</small></h3><p>{t('upload.photosStepHint')}</p></div></div>
      <div className="upload-media-picker">
        <button type="button" className="button button-white button-small" disabled={!file || busy} onClick={() => mediaInputRef.current?.click()}>
          <ImagePlus size={15}/>{t('upload.addPhotos')}
        </button>
        <span>{t('upload.imageHint')}</span>
        <input ref={mediaInputRef} type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.avif,.bmp,image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp" aria-label={t('upload.addPhotos')} onChange={event => { addMediaFiles(event.target.files); event.target.value = ''; }} className="visually-hidden" disabled={!file || busy}/>
      </div>
      {!!mediaFiles.length && <ul className="upload-media-list" aria-label={t('upload.photosSelected', { n:number(mediaFiles.length) })}>
        {mediaFiles.map((image,index)=><li key={`${image.name}:${image.size}:${image.lastModified}:${index}`}><ImagePlus size={14}/><span dir="auto">{image.name}</span><button type="button" className="icon-button" disabled={busy} aria-label={t('upload.removePhoto', { name:image.name })} onClick={()=>{setPreparedImport(null);setMediaFiles(current=>current.filter((_,itemIndex)=>itemIndex!==index));}}><X size={14}/></button></li>)}
      </ul>}
      {preparedImport && <div className="upload-match-summary" role="status">
        <strong>{t('upload.matchTitle')}</strong>
        <span>{t('upload.matchCount', { n:number(preparedImport.mediaStats.matched) })}</span>
        {!!preparedImport.mediaStats.unmatched && <span className="upload-match-warning">{t('upload.unmatchedCount', { n:number(preparedImport.mediaStats.unmatched) })}</span>}
        {!preparedImport.mediaStats.matched && !preparedImport.mediaStats.unmatched && <span>{t('upload.noLinkedPhotos')}</span>}
        <small>{t('upload.matchHint')}</small>
      </div>}
    </div>
    <details className="upload-advanced">
      <summary>{t('upload.advanced')}</summary>
      <div className="encoding-field"><label htmlFor="encoding">{t('upload.encoding')}</label><select id="encoding" value={encoding} onChange={event => { setEncoding(event.target.value); setPreparedImport(null); }} disabled={busy}><option value="auto">{t('upload.encodingAuto')}</option><option value="utf-8">UTF-8</option><option value="windows-1255">{t('upload.encodingHe')}</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option><option value="ansel">ANSEL</option><option value="windows-1252">Windows-1252</option></select><span>{t('upload.encodingHint')}</span></div>
    </details>
    <div className="upload-save-option">
      <label className="checkbox-label"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} disabled={busy}/><span><strong>{t('upload.remember')}</strong><span className="field-hint">{remember ? t('upload.rememberHint') : t('upload.sessionOnly')}</span></span></label>
      <div className="import-privacy"><ShieldCheck size={15}/><span>{t('upload.privacy')}</span></div>
    </div>
    {error && <div className="error-message" role="alert"><AlertTriangle size={18}/><span>{typeof error === 'string' ? error : error.message}{error.code && <small className="import-error-code">קוד שגיאה: <bdi>{error.code}</bdi></small>}</span></div>}
    {busy && <div className="import-progress" role="status"><div><span>{phaseLabels[phase]}</span><span>{progress}%</span></div><progress value={progress} max="100"/></div>}
    {hasSharedExport() && <details className="upload-shared">
      <summary>{t('upload.shareTitle')}<span>{formatSharedSummary(loadSharedExport())}</span></summary>
      <button type="button" className="button button-white button-small button-full" disabled={busy} onClick={async () => { const shared = loadFromBaobabShared(onImport); if (shared) await onClose(); }}>
        {t('upload.loadShared')}
      </button>
    </details>}
    <button type="button" className="button button-primary button-full upload-submit" onClick={importFile} disabled={!file || busy}>
      {busy ? <LoaderCircle className="spin" size={19}/> : <Network size={18}/>}<span>{busy ? phaseLabels[phase] : preparedImport || !mediaFiles.length ? t('upload.openTree') : t('upload.checkPhotos')}</span>{!busy && <ArrowLeft size={17}/>}
    </button>
    {!busy && <button type="button" className="text-button demo-link" onClick={onDemo}>{t('upload.demo')}<ChevronLeft size={14}/></button>}
  </Dialog>;
}

function SearchBar({data, query, setQuery, onSelect, onDirectory }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const input = useRef(null), wrapper = useRef(null);
  const results = useMemo(() => { const terms = normalize(query).split(' ').filter(Boolean); return terms.length ? data.order.filter(id => terms.every(t => data.people[id].search.includes(t))).slice(0, 7).map(id => data.people[id]) : []; }, [query, data]);
  const total = useMemo(() => { const terms = normalize(query).split(' ').filter(Boolean); return terms.length ? data.order.filter(id => terms.every(t => data.people[id].search.includes(t))).length : 0; }, [query, data]);
  useEffect(() => { setActive(-1); }, [query]);
  useEffect(() => {
    const key = e => {
      if ((e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key === 'k')) && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) { e.preventDefault(); input.current?.focus(); }
    };
    const outside = e => { if (!wrapper.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside); };
  }, []);
  const choose = p => { onSelect(p.id); setQuery(''); setOpen(false); input.current?.blur(); };
  const showResults = () => { onDirectory(); setOpen(false); input.current?.blur(); };
  return <div className="search-wrapper" ref={wrapper}><div className={`search-bar ${open ? 'search-focused' : ''}`}><Search size={20} className="search-icon"/><input ref={input} type="search" placeholder="את מי תרצו להכיר? חפשו שם, מקום או שנה" value={query} onChange={e => { setQuery(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} aria-label="חיפוש אדם לפי שם, מקום או שנה" role="combobox" aria-expanded={open && !!query.trim()} aria-autocomplete="list" aria-controls="search-results" aria-activedescendant={active >= 0 ? `search-result-${active}` : undefined} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, results.length - 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); } if (e.key === 'Escape') { setOpen(false); input.current?.blur(); } if (e.key === 'Enter') { e.preventDefault(); if (active >= 0 && results[active]) choose(results[active]); else showResults(); } }}/>{query ? <button className="icon-button search-clear" onClick={() => { setQuery(''); input.current?.focus(); }} aria-label={t('common.clearSearch')}><X size={17}/></button> : <kbd className="search-shortcut">/</kbd>}<div className="search-divider"/><button className="search-directory" onClick={showResults} aria-label={t('people.showAll')}><UsersRound size={17}/><span>{t('nav.people')}</span><span className="search-count">{number(data.stats.people)}</span><ChevronLeft size={16}/></button></div>
    {open && query.trim() && <div className="search-results" id="search-results" role="listbox" aria-label="תוצאות חיפוש"><div className="search-results-heading">{total ? `${number(total)} אנשים מתאימים` : 'עוד לא מצאנו התאמה'}</div>{results.map((p,i) => <button id={`search-result-${i}`} key={p.id} role="option" aria-selected={active === i} className={`search-result ${active === i ? 'is-active' : ''}`} onClick={() => choose(p)}><Avatar person={p} size="sm"/><span><strong>{p.name}</strong><small>{lifeLabel(p)}{p.birth?.place ? ` · ${p.birth.place}` : ''}</small></span><CornerDownLeft size={16}/></button>)}{!results.length && <div className="search-empty"><Search size={25}/><p>נסו שם אחר, שם משפחה או מקום לידה.</p></div>}{!!total && <button className="all-results" onClick={showResults}>הצגת כל התוצאות<ArrowLeft size={15}/></button>}</div>}
  </div>;
}

function PeopleView({ data, query, setQuery, onSelect }) {
  const { t } = useI18n();
  const deferredQuery = useDeferredValue(query);
  const [filter,setFilter] = useState('all'), [sort,setSort] = useState('name'), [limit,setLimit] = useState(40);
  const loadMoreRef = useRef(null);
  useEffect(() => setLimit(40), [deferredQuery, filter, sort, data]);
  const people = useMemo(() => {
    const terms = normalize(deferredQuery).split(' ').filter(Boolean);
    return data.order.map(id => data.people[id]).filter(p => (filter === 'all' || p.sex === filter) && terms.every(t => p.search.includes(t))).sort((a,b) => sort === 'name' ? a.name.localeCompare(b.name,'he') : (getYear(a.birth?.date) || 9999) - (getYear(b.birth?.date) || 9999));
  }, [data, deferredQuery, filter, sort]);
  const hasMore = people.length > limit;
  useEffect(() => {
    if (!hasMore || typeof IntersectionObserver === 'undefined' || !loadMoreRef.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setLimit(n => n + 60);
    }, { rootMargin: '240px 0px' });
    observer.observe(loadMoreRef.current);
    return () => observer.disconnect();
  }, [hasMore, people.length]);
  return <section className="directory-view"><div className="workspace-heading"><div className="view-heading"><h2>{query ? 'תוצאות החיפוש' : 'הפנים של המשפחה'}</h2><span className="count-pill">{number(people.length)}</span></div><label className="sort-label">מיון לפי<select value={sort} onChange={e => setSort(e.target.value)} aria-label="מיון אנשים"><option value="name">שם פרטי</option><option value="birth">שנת לידה</option></select></label></div><div className="directory-filters"><div className="segmented-control"><button className={filter === 'all' ? 'selected' : ''} onClick={() => setFilter('all')}>{t('common.all')} <span>{number(data.stats.people)}</span></button><button className={filter === 'F' ? 'selected' : ''} onClick={() => setFilter('F')}>{t('common.women')} <span>{number(data.stats.women)}</span></button><button className={filter === 'M' ? 'selected' : ''} onClick={() => setFilter('M')}>{t('common.men')} <span>{number(data.stats.men)}</span></button></div>{query && <button className="text-button" onClick={() => setQuery('')}>{t('common.clearSearch')}<X size={14}/></button>}<span className="directory-hint">כל שם הוא התחלה של סיפור</span></div><div className="people-grid">{people.slice(0,limit).map(p => <button className="directory-person" key={p.id} onClick={() => onSelect(p.id)}><Avatar person={p} size="lg"/><span className="directory-person-info"><strong>{p.name}</strong><span>{lifeLabel(p)}</span><small><MapPin size={12}/>{p.birth?.place || 'מקום לידה לא צוין'}</small></span><ArrowUpLeft size={17}/></button>)}</div>{!people.length && <div className="empty-state"><Search size={35}/><h3>אין אנשים שמתאימים לחיפוש</h3><p>נסו שם אחר או חזרו להצגת כל המשפחה.</p><button className="button button-white" onClick={() => { setQuery(''); setFilter('all'); }}>{t('people.showAll')}</button></div>}{hasMore && <button ref={loadMoreRef} className="button button-white load-more" onClick={() => setLimit(n => n + 60)}>הצגת אנשים נוספים<ChevronDown size={16}/></button>}</section>;
}

function SavedFilesList({ savedFiles, currentBundle, onLoadSavedFile, onRemoveSavedFile, onUploadNew, onSelectDemo }) {
  return <div className="saved-files-card">
    <div className="saved-files-header">
      <h3><FileText size={20}/>קובצי GEDCOM שמורים במכשיר</h3>
      <button className="button button-small button-primary" onClick={onUploadNew}><Upload size={14}/>טעינת קובץ חדש</button>
    </div>
    <div className="saved-files-list">
      {savedFiles.map(file => {
        const isActive = !currentBundle.isDemo && currentBundle.id === file.id;
        return <div key={file.id} className={`saved-file-item ${isActive ? 'is-active' : ''}`}>
          <div className="saved-file-info" onClick={() => !isActive && onLoadSavedFile(file)} role="button" tabIndex={0}>
            <span className="saved-file-icon"><FileText size={18}/></span>
            <div>
              <strong dir="auto">{file.filename}</strong>
              <span>
                {file.importedAt ? `נשמר ב־${new Date(file.importedAt).toLocaleDateString('he-IL')}` : 'קובץ שמור'}
                {file.peopleCount ? ` · ${number(file.peopleCount)} אנשים` : ''}
                {isActive && <span className="active-badge">· פעיל כעת</span>}
              </span>
            </div>
          </div>
          <div className="saved-file-actions">
            {!isActive && <button className="button button-small button-white" onClick={() => onLoadSavedFile(file)}>פתיחה</button>}
            <button className="icon-button danger-icon" title="מחיקת קובץ מהמכשיר" aria-label="מחיקת קובץ" onClick={(e) => { e.stopPropagation(); onRemoveSavedFile(file.id); }}><X size={16}/></button>
          </div>
        </div>;
      })}
      <div className={`saved-file-item ${currentBundle.isDemo ? 'is-active' : ''}`}>
        <div className="saved-file-info" onClick={() => !currentBundle.isDemo && onSelectDemo()} role="button" tabIndex={0}>
          <span className="saved-file-icon demo-icon"><Sprout size={18}/></span>
          <div>
            <strong>משפחת לוין (קובץ הדגמה)</strong>
            <span>נתונים בדויים מובנים להתרשמות {currentBundle.isDemo && <span className="active-badge">· פעיל כעת</span>}</span>
          </div>
        </div>
        <div className="saved-file-actions">
          {!currentBundle.isDemo && <button className="button button-small button-white" onClick={onSelectDemo}>פתיחה</button>}
        </div>
      </div>
    </div>
  </div>;
}

function FileView({bundle, savedFiles, onUpload, onDownload, onDemo, onForget, onLoadSaved, onSelectPerson, onToast, cloudStatus, onOpenCloud }) {
  const { t } = useI18n();
  const { data } = bundle;
  const canShare = !!(bundle?.raw) && !bundle?.isDemo;
  const milestones = useMemo(() => getMonthlyMilestones(data), [data]);
  const health = useMemo(() => analyzeTreeHealth(data), [data]);

  const analysisTools = [
    {
      id: 'genea-net',
      title: t('tools.network'),
      desc: 'גרף קשרים, קהילות וסטטיסטיקות',
      url: 'https://baobabprince.github.io/genea-net/',
      Icon: Network,
    },
    {
      id: 'map',
      title: t('tools.map'),
      desc: t('tools.mapDesc'),
      url: 'https://baobabprince.github.io/GEDCOM-map/',
      Icon: MapPin,
    },
    {
      id: 'diff',
      title: t('tools.diff'),
      desc: 'השוואה בין שני קבצי GEDCOM',
      url: 'https://baobabprince.github.io/gedcom-diff-tool/',
      Icon: GitFork,
    },
    {
      id: 'shield',
      title: 'פרטיות',
      desc: 'סימון, אנונימיזציה והגנה',
      url: 'https://baobabprince.github.io/GedShield/',
      Icon: ShieldCheck,
    },
  ];

  const openTool = (url, label) => {
    if (!canShare) {
      onToast?.(bundle?.isDemo ? 'במשפחת ההדגמה אין קובץ לייצוא' : 'אין קובץ GEDCOM פתוח');
      return;
    }
    try {
      pushToBaobabShared(bundle);
    } catch (err) {
      onToast?.('לא ניתן לשמור לשיתוף');
      return;
    }
    const sep = url.includes('?') ? '&' : '?';
    window.open(url + sep + 'baobab=shared', '_blank', 'noopener,noreferrer');
    onToast?.('נפתח: ' + label);
  };

  const encodingLabel = (() => {
    if (!bundle.encodingInfo) return null;
    if (bundle.encodingInfo.mode === 'manual') return 'בחירה ידנית';
    if (bundle.encodingInfo.reason === 'bom') return 'אוטומטי · BOM';
    if (bundle.encodingInfo.reason === 'declaration') return 'אוטומטי · CHAR';
    if (bundle.encodingInfo.reason === 'legacy-heuristic') return 'אוטומטי · הערכה';
    return 'אוטומטי';
  })();

  return (
    <section className="file-view">
      <div className="workspace-heading">
        <div className="view-heading">
          <h2>{t('nav.file')}</h2>
        </div>
      </div>

      <div className="file-main-card">
        <div className="file-summary">
          <span className="file-large-icon"><FileText size={28} /></span>
          <div>
            <span className="eyebrow">
              {bundle.isDemo ? 'משפחת הדגמה' : 'קובץ GEDCOM'}
            </span>
            <h3 dir="auto">{bundle.filename}</h3>
            <p>
              <span className="status-dot" />
              {bundle.isDemo
                ? 'נתונים בדויים · לעיון בלבד'
                : 'נטען במכשיר · ללא העלאה לשרת'}
            </p>
          </div>
        </div>

        <div className="file-stats">
          {[
            [data.stats.people, 'אנשים', UsersRound],
            [data.stats.families, 'משפחות', Network],
            [data.stats.generations, 'דורות', Layers3],
          ].map(([n, label, Icon]) => (
            <div key={label}>
              <Icon size={18} />
              <strong>{number(n)}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>

        <div className="file-actions">
          <button type="button" className="button button-primary" onClick={onUpload}>
            <Upload size={16} />פתיחת קובץ
          </button>
          {!bundle.isDemo && (
            <>
              <button type="button" className="button button-white" onClick={onDownload} title="שמירה כקובץ GEDCOM במכשיר">
                <Download size={16} />שמירה במכשיר
              </button>
              <button
                type="button"
                className="button button-white"
                title="שיתוף הקובץ (מייל, WhatsApp וכו׳ לפי המכשיר)"
                onClick={async () => {
                  try {
                    let raw = bundle.raw || '';
                    if (/^1 CHAR .*$/m.test(raw)) raw = raw.replace(/^1 CHAR .*$/m, '1 CHAR UTF-8');
                    else if (/^0 HEAD\s*$/m.test(raw)) raw = raw.replace(/^0 HEAD\s*$/m, '0 HEAD\n1 CHAR UTF-8');
                    let name = (bundle.filename || 'family.ged').replace(/\.(gedcom|txt)$/i, '.ged');
                    if (!/\.ged$/i.test(name)) name += '.ged';
                    const file = new File([raw], name, { type: 'text/plain;charset=utf-8' });
                    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                      await navigator.share({
                        files: [file],
                        title: name,
                        text: 'קובץ GEDCOM מתוך ענפים',
                      });
                      onToast?.('הקובץ נשלח לשיתוף');
                      return;
                    }
                    if (navigator.share) {
                      await navigator.share({
                        title: name,
                        text: 'ייצוא GEDCOM מתוך ענפים — השתמשו ב«שמירה במכשיר» כדי לצרף את הקובץ למייל.',
                      });
                      onToast?.('נפתח שיתוף (לצירוף קובץ — «שמירה במכשיר»)');
                      return;
                    }
                    onDownload();
                    onToast?.('הקובץ הורד. אפשר לצרף אותו למייל ידנית.');
                  } catch (err) {
                    if (err && err.name === 'AbortError') return;
                    console.warn('share failed', err);
                    onDownload();
                    onToast?.('השיתוף לא זמין — הקובץ הורד למכשיר');
                  }
                }}
              >
                <Share2 size={16} />שיתוף
              </button>
            </>
          )}
        </div>
        {!bundle.isDemo && (
          <p className="file-export-hint" style={{ margin: '8px 0 0', fontSize: 11, color: '#6a7a62', lineHeight: 1.45 }}>
            שמירה מקומית מורידה קובץ <span dir="ltr">.ged</span>. שיתוף פותח את תפריט המכשיר (מייל, WhatsApp וכו׳) כשהדפדפן תומך.
          </p>
        )}
      </div>

      {onOpenCloud && (
        <button
          type="button"
          className={`file-cloud-card ${cloudStatus?.unlocked ? 'is-unlocked' : ''} ${cloudStatus?.needsAction ? 'is-alert' : ''}`}
          onClick={onOpenCloud}
        >
          <span className="file-cloud-icon">
            {cloudStatus?.needsAction ? <AlertTriangle size={20} /> : cloudStatus?.unlocked ? <ShieldCheck size={20} /> : <Cloud size={20} />}
          </span>
          <span className="file-cloud-copy">
            <strong>{cloudStatus?.unlocked || cloudStatus?.needsAction ? cloudStatus.label : 'סנכרון בין מכשירים'}</strong>
            <span>{cloudStatus?.detail || 'גיבוי מוצפן בין הטלפון למחשב'}</span>
          </span>
          <span className="file-cloud-action">
            {cloudStatus?.connected ? (cloudStatus.unlocked ? 'ניהול' : 'פתיחה') : 'התחברות'}
            <ChevronLeft size={14} />
          </span>
        </button>
      )}

      <div className="file-tools-section">
        <div className="file-tools-heading">
          <h3>{t('tools.advanced')}</h3>
          <p>פתיחה בכלים אחרים עם אותו אילן · הנתונים נשארים במכשיר</p>
        </div>
        <div className="file-tools-grid">
          {analysisTools.map(({ id, title, desc, url, Icon }) => (
            <button
              key={id}
              type="button"
              className="file-tool-card"
              disabled={!canShare}
              onClick={() => openTool(url, title)}
            >
              <span className="file-tool-icon"><Icon size={20} /></span>
              <span className="file-tool-text">
                <strong>{title}</strong>
                <span>{desc}</span>
              </span>
              <ArrowLeft size={15} className="file-tool-arrow" />
            </button>
          ))}
        </div>
        {!canShare && (
          <p className="file-tools-hint">
            {bundle.isDemo
              ? 'במשפחת ההדגמה הכלים אינם זמינים. פתחו קובץ GEDCOM אמיתי.'
              : 'פתחו קובץ GEDCOM כדי להשתמש בכלים.'}
          </p>
        )}
      </div>

      <details className="file-tech-details">
        <summary>{t('file.techDetails')}</summary>
        <dl className="metadata-list">
          <div><dt>{t('file.gedcomVersion')}</dt><dd dir="ltr">{data.metadata.version || '—'}</dd></div>
          <div><dt>תוכנת מקור</dt><dd dir="auto">{data.metadata.source || '—'}</dd></div>
          <div><dt>קידוד</dt><dd dir="ltr">{bundle.encoding?.toUpperCase?.() || '—'}</dd></div>
          {encodingLabel && <div><dt>זיהוי קידוד</dt><dd>{encodingLabel}</dd></div>}
          <div><dt>שמירה במכשיר</dt><dd>{bundle.isDemo ? 'הדגמה' : bundle.remembered ? 'שמור בדפדפן' : 'מפגש נוכחי בלבד'}</dd></div>
          {bundle.importedAt && (
            <div><dt>נפתח</dt><dd>{new Date(bundle.importedAt).toLocaleString('he-IL')}</dd></div>
          )}
          <div><dt>{t('file.appVersion')}</dt><dd dir="ltr">{APP_VERSION}</dd></div>
        </dl>
      </details>

      {!!milestones.length && (
        <details className="file-tech-details insights-card" open>
          <summary>החודש בהיסטוריה המשפחתית ({number(milestones.length)})</summary>
          <div className="insights-list">
            {milestones.slice(0, 12).map((item, idx) => (
              <button
                key={`${item.type}-${item.personId}-${idx}`}
                type="button"
                className={`insight-row ${item.isToday ? 'is-today' : ''}`}
                onClick={() => onSelectPerson?.(item.personId)}
              >
                <span className="insight-badge">
                  {item.type === 'birth' ? 'לידה' : item.type === 'marriage' ? 'נישואים' : 'יארצייט'}
                </span>
                <span className="insight-main">
                  <strong dir="auto">{item.title}</strong>
                  <small>
                    {formatDate(item.dateRaw)}
                    {item.yearsAgo != null ? ` · לפני ${number(item.yearsAgo)} שנים` : ''}
                    {item.isToday ? ' · היום!' : ''}
                  </small>
                </span>
                <ArrowUpLeft size={14} className="insight-arrow" />
              </button>
            ))}
          </div>
        </details>
      )}

      <details className="file-tech-details insights-card">
        <summary>תובנות ובדיקת תקינות האילן</summary>
        <div className="health-grid">
          <div className="health-stat">
            <strong>{number(health.missingBirthDateCount)}</strong>
            <span>ללא תאריך לידה</span>
          </div>
          <div className="health-stat">
            <strong>{number(health.missingParentsCount)}</strong>
            <span>ללא הורים מקושרים</span>
          </div>
          <div className="health-stat">
            <strong>{number(health.possibleDuplicates.length)}</strong>
            <span>כפילויות אפשריות</span>
          </div>
          <div className="health-stat">
            <strong>{number(health.impossibleDates.length)}</strong>
            <span>חריגות תאריכים</span>
          </div>
        </div>
        {!!health.impossibleDates.length && (
          <div className="health-sublist">
            <h4>חריגות תאריכים לבדיקה</h4>
            {health.impossibleDates.slice(0, 8).map(({ person: p, reason }) => (
              <button key={p.id} type="button" className="insight-row" onClick={() => onSelectPerson?.(p.id)}>
                <span className="insight-main"><strong dir="auto">{p.name}</strong><small>{reason}</small></span>
                <ArrowUpLeft size={14} className="insight-arrow" />
              </button>
            ))}
          </div>
        )}
        {!!health.possibleDuplicates.length && (
          <div className="health-sublist">
            <h4>שמות כפולים אפשריים</h4>
            {health.possibleDuplicates.slice(0, 8).map((group, idx) => (
              <button key={idx} type="button" className="insight-row" onClick={() => onSelectPerson?.(group[0].id)}>
                <span className="insight-main">
                  <strong dir="auto">{group[0].name}</strong>
                  <small>{number(group.length)} רשומות תואמות ({group.map(p => p.id.replaceAll('@', '')).join(', ')})</small>
                </span>
                <ArrowUpLeft size={14} className="insight-arrow" />
              </button>
            ))}
          </div>
        )}
        {!!health.topPlaces.length && (
          <div className="health-places">
            <h4>מקומות לידה נפוצים</h4>
            <div className="health-place-chips">
              {health.topPlaces.map(({ place, count: c }) => (
                <span key={place} dir="auto">{place} <b>{number(c)}</b></span>
              ))}
            </div>
          </div>
        )}
      </details>

      <SavedFilesList
        savedFiles={savedFiles}
        currentBundle={bundle}
        onLoadSavedFile={onLoadSaved}
        onRemoveSavedFile={onForget}
        onUploadNew={onUpload}
        onSelectDemo={onDemo}
      />

      {!!data.warnings?.length && (
        <div className="warnings-card">
          <h3><AlertTriangle size={18} />הערות על הקובץ</h3>
          <ul>{data.warnings.map((w, i) => <li dir="auto" key={i}>{w}</li>)}</ul>
        </div>
      )}

      {data.stats.cycles && (
        <div className="warnings-card">
          <h3><AlertTriangle size={18} />קשר מעגלי באילן</h3>
          <p>ייתכן קישור שגוי בין הורה לילד. מספר הדורות עשוי להיות חלקי.</p>
        </div>
      )}

      <div className="privacy-card privacy-card-compact">
        <ShieldCheck size={22} />
        <div>
          <h3>{t('file.privacy')}</h3>
          <p>הפענוח תמיד בדפדפן. במצב מקומי הקובץ נשאר אצלכם. אם מפעילים סנכרון — לענן עולה רק עותק מוצפן, בלי מפתח הפענוח.</p>
        </div>
      </div>

    </section>
  );
}

function ToolsDialog({onClose, bundle, onToast }) {
  const { t } = useI18n();
  const openTool = (url, label) => {
    if (!bundle?.raw) {
      onToast?.('אין קובץ GEDCOM פתוח להעברה');
      return;
    }
    try {
      pushToBaobabShared(bundle);
    } catch (err) {
      onToast?.('לא ניתן לשמור לשיתוף (זיכרון מלא?)');
      return;
    }
    const sep = url.includes('?') ? '&' : '?';
    window.open(url + sep + 'baobab=shared', '_blank', 'noopener,noreferrer');
    onToast?.('נפתח: ' + label + ' · הנתונים הועברו');
    onClose?.();
  };

  const tools = [
    {
      id: 'genea-net',
      title: 'ניתוח רשת (genea-net)',
      desc: 'גרף קשרים, קהילות וסטטיסטיקות על האילן',
      url: 'https://baobabprince.github.io/genea-net/',
      icon: 'Network',
    },
    {
      id: 'map',
      title: 'מפת מקומות (GEDCOM-map)',
      desc: 'מיפוי גיאוגרפי של מקומות לידה, נישואין ופטירה',
      url: 'https://baobabprince.github.io/GEDCOM-map/',
      icon: 'MapPin',
    },
    {
      id: 'diff',
      title: 'השוואת קבצים (ged-diff)',
      desc: 'השוואה בין שני קבצי GEDCOM · נטען כקובץ A',
      url: 'https://baobabprince.github.io/gedcom-diff-tool/',
      icon: 'GitFork',
    },
    {
      id: 'shield',
      title: t('tools.privacy'),
      desc: 'בדיקות פרטיות והגנה על נתונים רגישים בקובץ',
      url: 'https://baobabprince.github.io/GedShield/',
      icon: 'ShieldCheck',
    },
  ];

  return (
    <Dialog
      title="ניתוח מתקדם"
      subtitle="העברת האילן הנוכחי לכלים אחרים בלחיצה · הנתונים נשארים במכשיר"
      onClose={onClose}
      className="tools-dialog"
    >
      <div className="tools-list" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {tools.map(tool => (
          <button
            key={tool.id}
            type="button"
            className="button button-full"
            style={{
              justifyContent: 'flex-start',
              textAlign: 'right',
              gap: 12,
              padding: '14px 16px',
              background: '#fefefb',
              border: '1px solid #e7e8e0',
              borderRadius: 12,
              color: '#29392f',
            }}
            onClick={() => openTool(tool.url, tool.title)}
            disabled={!bundle?.raw}
          >
            <span style={{ flex: 1 }}>
              <strong style={{ display: 'block', fontSize: 14, marginBottom: 4 }}>{tool.title}</strong>
              <span style={{ fontSize: 12, color: '#82877e', fontWeight: 400 }}>{tool.desc}</span>
            </span>
            <ArrowLeft size={16} style={{ opacity: 0.45, flexShrink: 0 }} />
          </button>
        ))}
      </div>
      <p style={{ fontSize: 11, color: '#82877e', marginTop: 14, lineHeight: 1.5 }}>
        הלחיצה שומרת את ה־GEDCOM ב־localStorage המשותף ופותחת את הכלי בחלון חדש.
        אם הכלי לא טוען אוטומטית — לחצו שם על «{t('upload.loadShared')}».
      </p>
    </Dialog>
  );
}

function SidebarToolsMenu({ bundle, onDownload, onToast, closeMobileMenu }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const canShare = !!(bundle?.raw) && !bundle?.isDemo;

  const analysisTools = [
    {
      id: 'genea-net',
      title: t('tools.network'),
      desc: t('tools.networkDesc'),
      url: 'https://baobabprince.github.io/genea-net/',
      Icon: Network,
    },
    {
      id: 'map',
      title: t('tools.map'),
      desc: t('tools.mapDesc'),
      url: 'https://baobabprince.github.io/GEDCOM-map/',
      Icon: MapPin,
    },
    {
      id: 'diff',
      title: t('tools.diff'),
      desc: t('tools.diffDesc'),
      url: 'https://baobabprince.github.io/gedcom-diff-tool/',
      Icon: GitFork,
    },
    {
      id: 'shield',
      title: t('tools.privacy'),
      desc: t('tools.privacyDesc'),
      url: 'https://baobabprince.github.io/GedShield/',
      Icon: ShieldCheck,
    },
  ];

  const openTool = (url, label) => {
    if (!canShare) {
      onToast?.(bundle?.isDemo ? 'במשפחת ההדגמה אין קובץ לייצוא' : 'אין קובץ GEDCOM פתוח');
      return;
    }
    try {
      pushToBaobabShared(bundle);
    } catch (err) {
      onToast?.('לא ניתן לשמור לשיתוף');
      return;
    }
    const sep = url.includes('?') ? '&' : '?';
    window.open(url + sep + 'baobab=shared', '_blank', 'noopener,noreferrer');
    onToast?.('נפתח: ' + label);
    closeMobileMenu?.();
  };

  const handlePrint = () => {
    window.print();
    closeMobileMenu?.();
  };

  const handleDownload = () => {
    onDownload?.();
    closeMobileMenu?.();
  };

  return (
    <div className="sidebar-accordion">
      <button
        type="button"
        className={`nav-item sidebar-accordion-toggle ${open ? 'active' : ''}`}
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-controls="sidebar-tools-submenu"
      >
        <Wrench size={19} />
        <span>{t('nav.tools')}</span>
        <ChevronDown size={15} className={`accordion-chevron ${open ? 'is-open' : ''}`} />
      </button>

      {open && (
        <div id="sidebar-tools-submenu" className="sidebar-submenu" role="region" aria-label={t('nav.toolsMenu')}>
          <div className="submenu-section-title">{t('tools.analysis')}</div>
          {analysisTools.map(({ id, title, desc, url, Icon }) => (
            <button
              key={id}
              type="button"
              className="submenu-item"
              disabled={!canShare}
              onClick={() => openTool(url, title)}
              title={!canShare ? 'זמין רק בקובץ GEDCOM אמיתי' : title}
            >
              <Icon size={16} className="submenu-icon" />
              <div className="submenu-text">
                <strong>{title}</strong>
                <span>{desc}</span>
              </div>
              <ArrowUpLeft size={13} className="submenu-arrow" />
            </button>
          ))}

          <div className="submenu-section-title" style={{ marginTop: 8 }}>פעולות נוספות</div>
          <button
            type="button"
            className="submenu-item"
            disabled={bundle?.isDemo}
            onClick={handleDownload}
          >
            <Download size={16} className="submenu-icon" />
            <div className="submenu-text">
              <strong>{t('tools.download')}</strong>
              <span>שמירת הקובץ הנוכחי</span>
            </div>
          </button>
          <button
            type="button"
            className="submenu-item"
            onClick={handlePrint}
          >
            <Printer size={16} className="submenu-icon" />
            <div className="submenu-text">
              <strong>{t('tools.print')}</strong>
              <span>{t('tools.printDesc')}</span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}

function HelpDialog({ onClose, onUpload, onDownload, installPrompt, onInstall }) {
  return <Dialog title="קל למצוא את החיבור" subtitle="לא צריך לראות את כל האילן כדי להרגיש חלק ממנו." onClose={onClose} className="help-dialog"><div className="help-steps"><div><span>01</span><section><h3>פותחים את הסיפור המשפחתי</h3><p>מייצאים קובץ GEDCOM מתוכנת אילן היוחסין שלכם, ופותחים אותו כאן. קובצי ‎.ged בגרסאות 5.5, 5.5.1 ו־7 נתמכים.</p></section></div><div><span>02</span><section><h3>אדם אחד, במרכז</h3><p>הסבים והסבתות מופיעים מעל ההורים, בחלוקה לפי הצד במשפחה. האדם הנבחר והוריו מוצגים בפירוט. לחצו על הורה או סב/תא כדי לעבור למבט שלהם, או חפשו שם בשורת החיפוש.</p></section></div><div><span>03</span><section><h3>המשפחה מסביב, בלחיצה</h3><p>פתחו את רשימות בני הזוג, הילדים והאחים כדי לגלות את המעגלים הנוספים. לחיצה על שם מעבירה את המיקוד אליו.</p></section></div></div><div className="android-install-box"><div className="android-install-heading"><strong>שמירת העמוד בדף הבית באנדרואיד</strong></div><p>לגישה מהירה כמו באפליקציה: לחצו בדפדפן Chrome באנדרואיד על תפריט שלוש הנקודות <strong>⋮</strong> ובחרו <strong>״הוספה למסך הבית״</strong> (או ״התקנת האפליקציה״).</p>{installPrompt && <button className="button button-white button-small install-app-btn" onClick={onInstall}>הוספה למסך הבית בלחיצה אחת<Download size={15}/></button>}</div><div className="help-tip"><Printer size={19}/><p>רוצים לשמור רגע מהסיפור? לחצו על ״הדפסה / PDF״ ובחרו ״שמירה כ־PDF״ בחלון ההדפסה.</p></div><div className="help-actions"><button className="button button-primary" onClick={onUpload}><Upload size={17}/>פתיחת הקובץ שלי</button><button className="text-button" onClick={onDownload}><Download size={15}/>הורדת הקובץ הנוכחי</button></div></Dialog>;
}

export default function App() {
  const { t, lang } = useI18n();
  const viewNames = { family: t('nav.family'), people: t('nav.people'), file: t('nav.file') };
  const [bundle,setBundle] = useState(demoBundle);
  const [savedFiles,setSavedFiles] = useState([]);
  const [photoRevision,setPhotoRevision] = useState(0);
  const [history,setHistory] = useState(() => ({ ids:[DEMO_ROOT], cursor:0 }));
  const [view,setView] = useState('family'), [query,setQuery] = useState(''), [modal,setModal] = useState(() => (hasSavedFilesSync() || hasRememberedVaultSync()) ? null : 'upload'), [mobileMenu,setMobileMenu] = useState(false), [parentFamily,setParentFamily] = useState(''), [toast,setToast] = useState(''), [installPrompt,setInstallPrompt] = useState(null);
  const undoStackRef = useRef([]);
  const undoScopeRef = useRef(0);
  const [undoScope, setUndoScope] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const clearUndo = useCallback(() => {
    // Revoke old callbacks and drop plaintext before React commits the new view.
    undoStackRef.current.length = 0;
    setUndoScope(++undoScopeRef.current);
    setCanUndo(false);
  }, []);
  const replaceBundle = useCallback(next => {
    clearUndo();
    setBundle(next);
  }, [clearUndo]);
  const [aiSupported, setAiSupported] = useState(false);
  const [devMode, setDevMode] = useState(false);
  const [cloudOpenSignal, setCloudOpenSignal] = useState(0);
  const [cloudStatus, setCloudStatus] = useState({
    label: 'סנכרון בין מכשירים',
    detail: 'גיבוי מוצפן בין הטלפון למחשב',
    unlocked: false,
    connected: false,
    phase: 'signed-out',
    configured: true,
    needsAction: false,
  });
  const menuRef = useRef(null);
  const hydratedSavedRef = useRef(false);
  const photoContext = useMemo(() => ({
    bundleId:bundle.id,
    remembered:bundle.remembered,
    photos:bundle.photos,
    revision:photoRevision,
    onPhotoError:error=>setToast(`לא ניתן לטעון תמונה מהאחסון המקומי. ${error.message}`),
  }), [bundle.id, bundle.remembered, bundle.photos, photoRevision]);

  const refreshSavedFiles = useCallback(async () => {
    const files = await listSavedFiles();
    setSavedFiles(files);
    return files;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const files = await listSavedFiles();
      if (cancelled) return;
      setSavedFiles(files);
      if (hydratedSavedRef.current) return;
      hydratedSavedRef.current = true;
      const activeFile = await getActiveSavedFile();
      if (cancelled || !activeFile?.raw) return;
      try {
        const parsedData = await parseGedcomAsync(activeFile.raw);
        if (cancelled) return;
        replaceBundle({
          id: activeFile.id,
          filename: activeFile.filename,
          raw: activeFile.raw,
          data: parsedData,
          encoding: activeFile.encoding || 'utf-8',
          encodingInfo: activeFile.encodingInfo,
          importedAt: activeFile.importedAt,
          isDemo: false,
          remembered: true,
        });
        setHistory({ ids: [parsedData.order[0]], cursor: 0 });
        setModal(null);
      } catch (err) {
        console.error('Failed to hydrate saved GEDCOM:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [replaceBundle]);

  useEffect(() => {
    // AI editing is supported across all browsers via Gemini API, window.ai, or local model
    setAiSupported(true);
  }, []);

  useEffect(() => {
    const handleBeforeInstallPrompt = e => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setToast('האפליקציה תווסף למסך הבית שלך');
    }
    setInstallPrompt(null);
  };

  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (deepLinkApplied.current) return;
    const link = getUrlDeepLink();
    if (!link.id && !link.q) return;
    const pid = findPersonIdFromDeepLink(bundle.data, link);
    if (!pid) return;
    deepLinkApplied.current = true;
    setHistory({ ids: [pid], cursor: 0 });
    setView('family');
    setModal(null);
    setParentFamily('');
    const name = bundle.data.people[pid]?.name;
    if (name) setToast(`מציגים את ${name}`);
  }, [bundle]);

  const handleApplyAiUpdate = useCallback(({ updatedRaw, updates, diff, summary }) => {
    if (undoScope !== undoScopeRef.current) return;
    try {
      const nextData = parseGedcom(updatedRaw);
      undoStackRef.current.push({ raw: bundle.raw, data: bundle.data });
      setCanUndo(true);

      const nextBundle = {
        ...bundle,
        raw: updatedRaw,
        data: nextData
      };

      if (!bundle.isDemo && bundle.remembered) {
        saveStoredFile(nextBundle).then(refreshSavedFiles).catch(() => {});
        pushToBaobabShared(nextBundle);
      }

      setBundle(nextBundle);
      setToast(summary || 'הפרטים עודכנו בהצלחה ב-GEDCOM.');
    } catch (err) {
      console.error('Failed to apply GEDCOM update:', err);
      setToast('שגיאה בעדכון ה-GEDCOM: ' + err.message);
    }
  }, [bundle, undoScope, refreshSavedFiles]);

  const handleUndoEdit = useCallback(() => {
    if (undoScope !== undoScopeRef.current) return;
    const previous = undoStackRef.current.pop();
    if (!previous) return;
    setCanUndo(undoStackRef.current.length > 0);

    const restoredBundle = {
      ...bundle,
      raw: previous.raw,
      data: previous.data
    };

    if (!bundle.isDemo && bundle.remembered) {
      saveStoredFile(restoredBundle).then(refreshSavedFiles).catch(() => {});
      pushToBaobabShared(restoredBundle);
    }

    setBundle(restoredBundle);
    setToast('השינויים בוטלו בהצלחה.');
  }, [bundle, undoScope, refreshSavedFiles]);

  const person = bundle.data.people[history.ids[history.cursor]] || bundle.data.people[bundle.data.order[0]];
  const demoSurname = bundle.isDemo ? 'משפחת לוין' : bundle.filename.replace(/\.(ged|gedcom|txt)$/i,'').replace(/[_-]/g,' ');
  useEffect(() => { document.title = `${view === 'family' ? person.name : viewNames[view]} · ענפים`; }, [person.name,view]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(''), 5500); return () => clearTimeout(timer); } }, [toast]);
  useEffect(() => {
    if (!mobileMenu) return;
    const previous = document.activeElement;
    const releaseScrollLock = acquireBodyScrollLock();
    menuRef.current?.querySelector('button')?.focus?.({ preventScroll: true });
    const key = e => {
      if (e.key === 'Escape') setMobileMenu(false);
      if (e.key === 'Tab') {
        const elements = [...menuRef.current.querySelectorAll('button, [tabindex="0"]')].filter(el => el.offsetParent !== null);
        if (e.shiftKey && document.activeElement === elements[0]) { e.preventDefault(); elements.at(-1)?.focus(); }
        if (!e.shiftKey && document.activeElement === elements.at(-1)) { e.preventDefault(); elements[0]?.focus(); }
      }
    };
    document.addEventListener('keydown',key);
    return () => { document.removeEventListener('keydown',key); releaseScrollLock(); restoreFocusSafely(previous); };
  }, [mobileMenu]);
  useEffect(() => {
    if (!modal && !mobileMenu) syncBodyScrollLock();
  }, [bundle, view, modal, mobileMenu]);
  const scrollToFamily = () => { requestAnimationFrame(() => { syncBodyScrollLock(); if (window.innerWidth < 900) document.getElementById('family-title')?.scrollIntoView({ behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start' }); }); };
  const selectPerson = useCallback(id => {
    if (!bundle.data.people[id]) return;
    setHistory(h => h.ids[h.cursor] === id ? h : { ids:[...h.ids.slice(0,h.cursor + 1),id], cursor:h.cursor + 1 });
    setView('family'); setQuery(''); setParentFamily(''); setMobileMenu(false); scrollToFamily();
  }, [bundle.data]);
  const changeView = value => { setView(value); setMobileMenu(false); if (value !== 'people') setQuery(''); requestAnimationFrame(() => { syncBodyScrollLock(); window.scrollTo(0, 0); }); };
  const goHistory = delta => { setHistory(h => ({ ...h, cursor:Math.min(Math.max(h.cursor + delta,0),h.ids.length - 1) })); setParentFamily(''); scrollToFamily(); };
  const resetSelection = () => { selectPerson(bundle.isDemo ? DEMO_ROOT : bundle.data.order[0]); setToast('חזרנו לאדם הראשון באילן'); };
  const loadBundle = async next => {
    hydratedSavedRef.current = true;
    const result = { ...next }; delete result.type;
    let photosSavedError = '';
    let bundleSavedError = '';
    if (next.isDemo) {
      setActiveStoredFileId(null);
      result.id = 'demo';
    } else if (next.remembered) {
      const savedItem = await saveStoredFile(next);
      if (savedItem) {
        result.id = savedItem.id;
        result.remembered = true;
        await refreshSavedFiles();
        const photos = Object.entries(result.photos || {});
        if (photos.length) {
          try {
            await Promise.all(photos.map(([personId, personPhotos]) => savePersonPhotos(result.id, personId, personPhotos)));
            delete result.photos;
          } catch (error) {
            console.error('Failed to save imported family photos:', error);
            try { await deleteBundlePhotos(result.id); } catch (cleanupError) { console.error('Failed to clean up partial family photo import:', cleanupError); }
            photosSavedError = `האילן נשמר, אך לא ניתן לשמור את התמונות. הן זמינות עד סגירת העמוד. ${error.message}`;
          }
        }
      } else {
        result.remembered = false;
        bundleSavedError = 'הקובץ נפתח, אך לא ניתן לשמור אותו בדפדפן (זיכרון מלא). הוא זמין למפגש הנוכחי.';
      }
    } else if (result.id) {
      setActiveStoredFileId(result.id);
    }
    if (photosSavedError) result.photosSavedError = photosSavedError;
    replaceBundle(result); setHistory({ ids:[result.isDemo ? DEMO_ROOT : result.data.order[0]], cursor:0 }); setQuery(''); setParentFamily(''); setView('family'); setModal(null); setMobileMenu(false); forceUnlockBodyScroll(); requestAnimationFrame(() => { forceUnlockBodyScroll(); window.scrollTo(0, 0); });
    setPhotoRevision(revision => revision + 1);
    if (result.photosSavedError) setToast(result.photosSavedError);
    else if (bundleSavedError) setToast(bundleSavedError);
    else if (result.mediaStats?.unmatched) setToast(`האילן נפתח. ${number(result.mediaStats.matched)} תמונות שויכו; ${number(result.mediaStats.unmatched)} תמונות מקושרות לא נמצאו בין הקבצים שנבחרו.`);
    else if (result.mediaStats?.matched) setToast(`האילן נפתח עם ${number(result.mediaStats.matched)} תמונות מקושרות.`);
    else if (result.data.warnings.length) setToast(`האילן נפתח עם ${number(result.data.warnings.length)} הערות. אפשר לעיין בהן בפרטי הקובץ.`);
    else {
      setToast(result.isDemo ? 'נעים להכיר את משפחת לוין. כל הפרטים בדויים.' : `ברוכים הבאים! ${number(result.data.stats.people)} אנשים מחכים לכם באילן.`);
    }
    if (!(next.remembered && !result.remembered) && !result.isDemo) pushToBaobabShared(result);
  };

  const loadSavedFile = async (fileItem) => {
    const parsedData = await parseGedcomAsync(fileItem.raw);
    await loadBundle({
      id: fileItem.id,
      filename: fileItem.filename,
      raw: fileItem.raw,
      data: parsedData,
      encoding: fileItem.encoding || 'utf-8',
      encodingInfo: fileItem.encodingInfo,
      importedAt: fileItem.importedAt,
      isDemo: false,
      remembered: true
    });
  };
  const setPersonPhotos = async (personId, files) => {
    try {
      files.forEach(validatePhotoFile);
      if (!files.length) return;
      if (bundle.remembered) {
        try {
          const temporary = bundle.photos?.[personId];
          const pendingPhotos = temporary ? Array.isArray(temporary) ? temporary : [temporary] : [];
          await addPersonPhotos(bundle.id, personId, [...pendingPhotos, ...files]);
          setBundle(current => {
            const photos = { ...(current.photos || {}) };
            delete photos[personId];
            return { ...current, photos };
          });
          setToast('התמונות נשמרו במכשיר.');
        } catch (error) {
          console.error('Failed to save family photos:', error);
          setBundle(current => {
            const photos = { ...(current.photos || {}) };
            const currentPhotos = photos[personId] ? Array.isArray(photos[personId]) ? photos[personId] : [photos[personId]] : [];
            photos[personId] = [...currentPhotos, ...files];
            return { ...current, photos };
          });
          setToast(`לא ניתן לשמור את התמונות באחסון המקומי. הן זמינות עד סגירת העמוד. ${error.message}`);
        }
      } else {
        setBundle(current => {
          const photos = { ...(current.photos || {}) };
          const currentPhotos = photos[personId] ? Array.isArray(photos[personId]) ? photos[personId] : [photos[personId]] : [];
          photos[personId] = [...currentPhotos, ...files];
          return { ...current, photos };
        });
        setToast('התמונות נוספו למפגש הנוכחי בלבד.');
      }
      setPhotoRevision(revision => revision + 1);
    } catch (error) {
      setToast(error.message);
    }
  };
  const removePersonPhoto = async (personId, photoIndex) => {
    try {
      const storedPhotos = bundle.remembered ? await getPersonPhotos(bundle.id, personId) : [];
      if (photoIndex < storedPhotos.length) {
        await deletePersonPhoto(bundle.id, personId, photoIndex);
      }
      setBundle(current => {
        const photos = { ...(current.photos || {}) };
        const temporaryPhotos = photos[personId] ? Array.isArray(photos[personId]) ? [...photos[personId]] : [photos[personId]] : [];
        if (photoIndex >= storedPhotos.length) temporaryPhotos.splice(photoIndex - storedPhotos.length, 1);
        if (temporaryPhotos.length) photos[personId] = temporaryPhotos;
        else delete photos[personId];
        return { ...current, photos };
      });
      setPhotoRevision(revision => revision + 1);
      setToast('התמונה הוסרה מהמכשיר.');
    } catch (error) {
      console.error('Failed to remove family photo:', error);
      setToast(`לא ניתן להסיר את התמונה מהמכשיר. ${error.message}`);
    }
  };
  const downloadGedcom = () => {
    let raw = bundle.raw;
    if (/^1 CHAR .*$/m.test(raw)) raw = raw.replace(/^1 CHAR .*$/m,'1 CHAR UTF-8');
    else if (/^0 HEAD\s*$/m.test(raw)) raw = raw.replace(/^0 HEAD\s*$/m,'0 HEAD\n1 CHAR UTF-8');
    const url = URL.createObjectURL(new Blob([raw],{type:'text/plain;charset=utf-8'}));
    const a = document.createElement('a'); a.href = url; a.download = bundle.filename.replace(/\.(gedcom|txt)$/i,'.ged'); if (!/\.ged$/i.test(a.download)) a.download += '.ged'; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  const forget = async (fileIdToForget) => {
    try {
      const targetId = fileIdToForget || bundle.id;
      if (targetId && targetId !== 'demo') {
        await deleteBundlePhotos(targetId);
        clearSharedExportForBundle(targetId, savedFiles.find(file => file.id === targetId));
        const remaining = await deleteStoredFile(targetId);
        setSavedFiles(remaining);
        if (bundle.id === targetId) {
          if (remaining.length > 0) {
            const nextFile = remaining[0];
            await loadBundle({
              id: nextFile.id,
              filename: nextFile.filename,
              raw: nextFile.raw,
              data: await parseGedcomAsync(nextFile.raw),
              encoding: nextFile.encoding || 'utf-8',
              encodingInfo: nextFile.encodingInfo,
              importedAt: nextFile.importedAt,
              isDemo: false,
              remembered: true
            });
          } else {
            await loadBundle(demoBundle());
          }
        }
        setToast('הקובץ השמור נמחק מהמכשיר.');
      } else {
        setBundle(b => ({...b, remembered: false}));
        setToast('העותק השמור נמחק מהמכשיר. האילן פתוח עד סגירת העמוד.');
      }
    } catch (error) { console.error('Failed to remove saved tree data:', error); setToast(`לא ניתן למחוק את כל נתוני האילן מהמכשיר. ${error.message}`); }
  };
  const applyCloudSnapshot = async (snapshot,options={}) => {
    const allowed=()=>!options.shouldApply || options.shouldApply();
    const cancelled=()=>{const e=new Error('העדכון בוטל כדי לשמור על האילן המקומי.');e.name='AbortError';throw e;};
    if(!snapshot.raw){if(!allowed())cancelled();loadBundle(demoBundle());return;}
    const data=await parseGedcomAsync(snapshot.raw);
    if(!allowed())cancelled();
    loadBundle({data,raw:snapshot.raw,filename:snapshot.filename,encoding:snapshot.encoding||'utf-8',isDemo:false,remembered:false,fromCloud:true,importMethod:'direct',importedAt:new Date().toISOString()});
    if(snapshot.selectedId&&Object.hasOwn(data.people,snapshot.selectedId))setHistory({ids:[snapshot.selectedId],cursor:0});
  };
  const clearCloudView = () => {
    try {
      if (bundle.id && bundle.id !== 'demo') {
        deleteStoredFile(bundle.id).then(setSavedFiles).catch(() => {});
        deleteBundlePhotos(bundle.id).catch(() => {});
      }
      if (loadSharedExport()?.source === 'anafim') {
        clearSharedExport();
      }
    } catch {}
    const demo=demoBundle();replaceBundle(demo);setHistory({ids:[DEMO_ROOT],cursor:0});setView('family');setQuery('');setParentFamily('');setModal(null);setMobileMenu(false);forceUnlockBodyScroll();
  };
  const navItems = [{id:'family',icon:Network},{id:'people',icon:UsersRound},{id:'file',icon:FileText}];
  return (
    <PersonPhotoContext.Provider value={photoContext}>
    <div className="app-shell">
      <a href="#main-content" className="skip-link">{lang==='he'?'דילוג לתוכן':'Skip to content'}</a>
      {mobileMenu && <div className="sidebar-backdrop" onClick={() => setMobileMenu(false)}/>}
      <aside ref={menuRef} id="main-sidebar" className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`} aria-label={t('nav.mainMenu')}>
        <div className="sidebar-top">
          <button className="brand-button" onClick={() => changeView('family')} aria-label={t('brand.homeAria')}><Brand/></button>
          <LangToggle />
          <button className="icon-button sidebar-close" onClick={() => setMobileMenu(false)} aria-label={t('nav.closeMenu')}><X size={20}/></button>
        </div>
        <button className="button button-primary sidebar-upload" onClick={() => { setMobileMenu(false); setModal('upload'); }}>
          <Upload size={18}/><span>{t('nav.upload')}</span><span className="upload-plus">+</span>
        </button>
        <div className="nav-label">{t('nav.story')}</div>
        <nav className="main-nav">
          {navItems.map(({id,icon:Icon}) => (
            <button className={`nav-item ${view === id ? 'active' : ''}`} key={id} onClick={() => changeView(id)} aria-current={view === id ? 'page' : undefined}>
              <Icon size={19}/><span>{viewNames[id]}</span>
              {id === 'people' ? <span className="nav-count">{number(bundle.data.stats.people)}</span> : view === id ? <span className="active-nav-dot"/> : null}
            </button>
          ))}
          <SidebarToolsMenu bundle={bundle} onDownload={downloadGedcom} onToast={setToast} closeMobileMenu={() => setMobileMenu(false)} />
        </nav>
        <div className="sidebar-separator"/>
        <button className="nav-item subtle-nav" onClick={() => { setMobileMenu(false); setModal('help'); }}>
          <HelpCircle size={19}/><span>{t('help.intro')}</span><ArrowUpLeft size={14}/>
        </button>
        <div className="sidebar-spacer"/>
        <section className="fx-recents" aria-label="אנשים שביקרתם באילן">
          <div className="fx-recents-heading"><Clock3 size={13}/><span>לאחרונה באילן</span></div>
          {[...new Set(history.ids.slice(0,history.cursor+1).reverse())].slice(0,3).map(id=>bundle.data.people[id]).filter(Boolean).map(p=>(
            <button key={p.id} className="fx-visited-person" onClick={()=>selectPerson(p.id)}>
              <Avatar person={p} size="sm"/>
              <span><strong dir="auto">{p.name}</strong><small>{lifeLabel(p)}</small></span>
              {p.id === person.id ? <i className="fx-visited-dot"/> : <ChevronLeft size={12}/>}
            </button>
          ))}
        </section>
        <div className="sidebar-file" onClick={() => changeView('file')} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); changeView('file'); } }}>
          <span className="sidebar-file-icon"><FileText size={21}/></span>
          <div><strong title={demoSurname}>{demoSurname}</strong><span>{bundle.isDemo ? 'אילן לדוגמה' : 'הקובץ שלכם'}<i/> {number(bundle.data.stats.generations)} דורות</span></div>
          <ChevronLeft size={15}/>
        </div>
        <div className="sidebar-privacy"><ShieldCheck size={14}/><span>{t('nav.privacyLine')}</span></div>
        <div className="sidebar-cloud sidebar-cloud-secondary">
          <Suspense fallback={null}>
          <CloudAccess
            Dialog={Dialog}
            bundle={bundle}
            selectedId={person.id}
            onApplySnapshot={applyCloudSnapshot}
            onClear={clearCloudView}
            onClearUndo={clearUndo}
            onUpload={() => { setMobileMenu(false); setModal('upload'); }}
            isModalOpen={!!modal}
            openSignal={cloudOpenSignal}
            onDialogOpen={() => { setMobileMenu(false); setModal(current => current === 'upload' ? null : current); }}
            onToast={setToast}
            onStatusChange={setCloudStatus}
          />
          </Suspense>
        </div>
      </aside>
      <main className="main-content" id="main-content">
        <header className="topbar">
          <div className="desktop-breadcrumb"><span>סביבת העבודה</span><ChevronLeft size={14}/><strong>{viewNames[view]}</strong></div>
          <div className="mobile-brand">
            <button className="icon-button" onClick={() => setMobileMenu(true)} aria-expanded={mobileMenu} aria-controls="main-sidebar" aria-label={t('nav.openMenu')}><Menu size={22}/></button>
            <Brand compact/>
          </div>
          <div className="topbar-left">
            <button
              type="button"
              className={`topbar-cloud-btn ${cloudStatus.unlocked ? 'is-unlocked' : ''} ${cloudStatus.needsAction ? 'is-alert' : ''} ${cloudStatus.connected && !cloudStatus.unlocked ? 'is-locked' : ''}`}
              onClick={() => setCloudOpenSignal(n => n + 1)}
              aria-label={`${t('cloud.vault')} — ${cloudStatus.label}`}
            >
              {cloudStatus.needsAction ? <AlertTriangle size={14}/> : cloudStatus.unlocked ? <ShieldCheck size={14}/> : cloudStatus.connected ? <LockKeyhole size={14}/> : <Cloud size={14}/>}
              <span>{cloudStatus.needsAction ? 'בדיקה' : cloudStatus.unlocked ? t('cloud.vault') : cloudStatus.connected ? t('cloud.locked') : t('cloud.vault')}</span>
            </button>
            <button className={`demo-badge ${!bundle.isDemo ? 'real-data-badge' : ''}`} onClick={() => changeView('file')}>
              <span/>{bundle.isDemo ? 'מציגים משפחה לדוגמה' : bundle.remembered ? 'נשמר במכשיר הזה' : 'הקובץ שלכם, באופן פרטי'}<ChevronDown size={12}/>
            </button>
            <span className="topbar-divider"/>
            <button className="icon-button help-top" onClick={() => setModal('help')} aria-label={t('nav.help')}><HelpCircle size={20}/></button>
          </div>
        </header>
        <div className="page-content">
          {cloudStatus.connected && (!cloudStatus.unlocked || cloudStatus.needsAction) && cloudStatus.phase !== 'loading' && view !== 'file' && (
            <div className={`mobile-vault-banner ${cloudStatus.needsAction ? 'is-alert' : ''}`} role="region" aria-label={t('cloud.vault')}>
              <span className="mobile-vault-banner-icon">
                {cloudStatus.needsAction ? <AlertTriangle size={17} /> : <LockKeyhole size={17} />}
              </span>
              <div className="mobile-vault-banner-copy">
                <strong>{cloudStatus.needsAction ? cloudStatus.label : 'הכספת שלכם נעולה'}</strong>
                <span>{cloudStatus.needsAction ? 'בחרו איזו גרסה להמשיך כדי לשמור על הסנכרון' : 'פתחו את הכספת לטעינה וסנכרון של האילן'}</span>
              </div>
              <button type="button" className="mobile-vault-banner-btn" onClick={() => setCloudOpenSignal(n => n + 1)}>
                {cloudStatus.needsAction ? 'בדיקה' : 'פתיחה'}
                <ChevronLeft size={14} />
              </button>
            </div>
          )}
          <section className="page-intro">
            <div>
              <div className="intro-eyebrow"><span className="eyebrow-line"/>{view === 'family' ? 'שורשים. אנשים. סיפורים.' : view === 'people' ? 'הסיפור הוא האנשים' : 'מקום אחד לכל הענפים'}</div>
              <h1>{view === 'family' ? <>המשפחה שלכם, <em>בתמונה אחת.</em></> : view === 'people' ? <>פנים רבות. <em>משפחה אחת.</em></> : <>כל סיפור <em>מתחיל בחיבור.</em></>}</h1>
              <p>{view === 'family' ? 'אנשים, מקומות וזיכרונות — הסיפור המשפחתי במבט קרוב.' : view === 'people' ? 'חפשו שם מוכר, או גלו סיפור שעוד לא הכרתם.' : 'כל המידע על האילן שלכם, והדרך שבה אנחנו שומרים עליו.'}</p>
            </div>
            <div className="intro-stats" aria-label="נתוני האילן">
              {[[bundle.data.stats.people,'אנשים'],[bundle.data.stats.families,'משפחות'],[bundle.data.stats.generations,'דורות']].map(([n,label]) => (
                <div key={label}><strong>{number(n)}</strong><span>{label}</span></div>
              ))}
            </div>
          </section>
          {view !== 'file' && <SearchBar data={bundle.data} query={query} setQuery={setQuery} onSelect={selectPerson} onDirectory={() => changeView('people')}/>}
          {view === 'family' && (
            <div className="focus-breadcrumb">
              <button className="text-button" onClick={resetSelection} aria-label="חזרה לאדם הראשון באילן"><Home size={14}/><span>{demoSurname}</span></button>
              <ChevronLeft size={12}/><span>{person.name}</span>
              {!bundle.isDemo && <span className="source-file-label"><ShieldCheck size={12}/>GEDCOM · פענוח מקומי</span>}
            </div>
          )}
          {view === 'family' ? (
            <FamilyView
              data={bundle.data}
              person={person}
              bundle={bundle}
              onSelect={selectPerson}
              parentFamily={parentFamily}
              onOpenChart={() => setModal('chart')}
              setParentFamily={setParentFamily}
              history={history}
              onHistory={goHistory}
              onHelp={() => setModal('help')}
              onApplyUpdate={handleApplyAiUpdate}
              onUndoEdit={handleUndoEdit}
              onSetPersonPhoto={setPersonPhotos}
              onRemovePersonPhoto={removePersonPhoto}
              canUndo={canUndo}
              aiSupported={aiSupported}
              devMode={devMode}
              setDevMode={setDevMode}
            />
          ) : view === 'people' ? (
            <PeopleView data={bundle.data} query={query} setQuery={setQuery} onSelect={selectPerson}/>
          ) : (
            <FileView bundle={bundle} savedFiles={savedFiles} onUpload={() => setModal('upload')} onDownload={downloadGedcom} onDemo={() => loadBundle(demoBundle())} onForget={forget} onLoadSaved={loadSavedFile} onSelectPerson={selectPerson} onToast={setToast} cloudStatus={cloudStatus} onOpenCloud={() => setCloudOpenSignal(n => n + 1)}/>
          )}
          <footer className="workspace-footer">
            <span><Sprout size={15}/>לכל משפחה יש דרך. לכל אדם יש מקום.</span>
            <span><ShieldCheck size={13}/>פענוח הנתונים מתבצע במכשיר שלכם</span>
          </footer>
        </div>
      </main>
      <nav className="mobile-bottom-nav" aria-label="ניווט מהיר">
        <button className={view === 'family' ? 'selected' : ''} onClick={() => changeView('family')}><Network size={21}/><span>{t('nav.familyShort')}</span></button>
        <button className={view === 'people' ? 'selected' : ''} onClick={() => changeView('people')}><UsersRound size={21}/><span>{t('nav.people')}</span></button>
        <button className="mobile-upload" onClick={() => setModal('upload')}><span><Upload size={20}/></span><span>{t('nav.upload')}</span></button>
        <button className={view === 'file' ? 'selected' : ''} onClick={() => changeView('file')}><FileText size={21}/><span>{t('nav.file')}</span></button>
      </nav>
      {modal === 'chart' && <PedigreeDialog Dialog={Dialog} data={bundle.data} person={person} parentFamily={parentFamily} onClose={() => setModal(null)}/>}
      {modal === 'upload' && <UploadDialog onClose={() => setModal(null)} onImport={loadBundle} onDemo={() => loadBundle(demoBundle())} cloudStatus={cloudStatus} onOpenCloud={() => { setModal(null); setCloudOpenSignal(n => n + 1); }}/>}
      {modal === 'tools' && <ToolsDialog onClose={() => setModal(null)} bundle={bundle} onToast={setToast} />}
      {modal === 'help' && <HelpDialog onClose={() => setModal(null)} onUpload={() => setModal('upload')} onDownload={downloadGedcom} installPrompt={installPrompt} onInstall={handleInstallClick}/>}
      {toast && <div className="toast" role="status"><span className="toast-icon"><Check size={17}/></span><span>{toast}</span><button onClick={() => setToast('')} aria-label="סגירת הודעה"><X size={16}/></button></div>}
      <div className="print-footer">ענפים · {demoSurname} · {new Date().toLocaleDateString('he-IL')} · {bundle.isDemo ? 'נתוני הדגמה בדויים' : 'מידע פרטי מתוך קובץ GEDCOM'}</div>
    </div>
    </PersonPhotoContext.Provider>
  );
}
