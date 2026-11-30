import React, { useState, useEffect } from 'react';
import {
  PalletRecord,
  SuratJalanRecord,
  MasterWarehouse,
  MasterRoute,
  DEFAULT_MASTER_WAREHOUSES,
  DEFAULT_MASTER_ROUTES,
  computePalletStockStatus,
  resolvePalletWarehouseLocation,
  resolveWarehouseForBin,
  resolveBinWarehouseDisplayLabel,
  getBinMaxCapacity,
  isPalletPendingBinPlot,
  mapGroupToCanonicalWarehouse
} from '../types/warehouse';
import { QrCodeRenderer } from './QrCodeRenderer';
import { BarcodeRenderer } from './BarcodeRenderer';
import { exportPalletsToCsv } from '../utils/exporter';
import { downloadBinManifestPdf } from '../utils/pdfGenerator';
import { sortBinRecordsByLoadingOrder } from '../utils/binSorting';
import { getPalletBatches } from '../utils/batchCalculator';
import { PrintBinManifestModal } from './PrintBinManifestModal';
import {
  MapPin,
  X,
  FileSpreadsheet,
  Printer,
  Box,
  Layers,
  Calendar,
  Barcode,
  Tag,
  FileDown,
  GripVertical,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Edit3,
  Save,
  ArrowRightLeft,
  AlertTriangle
} from 'lucide-react';

interface BinDetailModalProps {
  binCode: string | null;
  warehouseLabel?: string;
  records: PalletRecord[];
  masterWarehouses?: MasterWarehouse[];
  masterRoutes?: MasterRoute[];
  suratJalanHistory?: SuratJalanRecord[];
  isOpen: boolean;
  onClose: () => void;
  onPrintPallet?: (record: PalletRecord) => void;
  onPrintManifest?: (binCode: string) => void;
  onReorderPallets?: (orderedRecords: PalletRecord[]) => Promise<void> | void;
  onProcessOutbound?: (palletIds: string[], destination: string, petugas?: string) => Promise<void> | void;
  onRestoreOutbound?: (palletIds: string[]) => Promise<void> | void;
  onPlotPendingPallet?: (record: PalletRecord, targetBin: string) => Promise<void> | void;
  onPlotPendingPalletsBatch?: (records: PalletRecord[], targetBin: string) => Promise<void> | void;
  onUpdateMasterWarehouse?: (updatedWarehouse: MasterWarehouse) => void;
}

export const BinDetailModal: React.FC<BinDetailModalProps> = ({
  binCode,
  warehouseLabel,
  records,
  masterWarehouses = DEFAULT_MASTER_WAREHOUSES,
  masterRoutes = DEFAULT_MASTER_ROUTES,
  suratJalanHistory = [],
  isOpen,
  onClose,
  onPrintPallet,
  onPrintManifest,
  onReorderPallets,
  onProcessOutbound,
  onRestoreOutbound,
  onPlotPendingPallet,
  onPlotPendingPalletsBatch,
  onUpdateMasterWarehouse
}) => {
  const [isPrintManifestOpen, setIsPrintManifestOpen] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [reorderSuccessMsg, setReorderSuccessMsg] = useState<string | null>(null);
  const [isEditingCap, setIsEditingCap] = useState(false);
  const [capInput, setCapInput] = useState('');
  const [plottingId, setPlottingId] = useState<string | null>(null);
  const [selectedPendingIds, setSelectedPendingIds] = useState<Set<string>>(new Set());
  const [isBulkPlotting, setIsBulkPlotting] = useState(false);

  useEffect(() => {
    setSelectedPendingIds(new Set());
  }, [binCode, isOpen]);

  if (!isOpen || !binCode) return null;

  const upperBin = binCode.trim().toUpperCase();
  const binWarehouse = resolveWarehouseForBin(upperBin, masterWarehouses, null);

  // Filter and sort all items stored in this Bin (exclude pendingBinPlot):
  const rawBinRecords = records.filter(
    (r) => !isPalletPendingBinPlot(r) && (r.lokasiBin || '').trim().toUpperCase() === upperBin
  );
  const resolvedWarehouseLabel =
    warehouseLabel?.trim().toUpperCase() ||
    resolveBinWarehouseDisplayLabel(upperBin, masterWarehouses, rawBinRecords);
  const itemsInBin = sortBinRecordsByLoadingOrder(rawBinRecords);
  const activeItems = itemsInBin.filter((r) => r.status !== 'OUT');
  const pickedItems = itemsInBin.filter((r) => r.status === 'OUT');

  const totalActiveQty = activeItems.reduce((sum, item) => sum + (Number(item.qtyPallet) || 0), 0);
  const uniqueActivePallets = new Set(activeItems.map((item) => item.nomorPallet || item.id)).size;
  const maxCap = getBinMaxCapacity(upperBin, binWarehouse);
  const isOver = uniqueActivePallets > maxCap;
  const isFull = uniqueActivePallets === maxCap;
  const sisaSlot = Math.max(0, maxCap - uniqueActivePallets);
  const hasBinOverride = Boolean(
    binWarehouse?.binCapacityOverrides &&
      Object.keys(binWarehouse.binCapacityOverrides).some(
        (k) => k.trim().toUpperCase() === upperBin
      )
  );

  const canonicalWhForBin = mapGroupToCanonicalWarehouse(binWarehouse?.locationGroup);
  const pendingIncomingForBinGroup = records.filter(
    (r) =>
      r.status !== 'OUT' &&
      isPalletPendingBinPlot(r) &&
      resolvePalletWarehouseLocation(r, masterWarehouses) === canonicalWhForBin
  );

  const handleSaveBinCapOverride = () => {
    if (!onUpdateMasterWarehouse || !binWarehouse) return;
    const nextNum = Math.floor(Number(capInput));
    if (!Number.isFinite(nextNum) || nextNum < 1 || nextNum > 100) return;
    const nextOverrides: Record<string, number> = {
      ...(binWarehouse.binCapacityOverrides || {}),
      [upperBin]: nextNum
    };
    onUpdateMasterWarehouse({
      ...binWarehouse,
      binCapacityOverrides: nextOverrides
    });
    setIsEditingCap(false);
    setReorderSuccessMsg(`Kapasitas Bin ${upperBin} diatur menjadi maks ${nextNum} Pallet.`);
    setTimeout(() => setReorderSuccessMsg(null), 3500);
  };

  const handleResetBinCapOverride = () => {
    if (!onUpdateMasterWarehouse || !binWarehouse) return;
    const nextOverrides = { ...(binWarehouse.binCapacityOverrides || {}) };
    Object.keys(nextOverrides).forEach((k) => {
      if (k.trim().toUpperCase() === upperBin) {
        delete nextOverrides[k];
      }
    });
    onUpdateMasterWarehouse({
      ...binWarehouse,
      binCapacityOverrides: nextOverrides
    });
    setIsEditingCap(false);
    setReorderSuccessMsg(`Kapasitas Bin ${upperBin} dikembalikan ke aturan default sisi.`);
    setTimeout(() => setReorderSuccessMsg(null), 3500);
  };

  const handleQuickPlotToThisBin = async (pallet: PalletRecord) => {
    if (!onPlotPendingPallet) return;
    const alreadyInBin = activeItems.some(
      (r) => (r.nomorPallet || '').trim().toUpperCase() === (pallet.nomorPallet || '').trim().toUpperCase()
    );
    if (!alreadyInBin && uniqueActivePallets >= maxCap) {
      setReorderSuccessMsg(
        `Bin ${upperBin} sudah penuh (${uniqueActivePallets}/${maxCap} Pallet). Naikkan kapasitas Bin atau pilih Bin lain.`
      );
      return;
    }
    try {
      setPlottingId(pallet.id);
      await onPlotPendingPallet(pallet, upperBin);
      setSelectedPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(pallet.id);
        return next;
      });
      setReorderSuccessMsg(`Pallet ${pallet.nomorPallet} berhasil diplot masuk ke Bin ${upperBin}!`);
      setTimeout(() => setReorderSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Gagal plot pallet ke bin:', err);
    } finally {
      setPlottingId(null);
    }
  };

  const selectedPendingList = pendingIncomingForBinGroup.filter((p) =>
    selectedPendingIds.has(p.id)
  );
  const allPendingSelected =
    pendingIncomingForBinGroup.length > 0 &&
    pendingIncomingForBinGroup.every((p) => selectedPendingIds.has(p.id));

  const togglePendingItem = (id: string) => {
    setSelectedPendingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllPending = () => {
    if (allPendingSelected) {
      setSelectedPendingIds(new Set());
    } else {
      setSelectedPendingIds(new Set(pendingIncomingForBinGroup.map((p) => p.id)));
    }
  };

  const handleBulkPlotToThisBin = async () => {
    if (selectedPendingList.length === 0) return;
    if (!onPlotPendingPalletsBatch && !onPlotPendingPallet) return;

    const existingKeys = new Set(
      activeItems.map((r) => (r.nomorPallet || '').trim().toUpperCase() || r.id)
    );
    const addedKeys = new Set<string>();
    selectedPendingList.forEach((p) => {
      const key = (p.nomorPallet || '').trim().toUpperCase() || p.id;
      if (!existingKeys.has(key)) addedKeys.add(key);
    });
    const projectedTotal = uniqueActivePallets + addedKeys.size;
    if (addedKeys.size > 0 && projectedTotal > maxCap) {
      setReorderSuccessMsg(
        `Bin ${upperBin} melebihi kapasitas (${projectedTotal}/${maxCap} Pallet). Kurangi centang atau naikkan kapasitas Bin.`
      );
      return;
    }

    try {
      setIsBulkPlotting(true);
      if (onPlotPendingPalletsBatch) {
        await onPlotPendingPalletsBatch(selectedPendingList, upperBin);
      } else if (onPlotPendingPallet) {
        for (const p of selectedPendingList) {
          await onPlotPendingPallet(p, upperBin);
        }
      }
      setSelectedPendingIds(new Set());
      setReorderSuccessMsg(
        `${selectedPendingList.length} Pallet berhasil diplot sekaligus ke Bin ${upperBin}!`
      );
      setTimeout(() => setReorderSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Gagal plot batch pallet ke bin:', err);
    } finally {
      setIsBulkPlotting(false);
    }
  };

  const handleExportBin = () => {
    exportPalletsToCsv(itemsInBin, `muatan_bin_${binCode.replace('.', '_')}`);
  };

  const handleDownloadPdf = async () => {
    try {
      setIsDownloadingPdf(true);
      await downloadBinManifestPdf(binCode, itemsInBin, undefined, resolvedWarehouseLabel);
    } catch (e) {
      console.error(e);
      setReorderSuccessMsg('Gagal mengunduh PDF Kartu Bin.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const applyReorder = async (fromIdx: number, toIdx: number) => {
    if (!onReorderPallets || isReordering) return;
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= itemsInBin.length ||
      toIdx >= itemsInBin.length
    ) {
      return;
    }
    const nextList = [...itemsInBin];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);

    try {
      setIsReordering(true);
      await onReorderPallets(nextList);
      setReorderSuccessMsg(
        `Urutan fisik pallet ${moved.nomorPallet || moved.barcodeNumber} dipindahkan ke posisi #${toIdx + 1}!`
      );
      setTimeout(() => setReorderSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Gagal menyimpan urutan pallet di Bin:', err);
    } finally {
      setIsReordering(false);
    }
  };

  // Build the direct web scan URL for this bin
  const scanUrl = typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}?bin=${encodeURIComponent(binCode)}`
    : `?bin=${binCode}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 flex flex-col max-h-[90vh] text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-200 dark:border-slate-800 gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-sm">
              <MapPin className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold font-mono">
                  Detail Muatan Bin: {binCode}
                </h3>
                <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-900">
                  {resolvedWarehouseLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Daftar seluruh pallet dan barang yang tersimpan di lokasi rak ini
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Summary Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 my-4">
          <div
            className={`p-3 rounded-xl border ${
              isOver
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800'
                : isFull
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <div className="text-[11px] font-semibold text-slate-500 uppercase flex items-center gap-1">
                <Box className="w-3.5 h-3.5 text-blue-600" /> Kapasitas Bin
              </div>
              {onUpdateMasterWarehouse && binWarehouse && !isEditingCap && (
                <button
                  type="button"
                  onClick={() => {
                    setCapInput(String(maxCap));
                    setIsEditingCap(true);
                  }}
                  className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
                  title={`Atur kapasitas maksimal khusus Bin ${upperBin}`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5 flex items-baseline gap-1.5">
              <span>
                {uniqueActivePallets} / {maxCap}
              </span>
              <span className="text-xs font-normal text-slate-500">Pallet</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  isOver
                    ? 'bg-rose-600 text-white'
                    : isFull
                    ? 'bg-amber-500 text-white'
                    : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {isOver
                  ? `OVER (+${uniqueActivePallets - maxCap})`
                  : isFull
                  ? 'PENUH'
                  : `Sisa ${sisaSlot} slot`}
              </span>
              {hasBinOverride && (
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                  Khusus
                </span>
              )}
            </div>
            {isEditingCap && (
              <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={capInput}
                  onChange={(e) => setCapInput(e.target.value)}
                  className="w-14 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded px-1.5 py-1"
                />
                <button
                  type="button"
                  onClick={handleSaveBinCapOverride}
                  className="p-1 rounded bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                  title="Simpan kapasitas Bin ini"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
                {hasBinOverride && (
                  <button
                    type="button"
                    onClick={handleResetBinCapOverride}
                    className="text-[10px] font-semibold px-1.5 py-1 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                    title="Reset ke aturan sisi default"
                  >
                    Default
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsEditingCap(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {pickedItems.length > 0 && (
              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold block mt-1">
                {pickedItems.length} Pallet telah diambil
              </span>
            )}
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-emerald-600" /> Muatan Sisa di Bin
            </div>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
              {totalActiveQty.toLocaleString('id-ID')} Box
            </div>
          </div>

          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-purple-600" /> Baris Item Aktif
            </div>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
              {activeItems.length} Baris
            </div>
          </div>

          <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div className="text-[10px] text-slate-500">
              <span className="font-bold block text-slate-800 dark:text-slate-200">QR Scan Link:</span>
              Kamera HP langsung buka list ini
            </div>
            <QrCodeRenderer
              value={scanUrl}
              size={54}
              showLabel={false}
              className="p-1 border-0 shadow-none shrink-0"
            />
          </div>
        </div>

        {/* Reorder Notification & Hint */}
        {reorderSuccessMsg && (
          <div className="mb-2 p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{reorderSuccessMsg}</span>
          </div>
        )}

        {/* Incoming Operan Siap Plot ke Bin ini (Bisa Centang Banyak) */}
        {(onPlotPendingPalletsBatch || onPlotPendingPallet) && pendingIncomingForBinGroup.length > 0 && (
          <div className="mb-3 p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <ArrowRightLeft className="w-3.5 h-3.5 text-indigo-600" />
                Operan Masuk ke {canonicalWhForBin} Menunggu Plot ({pendingIncomingForBinGroup.length} Pallet)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {uniqueActivePallets >= maxCap && (
                  <span className="text-[10px] font-bold text-rose-600 flex items-center gap-1 mr-1">
                    <AlertTriangle className="w-3 h-3" /> Bin {upperBin} penuh
                  </span>
                )}
                <button
                  type="button"
                  onClick={toggleSelectAllPending}
                  className="px-2 py-1 rounded-md border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-200 font-bold text-[10px] cursor-pointer"
                >
                  {allPendingSelected ? 'Batal Pilih' : 'Pilih Semua'}
                </button>
                <button
                  type="button"
                  disabled={selectedPendingList.length === 0 || isBulkPlotting}
                  onClick={handleBulkPlotToThisBin}
                  className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[10px] disabled:opacity-40 cursor-pointer"
                >
                  {isBulkPlotting
                    ? 'Menyimpan...'
                    : `Plot Tercentang ke ${upperBin} (${selectedPendingList.length})`}
                </button>
              </div>
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {pendingIncomingForBinGroup.map((p) => {
                const isChecked = selectedPendingIds.has(p.id);
                return (
                  <div
                    key={p.id}
                    onClick={() => togglePendingItem(p.id)}
                    className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] cursor-pointer transition-colors ${
                      isChecked
                        ? 'bg-indigo-100/80 dark:bg-indigo-900/50 border-indigo-500'
                        : 'bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800 hover:border-indigo-400'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => togglePendingItem(p.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="h-3.5 w-3.5 rounded border-indigo-300 text-indigo-600 cursor-pointer shrink-0"
                      />
                      <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200">
                        {p.nomorPallet}
                      </span>
                      <span className="font-semibold truncate max-w-[190px]">{p.namaBarang}</span>
                      <span className="text-slate-500">
                        ({p.qtyPallet} {p.unit} · Batch {p.noBatch || '-'})
                      </span>
                    </div>
                    {onPlotPendingPallet && (
                      <button
                        type="button"
                        disabled={plottingId === p.id || isBulkPlotting}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickPlotToThisBin(p);
                        }}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[10px] shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        {plottingId === p.id ? 'Menyimpan...' : `Plot ke ${upperBin}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Pallet Items List */}
        <div className="flex-1 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl mb-4">
          {itemsInBin.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">
              <Box className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                Belum ada data muatan di Bin {binCode}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Lokasi ini masih kosong dan siap diinput pada batch pallet berikutnya.
              </p>
            </div>
          ) : (
            <>
              {onReorderPallets && itemsInBin.length > 1 && (
                <div className="px-3 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-medium">
                    <GripVertical className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>
                      Seret baris (⋮⋮) atau klik tombol <strong>▲ / ▼</strong> untuk menyamakan urutan dengan fisik di lapangan.
                    </span>
                  </span>
                  {isReordering && (
                    <span className="text-[10px] font-bold text-blue-600 animate-pulse">
                      Menyimpan...
                    </span>
                  )}
                </div>
              )}
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/80 sticky top-0 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <tr>
                    {onReorderPallets && (
                      <th className="py-2.5 px-2 w-20 text-center" title="Seret atau klik panah untuk ubah urutan fisik">
                        Urut
                      </th>
                    )}
                    <th className="py-2.5 px-3 w-10 text-center">No</th>
                    <th className="py-2.5 px-3">No Pallet</th>
                    <th className="py-2.5 px-3">Kode Item</th>
                    <th className="py-2.5 px-3">Nama Barang</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3">No. Batch</th>
                    <th className="py-2.5 px-3">Rentang No. Box</th>
                    <th className="py-2.5 px-3">Barcode</th>
                    <th className="py-2.5 px-3 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {itemsInBin.map((item, idx) => {
                    const isOut = item.status === 'OUT';
                    const canReorder = Boolean(onReorderPallets) && itemsInBin.length > 1;
                    const isDraggingThis = draggedId === item.id;
                    const isDropTarget = dragOverId === item.id && draggedId !== item.id;

                    return (
                      <tr
                        key={item.id}
                        draggable={canReorder}
                        onDragStart={(e) => {
                          if (!canReorder) return;
                          setDraggedId(item.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', item.id);
                        }}
                        onDragOver={(e) => {
                          if (!canReorder || !draggedId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverId !== item.id) setDragOverId(item.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverId === item.id) setDragOverId(null);
                        }}
                        onDrop={async (e) => {
                          e.preventDefault();
                          const sourceId = draggedId;
                          setDraggedId(null);
                          setDragOverId(null);
                          if (!sourceId) return;
                          const fromIdx = itemsInBin.findIndex((x) => x.id === sourceId);
                          if (fromIdx !== -1 && fromIdx !== idx) {
                            await applyReorder(fromIdx, idx);
                          }
                        }}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverId(null);
                        }}
                        className={`transition-colors ${
                          isDraggingThis
                            ? 'opacity-45 bg-blue-50/70 dark:bg-blue-950/30'
                            : isDropTarget
                            ? 'bg-blue-50 dark:bg-blue-950/50 ring-2 ring-inset ring-blue-500'
                            : isOut
                            ? 'bg-slate-100/60 dark:bg-slate-800/20 text-slate-400'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        {onReorderPallets && (
                          <td className="py-2 px-2 text-center">
                            <div className="inline-flex items-center gap-0.5">
                              <span
                                className={`p-1 rounded ${
                                  canReorder
                                    ? 'cursor-grab active:cursor-grabbing text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                                    : 'text-slate-200 dark:text-slate-700'
                                }`}
                                title={canReorder ? 'Seret untuk pindah urutan pallet' : 'Hanya 1 pallet'}
                              >
                                <GripVertical className="w-4 h-4" />
                              </span>
                              <button
                                type="button"
                                disabled={!canReorder || idx === 0 || isReordering}
                                onClick={() => applyReorder(idx, idx - 1)}
                                className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                                title="Naikkan 1 posisi"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!canReorder || idx === itemsInBin.length - 1 || isReordering}
                                onClick={() => applyReorder(idx, idx + 1)}
                                className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                                title="Turunkan 1 posisi"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-center font-bold text-slate-500 font-mono">
                          {idx + 1}
                        </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">
                        {(() => {
                          const linkedSj = suratJalanHistory.find(
                            (sj) =>
                              sj.id === item.suratJalanId ||
                              sj.palletIds?.includes(item.id) ||
                              (item.noSuratJalan &&
                                sj.noSuratJalan?.toUpperCase() === item.noSuratJalan.toUpperCase())
                          );
                          const stockStatus = computePalletStockStatus(item, linkedSj);
                          const whLoc = resolvePalletWarehouseLocation(item, masterWarehouses);
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded border text-xs ${
                                  isOut
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 line-through'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-900'
                                }`}
                              >
                                {item.nomorPallet || '-'}
                              </span>
                              <span
                                className={`text-[10px] font-sans font-bold px-1.5 py-0.5 rounded border ${
                                  stockStatus === 'Ada'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                }`}
                              >
                                Stok: {stockStatus}
                              </span>
                              <span className="text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                {whLoc}
                              </span>
                              {isOut && (
                                <span className="text-[10px] font-sans font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                                  OUT: {item.tujuanPengambilan || 'Diambil'}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                        {item.kodeItem || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {item.namaBarang}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {item.qtyPallet} <span className="font-normal text-slate-500">{item.unit}</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-blue-700 dark:text-blue-400">
                        {(() => {
                          const batches = getPalletBatches(item);
                          if (batches.length > 1) {
                            return (
                              <div className="space-y-0.5">
                                {batches.map((b, bIdx) => (
                                  <div key={bIdx}>{b.noBatch || '-'}</div>
                                ))}
                              </div>
                            );
                          }
                          return item.noBatch || '-';
                        })()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        {(() => {
                          const batches = getPalletBatches(item);
                          if (batches.length > 1) {
                            return (
                              <div className="space-y-0.5">
                                {batches.map((b, bIdx) => (
                                  <div key={bIdx}>
                                    {b.boxAwal || '-'} - {b.boxAkhir || '-'}
                                  </div>
                                ))}
                              </div>
                            );
                          }
                          return `${item.boxAwal || item.batchAwal || '-'} - ${item.boxAkhir || item.batchAkhir || '-'}`;
                        })()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                        {item.barcodeNumber}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {onPrintPallet && (
                          <button
                            type="button"
                            onClick={() => onPrintPallet(item)}
                            className="p-1 text-slate-600 hover:text-blue-600 rounded"
                            title="Cetak label thermal pallet ini"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                </tbody>
              </table>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportBin}
              disabled={itemsInBin.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor Excel (.csv)</span>
            </button>

            {itemsInBin.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isDownloadingPdf}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg border border-emerald-300 dark:border-emerald-800 transition-colors disabled:opacity-50"
                  title="Unduh dokumen PDF kartu kendali muatan Bin ini"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Unduh PDF Bin</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPrintManifestOpen(true)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors shadow-sm"
                  title="Buka dialog cetak lembar manifest kendali Bin (QR Code & Daftar Barang)"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Lembar Bin (QR)</span>
                </button>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg"
          >
            Tutup
          </button>
        </div>

        {/* Print Bin Manifest Modal */}
        <PrintBinManifestModal
          isOpen={isPrintManifestOpen}
          onClose={() => setIsPrintManifestOpen(false)}
          binCode={binCode}
          warehouseLabel={resolvedWarehouseLabel}
          records={itemsInBin}
          masterWarehouses={masterWarehouses}
          masterRoutes={masterRoutes}
          onReorderPallets={onReorderPallets}
          onProcessOutbound={onProcessOutbound}
          onRestoreOutbound={onRestoreOutbound}
        />
      </div>
    </div>
  );
};
