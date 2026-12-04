import React, { useState, useMemo, useEffect } from 'react';
import {
  PalletRecord,
  MasterWarehouse,
  DEFAULT_MASTER_WAREHOUSES,
  getWarehouseRackSlots,
  getBinMaxCapacity,
  isPalletPendingBinPlot,
  resolvePalletWarehouseLocation,
  mapGroupToCanonicalWarehouse,
  normalizeBinCode,
  getBaseBinCode,
  formatSubBinCode,
  isBinSecondFloorEnabled,
  parseBinCode,
  expandBinOptionsForWarehouse
} from '../types/warehouse';
import { sortBinRecordsByLoadingOrder } from '../utils/binSorting';
import {
  MapPin,
  Box,
  ArrowDown,
  ArrowRightLeft,
  CheckCircle2,
  AlertTriangle,
  CheckSquare,
  Square
} from 'lucide-react';

interface WarehouseBinViewerProps {
  records: PalletRecord[];
  activeWarehouse?: MasterWarehouse | null;
  masterWarehouses?: MasterWarehouse[];
  onSelectBin?: (binCode: string) => void;
  onPlotPendingPallet?: (record: PalletRecord, targetBin: string) => Promise<void> | void;
  onPlotPendingPalletsBatch?: (records: PalletRecord[], targetBin: string) => Promise<void> | void;
}

export const WarehouseBinViewer: React.FC<WarehouseBinViewerProps> = ({
  records,
  activeWarehouse,
  masterWarehouses = DEFAULT_MASTER_WAREHOUSES,
  onSelectBin,
  onPlotPendingPallet,
  onPlotPendingPalletsBatch
}) => {
  const [selectedBin, setSelectedBin] = useState<string | null>(null);
  const [plottingId, setPlottingId] = useState<string | null>(null);
  const [isBulkPlotting, setIsBulkPlotting] = useState(false);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [bulkPlotBin, setBulkPlotBin] = useState<string>('');
  const [plotFeedback, setPlotFeedback] = useState<string | null>(null);

  const rackConfig = useMemo(() => getWarehouseRackSlots(activeWarehouse), [activeWarehouse]);
  const warehouseName = activeWarehouse?.namaGudang || 'Gudang 05';
  const isGudang6 =
    warehouseName.toLowerCase().includes('6') || rackConfig.leftPrefix.startsWith('6');
  const activeCanonicalWh = mapGroupToCanonicalWarehouse(activeWarehouse?.locationGroup);

  useEffect(() => {
    setSelectedBin(null);
    setRangeFilter('all');
    setSelectedPendingIds(new Set());
    setBulkPlotBin(rackConfig.slotsA[0] || '');
  }, [activeWarehouse?.id, rackConfig.slotsA]);

  // Group records by BASE bin location so pallets in 5A.01a / 5A.01b appear under slot 5A.1 on Denah
  const binMap = useMemo(() => {
    const map = new Map<string, PalletRecord[]>();
    records.forEach((record) => {
      if (isPalletPendingBinPlot(record)) return;
      const raw = normalizeBinCode(record.lokasiBin || '');
      if (!raw || raw.toUpperCase() === 'BELUM PLOT') return;
      const baseKey = getBaseBinCode(raw).toUpperCase();
      const existing = map.get(baseKey) || [];
      existing.push(record);
      map.set(baseKey, existing);
    });
    return map;
  }, [records]);

  // Exact sub-bin map (keyed by normalized uppercase code, e.g. '5A.01A', '5A.01B', '5A.1')
  const exactBinRecordsMap = useMemo(() => {
    const map = new Map<string, PalletRecord[]>();
    records.forEach((record) => {
      if (isPalletPendingBinPlot(record)) return;
      const raw = normalizeBinCode(record.lokasiBin || '');
      if (!raw || raw.toUpperCase() === 'BELUM PLOT') return;
      const key = raw.toUpperCase();
      const existing = map.get(key) || [];
      existing.push(record);
      map.set(key, existing);
    });
    return map;
  }, [records]);

  const binUniqueCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    binMap.forEach((list, binCode) => {
      const unique = new Set<string>();
      list.forEach((r) => {
        if (r.status === 'OUT') return;
        unique.add((r.nomorPallet || '').trim().toUpperCase() || r.id);
      });
      counts.set(binCode, unique.size);
    });
    return counts;
  }, [binMap]);

  const exactBinUniqueCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    exactBinRecordsMap.forEach((list, binCode) => {
      const unique = new Set<string>();
      list.forEach((r) => {
        if (r.status === 'OUT') return;
        unique.add((r.nomorPallet || '').trim().toUpperCase() || r.id);
      });
      counts.set(binCode, unique.size);
    });
    return counts;
  }, [exactBinRecordsMap]);

  const expandedPlotSlotsA = useMemo(
    () => expandBinOptionsForWarehouse(rackConfig.slotsA, activeWarehouse),
    [rackConfig.slotsA, activeWarehouse]
  );

  const expandedPlotSlotsB = useMemo(
    () => expandBinOptionsForWarehouse(rackConfig.slotsB, activeWarehouse),
    [rackConfig.slotsB, activeWarehouse]
  );

  // Operan masuk yang ditujukan ke gudang ini dan belum diplot ke nomor Bin
  const pendingIncomingPallets = useMemo(() => {
    return records.filter((r) => {
      if (r.status === 'OUT') return false;
      if (!isPalletPendingBinPlot(r)) return false;
      return resolvePalletWarehouseLocation(r, masterWarehouses) === activeCanonicalWh;
    });
  }, [records, masterWarehouses, activeCanonicalWh]);

  const effectiveBulkBin = normalizeBinCode(
    bulkPlotBin || expandedPlotSlotsA[0] || rackConfig.slotsA[0] || ''
  );

  const togglePendingSelection = (id: string) => {
    setSelectedPendingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedPendingPallets = useMemo(
    () => pendingIncomingPallets.filter((p) => selectedPendingIds.has(p.id)),
    [pendingIncomingPallets, selectedPendingIds]
  );

  const allPendingSelected =
    pendingIncomingPallets.length > 0 &&
    pendingIncomingPallets.every((p) => selectedPendingIds.has(p.id));

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedPendingIds(new Set());
    } else {
      setSelectedPendingIds(new Set(pendingIncomingPallets.map((p) => p.id)));
    }
  };

  const handleBulkPlotToBin = async () => {
    if (selectedPendingPallets.length === 0) return;
    if (!effectiveBulkBin || effectiveBulkBin === 'BELUM PLOT') return;
    if (!onPlotPendingPalletsBatch && !onPlotPendingPallet) return;

    const existingUniqueInBin = new Set(
      (exactBinRecordsMap.get(effectiveBulkBin.toUpperCase()) || [])
        .filter((r) => r.status !== 'OUT')
        .map((r) => (r.nomorPallet || '').trim().toUpperCase() || r.id)
    );
    const addedUnique = new Set<string>();
    selectedPendingPallets.forEach((p) => {
      const key = (p.nomorPallet || '').trim().toUpperCase() || p.id;
      if (!existingUniqueInBin.has(key)) addedUnique.add(key);
    });
    const maxCap = getBinMaxCapacity(effectiveBulkBin, activeWarehouse);
    const projectedTotal = existingUniqueInBin.size + addedUnique.size;
    if (addedUnique.size > 0 && projectedTotal > maxCap) {
      setPlotFeedback(
        `Bin ${effectiveBulkBin} melebihi kapasitas (${projectedTotal}/${maxCap} Pallet). Kurangi centang atau pilih Bin lain.`
      );
      return;
    }

    try {
      setIsBulkPlotting(true);
      setPlotFeedback(null);
      if (onPlotPendingPalletsBatch) {
        await onPlotPendingPalletsBatch(selectedPendingPallets, effectiveBulkBin);
      } else if (onPlotPendingPallet) {
        for (const p of selectedPendingPallets) {
          await onPlotPendingPallet(p, effectiveBulkBin);
        }
      }
      setSelectedPendingIds(new Set());
      setPlotFeedback(
        `${selectedPendingPallets.length} Pallet berhasil diplot sekaligus ke Bin ${effectiveBulkBin}!`
      );
      setTimeout(() => setPlotFeedback(null), 3500);
    } catch (err) {
      console.error('Gagal plot batch pallet ke bin:', err);
    } finally {
      setIsBulkPlotting(false);
    }
  };

  const handleConfirmPlotBin = async (pallet: PalletRecord) => {
    if (!onPlotPendingPallet) return;
    const chosenBin = effectiveBulkBin;
    if (!chosenBin || chosenBin.toUpperCase() === 'BELUM PLOT') return;
    const currentCount = exactBinUniqueCountMap.get(chosenBin.toUpperCase()) || 0;
    const maxCap = getBinMaxCapacity(chosenBin, activeWarehouse);
    const samePalletAlreadyInBin = (exactBinRecordsMap.get(chosenBin.toUpperCase()) || []).some(
      (r) =>
        r.status !== 'OUT' &&
        (r.nomorPallet || '').trim().toUpperCase() === (pallet.nomorPallet || '').trim().toUpperCase()
    );
    if (!samePalletAlreadyInBin && currentCount >= maxCap) {
      setPlotFeedback(
        `Bin ${chosenBin} sudah penuh (${currentCount}/${maxCap} Pallet). Pilih Bin lain atau ubah aturan kapasitas Bin.`
      );
      return;
    }

    try {
      setPlottingId(pallet.id);
      setPlotFeedback(null);
      await onPlotPendingPallet(pallet, chosenBin);
      setSelectedPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(pallet.id);
        return next;
      });
      setPlotFeedback(`Pallet ${pallet.nomorPallet} berhasil diplot ke Bin ${chosenBin}!`);
      setTimeout(() => setPlotFeedback(null), 3500);
    } catch (err) {
      console.error('Gagal plot pallet ke bin:', err);
    } finally {
      setPlottingId(null);
    }
  };

  // Count occupied slots with active (unpicked) pallets
  const occupiedA = rackConfig.slotsA.filter(
    (slot) => (binMap.get(slot)?.filter((r) => r.status !== 'OUT').length || 0) > 0
  ).length;
  const occupiedB = rackConfig.slotsB.filter(
    (slot) => (binMap.get(slot)?.filter((r) => r.status !== 'OUT').length || 0) > 0
  ).length;
  const occupiedBPrimary = rackConfig.slotsBPrimary.filter(
    (slot) => (binMap.get(slot)?.filter((r) => r.status !== 'OUT').length || 0) > 0
  ).length;

  const [rangeFilter, setRangeFilter] = useState<string>('all');
  const [showAllBSlots, setShowAllBSlots] = useState<boolean>(false);

  const rowTotal = Math.max(rackConfig.leftCount, rackConfig.rightCount);

  // Filter rows based on range
  const displayedIndices = useMemo(() => {
    if (rangeFilter === '1-10') return Array.from({ length: Math.min(10, rowTotal) }, (_, i) => i);
    if (rangeFilter === '11-20') return Array.from({ length: Math.max(0, Math.min(10, rowTotal - 10)) }, (_, i) => i + 10);
    if (rangeFilter === '21-30') return Array.from({ length: Math.max(0, Math.min(10, rowTotal - 20)) }, (_, i) => i + 20);
    if (rangeFilter === '31-40') return Array.from({ length: Math.max(0, Math.min(10, rowTotal - 30)) }, (_, i) => i + 30);
    if (rangeFilter === '41-50') return Array.from({ length: Math.max(0, Math.min(10, rowTotal - 40)) }, (_, i) => i + 40);
    return Array.from({ length: rowTotal }, (_, i) => i);
  }, [rangeFilter, rowTotal]);

  const inspectedPallets = selectedBin
    ? sortBinRecordsByLoadingOrder(binMap.get(selectedBin) || [])
    : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 md:p-6 space-y-6">
      {/* Header Denah / Peta */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-lg">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isGudang6
                  ? `Peta Tata Letak Rak & Bin ${warehouseName} (${rowTotal} Slot)`
                  : `Denah Tata Letak Bin ${warehouseName} (${rowTotal} Slot)`}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Sisi Kiri {rackConfig.leftPrefix} (Maks {rackConfig.leftMaxPalletsPerBin} Pallet/Bin) &middot; Lorong Forklift &middot; Sisi Kanan {rackConfig.rightPrefix} (Maks {rackConfig.rightMaxPalletsPerBin} Pallet/Bin, {rackConfig.primaryCount} Utama)
              </p>
            </div>
          </div>
        </div>

        {/* Status Indicators */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
          <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
            Kiri ({rackConfig.leftPrefix}): <strong className="text-blue-600">{occupiedA}/{rackConfig.leftCount}</strong>
          </span>
          <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
            Kanan ({rackConfig.rightPrefix} Utama): <strong className="text-blue-600">{occupiedBPrimary}/{rackConfig.primaryCount}</strong>
          </span>
          <span className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
            Kanan (Total {rackConfig.rightPrefix}): <strong className="text-purple-600">{occupiedB}/{rackConfig.rightCount}</strong>
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
      {plotFeedback && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{plotFeedback}</span>
        </div>
      )}

      {/* Queue: Operan Masuk — Siap Plot ke Bin (Mode Centang Per-Bin) */}
      {pendingIncomingPallets.length > 0 && (
        <div className="rounded-2xl border-2 border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                <ArrowRightLeft className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-indigo-950 dark:text-indigo-200">
                  Operan Masuk ke {activeCanonicalWh} — Siap Plot ke Bin ({pendingIncomingPallets.length} Pallet)
                </h4>
                <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                  Pilih 1 Bin tujuan lalu centang nomor-nomor pallet yang masuk ke Bin tersebut untuk plot sekaligus.
                </p>
              </div>
            </div>

            {(onPlotPendingPalletsBatch || onPlotPendingPallet) && (
              <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-indigo-200 dark:border-indigo-800">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Bin Tujuan:
                </span>
                <select
                  value={effectiveBulkBin}
                  onChange={(e) => setBulkPlotBin(e.target.value)}
                  className="font-mono text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                >
                  <optgroup label={`Sisi Kiri (${rackConfig.leftPrefix}) · Maks ${rackConfig.leftMaxPalletsPerBin} Pallet`}>
                    {expandedPlotSlotsA.map((slot) => {
                      const used = exactBinUniqueCountMap.get(slot.toUpperCase()) || 0;
                      const cap = getBinMaxCapacity(slot, activeWarehouse);
                      const full = used >= cap;
                      const floorTag =
                        parseBinCode(slot).floor === 'a'
                          ? ' [Lt 1]'
                          : parseBinCode(slot).floor === 'b'
                          ? ' [Lt 2]'
                          : '';
                      return (
                        <option key={slot} value={slot}>
                          Bin {slot}{floorTag} ({used}/{cap} Pallet){full ? ' [PENUH]' : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                  <optgroup label={`Sisi Kanan (${rackConfig.rightPrefix}) · Maks ${rackConfig.rightMaxPalletsPerBin} Pallet`}>
                    {expandedPlotSlotsB.map((slot) => {
                      const used = exactBinUniqueCountMap.get(slot.toUpperCase()) || 0;
                      const cap = getBinMaxCapacity(slot, activeWarehouse);
                      const full = used >= cap;
                      const floorTag =
                        parseBinCode(slot).floor === 'a'
                          ? ' [Lt 1]'
                          : parseBinCode(slot).floor === 'b'
                          ? ' [Lt 2]'
                          : '';
                      return (
                        <option key={slot} value={slot}>
                          Bin {slot}{floorTag} ({used}/{cap} Pallet){full ? ' [PENUH]' : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                </select>

                <button
                  type="button"
                  onClick={toggleSelectAllPending}
                  className="px-2.5 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer hover:bg-indigo-100"
                >
                  {allPendingSelected ? (
                    <CheckSquare className="w-3.5 h-3.5" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  <span>{allPendingSelected ? 'Batal Semua' : 'Centang Semua'}</span>
                </button>

                <button
                  type="button"
                  disabled={selectedPendingPallets.length === 0 || isBulkPlotting}
                  onClick={handleBulkPlotToBin}
                  className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  {isBulkPlotting
                    ? 'Menyimpan...'
                    : `Plot Tercentang ke Bin ${effectiveBulkBin} (${selectedPendingPallets.length} Plt)`}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
            {pendingIncomingPallets.map((pallet) => {
              const lastOper =
                pallet.operHistory && pallet.operHistory.length > 0
                  ? pallet.operHistory[pallet.operHistory.length - 1]
                  : null;
              const isChecked = selectedPendingIds.has(pallet.id);
              return (
                <div
                  key={pallet.id}
                  onClick={() => togglePendingSelection(pallet.id)}
                  className={`rounded-xl border p-3 flex items-start justify-between gap-2.5 text-xs transition-colors cursor-pointer ${
                    isChecked
                      ? 'bg-indigo-100/80 dark:bg-indigo-900/50 border-indigo-500 ring-1 ring-indigo-500'
                      : 'bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800 hover:border-indigo-400'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => togglePendingSelection(pallet.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="mt-1 h-4 w-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-extrabold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800">
                          {pallet.nomorPallet}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {pallet.namaBarang}
                        </span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          ({pallet.qtyPallet} {pallet.unit})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                        <span>Batch: <strong>{pallet.noBatch || '-'}</strong></span>
                        <span>&bull;</span>
                        <span>
                          Oper dari: <strong>{lastOper?.dariGudang || pallet.gudangAsal || '-'}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {onPlotPendingPallet && (
                    <button
                      type="button"
                      disabled={plottingId === pallet.id || isBulkPlotting}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleConfirmPlotBin(pallet);
                      }}
                      title={`Plot langsung ke Bin ${effectiveBulkBin}`}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {plottingId === pallet.id ? '...' : `Plot → ${effectiveBulkBin}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Range Quick Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/70 dark:bg-slate-800/40 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] font-bold text-slate-500 mr-1">Tampilkan Slot:</span>
          {[
            { id: 'all', label: `Semua (1-${rowTotal})` },
            { id: '1-10', label: '1 - 10' },
            { id: '11-20', label: '11 - 20' },
            { id: '21-30', label: '21 - 30' },
            { id: '31-40', label: '31 - 40' },
            { id: '41-50', label: '41 - 50' }
          ].map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRangeFilter(r.id)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                rangeFilter === r.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Toggle Sisi B */}
        <button
          type="button"
          onClick={() => setShowAllBSlots((prev) => !prev)}
          className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
            showAllBSlots
              ? 'bg-purple-600 text-white border-purple-600'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50'
          }`}
          title={`Tampilkan ${rackConfig.primaryCount} slot utama (${rackConfig.rightPrefix}.01–${rackConfig.rightPrefix}.${String(rackConfig.primaryCount).padStart(2, '0')}) atau seluruh ${rackConfig.rightCount} slot`}
        >
          {showAllBSlots
            ? `Mode Sisi B: Seluruh ${rackConfig.rightCount} Slot`
            : `Mode Sisi B: ${rackConfig.primaryCount} Slot Utama`}
        </button>
      </div>

      {/* Visual Denah / Peta Layout */}
      <div className="bg-slate-50 dark:bg-slate-950/70 p-4 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
        {/* Layout Column Headers */}
        <div className="grid grid-cols-12 gap-3 mb-3 text-center text-xs font-bold uppercase tracking-wider">
          <div className="col-span-5 sm:col-span-5 bg-blue-600 text-white py-2 px-3 rounded-lg shadow-xs flex items-center justify-center gap-1.5">
            <span>
              SISI KIRI ({rackConfig.leftPrefix}) &middot; MAKS {rackConfig.leftMaxPalletsPerBin} PALLET/BIN
            </span>
            <ArrowDown className="w-3.5 h-3.5 opacity-80" />
          </div>

          <div className="col-span-2 sm:col-span-2 bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-dashed border-amber-400 dark:border-amber-700 py-2 px-1 rounded-lg text-[10px] sm:text-xs flex items-center justify-center">
            <span>LORONG FORKLIFT</span>
          </div>

          <div className="col-span-5 sm:col-span-5 bg-slate-800 text-white py-2 px-3 rounded-lg shadow-xs flex items-center justify-center gap-1.5">
            <span>
              {showAllBSlots
                ? `SISI KANAN (${rackConfig.rightPrefix}) · MAKS ${rackConfig.rightMaxPalletsPerBin} PALLET/BIN`
                : `SISI KANAN (${rackConfig.rightPrefix}) · ${rackConfig.primaryCount} UTAMA (MAKS ${rackConfig.rightMaxPalletsPerBin}/BIN)`}
            </span>
            <ArrowDown className="w-3.5 h-3.5 opacity-80" />
          </div>
        </div>

        {/* Rows of Vertical Layout Grid */}
        <div className="space-y-3 max-h-[68vh] overflow-y-auto pr-1">
          {displayedIndices.map((index) => {
            const rowNumber = index + 1;
            const paddedRow = String(rowNumber).padStart(2, '0');
            const slotA = rackConfig.slotsA[index] || `${rackConfig.leftPrefix}.${paddedRow}`;
            const candidateB = `${rackConfig.rightPrefix}.${paddedRow}`;
            const hasItemsInB = (binMap.get(candidateB)?.length || 0) > 0;
            const slotB =
              rowNumber <= rackConfig.primaryCount || showAllBSlots || hasItemsInB
                ? rackConfig.slotsB[index] || candidateB
                : null;

            const itemsA = binMap.get(slotA) || [];
            const activeA = itemsA.filter((r) => r.status !== 'OUT');
            const uniqueA = binUniqueCountMap.get(slotA) || 0;
            const hasLt2A =
              isBinSecondFloorEnabled(slotA, activeWarehouse) ||
              itemsA.some((r) => Boolean(parseBinCode(r.lokasiBin).floor));
            const subA1 = formatSubBinCode(slotA, 'a');
            const subA2 = formatSubBinCode(slotA, 'b');
            const cntA1 = exactBinUniqueCountMap.get(subA1.toUpperCase()) || 0;
            const cntA2 = exactBinUniqueCountMap.get(subA2.toUpperCase()) || 0;
            const capA1 = getBinMaxCapacity(subA1, activeWarehouse);
            const capA2 = getBinMaxCapacity(subA2, activeWarehouse);
            const maxCapA = hasLt2A ? capA1 + capA2 : getBinMaxCapacity(slotA, activeWarehouse);
            const isOverA = hasLt2A ? cntA1 > capA1 || cntA2 > capA2 : uniqueA > maxCapA;
            const isFullA = uniqueA >= maxCapA && !isOverA;
            const isFilledA = activeA.length > 0;
            const isSelectedA = selectedBin === slotA;

            const itemsB = slotB ? binMap.get(slotB) || [] : [];
            const activeB = itemsB.filter((r) => r.status !== 'OUT');
            const uniqueB = slotB ? binUniqueCountMap.get(slotB) || 0 : 0;
            const hasLt2B = slotB
              ? isBinSecondFloorEnabled(slotB, activeWarehouse) ||
                itemsB.some((r) => Boolean(parseBinCode(r.lokasiBin).floor))
              : false;
            const subB1 = slotB ? formatSubBinCode(slotB, 'a') : '';
            const subB2 = slotB ? formatSubBinCode(slotB, 'b') : '';
            const cntB1 = subB1 ? exactBinUniqueCountMap.get(subB1.toUpperCase()) || 0 : 0;
            const cntB2 = subB2 ? exactBinUniqueCountMap.get(subB2.toUpperCase()) || 0 : 0;
            const capB1 = subB1 ? getBinMaxCapacity(subB1, activeWarehouse) : rackConfig.rightMaxPalletsPerBin;
            const capB2 = subB2 ? getBinMaxCapacity(subB2, activeWarehouse) : rackConfig.rightMaxPalletsPerBin;
            const maxCapB = slotB
              ? hasLt2B
                ? capB1 + capB2
                : getBinMaxCapacity(slotB, activeWarehouse)
              : rackConfig.rightMaxPalletsPerBin;
            const isOverB = hasLt2B ? cntB1 > capB1 || cntB2 > capB2 : uniqueB > maxCapB;
            const isFullB = uniqueB >= maxCapB && !isOverB;
            const isFilledB = activeB.length > 0;
            const isSelectedB = selectedBin === slotB;

            return (
              <div key={rowNumber} className="grid grid-cols-12 gap-3 items-stretch">
                {/* 1. SISI KIRI (5A.1 s/d 5A.50) */}
                <div
                  onClick={() => {
                    setSelectedBin(slotA);
                    if (onSelectBin) onSelectBin(slotA);
                  }}
                  className={`col-span-5 sm:col-span-5 p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                    isSelectedA
                      ? 'ring-2 ring-blue-500 border-blue-500 bg-blue-50 dark:bg-blue-950/60'
                      : isOverA
                      ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-400 dark:border-rose-700 hover:border-rose-500'
                      : isFullA
                      ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 hover:border-amber-500'
                      : isFilledA
                      ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 hover:border-emerald-400'
                      : itemsA.length > 0
                      ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-mono">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-black text-sm text-slate-900 dark:text-white">
                        {slotA}
                      </span>
                      {hasLt2A && (
                        <span className="text-[9px] font-sans font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          Lt 1 &amp; 2
                        </span>
                      )}
                    </div>
                    {isFilledA ? (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1 ${
                          isOverA
                            ? 'text-rose-800 dark:text-rose-200 bg-rose-100 dark:bg-rose-900/70'
                            : isFullA
                            ? 'text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/70'
                            : 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60'
                        }`}
                      >
                        {isOverA ? <AlertTriangle className="w-3 h-3" /> : <Box className="w-3 h-3" />}
                        {uniqueA}/{maxCapA} Pallet {isOverA ? '(OVER)' : isFullA ? '(PENUH)' : ''}
                      </span>
                    ) : itemsA.length > 0 ? (
                      <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded">
                        0/{maxCapA} (Diambil)
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-400">0/{maxCapA} Kosong</span>
                    )}
                  </div>

                  {hasLt2A && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                        {subA1}: <strong>{cntA1}/{capA1}</strong>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800">
                        {subA2}: <strong>{cntA2}/{capA2}</strong>
                      </span>
                    </div>
                  )}

                  {isFilledA ? (
                    <div className="mt-1.5 pt-1.5 border-t border-emerald-200/60 dark:border-emerald-900 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 px-1.5 py-0.2 rounded text-[10px]">
                          {activeA[0].nomorPallet}
                        </span>
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {activeA[0].namaBarang}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                        Sisa: {activeA.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0)} Box
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10px] text-slate-400 italic mt-1">
                      Klik untuk alokasi/lihat
                    </div>
                  )}
                </div>

                {/* 2. BAGIAN TENGAH (LORONG FORKLIFT) */}
                <div className="col-span-2 sm:col-span-2 flex flex-col items-center justify-center p-2 rounded-lg bg-amber-50/40 dark:bg-amber-950/20 border border-dashed border-amber-300 dark:border-amber-900/60 text-center select-none">
                  <span className="text-[10px] font-mono text-amber-800 dark:text-amber-400 font-bold">
                    #{rowNumber}
                  </span>
                </div>

                {/* 3. SISI KANAN (5B: 6 slot utama & s/d 50 slot) */}
                {slotB ? (
                  <div
                    onClick={() => {
                      setSelectedBin(slotB);
                      if (onSelectBin) onSelectBin(slotB);
                    }}
                    className={`col-span-5 sm:col-span-5 p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      isSelectedB
                        ? 'ring-2 ring-blue-500 border-blue-500 bg-blue-50 dark:bg-blue-950/60'
                        : isOverB
                        ? 'bg-rose-50/90 dark:bg-rose-950/40 border-rose-400 dark:border-rose-700 hover:border-rose-500'
                        : isFullB
                        ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 hover:border-amber-500'
                        : isFilledB
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 hover:border-emerald-400'
                        : itemsB.length > 0
                        ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-mono">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-sm text-slate-900 dark:text-white">
                          {slotB}
                        </span>
                        {rowNumber <= rackConfig.primaryCount && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300">
                            Utama
                          </span>
                        )}
                        {hasLt2B && (
                          <span className="text-[9px] font-sans font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Lt 1 &amp; 2
                          </span>
                        )}
                      </div>
                      {isFilledB ? (
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1 ${
                            isOverB
                              ? 'text-rose-800 dark:text-rose-200 bg-rose-100 dark:bg-rose-900/70'
                              : isFullB
                              ? 'text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/70'
                              : 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60'
                          }`}
                        >
                          {isOverB ? <AlertTriangle className="w-3 h-3" /> : <Box className="w-3 h-3" />}
                          {uniqueB}/{maxCapB} Pallet {isOverB ? '(OVER)' : isFullB ? '(PENUH)' : ''}
                        </span>
                      ) : itemsB.length > 0 ? (
                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded">
                          0/{maxCapB} (Diambil)
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">0/{maxCapB} Kosong</span>
                      )}
                    </div>

                    {hasLt2B && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800">
                          {subB1}: <strong>{cntB1}/{capB1}</strong>
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800">
                          {subB2}: <strong>{cntB2}/{capB2}</strong>
                        </span>
                      </div>
                    )}

                    {isFilledB ? (
                      <div className="mt-1.5 pt-1.5 border-t border-emerald-200/60 dark:border-emerald-900 text-[11px]">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 px-1.5 py-0.2 rounded text-[10px]">
                            {activeB[0].nomorPallet}
                          </span>
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {activeB[0].namaBarang}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          Sisa: {activeB.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0)} Box
                        </div>
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-400 italic mt-1">
                        Klik untuk alokasi/lihat
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    onClick={() => {
                      const dynamicSlot = `${rackConfig.rightPrefix}.${paddedRow}`;
                      setSelectedBin(dynamicSlot);
                      if (onSelectBin) onSelectBin(dynamicSlot);
                    }}
                    className="col-span-5 sm:col-span-5 p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/20 hover:bg-slate-100 dark:hover:bg-slate-900/40 cursor-pointer flex items-center justify-between text-slate-400 text-center transition-colors"
                  >
                    <span className="text-xs font-mono font-semibold text-slate-500">
                      {rackConfig.rightPrefix}.{paddedRow}
                    </span>
                    <span className="text-[10px] font-mono italic">
                      + Buka Slot {rackConfig.rightPrefix}.{paddedRow} (Maks {maxCapB})
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Slot Quick Preview */}
      {selectedBin && (
        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-slate-900 dark:text-white font-mono">
                Detail Slot Bin: {selectedBin}
              </span>
              <span className="text-slate-500">
                ({inspectedPallets ? `${inspectedPallets.length} Item Tersimpan` : 'Kosong'})
              </span>
            </div>
            {onSelectBin && (
              <button
                type="button"
                onClick={() => onSelectBin(selectedBin)}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Gunakan Bin Ini di Form Input →
              </button>
            )}
          </div>

          {inspectedPallets && inspectedPallets.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 mt-2">
              {inspectedPallets.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                          item.status === 'OUT'
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 line-through border-slate-300 dark:border-slate-700'
                            : 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-900'
                        }`}
                      >
                        {item.nomorPallet}
                      </span>
                      {parseBinCode(item.lokasiBin).floor && (
                        <span
                          className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            parseBinCode(item.lokasiBin).floor === 'b'
                              ? 'bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-800'
                              : 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-300 dark:border-blue-800'
                          }`}
                        >
                          {normalizeBinCode(item.lokasiBin)}
                        </span>
                      )}
                      {item.status === 'OUT' && (
                        <span className="text-[9px] font-sans font-bold px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded border border-amber-300">
                          OUT: {item.tujuanPengambilan || 'Diambil'}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-blue-600 font-bold text-[11px]">
                      {item.kodeItem}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {item.namaBarang}
                  </div>
                  <div className="space-y-0.5 text-slate-500 mt-1 font-mono text-[11px]">
                    <div className="flex items-center justify-between">
                      <span>Qty: {item.qtyPallet} {item.unit}</span>
                      <span className="text-blue-600 font-bold">Batch: {item.noBatch || '-'}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Box: {item.boxAwal || item.batchAwal || '-'} s/d {item.boxAkhir || item.batchAkhir || '-'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-slate-500 text-xs italic">
              Slot {selectedBin} saat ini kosong dan siap diisi.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
