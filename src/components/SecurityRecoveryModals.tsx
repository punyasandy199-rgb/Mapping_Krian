import React, { useEffect, useRef, useState } from 'react';
import { PalletRecord, SuratJalanRecord } from '../types/warehouse';
import {
  PalletRecoverySnapshot,
  PalletRecoverySnapshotMeta,
  listPalletRecoverySnapshotsCloud,
  loadPalletRecoverySnapshotRecordsCloud
} from '../services/firebase';
import {
  parseCsvToMatrix,
  parsePalletRecordsFromSheetValues
} from '../services/googleSheets';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  FileSpreadsheet,
  HardDrive,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X
} from 'lucide-react';

// Silent confirmation code — never rendered, hinted, or surfaced in UI
const SILENT_CONFIRM_CODE = '321';

export function verifySilentConfirmCode(input: string): boolean {
  return input.trim() === SILENT_CONFIRM_CODE;
}

export interface PendingDeletePrompt {
  title: string;
  description: string;
  confirmLabel?: string;
}

interface DeletePasswordModalProps {
  prompt: PendingDeletePrompt | null;
  onCancel: () => void;
  onConfirmSuccess: () => Promise<void> | void;
}

export const DeletePasswordModal: React.FC<DeletePasswordModalProps> = ({
  prompt,
  onCancel,
  onConfirmSuccess
}) => {
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (prompt) {
      setPassword('');
      setErrorMsg(null);
      setIsProcessing(false);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [prompt]);

  useEffect(() => {
    if (!prompt) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [prompt, isProcessing, onCancel]);

  if (!prompt) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing) return;

    if (!verifySilentConfirmCode(password)) {
      setErrorMsg('Password tidak sesuai.');
      setPassword('');
      inputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setIsProcessing(true);
    try {
      await onConfirmSuccess();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isProcessing) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              {prompt.title}
            </h3>
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {prompt.description}
          </p>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
              Password Konfirmasi
            </label>
            <input
              ref={inputRef}
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Masukkan password"
              disabled={isProcessing}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            {errorMsg && (
              <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isProcessing}
              onClick={onCancel}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isProcessing || !password.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white shadow-xs transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isProcessing ? 'Memproses...' : prompt.confirmLabel || 'Hapus Data'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface HiddenRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentRecords: PalletRecord[];
  suratJalanHistory?: SuratJalanRecord[];
  localSnapshots: PalletRecoverySnapshot[];
  onRestoreSnapshot: (records: PalletRecord[], mode: 'merge' | 'replace') => Promise<void>;
  onCreateManualSnapshot: () => Promise<void>;
  onPullFromGoogleSheets?: () => Promise<{ count: number; tabTitle: string }>;
  onSyncToGoogleSheets?: () => Promise<void>;
}

function formatSnapshotDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return iso;
  }
}

export const HiddenRecoveryModal: React.FC<HiddenRecoveryModalProps> = ({
  isOpen,
  onClose,
  currentRecords,
  suratJalanHistory = [],
  localSnapshots,
  onRestoreSnapshot,
  onCreateManualSnapshot,
  onPullFromGoogleSheets,
  onSyncToGoogleSheets
}) => {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [passInput, setPassInput] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [cloudSnapshots, setCloudSnapshots] = useState<PalletRecoverySnapshotMeta[]>([]);
  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setIsUnlocked(false);
      setPassInput('');
      setPassError(null);
      setStatusNotice(null);
      const timer = window.setTimeout(() => passRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  const refreshCloudSnapshots = async () => {
    setIsLoadingCloud(true);
    try {
      const list = await listPalletRecoverySnapshotsCloud();
      setCloudSnapshots(list);
    } finally {
      setIsLoadingCloud(false);
    }
  };

  useEffect(() => {
    if (isOpen && isUnlocked) {
      refreshCloudSnapshots();
    }
  }, [isOpen, isUnlocked]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeActionId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, activeActionId, onClose]);

  if (!isOpen) return null;

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifySilentConfirmCode(passInput)) {
      setPassError('Password tidak sesuai.');
      setPassInput('');
      passRef.current?.focus();
      return;
    }
    setPassError(null);
    setIsUnlocked(true);
  };

  const allSnapshots: Array<{
    key: string;
    meta: PalletRecoverySnapshotMeta;
    localRecords?: PalletRecord[];
  }> = [
    ...cloudSnapshots.map((meta) => ({
      key: `cloud-${meta.id}`,
      meta
    })),
    ...localSnapshots.map((snap) => ({
      key: `local-${snap.id}`,
      meta: snap,
      localRecords: snap.records
    }))
  ].sort((a, b) => new Date(b.meta.savedAt).getTime() - new Date(a.meta.savedAt).getTime());

  const handleRestoreItem = async (
    item: { key: string; meta: PalletRecoverySnapshotMeta; localRecords?: PalletRecord[] },
    mode: 'merge' | 'replace'
  ) => {
    setActiveActionId(`${item.key}-${mode}`);
    setStatusNotice(null);
    try {
      const targetRecords =
        item.meta.source === 'local'
          ? item.localRecords || []
          : await loadPalletRecoverySnapshotRecordsCloud(item.meta);

      if (!targetRecords || targetRecords.length === 0) {
        setStatusNotice({
          type: 'error',
          text: 'Snapshot tidak berisi data pallet yang dapat dipulihkan.'
        });
        return;
      }

      await onRestoreSnapshot(targetRecords, mode);
      setStatusNotice({
        type: 'success',
        text: `Berhasil memulihkan ${targetRecords.length} data pallet (${
          mode === 'replace' ? 'Timpa Penuh' : 'Gabung Data'
        }) ke aplikasi dan Cloud.`
      });
    } catch (err) {
      console.error('Failed to restore recovery snapshot:', err);
      setStatusNotice({
        type: 'error',
        text: 'Gagal memulihkan snapshot. Silakan coba lagi.'
      });
    } finally {
      setActiveActionId(null);
    }
  };

  const handleDownloadSnapshotJson = async (item: {
    key: string;
    meta: PalletRecoverySnapshotMeta;
    localRecords?: PalletRecord[];
  }) => {
    setActiveActionId(`${item.key}-dl`);
    try {
      const targetRecords =
        item.meta.source === 'local'
          ? item.localRecords || []
          : await loadPalletRecoverySnapshotRecordsCloud(item.meta);

      if (!targetRecords || targetRecords.length === 0) return;

      const payload = {
        appName: 'PalletTrack Recovery Snapshot',
        version: '1.0',
        exportedAt: item.meta.savedAt,
        reason: item.meta.reason,
        masterItems: [],
        records: targetRecords
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pallet_recovery_${item.meta.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setActiveActionId(null);
    }
  };

  const handleJsonUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusNotice(null);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        const recs: PalletRecord[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.records)
          ? parsed.records
          : [];
        const valid = recs.filter((r) => r && r.id && r.barcodeNumber);
        if (valid.length === 0) {
          setStatusNotice({
            type: 'error',
            text: 'File JSON tidak memuat data pallet yang valid.'
          });
          return;
        }
        await onRestoreSnapshot(valid, 'merge');
        setStatusNotice({
          type: 'success',
          text: `Berhasil memulihkan ${valid.length} data pallet dari file JSON ke Cloud.`
        });
      } catch {
        setStatusNotice({
          type: 'error',
          text: 'Format file JSON tidak valid.'
        });
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusNotice(null);
    setActiveActionId('csv-upload');

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const text = String(ev.target?.result || '');
        const matrix = parseCsvToMatrix(text);
        const parsedRecords = parsePalletRecordsFromSheetValues(matrix, suratJalanHistory);
        if (parsedRecords.length === 0) {
          setStatusNotice({
            type: 'error',
            text: 'File CSV tidak berisi baris data pallet yang valid.'
          });
          return;
        }
        await onRestoreSnapshot(parsedRecords, 'merge');
        setStatusNotice({
          type: 'success',
          text: `Berhasil memulihkan ${parsedRecords.length} data pallet dari file CSV ke aplikasi & Cloud. Klik "Sinkronkan ke Spreadsheet" bila ingin menyamakan isi Google Sheets.`
        });
      } catch (err) {
        console.error('CSV recovery error:', err);
        setStatusNotice({
          type: 'error',
          text: 'Gagal membaca file CSV. Pastikan file diunduh dari tab Data GBJ Google Sheets (.csv).'
        });
      } finally {
        setActiveActionId(null);
        if (csvInputRef.current) csvInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handlePullSheetsClick = async () => {
    if (!onPullFromGoogleSheets) return;
    setActiveActionId('pull-sheets');
    setStatusNotice(null);
    try {
      const res = await onPullFromGoogleSheets();
      if (res.count === 0) {
        setStatusNotice({
          type: 'error',
          text: `Tab "${res.tabTitle}" di Google Sheets saat ini kosong. Pulihkan dulu Histori Versi di Google Sheets (File → Histori versi → Lihat histori versi), lalu klik tombol ini lagi.`
        });
      } else {
        setStatusNotice({
          type: 'success',
          text: `Berhasil menarik & memulihkan ${res.count} data pallet dari tab "${res.tabTitle}" Google Sheets ke aplikasi dan Cloud.`
        });
      }
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menarik data dari Google Sheets. Pastikan koneksi Google Sheets sudah aktif.'
      });
    } finally {
      setActiveActionId(null);
    }
  };

  const handleSyncBackSheetsClick = async () => {
    if (!onSyncToGoogleSheets) return;
    setActiveActionId('push-sheets');
    setStatusNotice(null);
    try {
      await onSyncToGoogleSheets();
      setStatusNotice({
        type: 'success',
        text: `Data pallet aktif (${currentRecords.length} pallet) berhasil disinkronkan ulang ke Google Sheets.`
      });
    } catch (err) {
      setStatusNotice({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyinkronkan ulang data ke Google Sheets.'
      });
    } finally {
      setActiveActionId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-xs no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-950 dark:text-white">
                Pemulihan Snapshot Data Pallet
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Data aktif saat ini: <strong className="font-mono">{currentRecords.length}</strong> pallet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isUnlocked ? (
          <form onSubmit={handleUnlock} className="p-6 space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Masukkan password otorisasi untuk membuka daftar snapshot pemulihan data pallet.
            </p>
            <div>
              <input
                ref={passRef}
                type="password"
                autoComplete="off"
                value={passInput}
                onChange={(e) => {
                  setPassInput(e.target.value);
                  if (passError) setPassError(null);
                }}
                placeholder="Masukkan password"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {passError && (
                <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{passError}</span>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!passInput.trim()}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer"
              >
                Buka Panel
              </button>
            </div>
          </form>
        ) : (
          <div className="p-5 overflow-y-auto space-y-4">
            {statusNotice && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                  statusNotice.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                {statusNotice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{statusNotice.text}</span>
              </div>
            )}

            {/* Action bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Riwayat Snapshot Otomatis ({allSnapshots.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {currentRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveActionId('manual-save');
                      try {
                        await onCreateManualSnapshot();
                        await refreshCloudSnapshots();
                        setStatusNotice({
                          type: 'success',
                          text: `Snapshot cadangan (${currentRecords.length} pallet) berhasil disimpan.`
                        });
                      } finally {
                        setActiveActionId(null);
                      }
                    }}
                    disabled={activeActionId === 'manual-save'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>Simpan Snapshot Sekarang</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={refreshCloudSnapshots}
                  disabled={isLoadingCloud}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCloud ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>
              </div>
            </div>

            {/* Snapshot list */}
            {allSnapshots.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1.5">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Belum ada snapshot otomatis tersimpan di perangkat ini atau Cloud.
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Snapshot otomatis akan mulai terekam saat ada data pallet aktif tersimpan atau sebelum penghapusan dilakukan. Jika Anda memiliki file backup JSON, pulihkan melalui tombol di bawah.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {allSnapshots.map((item) => {
                  const isBusy = activeActionId?.startsWith(item.key);
                  return (
                    <div
                      key={item.key}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {item.meta.reason}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              item.meta.source === 'cloud'
                                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                                : 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {item.meta.source === 'cloud' ? (
                              <Cloud className="w-2.5 h-2.5" />
                            ) : (
                              <HardDrive className="w-2.5 h-2.5" />
                            )}
                            {item.meta.source === 'cloud' ? 'Cloud' : 'Lokal'}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {formatSnapshotDate(item.meta.savedAt)} ·{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {item.meta.recordCount} pallet
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(activeActionId)}
                          onClick={() => handleRestoreItem(item, 'merge')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
                          title="Gabungkan data snapshot ke data saat ini"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{isBusy ? 'Memulihkan...' : 'Pulihkan (Gabung)'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(activeActionId)}
                          onClick={() => handleRestoreItem(item, 'replace')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
                          title="Kembalikan persis seperti saat snapshot disimpan"
                        >
                          <span>Timpa Penuh</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(activeActionId)}
                          onClick={() => handleDownloadSnapshotJson(item)}
                          className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                          title="Unduh snapshot ke file JSON"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pulihkan dari Google Sheets / CSV & Sinkron Ulang */}
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Pemulihan via Google Sheets / File CSV</span>
              </div>
              <p className="text-[11px] leading-relaxed text-emerald-800/90 dark:text-emerald-300/90">
                Buka Google Sheets <strong>Data GBJ (new)</strong> → klik{' '}
                <strong>File → Histori versi → Lihat histori versi</strong> → pilih versi sebelum
                terhapus lalu klik <strong>Pulihkan versi ini</strong>. Setelah spreadsheet kembali,
                klik tombol di bawah untuk menarik seluruh data pallet kembali ke aplikasi &amp; Cloud.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {onPullFromGoogleSheets && (
                  <button
                    type="button"
                    disabled={Boolean(activeActionId)}
                    onClick={handlePullSheetsClick}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white shadow-xs transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {activeActionId === 'pull-sheets'
                        ? 'Menarik dari Sheets...'
                        : 'Tarik & Pulihkan dari Google Sheets'}
                    </span>
                  </button>
                )}

                <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-slate-800 transition-colors cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {activeActionId === 'csv-upload' ? 'Memproses CSV...' : 'Impor CSV (Data GBJ)'}
                  </span>
                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv,.tsv,.txt"
                    onChange={handleCsvUpload}
                    className="hidden"
                  />
                </label>

                {onSyncToGoogleSheets && currentRecords.length > 0 && (
                  <button
                    type="button"
                    disabled={Boolean(activeActionId)}
                    onClick={handleSyncBackSheetsClick}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        activeActionId === 'push-sheets' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Sinkronkan ke Spreadsheet</span>
                  </button>
                )}
              </div>
            </div>

            {/* Quick JSON import fallback */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Punya file backup <code className="font-mono">.json</code>? Unggah langsung di sini:
              </div>
              <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>Impor Backup JSON</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleJsonUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
