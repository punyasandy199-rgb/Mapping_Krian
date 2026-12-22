import React, { useState, useEffect, useMemo } from 'react';
import {
  MasterWarehouse,
  RackDefinition,
  DEFAULT_SJA3_RACK_DEFINITIONS,
  getRackDefinitionsForWarehouse,
  getRackRowLetters,
  getRackSlotCodes,
  createDefaultRackDefinition
} from '../types/warehouse';
import {
  X,
  Plus,
  Trash2,
  RotateCcw,
  Layers,
  Copy,
  AlertCircle,
  Check
} from 'lucide-react';

interface Sja3RackSettingsModalProps {
  isOpen: boolean;
  warehouse: MasterWarehouse | null | undefined;
  onClose: () => void;
  onSave: (updatedWarehouse: MasterWarehouse) => void;
}

interface RackLevelDraft {
  level: number;
  maxPallets: string;
}

interface RackDraft {
  code: string;
  rowCount: string;
  keterangan: string;
  levels: RackLevelDraft[];
}

const parsePositiveInt = (raw: string, max: number): number | null => {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > max) return null;
  return parsed;
};

const toDraft = (rack: RackDefinition): RackDraft => ({
  code: rack.code,
  rowCount: String(rack.rowCount),
  keterangan: rack.keterangan || '',
  levels: rack.levels.map((lv, idx) => ({
    level: idx + 1,
    maxPallets: String(lv.maxPallets)
  }))
});

export const Sja3RackSettingsModal: React.FC<Sja3RackSettingsModalProps> = ({
  isOpen,
  warehouse,
  onClose,
  onSave
}) => {
  const [racks, setRacks] = useState<RackDraft[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [newRackCode, setNewRackCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!isOpen || !warehouse) return;
    const initial = getRackDefinitionsForWarehouse(warehouse);
    setRacks(
      initial.length > 0
        ? initial.map(toDraft)
        : DEFAULT_SJA3_RACK_DEFINITIONS.map(toDraft)
    );
    setSelectedIndex(0);
    setNewRackCode('');
    setErrorMsg(null);
    setNoticeMsg(null);
    setConfirmDeleteIdx(null);
    setConfirmReset(false);
  }, [isOpen, warehouse?.id]);

  const activeRack = racks[selectedIndex] || racks[0] || null;

  const totalSummary = useMemo(() => {
    let totalSlots = 0;
    let totalCapacity = 0;
    racks.forEach((r) => {
      const parsedRows = parsePositiveInt(r.rowCount, 52) ?? 0;
      const levelCapSum = r.levels.reduce(
        (s, lv) => s + (parsePositiveInt(lv.maxPallets, 100) ?? 0),
        0
      );
      totalSlots += parsedRows * r.levels.length;
      totalCapacity += parsedRows * levelCapSum;
    });
    return { rackCount: racks.length, totalSlots, totalCapacity };
  }, [racks]);

  const activeRackPreview = useMemo(() => {
    if (!activeRack) {
      return {
        parsedRows: null as number | null,
        rowLetters: [] as string[],
        slotCodes: [] as string[],
        capacity: 0
      };
    }
    const parsedRows = parsePositiveInt(activeRack.rowCount, 52);
    if (parsedRows === null) {
      return {
        parsedRows: null,
        rowLetters: [] as string[],
        slotCodes: [] as string[],
        capacity: 0
      };
    }
    const rowLetters = getRackRowLetters(parsedRows);
    const previewDef: RackDefinition = {
      code: activeRack.code || '?',
      rowCount: parsedRows,
      levels: activeRack.levels.map((lv, idx) => ({
        level: idx + 1,
        maxPallets: parsePositiveInt(lv.maxPallets, 100) ?? 0
      }))
    };
    const slotCodes = getRackSlotCodes(previewDef);
    const levelCapSum = previewDef.levels.reduce((s, lv) => s + lv.maxPallets, 0);
    return {
      parsedRows,
      rowLetters,
      slotCodes,
      capacity: parsedRows * levelCapSum
    };
  }, [activeRack]);

  if (!isOpen || !warehouse) return null;

  const showTempNotice = (msg: string) => {
    setNoticeMsg(msg);
    setTimeout(() => setNoticeMsg(null), 2600);
  };

  const updateActiveRack = (updater: (rack: RackDraft) => RackDraft) => {
    setRacks((prev) =>
      prev.map((r, idx) => (idx === selectedIndex ? updater(r) : r))
    );
    setErrorMsg(null);
  };

  const handleRenameRackCode = (raw: string) => {
    const cleaned = raw.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
    updateActiveRack((r) => ({ ...r, code: cleaned }));
  };

  const handleRowCountChange = (raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 2);
    updateActiveRack((r) => ({ ...r, rowCount: digitsOnly }));
  };

  const handleAddLevel = () => {
    updateActiveRack((r) => {
      const maxLevel = r.levels.reduce((m, l) => Math.max(m, l.level), 0);
      const lastValidCap = parsePositiveInt(
        r.levels[r.levels.length - 1]?.maxPallets || '',
        100
      );
      return {
        ...r,
        levels: [
          ...r.levels,
          { level: maxLevel + 1, maxPallets: String(lastValidCap ?? 7) }
        ]
      };
    });
  };

  const handleRemoveLevel = (levelIdx: number) => {
    if (!activeRack || activeRack.levels.length <= 1) return;
    updateActiveRack((r) => {
      const filtered = r.levels.filter((_, idx) => idx !== levelIdx);
      const renumbered = filtered.map((lv, idx) => ({ ...lv, level: idx + 1 }));
      return { ...r, levels: renumbered };
    });
  };

  const handleLevelMaxPalletsChange = (levelIdx: number, raw: string) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, 3);
    updateActiveRack((r) => ({
      ...r,
      levels: r.levels.map((lv, idx) =>
        idx === levelIdx ? { ...lv, maxPallets: digitsOnly } : lv
      )
    }));
  };

  const handleApplyLevel1CapToRack = () => {
    if (!activeRack || activeRack.levels.length === 0) return;
    const cap1 = parsePositiveInt(activeRack.levels[0].maxPallets, 100);
    if (cap1 === null) {
      setErrorMsg('Isi Maks. Pallet pada Tingkat 1 (angka 1–100) terlebih dahulu.');
      return;
    }
    updateActiveRack((r) => ({
      ...r,
      levels: r.levels.map((lv) => ({ ...lv, maxPallets: String(cap1) }))
    }));
    showTempNotice(`Maks. ${cap1} pallet diterapkan ke semua tingkat di Rak ${activeRack.code}.`);
  };

  const handleApplyActiveStructureToAllRacks = () => {
    if (!activeRack) return;
    const parsedRows = parsePositiveInt(activeRack.rowCount, 52);
    if (parsedRows === null) {
      setErrorMsg(`Jumlah baris Rak ${activeRack.code || '?'} harus angka antara 1 sampai 52.`);
      return;
    }
    for (let i = 0; i < activeRack.levels.length; i++) {
      const cap = parsePositiveInt(activeRack.levels[i].maxPallets, 100);
      if (cap === null) {
        setErrorMsg(`Maks. Pallet pada Tingkat ${i + 1} Rak ${activeRack.code || '?'} harus angka 1–100.`);
        return;
      }
    }
    const templateRowCount = String(parsedRows);
    const templateLevels = activeRack.levels.map((lv, idx) => ({
      level: idx + 1,
      maxPallets: String(parsePositiveInt(lv.maxPallets, 100)!)
    }));
    setRacks((prev) =>
      prev.map((r) => ({
        ...r,
        rowCount: templateRowCount,
        levels: templateLevels.map((lv) => ({ ...lv }))
      }))
    );
    showTempNotice(
      `Struktur Rak ${activeRack.code} (${templateLevels.length} tingkat, ${parsedRows} baris) diterapkan ke seluruh rak.`
    );
  };

  const handleAddRack = () => {
    const cleaned = newRackCode.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
    if (!cleaned) {
      setErrorMsg('Masukkan kode huruf Rak baru (contoh: J, K, S).');
      return;
    }
    if (racks.some((r) => r.code.toUpperCase() === cleaned)) {
      setErrorMsg(`Rak "${cleaned}" sudah ada dalam daftar.`);
      return;
    }
    const baseLevels = activeRack ? activeRack.levels.length : 4;
    const baseRows = activeRack ? (parsePositiveInt(activeRack.rowCount, 52) ?? 10) : 10;
    const baseMax = activeRack?.levels?.[0]
      ? (parsePositiveInt(activeRack.levels[0].maxPallets, 100) ?? 7)
      : 7;
    const nextRack = toDraft(createDefaultRackDefinition(cleaned, baseLevels, baseRows, baseMax));
    setRacks((prev) => {
      const next = [...prev, nextRack];
      setSelectedIndex(next.length - 1);
      return next;
    });
    setNewRackCode('');
    setErrorMsg(null);
    showTempNotice(`Rak ${cleaned} ditambahkan.`);
  };

  const handleDeleteRack = (idx: number) => {
    if (racks.length <= 1) {
      setErrorMsg('Minimal harus terdapat 1 Rak.');
      return;
    }
    const removedCode = racks[idx]?.code;
    setRacks((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIndex((prev) => (prev >= idx ? Math.max(0, prev - 1) : prev));
    setConfirmDeleteIdx(null);
    showTempNotice(`Rak ${removedCode} dihapus.`);
  };

  const handleResetDefaults = () => {
    setRacks(DEFAULT_SJA3_RACK_DEFINITIONS.map(toDraft));
    setSelectedIndex(0);
    setConfirmReset(false);
    setErrorMsg(null);
    showTempNotice('Struktur dikembalikan ke default (Rak A–I, R · 4 tingkat · 10 baris a–j · maks 7 pallet).');
  };

  const handleSave = () => {
    const seen = new Set<string>();
    const sanitizedRacks: RackDefinition[] = [];

    for (let rIdx = 0; rIdx < racks.length; rIdx++) {
      const r = racks[rIdx];
      const code = (r.code || '').trim().toUpperCase();
      if (!code || !/^[A-Z]{1,4}$/.test(code)) {
        setSelectedIndex(rIdx);
        setErrorMsg('Setiap Rak wajib memiliki kode huruf (1–4 huruf, tanpa angka).');
        return;
      }
      if (seen.has(code)) {
        setSelectedIndex(rIdx);
        setErrorMsg(`Terdapat kode Rak duplikat: "${code}". Pastikan setiap kode unik.`);
        return;
      }
      seen.add(code);

      const parsedRows = parsePositiveInt(r.rowCount, 52);
      if (parsedRows === null) {
        setSelectedIndex(rIdx);
        setErrorMsg(`Jumlah baris Rak ${code} harus diisi angka antara 1 sampai 52.`);
        return;
      }

      if (!r.levels || r.levels.length === 0) {
        setSelectedIndex(rIdx);
        setErrorMsg(`Rak ${code} minimal harus memiliki 1 tingkat.`);
        return;
      }

      const sanitizedLevels = [];
      for (let lvIdx = 0; lvIdx < r.levels.length; lvIdx++) {
        const cap = parsePositiveInt(r.levels[lvIdx].maxPallets, 100);
        if (cap === null) {
          setSelectedIndex(rIdx);
          setErrorMsg(
            `Maks. Pallet pada Tingkat ${lvIdx + 1} Rak ${code} harus diisi angka antara 1 sampai 100.`
          );
          return;
        }
        sanitizedLevels.push({
          level: lvIdx + 1,
          maxPallets: cap
        });
      }

      sanitizedRacks.push({
        code,
        rowCount: parsedRows,
        keterangan: (r.keterangan || '').trim(),
        levels: sanitizedLevels
      });
    }

    const rackCodesLabel =
      sanitizedRacks.length > 3
        ? `${sanitizedRacks[0].code}–${sanitizedRacks[sanitizedRacks.length - 1].code}`
        : sanitizedRacks.map((r) => r.code).join(', ');

    onSave({
      ...warehouse,
      storageMode: 'rack',
      rackDefinitions: sanitizedRacks,
      subtitle: `Struktur Rak ${rackCodesLabel} · ${warehouse.locationGroup}`
    });
    onClose();
  };

  const isRowCountInvalid = activeRack
    ? parsePositiveInt(activeRack.rowCount, 52) === null
    : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan Struktur Rak Gudang"
    >
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Atur Struktur Rak · {warehouse.namaGudang}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {totalSummary.rackCount} Rak &middot; {totalSummary.totalSlots} total lokasi &middot; Kapasitas {totalSummary.totalCapacity.toLocaleString('id-ID')} pallet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Alerts */}
        {(errorMsg || noticeMsg) && (
          <div className="px-5 pt-3">
            {errorMsg && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            {noticeMsg && !errorMsg && (
              <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{noticeMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 min-h-0">
          {/* Left: Rack List */}
          <div className="md:col-span-4 flex flex-col min-h-0 bg-slate-50/60 dark:bg-slate-950/40">
            <div className="p-3 border-b border-slate-200 dark:border-slate-800">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Tambah Rak Baru (Huruf)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newRackCode}
                  onChange={(e) => setNewRackCode(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddRack();
                    }
                  }}
                  placeholder="cth: J, K, S"
                  className="flex-1 min-w-0 font-mono text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handleAddRack}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {racks.map((r, idx) => {
                const isSelected = idx === selectedIndex;
                const parsedRows = parsePositiveInt(r.rowCount, 52);
                const letters = parsedRows ? getRackRowLetters(parsedRows) : [];
                const rangeLabel =
                  letters.length > 0 ? `Baris ${letters[0]}–${letters[letters.length - 1]}` : 'Baris belum valid';
                const slotCount = (parsedRows ?? 0) * r.levels.length;
                return (
                  <div
                    key={`rack-item-${idx}`}
                    onClick={() => {
                      setSelectedIndex(idx);
                      setConfirmDeleteIdx(null);
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-400 dark:border-blue-700 text-blue-950 dark:text-blue-100'
                        : 'bg-white dark:bg-slate-900 border-transparent hover:border-slate-200 dark:hover:border-slate-700 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-sm">
                        Rak {r.code || '?'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {r.levels.length} tingkat &middot; {rangeLabel} &middot; {slotCount} lokasi
                      </div>
                    </div>

                    {confirmDeleteIdx === idx ? (
                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleDeleteRack(idx)}
                          className="px-2 py-1 rounded text-[10px] font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteIdx(null)}
                          className="px-2 py-1 rounded text-[10px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      racks.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteIdx(idx);
                          }}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer shrink-0"
                          title={`Hapus Rak ${r.code}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Active Rack Editor */}
          <div className="md:col-span-8 flex flex-col min-h-0 overflow-y-auto p-4 sm:p-5 space-y-5">
            {activeRack && (
              <>
                {/* Rack Header Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Kode Rak
                    </label>
                    <input
                      type="text"
                      value={activeRack.code}
                      onChange={(e) => handleRenameRackCode(e.target.value)}
                      placeholder="A"
                      className="w-full font-mono text-sm font-bold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Jumlah Baris (a, b, c, ...)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={activeRack.rowCount}
                        onChange={(e) => handleRowCountChange(e.target.value)}
                        placeholder="1–52"
                        className={`w-24 font-mono text-sm font-bold px-3 py-2 rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 tabular-nums ${
                          isRowCountInvalid
                            ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                            : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                        }`}
                      />
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {activeRackPreview.rowLetters.length > 0
                          ? `${activeRackPreview.rowLetters[0]} s/d ${activeRackPreview.rowLetters[activeRackPreview.rowLetters.length - 1]}`
                          : '1–52'}
                      </span>
                    </div>
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Keterangan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={activeRack.keterangan}
                      onChange={(e) =>
                        updateActiveRack((r) => ({ ...r, keterangan: e.target.value }))
                      }
                      placeholder="cth: Area Bahan Baku / Slow Moving"
                      className="w-full text-xs px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Levels Table */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                        Pengaturan Tingkatan — Rak {activeRack.code || '?'}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Atur jumlah tingkatan dan kapasitas maksimal pallet untuk setiap tingkatan.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleApplyLevel1CapToRack}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                        title="Samakan kapasitas maksimal pallet semua tingkat dengan Tingkat 1"
                      >
                        Samakan Maks. Pallet
                      </button>
                      <button
                        type="button"
                        onClick={handleAddLevel}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Tingkat</span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3">Tingkatan</th>
                          <th className="py-2 px-3 w-48">Maks. Pallet / Baris</th>
                          <th className="py-2 px-3 w-32 text-right">Contoh Kode</th>
                          <th className="py-2 px-3 w-16 text-center">Hapus</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeRack.levels.map((lv, lvIdx) => {
                          const isCapInvalid = parsePositiveInt(lv.maxPallets, 100) === null;
                          return (
                            <tr key={`lv-${lv.level}`} className="bg-white dark:bg-slate-900">
                              <td className="py-2 px-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                                Tingkat {lv.level}
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={lv.maxPallets}
                                    onChange={(e) =>
                                      handleLevelMaxPalletsChange(lvIdx, e.target.value)
                                    }
                                    placeholder="1–100"
                                    className={`w-24 font-mono font-bold px-2.5 py-1.5 rounded-md border bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 tabular-nums ${
                                      isCapInvalid
                                        ? 'border-rose-400 dark:border-rose-600 focus:ring-rose-500'
                                        : 'border-slate-300 dark:border-slate-700 focus:ring-blue-500'
                                    }`}
                                  />
                                  <span className="text-[11px] text-slate-500">pallet</span>
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-[11px] text-blue-700 dark:text-blue-400 font-semibold">
                                {activeRack.code || '?'}.{lv.level}a
                              </td>
                              <td className="py-2 px-3 text-center">
                                <button
                                  type="button"
                                  disabled={activeRack.levels.length <= 1}
                                  onClick={() => handleRemoveLevel(lvIdx)}
                                  className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                  title={`Hapus Tingkat ${lv.level}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Kapasitas total Rak {activeRack.code || '?'}: <strong className="text-slate-800 dark:text-slate-200">{activeRackPreview.capacity}</strong> pallet ({activeRackPreview.slotCodes.length} lokasi)
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyActiveStructureToAllRacks}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Terapkan jumlah tingkat &amp; baris ini ke semua rak</span>
                    </button>
                  </div>
                </div>

                {/* Live Location Code Preview (All Codes) */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                    Urutan Kode Lokasi Rak {activeRack.code || '?'} ({activeRackPreview.slotCodes.length} lokasi):
                  </div>
                  {activeRackPreview.slotCodes.length > 0 ? (
                    <div className="max-h-40 overflow-y-auto pr-1 font-mono text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                      {activeRackPreview.slotCodes.join(', ')}
                    </div>
                  ) : (
                    <div className="text-[11px] text-rose-600 dark:text-rose-400">
                      Isi jumlah baris (angka 1–52) untuk menampilkan urutan kode lokasi.
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
          <div>
            {confirmReset ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300 font-medium">
                  Reset semua rak ke default A–I, R?
                </span>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
                >
                  Ya, Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Default (A–I, R)</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              Simpan Struktur Rak
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
