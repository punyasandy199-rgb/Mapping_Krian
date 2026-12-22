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
  Check,
  Ruler
} from 'lucide-react';

interface Sja3RackSettingsModalProps {
  isOpen: boolean;
  warehouse: MasterWarehouse | null | undefined;
  onClose: () => void;
  onSave: (updatedWarehouse: MasterWarehouse) => void;
}

export const Sja3RackSettingsModal: React.FC<Sja3RackSettingsModalProps> = ({
  isOpen,
  warehouse,
  onClose,
  onSave
}) => {
  const [racks, setRacks] = useState<RackDefinition[]>([]);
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
        ? initial.map((r) => ({ ...r, levels: r.levels.map((l) => ({ ...l })) }))
        : DEFAULT_SJA3_RACK_DEFINITIONS.map((r) => ({ ...r, levels: r.levels.map((l) => ({ ...l })) }))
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
      const levelCapSum = r.levels.reduce((s, lv) => s + (Math.max(1, Number(lv.maxPallets) || 1)), 0);
      totalSlots += r.rowCount * r.levels.length;
      totalCapacity += r.rowCount * levelCapSum;
    });
    return { rackCount: racks.length, totalSlots, totalCapacity };
  }, [racks]);

  const activeRackPreview = useMemo(() => {
    if (!activeRack) return { rowLetters: [] as string[], slotCodes: [] as string[], capacity: 0 };
    const rowLetters = getRackRowLetters(activeRack.rowCount);
    const slotCodes = getRackSlotCodes(activeRack);
    const levelCapSum = activeRack.levels.reduce(
      (s, lv) => s + Math.max(1, Number(lv.maxPallets) || 1),
      0
    );
    return {
      rowLetters,
      slotCodes,
      capacity: activeRack.rowCount * levelCapSum
    };
  }, [activeRack]);

  if (!isOpen || !warehouse) return null;

  const showTempNotice = (msg: string) => {
    setNoticeMsg(msg);
    setTimeout(() => setNoticeMsg(null), 2600);
  };

  const updateActiveRack = (updater: (rack: RackDefinition) => RackDefinition) => {
    setRacks((prev) =>
      prev.map((r, idx) => (idx === selectedIndex ? updater(r) : r))
    );
    setErrorMsg(null);
  };

  const handleRenameRackCode = (raw: string) => {
    const cleaned = raw.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4);
    updateActiveRack((r) => ({ ...r, code: cleaned }));
  };

  const handleRowCountChange = (val: string) => {
    const parsed = parseInt(val, 10);
    const safe = Number.isFinite(parsed) ? Math.max(1, Math.min(52, parsed)) : 1;
    updateActiveRack((r) => ({ ...r, rowCount: safe }));
  };

  const handleAddLevel = () => {
    updateActiveRack((r) => {
      const maxLevel = r.levels.reduce((m, l) => Math.max(m, l.level), 0);
      const lastCap = r.levels[r.levels.length - 1]?.maxPallets || 7;
      return {
        ...r,
        levels: [
          ...r.levels,
          { level: maxLevel + 1, maxPallets: lastCap, heightLabel: '' }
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

  const handleUpdateLevel = (
    levelIdx: number,
    patch: Partial<{ maxPallets: number; heightLabel: string }>
  ) => {
    updateActiveRack((r) => ({
      ...r,
      levels: r.levels.map((lv, idx) => (idx === levelIdx ? { ...lv, ...patch } : lv))
    }));
  };

  const handleApplyLevel1CapToRack = () => {
    if (!activeRack || activeRack.levels.length === 0) return;
    const cap1 = Math.max(1, Number(activeRack.levels[0].maxPallets) || 7);
    updateActiveRack((r) => ({
      ...r,
      levels: r.levels.map((lv) => ({ ...lv, maxPallets: cap1 }))
    }));
    showTempNotice(`Maks. ${cap1} pallet diterapkan ke semua tingkat di Rak ${activeRack.code}.`);
  };

  const handleApplyActiveStructureToAllRacks = () => {
    if (!activeRack) return;
    const templateRows = activeRack.rowCount;
    const templateLevels = activeRack.levels.map((lv) => ({ ...lv }));
    setRacks((prev) =>
      prev.map((r) => ({
        ...r,
        rowCount: templateRows,
        levels: templateLevels.map((lv) => ({ ...lv }))
      }))
    );
    showTempNotice(
      `Struktur Rak ${activeRack.code} (${templateLevels.length} tingkat, ${templateRows} baris) diterapkan ke seluruh rak.`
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
    const baseRows = activeRack ? activeRack.rowCount : 10;
    const baseMax = activeRack?.levels?.[0]?.maxPallets || 7;
    const nextRack = createDefaultRackDefinition(cleaned, baseLevels, baseRows, baseMax);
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
    setRacks(
      DEFAULT_SJA3_RACK_DEFINITIONS.map((r) => ({
        ...r,
        levels: r.levels.map((l) => ({ ...l }))
      }))
    );
    setSelectedIndex(0);
    setConfirmReset(false);
    setErrorMsg(null);
    showTempNotice('Struktur dikembalikan ke default (Rak A–I, R · 4 tingkat · 10 baris a–j · maks 7 pallet).');
  };

  const handleSave = () => {
    const seen = new Set<string>();
    for (const r of racks) {
      const code = (r.code || '').trim().toUpperCase();
      if (!code || !/^[A-Z]{1,4}$/.test(code)) {
        setErrorMsg('Setiap Rak wajib memiliki kode huruf (1–4 huruf, tanpa angka).');
        return;
      }
      if (seen.has(code)) {
        setErrorMsg(`Terdapat kode Rak duplikat: "${code}". Pastikan setiap kode unik.`);
        return;
      }
      seen.add(code);
      if (!r.levels || r.levels.length === 0) {
        setErrorMsg(`Rak ${code} minimal harus memiliki 1 tingkat.`);
        return;
      }
    }

    const sanitizedRacks: RackDefinition[] = racks.map((r) => ({
      code: r.code.trim().toUpperCase(),
      rowCount: Math.max(1, Math.min(52, Math.floor(Number(r.rowCount) || 10))),
      keterangan: (r.keterangan || '').trim(),
      levels: r.levels.map((lv, idx) => ({
        level: idx + 1,
        maxPallets: Math.max(1, Math.min(100, Math.floor(Number(lv.maxPallets) || 7))),
        heightLabel: (lv.heightLabel || '').trim()
      }))
    }));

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
                const firstRow = getRackRowLetters(r.rowCount)[0] || 'a';
                const lastRow = getRackRowLetters(r.rowCount)[r.rowCount - 1] || 'a';
                const slotCount = r.rowCount * r.levels.length;
                return (
                  <div
                    key={`${r.code}-${idx}`}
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
                        {r.levels.length} tingkat &middot; Baris {firstRow}–{lastRow} &middot; {slotCount} lokasi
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
                        type="number"
                        min={1}
                        max={52}
                        value={activeRack.rowCount}
                        onChange={(e) => handleRowCountChange(e.target.value)}
                        className="w-24 font-mono text-sm font-bold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums"
                      />
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {activeRackPreview.rowLetters[0]} s/d {activeRackPreview.rowLetters[activeRackPreview.rowLetters.length - 1]}
                      </span>
                    </div>
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Keterangan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={activeRack.keterangan || ''}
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
                        Pengaturan Tingkatan &amp; Ketinggian — Rak {activeRack.code}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Atur ketinggian dan kapasitas maksimal pallet untuk setiap tingkatan.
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
                          <th className="py-2 px-3 w-28">Tingkatan</th>
                          <th className="py-2 px-3">Ketinggian (Tinggi Rak)</th>
                          <th className="py-2 px-3 w-40">Maks. Pallet / Baris</th>
                          <th className="py-2 px-3 w-28 text-right">Contoh Kode</th>
                          <th className="py-2 px-3 w-12 text-center">Hapus</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeRack.levels.map((lv, lvIdx) => (
                          <tr key={`${activeRack.code}-lv-${lv.level}`} className="bg-white dark:bg-slate-900">
                            <td className="py-2 px-3 font-mono font-bold text-slate-800 dark:text-slate-200">
                              Tingkat {lv.level}
                            </td>
                            <td className="py-2 px-3">
                              <div className="relative flex items-center">
                                <Ruler className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                                <input
                                  type="text"
                                  value={lv.heightLabel || ''}
                                  onChange={(e) =>
                                    handleUpdateLevel(lvIdx, { heightLabel: e.target.value })
                                  }
                                  placeholder="cth: 1.8 m / 180 cm"
                                  className="w-full pl-8 pr-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={lv.maxPallets}
                                  onChange={(e) => {
                                    const num = parseInt(e.target.value, 10);
                                    handleUpdateLevel(lvIdx, {
                                      maxPallets: Number.isFinite(num)
                                        ? Math.max(1, Math.min(100, num))
                                        : 1
                                    });
                                  }}
                                  className="w-20 font-mono font-bold px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums"
                                />
                                <span className="text-[11px] text-slate-500">pallet</span>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-[11px] text-blue-700 dark:text-blue-400 font-semibold">
                              {activeRack.code}.{lv.level}a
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
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Kapasitas total Rak {activeRack.code}: <strong className="text-slate-800 dark:text-slate-200">{activeRackPreview.capacity}</strong> pallet ({activeRackPreview.slotCodes.length} lokasi)
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyActiveStructureToAllRacks}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Terapkan jumlah tingkat, tinggi &amp; baris ini ke semua rak</span>
                    </button>
                  </div>
                </div>

                {/* Live Location Code Preview */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    Urutan Kode Lokasi Rak {activeRack.code} ({activeRackPreview.slotCodes.length} lokasi):
                  </div>
                  <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed break-words">
                    {activeRackPreview.slotCodes.slice(0, 24).join(', ')}
                    {activeRackPreview.slotCodes.length > 24 && (
                      <span className="text-slate-500">
                        , &hellip;, {activeRackPreview.slotCodes.slice(-4).join(', ')}
                      </span>
                    )}
                  </div>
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
