import React, { useState, useMemo, useEffect } from 'react';
import {
  PalletRecord,
  SuratJalanRecord,
  MasterWarehouse,
  CANONICAL_WAREHOUSE_LOCATIONS,
  getWarehouseRackSlots,
  countUniqueActivePalletsInBin,
  getBinMaxCapacity,
  mapGroupToCanonicalWarehouse,
  isPalletPendingBinPlot,
  normalizeBinCode,
  isRackModeWarehouse,
  getRackDefinitionsForWarehouse,
  getRackSlotCodes
} from '../types/warehouse';
import { getPalletBatches } from '../utils/batchCalculator';
import {
  QrCode,
  X,
  Truck,
  CheckCircle2,
  AlertCircle,
  Plus,
  CheckSquare,
  Square,
  Layers,
  ArrowRight,
  LogOut,
  Loader2
} from 'lucide-react';

export interface PalletBinAllocationItem {
  pallet: PalletRecord;
  targetBin: string;
}

interface SuratJalanReceiveModalProps {
  isOpen: boolean;
  isolatedScanMode?: boolean;
  isLoadingSuratJalan?: boolean;
  requestedSjNo?: string;
  onClose: () => void;
  suratJalan: SuratJalanRecord | null;
  allRecords: PalletRecord[];
  masterWarehouses: MasterWarehouse[];
  defaultPetugas?: string;
  onAllocatePalletsToBins: (payload: {
    suratJalan: SuratJalanRecord;
    allocations: PalletBinAllocationItem[];
    targetWarehouse: string;
    petugas: string;
  }) => Promise<void>;
}

function resolveDefaultReceivingWarehouse(
  sj: SuratJalanRecord | null,
  warehouses: MasterWarehouse[]
): string {
  if (!sj) return 'Gd Krian';
  const raw = (sj.ruteTujuanKode || sj.ruteTujuanNama || '').trim();
  if (!raw) return 'Gd Krian';
  if (/krian/i.test(raw)) return 'Gd Krian';
  if (/137/i.test(raw)) return 'Gd 137';
  if (/sukodono|sja\s*3/i.test(raw)) return 'SJA 3 (SJA Sukodono)';

  const matchedWh = warehouses.find(
    (w) =>
      raw.toLowerCase().includes(w.namaGudang.toLowerCase()) ||
      raw.toLowerCase().includes(w.locationGroup.toLowerCase())
  );
  if (matchedWh) return mapGroupToCanonicalWarehouse(matchedWh.locationGroup);

  return raw.replace(/^PT\.?\s*SANTOS\s*JAYA\s*ABADI\s*[-–—]?\s*/i, '').trim() || raw;
}

export const SuratJalanReceiveModal: React.FC<SuratJalanReceiveModalProps> = ({
  isOpen,
  isolatedScanMode = false,
  isLoadingSuratJalan = false,
  requestedSjNo,
  onClose,
  suratJalan,
  allRecords,
  masterWarehouses,
  defaultPetugas = 'Petugas Penerima',
  onAllocatePalletsToBins
}) => {
  const [targetWarehouse, setTargetWarehouse] = useState<string>('Gd Krian');
  const [petugasName, setPetugasName] = useState<string>(defaultPetugas);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(
    masterWarehouses[0]?.id || ''
  );
  const [customBinInput, setCustomBinInput] = useState<string>('');

  // Daftar Bin tujuan yang dipilih (bisa > 1 Bin)
  const [selectedTargetBins, setSelectedTargetBins] = useState<string[]>([]);
  const [activeTargetBin, setActiveTargetBin] = useState<string>('');
  const [allocationMode, setAllocationMode] = useState<'per_bin' | 'per_pallet'>('per_bin');
  const [palletSearchTerm, setPalletSearchTerm] = useState<string>('');
  // Peta alokasi pallet.id -> targetBin
  const [binByPalletId, setBinByPalletId] = useState<Record<string, string>>({});
  // Checkbox seleksi pallet untuk aksi massal pada mode tabel
  const [checkedPalletIds, setCheckedPalletIds] = useState<Set<string>>(new Set());

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    count: number;
    binsSummary: { bin: string; count: number }[];
    warehouse: string;
  } | null>(null);

  const sjPallets = useMemo(() => {
    if (!suratJalan?.palletIds || suratJalan.palletIds.length === 0) return [];
    const idSet = new Set(suratJalan.palletIds);
    return allRecords.filter((r) => idSet.has(r.id));
  }, [suratJalan, allRecords]);

  // Reset & initialize form whenever Surat Jalan changes / modal opens
  useEffect(() => {
    if (!isOpen || !suratJalan) return;

    const resolvedWh = resolveDefaultReceivingWarehouse(suratJalan, masterWarehouses);
    setTargetWarehouse(resolvedWh);
    setPetugasName(defaultPetugas || 'Petugas Penerima');
    setErrorMsg(null);
    setSuccessInfo(null);
    setCustomBinInput('');

    // Auto-select matching warehouse for rack picker if applicable
    const matchingWh = masterWarehouses.find(
      (w) =>
        mapGroupToCanonicalWarehouse(w.locationGroup).toLowerCase() ===
          resolvedWh.toLowerCase() ||
        resolvedWh.toLowerCase().includes(w.namaGudang.toLowerCase())
    );
    if (matchingWh) {
      setSelectedWarehouseId(matchingWh.id);
    } else if (masterWarehouses.length > 0 && !selectedWarehouseId) {
      setSelectedWarehouseId(masterWarehouses[0].id);
    }

    // Pre-populate if any pallets already received/allocated into bins by this SJ
    const initialMap: Record<string, string> = {};
    const preBins: string[] = [];
    sjPallets.forEach((p) => {
      const alreadyReceivedHere =
        p.status === 'IN' &&
        !isPalletPendingBinPlot(p) &&
        (p.operHistory || []).some((op) => Boolean(op.binBaru));
      if (alreadyReceivedHere && p.lokasiBin) {
        const clean = normalizeBinCode(p.lokasiBin);
        initialMap[p.id] = clean;
        if (!preBins.includes(clean)) preBins.push(clean);
      }
    });
    setBinByPalletId(initialMap);
    setSelectedTargetBins(preBins);
    setActiveTargetBin(preBins[0] || '');
    setAllocationMode('per_bin');
    setPalletSearchTerm('');
    setCheckedPalletIds(new Set(sjPallets.map((p) => p.id)));
  }, [isOpen, suratJalan?.id]);

  const activePickerWarehouse = useMemo(
    () =>
      masterWarehouses.find((w) => w.id === selectedWarehouseId) ||
      masterWarehouses[0] ||
      null,
    [masterWarehouses, selectedWarehouseId]
  );

  const rackCfg = useMemo(
    () => getWarehouseRackSlots(activePickerWarehouse),
    [activePickerWarehouse]
  );

  // Occupancy map per bin (for capacity display & auto-distribute)
  const binCapacityInfoMap = useMemo(() => {
    const map = new Map<string, { occupied: number; max: number; remaining: number }>();
    rackCfg.allSlots.forEach((bin) => {
      const occupied = countUniqueActivePalletsInBin(allRecords, bin);
      const max = getBinMaxCapacity(bin, activePickerWarehouse);
      map.set(bin.toUpperCase(), {
        occupied,
        max,
        remaining: Math.max(0, max - occupied)
      });
    });
    return map;
  }, [rackCfg, allRecords, activePickerWarehouse]);

  // Live allocation summary grouped by Bin
  const allocationSummary = useMemo(() => {
    const counts = new Map<string, { bin: string; count: number; totalBox: number }>();
    let allocatedCount = 0;

    sjPallets.forEach((p) => {
      const target = (binByPalletId[p.id] || '').trim().toUpperCase();
      if (!target) return;
      allocatedCount += 1;
      const existing = counts.get(target) || { bin: target, count: 0, totalBox: 0 };
      existing.count += 1;
      existing.totalBox += Number(p.qtyPallet) || 0;
      counts.set(target, existing);
    });

    return {
      allocatedCount,
      unallocatedCount: Math.max(0, sjPallets.length - allocatedCount),
      bins: Array.from(counts.values())
    };
  }, [sjPallets, binByPalletId]);

  if (!isOpen) return null;

  const toggleTargetBin = (binCode: string) => {
    const clean = normalizeBinCode(binCode);
    const cleanUpper = clean.toUpperCase();
    if (!clean) return;
    setSelectedTargetBins((prev) => {
      const exists = prev.some((b) => b.toUpperCase() === cleanUpper);
      const next = exists ? prev.filter((b) => b.toUpperCase() !== cleanUpper) : [...prev, clean];
      if (!exists) {
        setActiveTargetBin(clean);
      } else if (activeTargetBin.toUpperCase() === cleanUpper) {
        setActiveTargetBin(next[0] || '');
      }
      if (exists) {
        setBinByPalletId((prevMap) => {
          const nextMap = { ...prevMap };
          Object.keys(nextMap).forEach((pid) => {
            if ((nextMap[pid] || '').trim().toUpperCase() === cleanUpper) {
              delete nextMap[pid];
            }
          });
          return nextMap;
        });
      }
      return next;
    });
    setErrorMsg(null);
  };

  const handleAddCustomBins = () => {
    const tokens = customBinInput
      .split(/[,;\n]+/)
      .map((t) => normalizeBinCode(t))
      .filter(Boolean);

    if (tokens.length === 0) return;

    setSelectedTargetBins((prev) => {
      const next = [...prev];
      tokens.forEach((t) => {
        if (!next.some((b) => b.toUpperCase() === t.toUpperCase())) next.push(t);
      });
      return next;
    });
    setActiveTargetBin(tokens[0]);
    setCustomBinInput('');
    setErrorMsg(null);
  };

  const handleTogglePalletForActiveBin = (palletId: string) => {
    if (!activeTargetBin) return;
    const activeUpper = activeTargetBin.toUpperCase();
    setBinByPalletId((prev) => {
      const next = { ...prev };
      const current = (next[palletId] || '').trim().toUpperCase();
      if (current === activeUpper) {
        delete next[palletId];
      } else {
        next[palletId] = activeTargetBin;
      }
      return next;
    });
    setErrorMsg(null);
  };

  const handleCheckUnassignedIntoActiveBin = (limitToRemainingCap = false) => {
    if (!activeTargetBin) return;
    const activeUpper = activeTargetBin.toUpperCase();
    const unassigned = sjPallets.filter((p) => !(binByPalletId[p.id] || '').trim());
    if (unassigned.length === 0) return;

    let toAssign = unassigned;
    if (limitToRemainingCap) {
      const capInfo = binCapacityInfoMap.get(activeUpper);
      const alreadyCheckedHere = sjPallets.filter(
        (p) => (binByPalletId[p.id] || '').trim().toUpperCase() === activeUpper
      ).length;
      const rem = capInfo ? Math.max(0, capInfo.remaining - alreadyCheckedHere) : unassigned.length;
      if (rem > 0) {
        toAssign = unassigned.slice(0, rem);
      }
    }

    setBinByPalletId((prev) => {
      const next = { ...prev };
      toAssign.forEach((p) => {
        next[p.id] = activeTargetBin;
      });
      return next;
    });
    setErrorMsg(null);
  };

  const handleClearActiveBin = () => {
    if (!activeTargetBin) return;
    const activeUpper = activeTargetBin.toUpperCase();
    setBinByPalletId((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((pid) => {
        if ((next[pid] || '').trim().toUpperCase() === activeUpper) {
          delete next[pid];
        }
      });
      return next;
    });
    setErrorMsg(null);
  };

  const addAndActivateTargetBin = (binCode: string) => {
    const clean = normalizeBinCode(binCode);
    if (!clean) return;
    setSelectedTargetBins((prev) =>
      prev.some((b) => b.toUpperCase() === clean.toUpperCase()) ? prev : [...prev, clean]
    );
    setActiveTargetBin(clean);
    setErrorMsg(null);
  };

  const handleToggleCheckPallet = (id: string) => {
    setCheckedPalletIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleCheckAll = () => {
    if (checkedPalletIds.size === sjPallets.length) {
      setCheckedPalletIds(new Set());
    } else {
      setCheckedPalletIds(new Set(sjPallets.map((p) => p.id)));
    }
  };

  const handleRowBinChange = (palletId: string, val: string) => {
    const clean = val.toUpperCase();
    setBinByPalletId((prev) => ({
      ...prev,
      [palletId]: clean
    }));
    setErrorMsg(null);
  };

  const handleSaveAllocations = async () => {
    if (!suratJalan) return;
    const cleanWarehouse = targetWarehouse.trim();
    if (!cleanWarehouse) {
      setErrorMsg('Nama gudang penerima tidak boleh kosong.');
      return;
    }

    const allocations: PalletBinAllocationItem[] = [];
    sjPallets.forEach((p) => {
      const chosenBin = (binByPalletId[p.id] || '').trim().toUpperCase();
      if (chosenBin && chosenBin !== 'BELUM PLOT') {
        allocations.push({ pallet: p, targetBin: chosenBin });
      }
    });

    if (allocations.length === 0) {
      setErrorMsg(
        'Belum ada pallet yang diberi nomor Bin tujuan. Pilih atau ketik nomor Bin minimal pada 1 pallet.'
      );
      return;
    }

    try {
      setIsSaving(true);
      setErrorMsg(null);
      await onAllocatePalletsToBins({
        suratJalan,
        allocations,
        targetWarehouse: cleanWarehouse,
        petugas: petugasName.trim() || 'Petugas Penerima'
      });

      const binSummaryMap = new Map<string, number>();
      allocations.forEach((a) => {
        binSummaryMap.set(a.targetBin, (binSummaryMap.get(a.targetBin) || 0) + 1);
      });

      setSuccessInfo({
        count: allocations.length,
        binsSummary: Array.from(binSummaryMap.entries()).map(([bin, count]) => ({
          bin,
          count
        })),
        warehouse: cleanWarehouse
      });
    } catch (err) {
      console.error('Failed to allocate SJ pallets to bins:', err);
      setErrorMsg('Gagal menyimpan alokasi Bin penerimaan. Silakan coba lagi.');
    } finally {
      setIsSaving(false);
    }
  };

  const containerClass = isolatedScanMode
    ? 'min-h-screen bg-slate-100 dark:bg-slate-950 p-3 sm:p-6 flex items-start justify-center'
    : 'fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto';

  const cardClass = isolatedScanMode
    ? 'bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto'
    : 'bg-white dark:bg-slate-900 rounded-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[94vh] flex flex-col my-auto';

  // Loading / Not Found fallback (especially when opened via QR URL before Firestore sync completes)
  if (!suratJalan) {
    return (
      <div className={containerClass}>
        <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 text-center space-y-4 my-auto">
          <div className="w-12 h-12 rounded-2xl bg-blue-100 dark:bg-blue-950 text-blue-600 flex items-center justify-center mx-auto">
            {isLoadingSuratJalan ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <AlertCircle className="w-6 h-6 text-amber-600" />
            )}
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isLoadingSuratJalan
                ? 'Memuat Data Surat Jalan...'
                : 'Surat Jalan Tidak Ditemukan'}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {isLoadingSuratJalan
                ? `Sedang mengambil data ${requestedSjNo || 'Surat Jalan'} dari server.`
                : `Dokumen ${requestedSjNo || 'Surat Jalan'} tidak ditemukan atau belum tersinkron.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            {isolatedScanMode ? 'Masuk ke Aplikasi Utama' : 'Tutup'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={containerClass}>
      <div className={cardClass}>
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-blue-600 to-indigo-700 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/15 rounded-xl backdrop-blur-xs">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-extrabold leading-tight">
                Penerimaan & Alokasi Bin Surat Jalan
              </h2>
              <p className="text-xs text-blue-100 mt-0.5">
                No. SJ: <strong>{suratJalan.noSuratJalan}</strong> · {suratJalan.ruteDariNama}{' '}
                → {suratJalan.ruteTujuanKode || suratJalan.ruteTujuanNama}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {isolatedScanMode ? (
              <>
                <LogOut className="w-4 h-4" />
                <span>Masuk Aplikasi</span>
              </>
            ) : (
              <>
                <X className="w-4 h-4" />
                <span>Tutup</span>
              </>
            )}
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 space-y-5 overflow-y-auto flex-1">
          {/* Shipment Info & Receiving Warehouse */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5">
            <div className="space-y-1 text-xs">
              <div className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-blue-600" />
                <span>Info Pengiriman</span>
              </div>
              <div className="font-bold text-slate-900 dark:text-white">
                {suratJalan.namaVendorArmada || '-'} ({suratJalan.noPolisi || '-'})
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                Driver: {suratJalan.namaDriver || '-'} · Total: <strong>{sjPallets.length} Pallet</strong> (
                {suratJalan.grandTotalBox} Box)
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-slate-500 block mb-1">
                Gudang Penerima *
              </label>
              <input
                type="text"
                value={targetWarehouse}
                onChange={(e) => setTargetWarehouse(e.target.value)}
                placeholder="Cth: Gd Mergonoto Land / Gd Krian"
                className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {[
                  ...CANONICAL_WAREHOUSE_LOCATIONS,
                  ...(suratJalan.ruteTujuanKode &&
                  !CANONICAL_WAREHOUSE_LOCATIONS.some(
                    (c) => c.toLowerCase() === suratJalan.ruteTujuanKode.toLowerCase()
                  )
                    ? [suratJalan.ruteTujuanKode]
                    : [])
                ].map((whName) => (
                  <button
                    key={whName}
                    type="button"
                    onClick={() => {
                      setTargetWarehouse(whName);
                      const matchingWh = masterWarehouses.find(
                        (w) =>
                          mapGroupToCanonicalWarehouse(w.locationGroup).toLowerCase() ===
                            whName.toLowerCase() ||
                          whName.toLowerCase().includes(w.namaGudang.toLowerCase())
                      );
                      if (matchingWh) setSelectedWarehouseId(matchingWh.id);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer transition-colors ${
                      targetWarehouse.toLowerCase() === whName.toLowerCase()
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {whName}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold uppercase text-slate-500 block mb-1">
                Nama Petugas Penerima *
              </label>
              <input
                type="text"
                value={petugasName}
                onChange={(e) => setPetugasName(e.target.value)}
                placeholder="Nama petugas penerima"
                className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Tercatat otomatis pada riwayat oper & penerimaan barang.
              </p>
            </div>
          </div>

          {/* Success Banner */}
          {successInfo && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 space-y-2">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>
                  Berhasil! {successInfo.count} Pallet telah dialokasikan ke{' '}
                  {successInfo.binsSummary.length} Bin di {successInfo.warehouse}.
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {successInfo.binsSummary.map((b) => (
                  <span
                    key={b.bin}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-200 font-mono"
                  >
                    Bin {b.bin}: {b.count} Pallet
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* PLOT PALLET KE BIN (PER-BIN CHECKLIST OR PER-PALLET TABLE) */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Plot Pallet ke Bin ({sjPallets.length} Pallet)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pilih atau tambahkan nomor Bin tujuan, lalu centang nomor pallet mana saja yang masuk ke Bin tersebut.
                  </p>
                </div>
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAllocationMode('per_bin')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    allocationMode === 'per_bin'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Per-Bin (Centang Pallet)
                </button>
                <button
                  type="button"
                  onClick={() => setAllocationMode('per_pallet')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition-colors ${
                    allocationMode === 'per_pallet'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  Tabel Per-Pallet
                </button>
              </div>
            </div>

            {sjPallets.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Surat Jalan ini tidak memiliki daftar pallet terhubung (atau data pallet belum tersinkron).
              </div>
            ) : allocationMode === 'per_bin' ? (
              <div className="p-4 space-y-4">
                {/* Inline Bin Picker Bar (Langsung di dalam Plot Pallet ke Bin) */}
                <div className="flex flex-col lg:flex-row gap-2 bg-slate-50 dark:bg-slate-800/50 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                  {masterWarehouses.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {masterWarehouses.length > 1 && (
                        <select
                          value={activePickerWarehouse?.id || ''}
                          onChange={(e) => setSelectedWarehouseId(e.target.value)}
                          className="px-2.5 py-2 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                        >
                          {masterWarehouses.map((wh) => (
                            <option key={wh.id} value={wh.id}>
                              {wh.locationGroup} — {wh.namaGudang}
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            addAndActivateTargetBin(e.target.value);
                          }
                        }}
                        className="px-2.5 py-2 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                      >
                        <option value="">+ Pilih Lokasi dari Denah Rak...</option>
                        {isRackModeWarehouse(activePickerWarehouse) ? (
                          getRackDefinitionsForWarehouse(activePickerWarehouse).map((rack) => (
                            <optgroup
                              key={`sj-rack-${rack.code}`}
                              label={`Rak ${rack.code} (${rack.levels.length} tingkat × ${rack.rowCount} baris)`}
                            >
                              {getRackSlotCodes(rack).map((bin) => {
                                const cap = binCapacityInfoMap.get(bin.toUpperCase());
                                return (
                                  <option key={`opt-r-${bin}`} value={bin}>
                                    {bin}{cap ? ` (${cap.occupied}/${cap.max})` : ''}
                                  </option>
                                );
                              })}
                            </optgroup>
                          ))
                        ) : (
                          <>
                            <optgroup label={`Sisi Kiri (${rackCfg.leftPrefix})`}>
                              {rackCfg.slotsA.map((bin) => {
                                const cap = binCapacityInfoMap.get(bin.toUpperCase());
                                return (
                                  <option key={`opt-a-${bin}`} value={bin}>
                                    Bin {bin}{cap ? ` (${cap.occupied}/${cap.max})` : ''}
                                  </option>
                                );
                              })}
                            </optgroup>
                            <optgroup label={`Sisi Kanan (${rackCfg.rightPrefix})`}>
                              {rackCfg.slotsB.map((bin) => {
                                const cap = binCapacityInfoMap.get(bin.toUpperCase());
                                return (
                                  <option key={`opt-b-${bin}`} value={bin}>
                                    Bin {bin}{cap ? ` (${cap.occupied}/${cap.max})` : ''}
                                  </option>
                                );
                              })}
                            </optgroup>
                          </>
                        )}
                      </select>
                    </div>
                  )}

                  <div className="flex flex-1 gap-2">
                    <input
                      type="text"
                      value={customBinInput}
                      onChange={(e) => setCustomBinInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomBins();
                        }
                      }}
                      placeholder="Atau ketik Bin manual (cth: ML-1, ML-2)..."
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomBins}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Tambah Bin</span>
                    </button>
                  </div>
                </div>

                {selectedTargetBins.length === 0 ? (
                  <div className="p-5 rounded-xl border-2 border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-center space-y-3">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Pilih atau ketik nomor Bin di atas (atau klik cepat di bawah) untuk mulai mencentang nomor pallet.
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 max-w-md mx-auto">
                      {rackCfg.slotsA.slice(0, 4).map((b) => (
                        <button
                          key={`quick-${b}`}
                          type="button"
                          onClick={() => toggleTargetBin(b)}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 text-xs font-mono font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer"
                        >
                          + Bin {b}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Bin Tabs Bar */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold uppercase text-slate-500">
                        Klik Bin di bawah untuk mencentang nomor palletnya:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {selectedTargetBins.map((bin) => {
                          const isActive = bin.toUpperCase() === activeTargetBin.toUpperCase();
                          const assignedCountHere = sjPallets.filter(
                            (p) => (binByPalletId[p.id] || '').trim().toUpperCase() === bin.toUpperCase()
                          ).length;
                          const cap = binCapacityInfoMap.get(bin.toUpperCase());
                          const totalAfterPlot = (cap?.occupied || 0) + assignedCountHere;
                          const isOverCap = cap ? totalAfterPlot > cap.max : false;

                          return (
                            <div
                              key={`tab-${bin}`}
                              className={`inline-flex items-center rounded-xl border transition-all ${
                                isActive
                                  ? 'bg-blue-600 text-white border-blue-700 shadow-sm ring-2 ring-blue-200 dark:ring-blue-900'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-blue-400'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveTargetBin(bin)}
                                className="px-3 py-2 text-left cursor-pointer flex items-center gap-2"
                              >
                                <span className="font-mono font-extrabold text-xs">Bin {bin}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                                    isActive
                                      ? 'bg-white/20 text-white'
                                      : isOverCap
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                                  }`}
                                >
                                  {assignedCountHere} plt
                                  {cap ? ` (${totalAfterPlot}/${cap.max})` : ''}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleTargetBin(bin)}
                                className={`pr-2.5 pl-1 py-2 cursor-pointer ${
                                  isActive
                                    ? 'text-blue-100 hover:text-white'
                                    : 'text-slate-400 hover:text-rose-600'
                                }`}
                                title={`Hapus Bin ${bin}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Active Bin Checklist Panel */}
                    {activeTargetBin && (() => {
                      const activeUpper = activeTargetBin.toUpperCase();
                      const activeCap = binCapacityInfoMap.get(activeUpper);
                      const assignedToActive = sjPallets.filter(
                        (p) => (binByPalletId[p.id] || '').trim().toUpperCase() === activeUpper
                      );
                      const unassignedPallets = sjPallets.filter(
                        (p) => !(binByPalletId[p.id] || '').trim()
                      );
                      const remainingCapForActive = activeCap
                        ? Math.max(0, activeCap.remaining - assignedToActive.length)
                        : null;
                      const q = palletSearchTerm.trim().toLowerCase();
                      const visiblePallets = q
                        ? sjPallets.filter(
                            (p) =>
                              (p.nomorPallet || '').toLowerCase().includes(q) ||
                              (p.namaBarang || '').toLowerCase().includes(q) ||
                              (p.noBatch || '').toLowerCase().includes(q) ||
                              (p.kodeItem || '').toLowerCase().includes(q)
                          )
                        : sjPallets;

                      return (
                        <div className="rounded-xl border-2 border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-mono font-extrabold text-xs">
                                Bin {activeTargetBin}
                              </span>
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                {assignedToActive.length} Pallet dicentang
                              </span>
                              {activeCap && (
                                <span
                                  className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                                    activeCap.occupied + assignedToActive.length > activeCap.max
                                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  Slot: {activeCap.occupied + assignedToActive.length}/{activeCap.max}
                                  {remainingCapForActive !== null && remainingCapForActive > 0
                                    ? ` · Sisa ${remainingCapForActive}`
                                    : activeCap.occupied + assignedToActive.length > activeCap.max
                                    ? ' · OVER'
                                    : ' · PENUH'}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={palletSearchTerm}
                                onChange={(e) => setPalletSearchTerm(e.target.value)}
                                placeholder="Cari No. Pallet / Barang..."
                                className="w-44 px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                              />
                              {remainingCapForActive !== null &&
                                remainingCapForActive > 0 &&
                                unassignedPallets.length > remainingCapForActive && (
                                  <button
                                    type="button"
                                    onClick={() => handleCheckUnassignedIntoActiveBin(true)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Isi Sisa Slot ({remainingCapForActive} Plt)
                                  </button>
                                )}
                              {unassignedPallets.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleCheckUnassignedIntoActiveBin(false)}
                                  className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Centang Semua Belum Diplot ({unassignedPallets.length})
                                </button>
                              )}
                              {assignedToActive.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleClearActiveBin}
                                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                                >
                                  Kosongkan Bin Ini
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Checkable Pallet Cards Grid */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                            {visiblePallets.map((p) => {
                              const assignedBin = (binByPalletId[p.id] || '').trim().toUpperCase();
                              const isCheckedHere = assignedBin === activeTargetBin.toUpperCase();
                              const isOtherBin = Boolean(assignedBin && !isCheckedHere);
                              const batches = getPalletBatches(p);
                              const batchStr =
                                batches.length > 0
                                  ? batches.map((b) => b.noBatch || '-').join(', ')
                                  : p.noBatch || '-';

                              return (
                                <button
                                  key={`chk-${p.id}`}
                                  type="button"
                                  onClick={() => handleTogglePalletForActiveBin(p.id)}
                                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                                    isCheckedHere
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-1 ring-emerald-400 shadow-2xs'
                                      : isOtherBin
                                      ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800 hover:border-blue-400'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                                  }`}
                                >
                                  <div className="pt-0.5 shrink-0">
                                    {isCheckedHere ? (
                                      <CheckSquare className="w-4 h-4 text-emerald-600" />
                                    ) : (
                                      <Square className="w-4 h-4 text-slate-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span className="font-mono font-extrabold text-xs text-slate-900 dark:text-white">
                                        {p.nomorPallet || '-'}
                                      </span>
                                      <span className="font-mono font-bold text-[11px] text-blue-600 dark:text-blue-400 shrink-0">
                                        {p.qtyPallet} {p.unit}
                                      </span>
                                    </div>
                                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
                                      {p.namaBarang}
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                                      <span className="font-mono text-slate-500 truncate max-w-[140px]">
                                        Batch: {batchStr}
                                      </span>
                                      {isCheckedHere ? (
                                        <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold font-mono">
                                          ✓ Bin {activeTargetBin}
                                        </span>
                                      ) : isOtherBin ? (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900 text-amber-900 dark:text-amber-200 font-bold font-mono">
                                          Di {assignedBin}
                                        </span>
                                      ) : (
                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold">
                                          Belum diplot
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex justify-end">
                  <button
                    type="button"
                    onClick={handleToggleCheckAll}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                  >
                    {checkedPalletIds.size === sjPallets.length && sjPallets.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                    <span>
                      {checkedPalletIds.size === sjPallets.length ? 'Batal Pilih Semua' : 'Pilih Semua Pallet'}
                    </span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 text-[11px] uppercase">
                      <tr>
                        <th className="py-2.5 px-3 w-8 text-center">Pilih</th>
                        <th className="py-2.5 px-2 w-8 text-center">No</th>
                        <th className="py-2.5 px-3">No. Pallet</th>
                        <th className="py-2.5 px-3">Barang & Batch</th>
                        <th className="py-2.5 px-3 text-center">Qty</th>
                        <th className="py-2.5 px-3 text-center">Bin Asal</th>
                        <th className="py-2.5 px-3 min-w-[230px]">Alokasi Bin Tujuan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sjPallets.map((p, idx) => {
                        const isChecked = checkedPalletIds.has(p.id);
                        const assignedBin = binByPalletId[p.id] || '';
                        const batches = getPalletBatches(p);
                        const quickDropdownOptions = Array.from(
                          new Set([...selectedTargetBins, ...rackCfg.allSlots])
                        );
                        return (
                          <tr
                            key={p.id}
                            className={`${
                              assignedBin.trim()
                                ? 'bg-emerald-50/40 dark:bg-emerald-950/10'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleToggleCheckPallet(p.id)}
                                className="cursor-pointer text-slate-500 hover:text-blue-600"
                              >
                                {isChecked ? (
                                  <CheckSquare className="w-4 h-4 text-blue-600" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">
                              <div>{p.nomorPallet || '-'}</div>
                              <div className="text-[10px] font-normal text-slate-400">
                                {p.kodeItem}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                {p.namaBarang}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500">
                                {batches.length > 0
                                  ? batches
                                      .map(
                                        (b) =>
                                          `${b.noBatch || '-'} (${b.boxAwal || '?'}-${b.boxAkhir || '?'})`
                                      )
                                      .join(', ')
                                  : p.noBatch || '-'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold">
                              {p.qtyPallet} {p.unit}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-slate-600 dark:text-slate-300">
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                                {p.lokasiBin || '-'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={
                                    quickDropdownOptions.includes(assignedBin.trim().toUpperCase())
                                      ? assignedBin.trim().toUpperCase()
                                      : ''
                                  }
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      handleRowBinChange(p.id, e.target.value);
                                    }
                                  }}
                                  className="w-28 px-2 py-1.5 text-[11px] font-mono font-bold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                                >
                                  <option value="">-- Pilih Bin --</option>
                                  {selectedTargetBins.length > 0 && (
                                    <optgroup label="Bin Terpilih">
                                      {selectedTargetBins.map((b) => (
                                        <option key={`sel-${b}`} value={b}>
                                          {b}
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                  <optgroup label={`Rak ${activePickerWarehouse?.namaGudang || 'Gudang'}`}>
                                    {rackCfg.allSlots.map((b) => (
                                      <option key={`rk-${b}`} value={b}>
                                        {b}
                                      </option>
                                    ))}
                                  </optgroup>
                                </select>

                                <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />

                                <input
                                  type="text"
                                  value={assignedBin}
                                  onChange={(e) => handleRowBinChange(p.id, e.target.value)}
                                  placeholder="Ketik Bin (cth: ML-1)"
                                  className={`w-28 px-2.5 py-1.5 text-xs font-mono font-bold rounded-lg border focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                                    assignedBin.trim()
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white'
                                  }`}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer Summary & Submit */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div>
              Siap dialokasikan: <strong>{allocationSummary.allocatedCount}</strong> dari{' '}
              <strong>{sjPallets.length}</strong> pallet ke{' '}
              <strong>{allocationSummary.bins.length}</strong> Bin
              {allocationSummary.unallocatedCount > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-semibold ml-1.5">
                  ({allocationSummary.unallocatedCount} belum diisi Bin)
                </span>
              )}
            </div>
            {allocationSummary.bins.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {allocationSummary.bins.map((b) => (
                  <span
                    key={b.bin}
                    className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 font-mono text-[10px] font-bold"
                  >
                    Bin {b.bin}: {b.count} plt ({b.totalBox} Box)
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {isolatedScanMode ? 'Batal / Masuk Aplikasi' : 'Batal'}
            </button>

            <button
              type="button"
              onClick={handleSaveAllocations}
              disabled={isSaving || allocationSummary.allocatedCount === 0}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-md disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isSaving
                  ? 'Menyimpan Alokasi...'
                  : `Simpan Alokasi Bin (${allocationSummary.allocatedCount} Pallet)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
