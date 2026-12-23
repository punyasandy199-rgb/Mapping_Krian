import React, { useState, useMemo, useEffect } from 'react';
import {
  PalletRecord,
  PalletRowInput,
  PalletQcStatus,
  PALLET_QC_STATUSES,
  PalletBatchEntry,
  WarehouseTransferEntry,
  MasterItem,
  MasterWarehouse,
  MasterRoute,
  SuratJalanRecord,
  DEFAULT_MASTER_WAREHOUSES,
  DEFAULT_MASTER_ROUTES,
  CANONICAL_WAREHOUSE_LOCATIONS,
  COMMON_UNITS,
  getWarehouseRackSlots,
  getBinMaxCapacity,
  isPalletPendingBinPlot,
  isRecordInWarehouse,
  isRecordInWarehouseArea,
  mapGroupToCanonicalWarehouse,
  resolveWarehouseForBin,
  resolveBinWarehouseDisplayLabel,
  resolvePalletWarehouseLocation,
  computePalletStockStatus,
  resolvePalletQcStatus,
  deriveAsalPacking,
  isSukodonoDestination,
  normalizeBinCode,
  parseBinCode,
  expandBinOptionsForWarehouse,
  isRackModeWarehouse,
  getRackDefinitionsForWarehouse,
  getRackSlotCodes,
  sanitizeBinInputValue
} from '../types/warehouse';
import { exportPalletsToCsv } from '../utils/exporter';
import { sortBinRecordsByLoadingOrder } from '../utils/binSorting';
import { calculateBatchBoxCount, getPalletBatches } from '../utils/batchCalculator';
import {
  downloadPalletLabelPdf,
  downloadPalletHistoryReportPdf,
  downloadBinManifestPdf
} from '../utils/pdfGenerator';
import { ThermalLabelCard } from './ThermalLabelCard';
import { PrintLabelModal } from './PrintLabelModal';
import { PrintBinManifestModal } from './PrintBinManifestModal';
import { QrCodeRenderer } from './QrCodeRenderer';
import {
  Search,
  Filter,
  FileSpreadsheet,
  Printer,
  FileDown,
  Trash2,
  Barcode,
  Layers,
  MapPin,
  CheckSquare,
  Square,
  Box,
  Tag,
  LayoutGrid,
  Table as TableIcon,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Edit3,
  Plus,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowRightLeft,
  Warehouse,
  Scale,
  Copy,
  Check,
  Package
} from 'lucide-react';

interface PalletHistoryTableProps {
  records: PalletRecord[];
  activeWarehouse?: MasterWarehouse | null;
  masterItems?: MasterItem[];
  masterWarehouses?: MasterWarehouse[];
  masterRoutes?: MasterRoute[];
  suratJalanHistory?: SuratJalanRecord[];
  onUpdateRecord?: (updated: PalletRecord) => Promise<void> | void;
  onReorderPallets?: (orderedRecords: PalletRecord[]) => Promise<void> | void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
  onClearScopedRecords?: (recordIds: string[]) => void;
  onNewInput: () => void;
  onAddPallets?: (rows: PalletRowInput[], lokasiBin: string) => Promise<void> | void;
  onProcessOutbound?: (palletIds: string[], destination: string, petugas?: string) => Promise<void> | void;
  onRestoreOutbound?: (palletIds: string[]) => Promise<void> | void;
}

function toDatetimeLocalValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function parseWeightKgFromItemName(namaBarang?: string): number | null {
  if (!namaBarang) return null;
  const multiMatch = namaBarang.match(/(\d+(?:[.,]\d+)?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)\s*KG\b/i);
  if (multiMatch) {
    const mult = parseFloat(multiMatch[1].replace(',', '.'));
    const kg = parseFloat(multiMatch[2].replace(',', '.'));
    if (Number.isFinite(mult) && Number.isFinite(kg) && mult > 0 && kg > 0) {
      return mult * kg;
    }
  }
  const singleMatch = namaBarang.match(/(\d+(?:[.,]\d+)?)\s*KG\b/i);
  if (singleMatch) {
    const kg = parseFloat(singleMatch[1].replace(',', '.'));
    if (Number.isFinite(kg) && kg > 0) return kg;
  }
  return null;
}

export const PalletHistoryTable: React.FC<PalletHistoryTableProps> = ({
  records,
  activeWarehouse = null,
  masterItems = [],
  masterWarehouses = DEFAULT_MASTER_WAREHOUSES,
  masterRoutes = DEFAULT_MASTER_ROUTES,
  suratJalanHistory = [],
  onUpdateRecord,
  onReorderPallets,
  onDeleteRecord,
  onClearAll,
  onClearScopedRecords,
  onNewInput,
  onAddPallets,
  onProcessOutbound,
  onRestoreOutbound
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBinFilter, setSelectedBinFilter] = useState<string>('ALL');
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState<string>(
    activeWarehouse?.id || 'AREA_ALL'
  );
  const [selectedStockFilter, setSelectedStockFilter] = useState<'ALL' | 'Ada' | 'Habis'>('ALL');
  const [selectedQcStatusFilter, setSelectedQcStatusFilter] = useState<'ALL' | PalletQcStatus>('ALL');
  const [selectedPackingFilter, setSelectedPackingFilter] = useState<'ALL' | 'Packing 1' | 'Packing 2'>('ALL');
  const [selectedOperFilter, setSelectedOperFilter] = useState<'ALL' | 'OPER_SJA3' | 'OPER_ANY' | 'PENDING_BIN' | 'BELUM_SJ'>('ALL');
  const [displayMode, setDisplayMode] = useState<'per_bin' | 'flat'>('per_bin');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activePrintRecord, setActivePrintRecord] = useState<PalletRecord | null>(null);

  useEffect(() => {
    setSelectedWarehouseFilter(activeWarehouse?.id || 'AREA_ALL');
    setSelectedBinFilter('ALL');
    setSelectedIds(new Set());
    setExpandedBinCodes(new Set());
  }, [activeWarehouse?.id]);

  // Per-Bin Accordion state: by default collapsed ("list per bin tidak perlu dilihatkan")
  const [expandedBinCodes, setExpandedBinCodes] = useState<Set<string>>(new Set());

  // Summary Stok per Item state (Ringkas vs Detail + Expand per item + Stok Ada vs Semua)
  const [isItemSummaryOpen, setIsItemSummaryOpen] = useState<boolean>(true);
  const [itemSummaryMode, setItemSummaryMode] = useState<'ringkas' | 'detail'>('ringkas');
  const [itemSummaryStockScope, setItemSummaryStockScope] = useState<'ACTIVE' | 'ALL'>('ACTIVE');
  const [expandedSummaryKeys, setExpandedSummaryKeys] = useState<Set<string>>(new Set());
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Drag-and-drop reorder state (scoped per Bin)
  const [draggedItem, setDraggedItem] = useState<{ id: string; binCode: string } | null>(null);
  const [dragOverItem, setDragOverItem] = useState<{ id: string; binCode: string } | null>(null);
  const [isReordering, setIsReordering] = useState(false);

  // Edit Pallet Modal state
  const [editingRecord, setEditingRecord] = useState<PalletRecord | null>(null);
  const [editBatches, setEditBatches] = useState<PalletBatchEntry[]>([]);
  const [editOperHistory, setEditOperHistory] = useState<WarehouseTransferEntry[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editSuccessMsg, setEditSuccessMsg] = useState<string | null>(null);

  // Quick Oper Gudang Modal state
  const [transferRecord, setTransferRecord] = useState<PalletRecord | null>(null);
  const [transferGudangAsal, setTransferGudangAsal] = useState<string>('SJA 3 (SJA Sukodono)');
  const [transferDari, setTransferDari] = useState<string>('SJA 3 (SJA Sukodono)');
  const [transferKe, setTransferKe] = useState<string>('Gd Krian');
  const [transferTanggal, setTransferTanggal] = useState<string>('');
  const [transferBinBaru, setTransferBinBaru] = useState<string>('');
  const [transferPetugas, setTransferPetugas] = useState<string>('');
  const [transferCatatan, setTransferCatatan] = useState<string>('');
  const [isSavingTransfer, setIsSavingTransfer] = useState(false);

  // Bulk Oper Gudang Modal state
  const [isBulkTransferOpen, setIsBulkTransferOpen] = useState(false);
  const [bulkTransferKe, setBulkTransferKe] = useState<string>('Gd Krian');
  const [bulkTransferTanggal, setBulkTransferTanggal] = useState<string>('');
  const [bulkTransferBinBaru, setBulkTransferBinBaru] = useState<string>('');
  const [bulkTransferPetugas, setBulkTransferPetugas] = useState<string>('');
  const [bulkTransferCatatan, setBulkTransferCatatan] = useState<string>('');
  const [isSavingBulkTransfer, setIsSavingBulkTransfer] = useState(false);

  const binUniqueCountMap = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    records.forEach((r) => {
      if (r.status === 'OUT' || isPalletPendingBinPlot(r)) return;
      const bin = (r.lokasiBin || '').trim().toUpperCase();
      if (!bin || bin === 'BELUM PLOT') return;
      if (!sets.has(bin)) sets.set(bin, new Set());
      sets.get(bin)!.add((r.nomorPallet || '').trim().toUpperCase() || r.id);
    });
    const counts = new Map<string, number>();
    sets.forEach((s, k) => counts.set(k, s.size));
    return counts;
  }, [records]);

  const getWarehouseBinGroups = (canonicalWh?: string) => {
    const targetCanonical = canonicalWh ? mapGroupToCanonicalWarehouse(canonicalWh) : '';
    const matching = masterWarehouses.filter(
      (w) =>
        w.status === 'ACTIVE' &&
        (!targetCanonical || mapGroupToCanonicalWarehouse(w.locationGroup) === targetCanonical)
    );
    const list = matching.length > 0 ? matching : masterWarehouses.filter((w) => w.status === 'ACTIVE');
    return list.map((wh) => {
      const cfg = getWarehouseRackSlots(wh);
      return { wh, cfg };
    });
  };

  const findLinkedSj = (item: PalletRecord) =>
    suratJalanHistory.find(
      (sj) =>
        sj.id === item.suratJalanId ||
        sj.palletIds?.includes(item.id) ||
        (item.noSuratJalan &&
          sj.noSuratJalan?.toUpperCase() === item.noSuratJalan.toUpperCase())
    ) || null;

  const toggleExpandBin = (binCode: string) => {
    setExpandedBinCodes((prev) => {
      const next = new Set(prev);
      if (next.has(binCode)) {
        next.delete(binCode);
      } else {
        next.add(binCode);
      }
      return next;
    });
  };

  const handleToggleAllBins = () => {
    if (expandedBinCodes.size === groupedBins.length) {
      setExpandedBinCodes(new Set());
    } else {
      setExpandedBinCodes(new Set(groupedBins.map((g) => g.binCode)));
    }
  };

  // Modal Cetak Label Thermal
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [modalRecords, setModalRecords] = useState<PalletRecord[]>([]);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Modal Cetak Manifest Lembar Bin
  const [binManifestTarget, setBinManifestTarget] = useState<{
    binCode: string;
    records: PalletRecord[];
  } | null>(null);

  // Open Edit Modal
  const handleStartEditRecord = (record: PalletRecord) => {
    const existingBatches = getPalletBatches(record);
    const initialBatches: PalletBatchEntry[] =
      existingBatches.length > 0
        ? existingBatches.map((b) => ({
            noBatch: b.noBatch || '',
            boxAwal: b.boxAwal || '',
            boxAkhir: b.boxAkhir || '',
            qtyBox: b.qtyBox
          }))
        : [{ noBatch: record.noBatch || '', boxAwal: record.boxAwal || '', boxAkhir: record.boxAkhir || '' }];

    const computedBoxSum = initialBatches.reduce((sum, b) => {
      const c = calculateBatchBoxCount(b.boxAwal, b.boxAkhir);
      return sum + (c?.isValid ? c.totalBox : 0);
    }, 0);

    const resolvedWh = resolvePalletWarehouseLocation(record, masterWarehouses);
    setEditingRecord({
      ...record,
      qtyPallet: computedBoxSum > 0 ? computedBoxSum : record.qtyPallet,
      statusQc: resolvePalletQcStatus(record),
      lokasiGudang: record.lokasiGudang || resolvedWh,
      gudangAsal: record.gudangAsal || record.operHistory?.[0]?.dariGudang || ''
    });
    setEditBatches(initialBatches);
    setEditOperHistory(
      (record.operHistory || []).map((op) => ({
        dariGudang: op.dariGudang || '',
        keGudang: op.keGudang || '',
        tanggalOper: op.tanggalOper || '',
        ...(op.binBaru ? { binBaru: op.binBaru } : {}),
        ...(op.petugas ? { petugas: op.petugas } : {}),
        ...(op.catatan ? { catatan: op.catatan } : {})
      }))
    );
    setEditError(null);
    setIsSavingEdit(false);
  };

  // Open Quick Oper Gudang Modal
  const handleOpenTransferModal = (record: PalletRecord) => {
    const currentWh = resolvePalletWarehouseLocation(record, masterWarehouses);
    const defaultOrigin =
      record.gudangAsal || record.operHistory?.[0]?.dariGudang || currentWh;

    // Smart default destination:
    // Dari SJA 3 -> default ke Gd Krian
    // Dari Gd Krian / Gd 137 -> default kembali ke SJA 3 (SJA Sukodono)
    const defaultDest =
      currentWh === 'SJA 3 (SJA Sukodono)' ? 'Gd Krian' : 'SJA 3 (SJA Sukodono)';

    setTransferRecord(record);
    setTransferGudangAsal(defaultOrigin);
    setTransferDari(currentWh);
    setTransferKe(defaultDest);
    setTransferTanggal(toDatetimeLocalValue());
    // Kosongkan Bin tujuan secara default saat oper antar gudang agar otomatis masuk antrean plot tim gudang tujuan
    setTransferBinBaru(defaultDest === currentWh ? record.lokasiBin || '' : '');
    setTransferPetugas('');
    setTransferCatatan('');
  };

  const handleConfirmTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferRecord || !onUpdateRecord) return;
    const isoDate = transferTanggal
      ? new Date(transferTanggal).toISOString()
      : new Date().toISOString();
    const rawBin = normalizeBinCode(transferBinBaru);
    const binClean = rawBin && rawBin.toUpperCase() !== 'BELUM PLOT' ? rawBin : '';
    const isMovingWarehouse = transferKe !== transferDari;
    const existingHistory = transferRecord.operHistory || [];
    const newEntry: WarehouseTransferEntry = {
      dariGudang: transferDari,
      keGudang: transferKe,
      tanggalOper: isoDate,
      ...(binClean ? { binBaru: binClean } : {}),
      ...(transferPetugas.trim() ? { petugas: transferPetugas.trim() } : {}),
      ...(transferCatatan.trim() ? { catatan: transferCatatan.trim() } : {})
    };
    const nextHistory = [...existingHistory, newEntry];
    const operStepNum = nextHistory.length;

    const nextBin = binClean || (isMovingWarehouse ? 'BELUM PLOT' : transferRecord.lokasiBin);
    const nextPendingPlot = !binClean && isMovingWarehouse;
    const binChanged = nextBin !== (transferRecord.lokasiBin || '').toUpperCase();

    const updated: PalletRecord = {
      ...transferRecord,
      lokasiGudang: transferKe,
      gudangAsal: transferGudangAsal || transferRecord.gudangAsal || transferDari,
      lokasiBin: nextBin,
      pendingBinPlot: nextPendingPlot,
      operHistory: nextHistory,
      ...(binChanged ? { binOrder: undefined } : {}),
      updatedAt: new Date().toISOString(),
      lastUpdateAction: `Oper Gudang ke-${operStepNum}: ${transferDari} → ${transferKe}${
        nextPendingPlot ? ' (Siap Plot Bin)' : ` (Bin ${nextBin})`
      }`
    };

    try {
      setIsSavingTransfer(true);
      await onUpdateRecord(updated);
      setTransferRecord(null);
      setEditSuccessMsg(
        nextPendingPlot
          ? `Pallet ${updated.nomorPallet} otomatis pindah ke ${transferKe} & menunggu tim gudang mengeplot nomor Bin!`
          : `Oper Gudang ke-${operStepNum} untuk Pallet ${updated.nomorPallet} (${transferDari} → ${transferKe} · Bin ${nextBin}) berhasil dicatat!`
      );
      setTimeout(() => setEditSuccessMsg(null), 5000);
    } catch (err) {
      console.error('Gagal menyimpan oper gudang:', err);
    } finally {
      setIsSavingTransfer(false);
    }
  };

  const handleOpenBulkTransfer = () => {
    const selectedList = records.filter((r) => selectedIds.has(r.id));
    if (selectedList.length === 0) return;
    const firstWh = resolvePalletWarehouseLocation(selectedList[0], masterWarehouses);
    setBulkTransferKe(firstWh === 'SJA 3 (SJA Sukodono)' ? 'Gd Krian' : 'SJA 3 (SJA Sukodono)');
    setBulkTransferTanggal(toDatetimeLocalValue());
    setBulkTransferBinBaru('');
    setBulkTransferPetugas('');
    setBulkTransferCatatan('');
    setIsBulkTransferOpen(true);
  };

  const handleConfirmBulkTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateRecord) return;
    const selectedList = records.filter((r) => selectedIds.has(r.id));
    if (selectedList.length === 0) return;

    const isoDate = bulkTransferTanggal
      ? new Date(bulkTransferTanggal).toISOString()
      : new Date().toISOString();
    const rawBin = normalizeBinCode(bulkTransferBinBaru);
    const binClean = rawBin && rawBin.toUpperCase() !== 'BELUM PLOT' ? rawBin : '';

    try {
      setIsSavingBulkTransfer(true);
      for (const rec of selectedList) {
        const currentWh = resolvePalletWarehouseLocation(rec, masterWarehouses);
        const isMovingWarehouse = bulkTransferKe !== currentWh;
        const nextHistory = [
          ...(rec.operHistory || []),
          {
            dariGudang: currentWh,
            keGudang: bulkTransferKe,
            tanggalOper: isoDate,
            ...(binClean ? { binBaru: binClean } : {}),
            ...(bulkTransferPetugas.trim() ? { petugas: bulkTransferPetugas.trim() } : {}),
            ...(bulkTransferCatatan.trim() ? { catatan: bulkTransferCatatan.trim() } : {})
          }
        ];
        const nextBin = binClean || (isMovingWarehouse ? 'BELUM PLOT' : rec.lokasiBin);
        const nextPendingPlot = !binClean && isMovingWarehouse;
        const binChanged = nextBin !== (rec.lokasiBin || '').toUpperCase();
        await onUpdateRecord({
          ...rec,
          lokasiGudang: bulkTransferKe,
          gudangAsal: rec.gudangAsal || rec.operHistory?.[0]?.dariGudang || currentWh,
          lokasiBin: nextBin,
          pendingBinPlot: nextPendingPlot,
          operHistory: nextHistory,
          ...(binChanged ? { binOrder: undefined } : {}),
          updatedAt: new Date().toISOString(),
          lastUpdateAction: `Oper Massal ke-${nextHistory.length}: ${currentWh} → ${bulkTransferKe}`
        });
      }
      setIsBulkTransferOpen(false);
      setSelectedIds(new Set());
      setEditSuccessMsg(
        `${selectedList.length} Pallet berhasil dioper ke ${bulkTransferKe}${
          binClean ? ` (Bin ${binClean})` : ' & siap diplot oleh tim gudang tujuan'
        }!`
      );
      setTimeout(() => setEditSuccessMsg(null), 5000);
    } catch (err) {
      console.error('Gagal menyimpan oper gudang massal:', err);
    } finally {
      setIsSavingBulkTransfer(false);
    }
  };

  const handleSaveEditRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord || !onUpdateRecord) return;
    setEditError(null);

    const noPalletClean = (editingRecord.nomorPallet || '').trim().toUpperCase();
    const binClean = normalizeBinCode(editingRecord.lokasiBin || '');
    const namaClean = (editingRecord.namaBarang || '').trim();
    const kodeClean = (editingRecord.kodeItem || '').trim().toUpperCase();
    const qtyNum = Number(editingRecord.qtyPallet);

    if (!noPalletClean) {
      setEditError('Nomor Pallet wajib diisi.');
      return;
    }
    if (!binClean) {
      setEditError('Lokasi Bin wajib diisi.');
      return;
    }
    if (!namaClean) {
      setEditError('Nama Barang wajib diisi.');
      return;
    }
    if (isNaN(qtyNum) || qtyNum <= 0) {
      setEditError('Qty / Pallet harus lebih dari 0.');
      return;
    }
    if (editBatches.length === 0) {
      setEditError('Minimal harus ada 1 Batch pada pallet ini.');
      return;
    }

    const cleanedBatches: PalletBatchEntry[] = [];
    for (let i = 0; i < editBatches.length; i++) {
      const b = editBatches[i];
      const nb = (b.noBatch || '').trim().toUpperCase();
      const ba = (b.boxAwal || '').trim().toUpperCase();
      const bk = (b.boxAkhir || '').trim().toUpperCase();
      if (!nb) {
        setEditError(`Batch #${i + 1}: No. Batch wajib diisi.`);
        return;
      }
      if (!ba || !bk) {
        setEditError(`Batch #${i + 1}: No. Box Awal & No. Box Akhir wajib diisi.`);
        return;
      }
      const calc = calculateBatchBoxCount(ba, bk);
      cleanedBatches.push({
        noBatch: nb,
        boxAwal: ba,
        boxAkhir: bk,
        ...(calc?.isValid ? { qtyBox: calc.totalBox } : {})
      });
    }

    const combinedNoBatch = cleanedBatches.map((b) => b.noBatch).join(', ');
    const firstBatch = cleanedBatches[0];
    const originalRecord = records.find((r) => r.id === editingRecord.id);
    const binChanged =
      originalRecord &&
      normalizeBinCode(originalRecord.lokasiBin).toUpperCase() !== binClean.toUpperCase();

    const cleanedOperHistory: WarehouseTransferEntry[] = editOperHistory
      .filter((op) => (op.dariGudang || '').trim() || (op.keGudang || '').trim())
      .map((op) => ({
        dariGudang: (op.dariGudang || '').trim() || 'SJA 3 (SJA Sukodono)',
        keGudang: (op.keGudang || '').trim() || 'Gd Krian',
        tanggalOper: op.tanggalOper || new Date().toISOString(),
        ...(op.binBaru?.trim() ? { binBaru: normalizeBinCode(op.binBaru) } : {}),
        ...(op.petugas?.trim() ? { petugas: op.petugas.trim() } : {}),
        ...(op.catatan?.trim() ? { catatan: op.catatan.trim() } : {})
      }));

    const resolvedGudang =
      (editingRecord.lokasiGudang || '').trim() ||
      resolvePalletWarehouseLocation(
        { lokasiBin: binClean, lokasiGudang: '' },
        masterWarehouses
      );

    const changedFields: string[] = [];
    if (originalRecord) {
      if ((originalRecord.nomorPallet || '').toUpperCase() !== noPalletClean) changedFields.push('No. Pallet');
      if (resolvePalletQcStatus(originalRecord) !== resolvePalletQcStatus(editingRecord)) changedFields.push('Status');
      if ((originalRecord.lokasiGudang || '') !== resolvedGudang) changedFields.push('Gudang');
      if (normalizeBinCode(originalRecord.lokasiBin).toUpperCase() !== binClean.toUpperCase()) changedFields.push('Bin');
      if ((originalRecord.namaBarang || '') !== namaClean || (originalRecord.kodeItem || '').toUpperCase() !== kodeClean) {
        changedFields.push('Barang');
      }
      if (Number(originalRecord.qtyPallet) !== qtyNum) changedFields.push('Qty');
      if ((originalRecord.noBatch || '').toUpperCase() !== combinedNoBatch.toUpperCase() ||
          (originalRecord.boxAwal || '').toUpperCase() !== firstBatch.boxAwal ||
          (originalRecord.boxAkhir || '').toUpperCase() !== firstBatch.boxAkhir) {
        changedFields.push('Batch/Box');
      }
      if ((originalRecord.operHistory || []).length !== cleanedOperHistory.length) {
        changedFields.push('Oper Gudang');
      }
      if ((originalRecord.keterangan || '').trim() !== (editingRecord.keterangan?.trim() || '')) {
        changedFields.push('Keterangan');
      }
    }

    const updated: PalletRecord = {
      ...editingRecord,
      nomorPallet: noPalletClean,
      statusQc: resolvePalletQcStatus(editingRecord),
      lokasiBin: binClean,
      pendingBinPlot: binClean.toUpperCase() === 'BELUM PLOT',
      lokasiGudang: resolvedGudang,
      ...(editingRecord.gudangAsal?.trim()
        ? { gudangAsal: editingRecord.gudangAsal.trim() }
        : { gudangAsal: '' }),
      operHistory: cleanedOperHistory,
      kodeItem: kodeClean,
      namaBarang: namaClean,
      qtyPallet: qtyNum,
      unit: editingRecord.unit || 'Box',
      noBatch: combinedNoBatch,
      boxAwal: firstBatch.boxAwal,
      boxAkhir: firstBatch.boxAkhir,
      batchAwal: firstBatch.boxAwal,
      batchAkhir: firstBatch.boxAkhir,
      batches: cleanedBatches,
      keterangan: editingRecord.keterangan?.trim() || '',
      updatedAt: new Date().toISOString(),
      lastUpdateAction:
        changedFields.length > 0
          ? `Edit Data (${changedFields.join(', ')})`
          : 'Edit Data Pallet',
      ...(binChanged ? { binOrder: undefined } : {})
    };

    try {
      setIsSavingEdit(true);
      await onUpdateRecord(updated);
      setEditingRecord(null);
      setEditSuccessMsg(
        `Data Pallet ${updated.nomorPallet} (${updated.lokasiGudang} · Bin ${updated.lokasiBin}) berhasil diperbarui!`
      );
      setTimeout(() => setEditSuccessMsg(null), 4000);
    } catch (err) {
      console.error('Gagal menyimpan perubahan pallet:', err);
      setEditError('Gagal menyimpan perubahan ke database. Silakan coba lagi.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Daftar gudang dalam area/lokasi aktif (mis. Gd. 137 hanya menampilkan sub-gudang Gd. 137)
  const areaWarehouses = useMemo(() => {
    const list = activeWarehouse
      ? masterWarehouses.filter((w) => w.locationGroup === activeWarehouse.locationGroup)
      : masterWarehouses;
    return [...list].sort((a, b) =>
      (a.namaGudang || a.kodeGudang).localeCompare(b.namaGudang || b.kodeGudang, undefined, {
        numeric: true
      })
    );
  }, [activeWarehouse, masterWarehouses]);

  const targetWarehousesForFilter = useMemo(() => {
    if (selectedWarehouseFilter !== 'AREA_ALL') {
      const chosen = areaWarehouses.find((w) => w.id === selectedWarehouseFilter);
      if (chosen) return [chosen];
    }
    if (areaWarehouses.length > 0) return areaWarehouses;
    return activeWarehouse ? [activeWarehouse] : masterWarehouses;
  }, [selectedWarehouseFilter, areaWarehouses, activeWarehouse, masterWarehouses]);

  const scopeDisplayLabel = useMemo(() => {
    if (selectedWarehouseFilter !== 'AREA_ALL') {
      const chosen = areaWarehouses.find((w) => w.id === selectedWarehouseFilter);
      if (chosen) return chosen.namaGudang;
    }
    if (activeWarehouse) {
      return areaWarehouses.length > 1
        ? `Area ${activeWarehouse.locationGroup}`
        : activeWarehouse.namaGudang;
    }
    return 'Semua Gudang';
  }, [selectedWarehouseFilter, areaWarehouses, activeWarehouse]);

  // Isolasi ketat data sesuai gudang/area yang dipilih (Gd. 137 tidak bisa melihat data Gd. Krian)
  const warehouseScopedRecords = useMemo(() => {
    if (!activeWarehouse && selectedWarehouseFilter === 'AREA_ALL') {
      return records;
    }
    if (selectedWarehouseFilter === 'AREA_ALL' && activeWarehouse) {
      return records.filter((item) =>
        isRecordInWarehouseArea(item, activeWarehouse.locationGroup, masterWarehouses)
      );
    }
    const targetWh =
      areaWarehouses.find((w) => w.id === selectedWarehouseFilter) || activeWarehouse;
    if (!targetWh) return records;
    return records.filter((item) =>
      isRecordInWarehouse(item, targetWh, masterWarehouses)
    );
  }, [records, activeWarehouse, selectedWarehouseFilter, areaWarehouses, masterWarehouses]);

  const binSideFilterOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [];
    targetWarehousesForFilter.forEach((wh) => {
      const cfg = getWarehouseRackSlots(wh);
      const showWhPrefix = targetWarehousesForFilter.length > 1;
      if (cfg.leftPrefix && !seen.has(cfg.leftPrefix)) {
        seen.add(cfg.leftPrefix);
        options.push({
          value: `PREFIX:${cfg.leftPrefix}`,
          label: `${showWhPrefix ? `${wh.namaGudang} · ` : ''}Sisi Kiri (${cfg.leftPrefix}.*)`
        });
      }
      if (cfg.rightPrefix && !seen.has(cfg.rightPrefix)) {
        seen.add(cfg.rightPrefix);
        options.push({
          value: `PREFIX:${cfg.rightPrefix}`,
          label: `${showWhPrefix ? `${wh.namaGudang} · ` : ''}Sisi Kanan (${cfg.rightPrefix}.*)`
        });
      }
    });
    return options;
  }, [targetWarehousesForFilter]);

  // Filter records inside active warehouse/area scope
  const filteredRecords = useMemo(() => {
    return warehouseScopedRecords.filter((item) => {
      const q = searchTerm.toLowerCase();
      const whLoc = resolvePalletWarehouseLocation(item, masterWarehouses);
      const linkedSj = findLinkedSj(item);
      const stockStatus = computePalletStockStatus(item, linkedSj);
      const qcStatus = resolvePalletQcStatus(item);
      const packingLabel = deriveAsalPacking(item.noBatch);

      const matchSearch =
        item.namaBarang.toLowerCase().includes(q) ||
        (item.kodeItem && item.kodeItem.toLowerCase().includes(q)) ||
        (item.nomorPallet && item.nomorPallet.toLowerCase().includes(q)) ||
        (item.noBatch && item.noBatch.toLowerCase().includes(q)) ||
        qcStatus.toLowerCase().includes(q) ||
        packingLabel.toLowerCase().includes(q) ||
        item.barcodeNumber.toLowerCase().includes(q) ||
        item.lokasiBin.toLowerCase().includes(q) ||
        whLoc.toLowerCase().includes(q) ||
        (item.gudangAsal && item.gudangAsal.toLowerCase().includes(q)) ||
        (item.boxAwal && item.boxAwal.toLowerCase().includes(q)) ||
        (item.boxAkhir && item.boxAkhir.toLowerCase().includes(q)) ||
        (item.batchAwal && item.batchAwal.toLowerCase().includes(q)) ||
        (item.batchAkhir && item.batchAkhir.toLowerCase().includes(q)) ||
        (item.batches &&
          item.batches.some(
            (b) =>
              b.noBatch.toLowerCase().includes(q) ||
              b.boxAwal.toLowerCase().includes(q) ||
              b.boxAkhir.toLowerCase().includes(q) ||
              deriveAsalPacking(b.noBatch).toLowerCase().includes(q)
          ));

      // Filter by Bin or Side Prefix
      const upperBin = (item.lokasiBin || '').trim().toUpperCase();
      const binPrefix = upperBin.split(/[.\s-]+/)[0];
      let matchBin = true;
      if (selectedBinFilter === 'ALL') {
        matchBin = true;
      } else if (selectedBinFilter.startsWith('PREFIX:')) {
        const targetPrefix = selectedBinFilter.slice('PREFIX:'.length).toUpperCase();
        matchBin = binPrefix === targetPrefix;
      } else if (selectedBinFilter === '5A' || selectedBinFilter === '5B') {
        matchBin = upperBin.startsWith(selectedBinFilter);
      } else {
        matchBin = upperBin === selectedBinFilter.toUpperCase();
      }

      const matchStock =
        selectedStockFilter === 'ALL' || stockStatus === selectedStockFilter;
      const matchQc =
        selectedQcStatusFilter === 'ALL' || qcStatus === selectedQcStatusFilter;
      const matchPacking =
        selectedPackingFilter === 'ALL' ||
        packingLabel.includes(selectedPackingFilter) ||
        (item.batches || []).some((b) => deriveAsalPacking(b.noBatch) === selectedPackingFilter);

      const isFromSja3Oper =
        (item.operHistory || []).some((op) => isSukodonoDestination(op.dariGudang)) ||
        Boolean(item.gudangAsal && isSukodonoDestination(item.gudangAsal) && ((item.operHistory?.length || 0) > 0 || isPalletPendingBinPlot(item))) ||
        (item.status === 'OUT' && whLoc === 'SJA 3 (SJA Sukodono)');
      const hasAnyOper = (item.operHistory || []).length > 0 || isPalletPendingBinPlot(item);
      const isPendingSj =
        (item.status === 'OUT' || isFromSja3Oper) &&
        !item.suratJalanId &&
        !item.noSuratJalan &&
        !linkedSj;

      const matchOper =
        selectedOperFilter === 'ALL'
          ? true
          : selectedOperFilter === 'OPER_SJA3'
          ? isFromSja3Oper
          : selectedOperFilter === 'OPER_ANY'
          ? hasAnyOper
          : selectedOperFilter === 'PENDING_BIN'
          ? isPalletPendingBinPlot(item)
          : isPendingSj;

      return matchSearch && matchBin && matchStock && matchQc && matchPacking && matchOper;
    });
  }, [
    warehouseScopedRecords,
    searchTerm,
    selectedBinFilter,
    selectedStockFilter,
    selectedQcStatusFilter,
    selectedPackingFilter,
    selectedOperFilter,
    masterWarehouses,
    suratJalanHistory
  ]);

  const operSja3Count = useMemo(() => {
    return warehouseScopedRecords.filter((item) => {
      const whLoc = resolvePalletWarehouseLocation(item, masterWarehouses);
      return (
        (item.operHistory || []).some((op) => isSukodonoDestination(op.dariGudang)) ||
        Boolean(
          item.gudangAsal &&
            isSukodonoDestination(item.gudangAsal) &&
            ((item.operHistory?.length || 0) > 0 || isPalletPendingBinPlot(item))
        ) ||
        (item.status === 'OUT' && whLoc === 'SJA 3 (SJA Sukodono)')
      );
    }).length;
  }, [warehouseScopedRecords, masterWarehouses]);

  // Group filtered records by Bin (Auto-aggregating per Bin when new pallets are added)
  const groupedBins = useMemo(() => {
    const map: Record<string, PalletRecord[]> = {};
    filteredRecords.forEach((item) => {
      const bin = (item.lokasiBin || 'UNKNOWN').toUpperCase();
      if (!map[bin]) {
        map[bin] = [];
      }
      map[bin].push(item);
    });

    return Object.keys(map)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((binCode) => {
        const rawItems = map[binCode];
        // Sort according to warehouse loading rule:
        // Item entered first is at the very end; newly added pallets fill previous numbers (No. 1).
        const items = sortBinRecordsByLoadingOrder(rawItems);
        const uniquePallets = new Set(items.map((r) => r.nomorPallet || r.id)).size;
        const totalQty = items.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0);
        return {
          binCode,
          items,
          uniquePallets,
          totalQty
        };
      });
  }, [filteredRecords]);

  // Dynamic available bins in dropdown strictly within active warehouse/area
  const allAvailableBins = useMemo(() => {
    const activeBins = Array.from(
      new Set(warehouseScopedRecords.map((r) => (r.lokasiBin || '').toUpperCase()).filter(Boolean))
    );
    const configuredSlots = targetWarehousesForFilter.flatMap((w) => getWarehouseRackSlots(w).allSlots);
    const set = new Set([...configuredSlots, ...activeBins]);
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [warehouseScopedRecords, targetWarehousesForFilter]);

  // Lookup berat per Box (Kg) dari Master Barang atau parsing nama barang (default 30 Kg)
  const itemWeightLookup = useMemo(() => {
    const map = new Map<string, number>();
    masterItems.forEach((m) => {
      const w = Number(m.beratPerBoxKg);
      if (Number.isFinite(w) && w > 0) {
        if (m.kodeItem) map.set(m.kodeItem.trim().toUpperCase(), w);
        if (m.namaBarang) map.set(m.namaBarang.trim().toUpperCase(), w);
      }
    });
    return map;
  }, [masterItems]);

  const resolveBeratPerBoxKg = (record: Pick<PalletRecord, 'kodeItem' | 'namaBarang'>): number => {
    const kode = (record.kodeItem || '').trim().toUpperCase();
    const nama = (record.namaBarang || '').trim().toUpperCase();
    if (kode && itemWeightLookup.has(kode)) return itemWeightLookup.get(kode)!;
    if (nama && itemWeightLookup.has(nama)) return itemWeightLookup.get(nama)!;
    const parsed = parseWeightKgFromItemName(record.namaBarang);
    if (parsed !== null) return parsed;
    return 30;
  };

  // Statistics strictly within active warehouse/area
  const totalQty = useMemo(() => {
    return warehouseScopedRecords.reduce((sum, r) => sum + (Number(r.qtyPallet) || 0), 0);
  }, [warehouseScopedRecords]);

  const totalKgAll = useMemo(() => {
    const sum = warehouseScopedRecords.reduce((acc, r) => {
      const qty = Number(r.qtyPallet) || 0;
      const perBox = resolveBeratPerBoxKg(r);
      return acc + qty * perBox;
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [warehouseScopedRecords, itemWeightLookup]);

  const uniqueBins = useMemo(() => {
    return new Set(warehouseScopedRecords.map((r) => normalizeBinCode(r.lokasiBin) || r.lokasiBin)).size;
  }, [warehouseScopedRecords]);

  const uniquePallets = useMemo(() => {
    return new Set(warehouseScopedRecords.map((r) => r.nomorPallet || r.id)).size;
  }, [warehouseScopedRecords]);

  // Summary per Item (Nama Item, Qty in Box, Qty in Kg, & Rincian Lokasi Bin)
  const {
    itemSummaryList,
    itemSummaryTotals,
    summaryActiveCount,
    summaryAllCount,
    effectiveSummaryScope
  } = useMemo(() => {
    const activeOnly = filteredRecords.filter((r) => {
      const linkedSj = findLinkedSj(r);
      return computePalletStockStatus(r, linkedSj) === 'Ada';
    });

    const effectiveScope: 'ACTIVE' | 'ALL' =
      selectedStockFilter === 'Habis' ? 'ALL' : itemSummaryStockScope;
    const sourceRecords = effectiveScope === 'ACTIVE' ? activeOnly : filteredRecords;

    interface BinAgg {
      binCode: string;
      warehouseLabel: string;
      palletSet: Set<string>;
      rowCount: number;
      totalBox: number;
      totalKg: number;
      batches: Set<string>;
      qc: { OK: number; BO: number; HOLD: number };
      outCount: number;
    }

    interface ItemAgg {
      key: string;
      kodeItem: string;
      namaBarang: string;
      unit: string;
      beratPerBoxKg: number;
      palletSet: Set<string>;
      rowCount: number;
      totalBox: number;
      totalKg: number;
      qc: { OK: number; BO: number; HOLD: number };
      binsMap: Map<string, BinAgg>;
    }

    const itemMap = new Map<string, ItemAgg>();
    const grandPalletSet = new Set<string>();
    const grandBinSet = new Set<string>();
    let grandBox = 0;
    let grandKg = 0;

    sourceRecords.forEach((r) => {
      const kode = (r.kodeItem || '-').trim().toUpperCase();
      const nama = (r.namaBarang || 'Tanpa Nama').trim();
      const key = `${kode}::${nama.toUpperCase()}`;
      const qtyBox = Number(r.qtyPallet) || 0;
      const perBox = resolveBeratPerBoxKg(r);
      const qtyKg = qtyBox * perBox;
      const binCode = isPalletPendingBinPlot(r)
        ? 'BELUM PLOT'
        : normalizeBinCode(r.lokasiBin) || 'UNKNOWN';
      const palletKey = (r.nomorPallet || '').trim().toUpperCase() || r.id;
      const qc = resolvePalletQcStatus(r);
      const whShort = resolveBinWarehouseDisplayLabel(
        binCode,
        masterWarehouses,
        [r],
        activeWarehouse
      );

      let entry = itemMap.get(key);
      if (!entry) {
        entry = {
          key,
          kodeItem: kode,
          namaBarang: nama,
          unit: r.unit || 'Box',
          beratPerBoxKg: perBox,
          palletSet: new Set<string>(),
          rowCount: 0,
          totalBox: 0,
          totalKg: 0,
          qc: { OK: 0, BO: 0, HOLD: 0 },
          binsMap: new Map<string, BinAgg>()
        };
        itemMap.set(key, entry);
      }

      entry.palletSet.add(palletKey);
      entry.rowCount += 1;
      entry.totalBox += qtyBox;
      entry.totalKg += qtyKg;
      entry.qc[qc] += 1;

      grandPalletSet.add(palletKey);
      grandBinSet.add(binCode);
      grandBox += qtyBox;
      grandKg += qtyKg;

      let binEntry = entry.binsMap.get(binCode);
      if (!binEntry) {
        binEntry = {
          binCode,
          warehouseLabel: whShort,
          palletSet: new Set<string>(),
          rowCount: 0,
          totalBox: 0,
          totalKg: 0,
          batches: new Set<string>(),
          qc: { OK: 0, BO: 0, HOLD: 0 },
          outCount: 0
        };
        entry.binsMap.set(binCode, binEntry);
      }

      binEntry.palletSet.add(palletKey);
      binEntry.rowCount += 1;
      binEntry.totalBox += qtyBox;
      binEntry.totalKg += qtyKg;
      binEntry.qc[qc] += 1;
      if (r.status === 'OUT') binEntry.outCount += 1;

      const batches = getPalletBatches(r);
      if (batches.length > 0) {
        batches.forEach((b) => {
          if (b.noBatch && b.noBatch.trim() && b.noBatch.trim() !== '-') {
            binEntry!.batches.add(b.noBatch.trim().toUpperCase());
          }
        });
      } else if (r.noBatch && r.noBatch.trim() && r.noBatch.trim() !== '-') {
        binEntry.batches.add(r.noBatch.trim().toUpperCase());
      }
    });

    const list = Array.from(itemMap.values())
      .map((item) => {
        const locations = Array.from(item.binsMap.values())
          .map((b) => ({
            binCode: b.binCode,
            warehouseLabel: b.warehouseLabel,
            palletCount: b.palletSet.size,
            rowCount: b.rowCount,
            totalBox: b.totalBox,
            totalKg: Math.round(b.totalKg * 100) / 100,
            batches: Array.from(b.batches).sort((a, c) =>
              a.localeCompare(c, undefined, { numeric: true })
            ),
            qc: b.qc,
            outCount: b.outCount
          }))
          .sort((a, b) => a.binCode.localeCompare(b.binCode, undefined, { numeric: true }));

        return {
          key: item.key,
          kodeItem: item.kodeItem,
          namaBarang: item.namaBarang,
          unit: item.unit,
          beratPerBoxKg: item.beratPerBoxKg,
          palletCount: item.palletSet.size,
          rowCount: item.rowCount,
          totalBox: item.totalBox,
          totalKg: Math.round(item.totalKg * 100) / 100,
          qc: item.qc,
          locations
        };
      })
      .sort((a, b) => b.totalBox - a.totalBox || a.namaBarang.localeCompare(b.namaBarang));

    return {
      itemSummaryList: list,
      itemSummaryTotals: {
        totalItems: list.length,
        totalPallets: grandPalletSet.size,
        totalBox: grandBox,
        totalKg: Math.round(grandKg * 100) / 100,
        totalBins: grandBinSet.size
      },
      summaryActiveCount: activeOnly.length,
      summaryAllCount: filteredRecords.length,
      effectiveSummaryScope: effectiveScope
    };
  }, [
    filteredRecords,
    selectedStockFilter,
    itemSummaryStockScope,
    itemWeightLookup,
    masterWarehouses,
    activeWarehouse,
    suratJalanHistory
  ]);

  const handleToggleSummaryItemExpand = (itemKey: string) => {
    setExpandedSummaryKeys((prev) => {
      const next = new Set(prev);
      if (next.has(itemKey)) {
        next.delete(itemKey);
      } else {
        next.add(itemKey);
      }
      return next;
    });
  };

  const handleJumpToBinFromSummary = (binCode: string) => {
    if (!binCode || binCode === 'UNKNOWN') return;
    if (binCode === 'BELUM PLOT') {
      setSelectedOperFilter('PENDING_BIN');
      setSelectedBinFilter('ALL');
      setDisplayMode('flat');
      return;
    }
    setSelectedBinFilter(binCode);
    setDisplayMode('per_bin');
    setExpandedBinCodes(new Set([binCode]));
  };

  const handleCopyItemSummary = async () => {
    if (itemSummaryList.length === 0) return;
    const scopeText =
      effectiveSummaryScope === 'ACTIVE' ? 'Stok Aktif (Ada)' : 'Semua Data Terfilter';
    const header = `SUMMARY STOK ITEM - ${scopeDisplayLabel} (${scopeText})`;
    const divider = '----------------------------------------';
    const lines: string[] = [header, divider];

    itemSummaryList.forEach((item, idx) => {
      const locRingkas = item.locations.map((l) => l.binCode).join(', ');
      lines.push(
        `${idx + 1}. ${item.namaBarang}${item.kodeItem && item.kodeItem !== '-' ? ` [${item.kodeItem}]` : ''}`
      );
      lines.push(
        `   Total: ${item.palletCount} Pallet | ${item.totalBox.toLocaleString('id-ID')} ${item.unit} | ${item.totalKg.toLocaleString('id-ID')} Kg`
      );
      if (itemSummaryMode === 'detail') {
        item.locations.forEach((loc) => {
          const batchInfo = loc.batches.length > 0 ? ` | Batch: ${loc.batches.join(', ')}` : '';
          lines.push(
            `   - Bin ${loc.binCode}: ${loc.palletCount} Plt, ${loc.totalBox.toLocaleString('id-ID')} Box (${loc.totalKg.toLocaleString('id-ID')} Kg)${batchInfo}`
          );
        });
      } else {
        lines.push(`   Lokasi Bin (${item.locations.length}): ${locRingkas}`);
      }
    });

    lines.push(divider);
    lines.push(
      `GRAND TOTAL: ${itemSummaryTotals.totalItems} Item | ${itemSummaryTotals.totalPallets} Pallet | ${itemSummaryTotals.totalBox.toLocaleString('id-ID')} Box | ${itemSummaryTotals.totalKg.toLocaleString('id-ID')} Kg | ${itemSummaryTotals.totalBins} Bin`
    );

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch (err) {
      console.error('Gagal menyalin summary:', err);
    }
  };

  // Selection handlers
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    if (selectedIds.size === filteredRecords.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRecords.map((r) => r.id)));
    }
  };

  const handleExportFiltered = () => {
    const dataToExport =
      selectedIds.size > 0
        ? warehouseScopedRecords.filter((r) => selectedIds.has(r.id))
        : filteredRecords;
    exportPalletsToCsv(dataToExport, 'riwayat_pallet_inbound');
  };

  const handleOpenPrintModal = (recordsToPrint: PalletRecord[]) => {
    if (!recordsToPrint || recordsToPrint.length === 0) return;
    setModalRecords(recordsToPrint);
    setActivePrintRecord(recordsToPrint.length === 1 ? recordsToPrint[0] : null);
    setIsPrintModalOpen(true);
  };

  const handleQuickDownloadPdf = async (record: PalletRecord) => {
    try {
      setIsExportingPdf(true);
      await downloadPalletLabelPdf([record]);
    } catch (err) {
      console.error(err);
      alert('Gagal mengunduh PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleQuickDownloadSelectedPdf = async () => {
    const selectedRecords = warehouseScopedRecords.filter((r) => selectedIds.has(r.id));
    if (selectedRecords.length === 0) return;
    try {
      setIsExportingPdf(true);
      await downloadPalletLabelPdf(selectedRecords);
    } catch (err) {
      console.error(err);
      alert('Gagal mengunduh PDF label terpilih');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadA4Report = async () => {
    const target =
      selectedIds.size > 0
        ? warehouseScopedRecords.filter((r) => selectedIds.has(r.id))
        : filteredRecords;
    if (target.length === 0) return;
    try {
      setIsExportingPdf(true);
      await downloadPalletHistoryReportPdf(target);
    } catch (err) {
      console.error(err);
      alert('Gagal mengunduh laporan PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintRecord = (record: PalletRecord) => {
    handleOpenPrintModal([record]);
  };

  const handlePrintSelected = () => {
    const selectedRecords = warehouseScopedRecords.filter((r) => selectedIds.has(r.id));
    if (selectedRecords.length === 0) return;
    handleOpenPrintModal(selectedRecords);
  };

  const handleOpenBinManifestModal = (binCode: string, items: PalletRecord[]) => {
    setBinManifestTarget({ binCode, records: items });
  };

  const handleDownloadBinManifest = async (binCode: string, items: PalletRecord[]) => {
    try {
      setIsExportingPdf(true);
      const whLabel = resolveBinWarehouseDisplayLabel(binCode, masterWarehouses, items);
      await downloadBinManifestPdf(binCode, items, undefined, whLabel);
    } catch (err) {
      console.error(err);
      alert('Gagal mengunduh PDF kartu bin');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Reorder pallets inside a specific Bin (used by drag-and-drop and Up/Down buttons)
  const applyReorderInBin = async (
    binCode: string,
    sortedList: PalletRecord[],
    fromIdx: number,
    toIdx: number
  ) => {
    if (!onReorderPallets || isReordering) return;
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= sortedList.length ||
      toIdx >= sortedList.length
    ) {
      return;
    }
    const nextList = [...sortedList];
    const [moved] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, moved);

    try {
      setIsReordering(true);
      await onReorderPallets(nextList);
      setEditSuccessMsg(
        `Urutan fisik pallet di Bin ${binCode} berhasil diperbarui (${moved.nomorPallet || moved.barcodeNumber} → posisi #${toIdx + 1})!`
      );
      setTimeout(() => setEditSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Gagal menyimpan urutan pallet:', err);
    } finally {
      setIsReordering(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Screen Interactive UI */}
      <div className="no-print space-y-5">
        {editSuccessMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{editSuccessMsg}</span>
          </div>
        )}

        {/* Metric Cards Banner */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Box className="w-3.5 h-3.5 text-blue-600" /> Total Fisik Pallet
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {uniquePallets} <span className="text-xs font-normal text-slate-500">Pallet</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Barcode className="w-3.5 h-3.5 text-purple-600" /> Barcode Diterbitkan
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {warehouseScopedRecords.length} <span className="text-xs font-normal text-slate-500">Item</span>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-emerald-600" /> Total Qty Inbound
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {totalQty.toLocaleString('id-ID')} <span className="text-xs font-normal text-slate-500">Box</span>
            </div>
            <div className="text-[11px] font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
              {totalKgAll.toLocaleString('id-ID')} Kg
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-amber-600" /> Lokasi Bin Aktif
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {uniqueBins} <span className="text-xs font-normal text-slate-500">Bin</span>
            </div>
          </div>
        </div>

        {/* Search, Filter & Action Toolbar */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari no pallet, kode item, nama barang, batch, bin..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Filter Per Bin Specific (Mengikuti Gudang / Area Aktif) */}
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={selectedBinFilter}
                onChange={(e) => setSelectedBinFilter(e.target.value)}
                className="text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                <option value="ALL">Semua Bin ({scopeDisplayLabel})</option>
                {binSideFilterOptions.length > 0 && (
                  <optgroup label="Kelompok Sisi">
                    {binSideFilterOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={`Bin ${scopeDisplayLabel}`}>
                  {allAvailableBins.map((bin) => (
                    <option key={bin} value={bin}>
                      Bin {bin}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {/* Filter Sub-Gudang dalam Area Aktif (Gd. 137 tidak bisa lihat/pilih Gd Krian) */}
            <select
              value={selectedWarehouseFilter}
              onChange={(e) => {
                setSelectedWarehouseFilter(e.target.value);
                setSelectedBinFilter('ALL');
                setSelectedIds(new Set());
              }}
              className="text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none"
              title={
                activeWarehouse
                  ? `Filter gudang khusus area ${activeWarehouse.locationGroup}`
                  : 'Filter berdasarkan Lokasi Gudang'
              }
            >
              {areaWarehouses.length > 1 && (
                <option value="AREA_ALL">
                  Semua Gudang ({activeWarehouse?.locationGroup || 'Area Aktif'})
                </option>
              )}
              {areaWarehouses.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.namaGudang} ({wh.locationGroup})
                </option>
              ))}
            </select>

            {/* Filter Status Stok (Ada / Habis) */}
            <select
              value={selectedStockFilter}
              onChange={(e) =>
                setSelectedStockFilter(e.target.value as 'ALL' | 'Ada' | 'Habis')
              }
              className="text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none"
              title="Filter berdasarkan Status Stok Produk"
            >
              <option value="ALL">Semua Status Stok</option>
              <option value="Ada">Stok: Ada</option>
              <option value="Habis">Stok: Habis</option>
            </select>

            {/* Filter Status Pallet (OK / BO / HOLD) */}
            <select
              value={selectedQcStatusFilter}
              onChange={(e) =>
                setSelectedQcStatusFilter(e.target.value as 'ALL' | PalletQcStatus)
              }
              className="text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none"
              title="Filter berdasarkan Status Pallet (OK / BO / HOLD)"
            >
              <option value="ALL">Semua Status</option>
              {PALLET_QC_STATUSES.map((st) => (
                <option key={st} value={st}>
                  Status: {st}
                </option>
              ))}
            </select>

            {/* Filter Asal Packing (Packing 1 / Packing 2) */}
            <select
              value={selectedPackingFilter}
              onChange={(e) =>
                setSelectedPackingFilter(
                  e.target.value as 'ALL' | 'Packing 1' | 'Packing 2'
                )
              }
              className="text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200 focus:outline-none"
              title="Filter berdasarkan Asal Packing (dari awalan No. Batch A/B)"
            >
              <option value="ALL">Semua Asal Packing</option>
              <option value="Packing 1">Packing 1 (Batch A...)</option>
              <option value="Packing 2">Packing 2 (Batch B...)</option>
            </select>

            {/* Filter Oper Gudang / SJA 3 */}
            <select
              value={selectedOperFilter}
              onChange={(e) =>
                setSelectedOperFilter(
                  e.target.value as 'ALL' | 'OPER_SJA3' | 'OPER_ANY' | 'PENDING_BIN' | 'BELUM_SJ'
                )
              }
              className={`text-xs font-semibold rounded-lg px-2.5 py-2 border focus:outline-none ${
                selectedOperFilter !== 'ALL'
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-400 text-indigo-800 dark:text-indigo-200'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
              title="Filter data pallet oper gudang / stok dari SJA 3"
            >
              <option value="ALL">Semua Oper / Riwayat</option>
              <option value="OPER_SJA3">Oper dari SJA 3 ({operSja3Count})</option>
              <option value="OPER_ANY">Semua Oper Gudang</option>
              <option value="PENDING_BIN">Belum Plot Bin</option>
              <option value="BELUM_SJ">Belum Masuk Surat Jalan</option>
            </select>

            {operSja3Count > 0 && selectedOperFilter !== 'OPER_SJA3' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedOperFilter('OPER_SJA3');
                  setDisplayMode('flat');
                }}
                className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                title="Klik untuk langsung melihat semua pallet hasil oper gudang dari stock SJA 3"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Lihat Oper SJA 3 ({operSja3Count})</span>
              </button>
            )}

            {/* Display Mode Switch: Per Bin vs Flat Table */}
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
              <button
                type="button"
                onClick={() => setDisplayMode('per_bin')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md font-semibold transition-colors ${
                  displayMode === 'per_bin'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Kelompokkan data per lokasi Bin (memudahkan cek muatan per bin)"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Per Bin ({groupedBins.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode('flat')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md font-semibold transition-colors ${
                  displayMode === 'flat'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Tampilkan semua baris pallet dalam satu tabel datar"
              >
                <TableIcon className="w-3.5 h-3.5" />
                <span>Semua Baris ({filteredRecords.length})</span>
              </button>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.size > 0 ? (
              <>
                {onUpdateRecord && (
                  <button
                    type="button"
                    onClick={handleOpenBulkTransfer}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition-colors cursor-pointer"
                    title="Oper beberapa pallet sekaligus ke gudang lain"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>Oper Gudang ({selectedIds.size})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrintSelected}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors"
                  title="Buka dialog cetak ke printer / PDF"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Label ({selectedIds.size})</span>
                </button>

                <button
                  type="button"
                  onClick={handleQuickDownloadSelectedPdf}
                  disabled={isExportingPdf}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors disabled:opacity-50"
                  title="Unduh file PDF label pallet terpilih"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Unduh PDF ({selectedIds.size})</span>
                </button>
              </>
            ) : (
              filteredRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadA4Report}
                  disabled={isExportingPdf}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50"
                  title="Unduh laporan riwayat pallet format tabel A4 (PDF)"
                >
                  <FileDown className="w-3.5 h-3.5 text-blue-600" />
                  <span>Laporan PDF</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={handleExportFiltered}
              disabled={filteredRecords.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor Excel</span>
            </button>

            {warehouseScopedRecords.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (onClearScopedRecords) {
                    onClearScopedRecords(warehouseScopedRecords.map((r) => r.id));
                  } else if (!activeWarehouse) {
                    onClearAll();
                  }
                }}
                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                title={`Kosongkan riwayat ${scopeDisplayLabel}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Summary Stok per Item (Ringkas & Detail: Nama Item, Qty Box, Berat Kg, Lokasi Bin) */}
        {filteredRecords.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            {/* Header Bar */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-800/40">
              <button
                type="button"
                onClick={() => setIsItemSummaryOpen((prev) => !prev)}
                className="flex items-center gap-2 text-left cursor-pointer group"
              >
                <div className="w-8 h-8 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                      Summary Stok per Item ({scopeDisplayLabel})
                    </h3>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300">
                      {itemSummaryTotals.totalItems} Item
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Total: <strong>{itemSummaryTotals.totalPallets} Pallet</strong> &middot;{' '}
                    <strong>{itemSummaryTotals.totalBox.toLocaleString('id-ID')} Box</strong> &middot;{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {itemSummaryTotals.totalKg.toLocaleString('id-ID')} Kg
                    </strong>{' '}
                    &middot; <strong>{itemSummaryTotals.totalBins} Lokasi Bin</strong>
                  </p>
                </div>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {isItemSummaryOpen && (
                  <>
                    {/* Scope: Stok Ada vs Semua */}
                    {selectedStockFilter !== 'Habis' && (
                      <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setItemSummaryStockScope('ACTIVE')}
                          className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                            effectiveSummaryScope === 'ACTIVE'
                              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                          title="Hanya hitung pallet dengan status Stok Ada (aktif di gudang)"
                        >
                          Stok Ada ({summaryActiveCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setItemSummaryStockScope('ALL')}
                          className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                            effectiveSummaryScope === 'ALL'
                              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                          title="Hitung semua data terfilter termasuk pallet OUT / Habis"
                        >
                          Semua ({summaryAllCount})
                        </button>
                      </div>
                    )}

                    {/* Mode Switch: Ringkas vs Detail */}
                    <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setItemSummaryMode('ringkas')}
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          itemSummaryMode === 'ringkas'
                            ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                        title="Tampilan ringkas 1 baris per item (klik baris untuk buka detail bin)"
                      >
                        Ringkas
                      </button>
                      <button
                        type="button"
                        onClick={() => setItemSummaryMode('detail')}
                        className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                          itemSummaryMode === 'detail'
                            ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                        title="Tampilkan rincian lengkap jumlah Pallet, Box, Kg, Batch & QC per Lokasi Bin"
                      >
                        Detail per Lokasi
                      </button>
                    </div>

                    {/* Copy Summary Button */}
                    <button
                      type="button"
                      onClick={handleCopyItemSummary}
                      disabled={itemSummaryList.length === 0}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                      title="Salin ringkasan stok item ke clipboard (siap tempel ke WhatsApp / laporan)"
                    >
                      {copiedSummary ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700 dark:text-emerald-400">Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsItemSummaryOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {isItemSummaryOpen ? (
                    <>
                      <span>Sembunyikan</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Tampilkan</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Body */}
            {isItemSummaryOpen && (
              itemSummaryList.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  Tidak ada stok aktif pada filter ini. Klik <strong>Semua ({summaryAllCount})</strong> untuk melihat ringkasan termasuk pallet yang sudah keluar.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-800/90 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-10">No</th>
                        <th className="py-2.5 px-3 min-w-[220px]">Nama Item &amp; Kode</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Pallet</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Qty (Box)</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1">
                            <Scale className="w-3 h-3 text-emerald-600" />
                            Berat (Kg)
                          </span>
                        </th>
                        <th className="py-2.5 px-3 min-w-[240px]">Lokasi Bin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {itemSummaryList.map((item, idx) => {
                        const isDetailVisible =
                          itemSummaryMode === 'detail' || expandedSummaryKeys.has(item.key);

                        return (
                          <React.Fragment key={item.key}>
                            <tr
                              onClick={() => handleToggleSummaryItemExpand(item.key)}
                              className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 px-3 text-center font-mono text-slate-400 font-semibold">
                                <div className="inline-flex items-center gap-1">
                                  {isDetailVisible ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-blue-600" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                  )}
                                  <span>{idx + 1}</span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-bold text-slate-900 dark:text-white leading-snug">
                                  {item.namaBarang}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  {item.kodeItem && item.kodeItem !== '-' && (
                                    <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400 font-semibold">
                                      {item.kodeItem}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    @{item.beratPerBoxKg} Kg/{item.unit}
                                  </span>
                                  {(item.qc.HOLD > 0 || item.qc.BO > 0) && (
                                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                      {item.qc.HOLD > 0 ? `· HOLD: ${item.qc.HOLD}` : ''}
                                      {item.qc.BO > 0 ? ` · BO: ${item.qc.BO}` : ''}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {item.palletCount}{' '}
                                <span className="text-[10px] font-normal text-slate-400">Plt</span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-extrabold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                                {item.totalBox.toLocaleString('id-ID')}{' '}
                                <span className="text-[10px] font-normal text-slate-400">
                                  {item.unit}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                {item.totalKg.toLocaleString('id-ID')}{' '}
                                <span className="text-[10px] font-normal text-slate-400">Kg</span>
                              </td>
                              <td
                                className="py-2.5 px-3"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {item.locations.map((loc) => (
                                    <button
                                      key={loc.binCode}
                                      type="button"
                                      onClick={() => handleJumpToBinFromSummary(loc.binCode)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                      title={`Klik untuk filter langsung ke Bin ${loc.binCode} (${loc.palletCount} Pallet · ${loc.totalBox.toLocaleString('id-ID')} Box · ${loc.totalKg.toLocaleString('id-ID')} Kg)`}
                                    >
                                      <span>{loc.binCode}</span>
                                      <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                        ({loc.totalBox.toLocaleString('id-ID')})
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>

                            {/* Detail Breakdown per Lokasi Bin */}
                            {isDetailVisible && (
                              <tr className="bg-slate-50/80 dark:bg-slate-800/30">
                                <td colSpan={6} className="px-4 py-2.5">
                                  <div className="pl-5 border-l-2 border-blue-400 dark:border-blue-600 space-y-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                      Rincian Lokasi Bin ({item.locations.length} Bin) — {item.namaBarang}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                                      {item.locations.map((loc) => (
                                        <div
                                          key={loc.binCode}
                                          className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80"
                                        >
                                          <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => handleJumpToBinFromSummary(loc.binCode)}
                                                className="inline-flex items-center gap-1 font-mono text-xs font-extrabold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
                                                title={`Buka rincian Bin ${loc.binCode}`}
                                              >
                                                <MapPin className="w-3 h-3 shrink-0" />
                                                <span>{loc.binCode}</span>
                                              </button>
                                              <span className="text-[10px] font-semibold text-slate-400 truncate">
                                                {loc.warehouseLabel}
                                              </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                                              <span className="font-bold text-slate-700 dark:text-slate-200">
                                                {loc.palletCount} Plt
                                              </span>
                                              <span className="text-slate-300 dark:text-slate-600">&middot;</span>
                                              <span className="font-bold text-slate-900 dark:text-white">
                                                {loc.totalBox.toLocaleString('id-ID')} {item.unit}
                                              </span>
                                              <span className="text-slate-300 dark:text-slate-600">&middot;</span>
                                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                                {loc.totalKg.toLocaleString('id-ID')} Kg
                                              </span>
                                            </div>
                                            {loc.batches.length > 0 && (
                                              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                                Batch: {loc.batches.slice(0, 5).join(', ')}
                                                {loc.batches.length > 5
                                                  ? ` +${loc.batches.length - 5} lainnya`
                                                  : ''}
                                              </div>
                                            )}
                                            {(loc.qc.HOLD > 0 || loc.qc.BO > 0 || loc.outCount > 0) && (
                                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                                                {loc.qc.OK > 0 && (
                                                  <span className="text-emerald-600 dark:text-emerald-400">
                                                    OK: {loc.qc.OK}
                                                  </span>
                                                )}
                                                {loc.qc.HOLD > 0 && (
                                                  <span className="text-amber-600 dark:text-amber-400">
                                                    HOLD: {loc.qc.HOLD}
                                                  </span>
                                                )}
                                                {loc.qc.BO > 0 && (
                                                  <span className="text-rose-600 dark:text-rose-400">
                                                    BO: {loc.qc.BO}
                                                  </span>
                                                )}
                                                {loc.outCount > 0 && (
                                                  <span className="text-slate-500">
                                                    OUT: {loc.outCount}
                                                  </span>
                                                )}
                                              </div>
                                            )}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => handleJumpToBinFromSummary(loc.binCode)}
                                            className="shrink-0 px-2 py-1 rounded-md text-[10px] font-bold text-blue-700 dark:text-blue-300 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/70 transition-colors cursor-pointer"
                                          >
                                            Lihat Bin
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100/90 dark:bg-slate-800/90 sticky bottom-0 border-t-2 border-slate-200 dark:border-slate-700 font-bold text-xs">
                      <tr>
                        <td colSpan={2} className="py-2.5 px-3 text-slate-800 dark:text-white uppercase text-[11px]">
                          Grand Total ({itemSummaryTotals.totalItems} Jenis Item)
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {itemSummaryTotals.totalPallets} Plt
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {itemSummaryTotals.totalBox.toLocaleString('id-ID')} Box
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {itemSummaryTotals.totalKg.toLocaleString('id-ID')} Kg
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          Tersebar di {itemSummaryTotals.totalBins} Lokasi Bin
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            )}
          </div>
        )}

        {/* Content Render: Empty vs Per Bin vs Flat Table */}
        {filteredRecords.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-12 text-center">
            <Barcode className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
              {selectedBinFilter !== 'ALL' && !selectedBinFilter.startsWith('PREFIX:')
                ? `Belum ada muatan di Bin ${selectedBinFilter}`
                : `Belum ada data pallet di ${scopeDisplayLabel}`}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-4">
              {selectedBinFilter !== 'ALL' && !selectedBinFilter.startsWith('PREFIX:')
                ? `Bin ${selectedBinFilter} masih kosong. Silakan input pallet dan alokasikan ke bin ini.`
                : `Belum ada riwayat pallet yang tercatat pada area ${scopeDisplayLabel}. Silakan input pallet baru atau periksa filter aktif.`}
            </p>
            <button
              type="button"
              onClick={onNewInput}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
            >
              + Input Pallet Sekarang
            </button>
          </div>
        ) : displayMode === 'per_bin' ? (
          /* ============================================================ */
          /* MODE 1: RIWAYAT PER LOKASI BIN (GROUPED BY BIN)               */
          /* ============================================================ */
          <div className="space-y-4">
            {/* Quick Helper Bar */}
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
              <span>
                Menampilkan <strong>{groupedBins.length}</strong> Bin di{' '}
                <strong>{scopeDisplayLabel}</strong> · Klik tombol ikon{' '}
                <strong>mata</strong> untuk melihat rincian muatan tiap bin.
              </span>
              <button
                type="button"
                onClick={handleToggleAllBins}
                className="text-blue-600 dark:text-blue-400 hover:underline font-semibold flex items-center gap-1"
              >
                {expandedBinCodes.size === groupedBins.length ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" /> Sembunyikan Semua
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" /> Buka Semua Detail
                  </>
                )}
              </button>
            </div>

            {groupedBins.map((binGroup) => {
              const isExpanded = expandedBinCodes.has(binGroup.binCode);
              const scanUrl =
                typeof window !== 'undefined'
                  ? `${window.location.origin}${window.location.pathname}?bin=${encodeURIComponent(
                      binGroup.binCode
                    )}`
                  : `?bin=${binGroup.binCode}`;

              // Dominant item names for compact preview
              const distinctItems = Array.from(
                new Set(binGroup.items.map((r) => r.namaBarang).filter(Boolean))
              );

              // Items are already sorted by loading order: row 1 is latest added pallet, bottom row is first entered
              const sortedItems = binGroup.items;

              return (
                <div
                  key={binGroup.binCode}
                  className="bg-white dark:bg-slate-900 rounded-xl border-2 border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-all"
                >
                  {/* Bin Header Card Banner */}
                  <div className="bg-slate-50 dark:bg-slate-800/80 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs">
                        <MapPin className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-lg font-black font-mono text-slate-900 dark:text-white">
                            LOKASI BIN: {binGroup.binCode}
                          </h3>
                          {(() => {
                            const sampleItem = binGroup.items[0];
                            const resolvedWh = sampleItem
                              ? resolvePalletWarehouseLocation(sampleItem, masterWarehouses)
                              : 'Gd Krian';
                            const subWh = resolveWarehouseForBin(binGroup.binCode, masterWarehouses, null);
                            return (
                              <>
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                                  {resolvedWh}
                                </span>
                                {subWh && (
                                  <span className="text-[11px] font-bold font-mono px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                                    {subWh.namaGudang}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono">
                          <span className="flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                            <Box className="w-3.5 h-3.5 text-blue-600" /> {binGroup.uniquePallets} Pallet
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                            <Layers className="w-3.5 h-3.5 text-emerald-600" /> {binGroup.totalQty.toLocaleString('id-ID')} Box
                          </span>
                          <span>•</span>
                          <span className="text-slate-500 font-sans">
                            {binGroup.items.length} Baris Muatan
                          </span>
                          {distinctItems.length > 0 && (
                            <>
                              <span>•</span>
                              <span className="font-sans font-bold text-slate-800 dark:text-slate-200 truncate max-w-[240px]">
                                {distinctItems.join(' / ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bin Actions */}
                    <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                      <div className="shrink-0 bg-white p-1 rounded border border-slate-200 dark:border-slate-700 hidden sm:block">
                        <QrCodeRenderer
                          value={scanUrl}
                          size={46}
                          showLabel={false}
                          className="p-0 border-0 shadow-none"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        {/* Eye Toggle Button (Icon only) */}
                        <button
                          type="button"
                          onClick={() => toggleExpandBin(binGroup.binCode)}
                          className={`p-2 rounded-lg border transition-all ${
                            isExpanded
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title={isExpanded ? 'Sembunyikan daftar muatan bin ini' : 'Buka & lihat detail muatan bin ini'}
                        >
                          {isExpanded ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          )}
                        </button>

                        {/* PDF Download Button (Icon only) */}
                        <button
                          type="button"
                          onClick={() => handleDownloadBinManifest(binGroup.binCode, binGroup.items)}
                          disabled={isExportingPdf}
                          className="p-2 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg border border-emerald-300 dark:border-emerald-800 transition-colors disabled:opacity-50"
                          title="Unduh PDF Lembar Bin"
                        >
                          <FileDown className="w-4 h-4" />
                        </button>

                        {/* Print Button (Icon only) */}
                        <button
                          type="button"
                          onClick={() => handleOpenBinManifestModal(binGroup.binCode, binGroup.items)}
                          className="p-2 text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors"
                          title="Cetak Lembar Bin"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Table of items in this specific bin (Only shown when expanded via Eye button) */}
                  {isExpanded && (
                    <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
                      {onReorderPallets && sortedItems.length > 1 && (
                        <div className="px-3.5 py-2 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-100 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium">
                            <GripVertical className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span>
                              Sesuaikan urutan fisik di lapangan: <strong>seret baris pallet (⋮⋮)</strong> atau gunakan tombol <strong>▲ / ▼</strong> di sisi kiri.
                            </span>
                          </span>
                          {isReordering && (
                            <span className="text-[10px] font-bold text-blue-600 animate-pulse">
                              Menyimpan urutan...
                            </span>
                          )}
                        </div>
                      )}
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                            <th className="py-2.5 px-3 w-10 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  const allInBinSelected = sortedItems.every((i) => selectedIds.has(i.id));
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    sortedItems.forEach((i) => {
                                      if (allInBinSelected) next.delete(i.id);
                                      else next.add(i.id);
                                    });
                                    return next;
                                  });
                                }}
                                className="text-slate-400 hover:text-slate-700"
                              >
                                {sortedItems.every((i) => selectedIds.has(i.id)) ? (
                                  <CheckSquare className="w-4 h-4 text-blue-600" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            </th>
                            {onReorderPallets && (
                              <th className="py-2.5 px-2 w-20 text-center" title="Seret baris atau klik panah untuk mengubah urutan fisik">
                                Urut
                              </th>
                            )}
                            <th className="py-2.5 px-3 w-10 text-center">No</th>
                            <th className="py-2.5 px-3">No Pallet &amp; Status Stok</th>
                            <th className="py-2.5 px-3">Lokasi Gudang &amp; Oper</th>
                            <th className="py-2.5 px-3">Kode Item</th>
                            <th className="py-2.5 px-3">Nama Barang</th>
                            <th className="py-2.5 px-3 text-right">Qty</th>
                            <th className="py-2.5 px-3">No. Batch</th>
                            <th className="py-2.5 px-3">Rentang No. Box</th>
                            <th className="py-2.5 px-3">No Barcode</th>
                            <th className="py-2.5 px-3">Waktu Inbound</th>
                            <th className="py-2.5 px-3 text-center">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                          {sortedItems.map((item, rowIdx) => {
                            const isSelected = selectedIds.has(item.id);
                            const canReorder = Boolean(onReorderPallets) && sortedItems.length > 1;
                            const isDraggingThis =
                              draggedItem?.id === item.id && draggedItem?.binCode === binGroup.binCode;
                            const isDropTarget =
                              dragOverItem?.id === item.id &&
                              dragOverItem?.binCode === binGroup.binCode &&
                              draggedItem?.id !== item.id &&
                              draggedItem?.binCode === binGroup.binCode;

                            return (
                              <tr
                                key={item.id}
                                draggable={canReorder}
                                onDragStart={(e) => {
                                  if (!canReorder) return;
                                  setDraggedItem({ id: item.id, binCode: binGroup.binCode });
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', item.id);
                                }}
                                onDragOver={(e) => {
                                  if (!canReorder || !draggedItem || draggedItem.binCode !== binGroup.binCode) {
                                    return;
                                  }
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                  if (dragOverItem?.id !== item.id || dragOverItem?.binCode !== binGroup.binCode) {
                                    setDragOverItem({ id: item.id, binCode: binGroup.binCode });
                                  }
                                }}
                                onDragLeave={() => {
                                  if (dragOverItem?.id === item.id && dragOverItem?.binCode === binGroup.binCode) {
                                    setDragOverItem(null);
                                  }
                                }}
                                onDrop={async (e) => {
                                  e.preventDefault();
                                  const activeDrag = draggedItem;
                                  setDraggedItem(null);
                                  setDragOverItem(null);
                                  if (!activeDrag || activeDrag.binCode !== binGroup.binCode) return;
                                  const fromIdx = sortedItems.findIndex((x) => x.id === activeDrag.id);
                                  if (fromIdx !== -1 && fromIdx !== rowIdx) {
                                    await applyReorderInBin(binGroup.binCode, sortedItems, fromIdx, rowIdx);
                                  }
                                }}
                                onDragEnd={() => {
                                  setDraggedItem(null);
                                  setDragOverItem(null);
                                }}
                                className={`transition-colors ${
                                  isDraggingThis
                                    ? 'opacity-45 bg-blue-50/70 dark:bg-blue-950/30'
                                    : isDropTarget
                                    ? 'bg-blue-50 dark:bg-blue-950/50 ring-2 ring-inset ring-blue-500'
                                    : isSelected
                                    ? 'bg-blue-50/50 dark:bg-blue-950/20 hover:bg-blue-50/80'
                                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <td className="py-2.5 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSelect(item.id)}
                                    className="text-slate-400 hover:text-slate-700"
                                  >
                                    {isSelected ? (
                                      <CheckSquare className="w-4 h-4 text-blue-600" />
                                    ) : (
                                      <Square className="w-4 h-4" />
                                    )}
                                  </button>
                                </td>
                                {onReorderPallets && (
                                  <td className="py-2 px-2 text-center font-sans">
                                    <div className="inline-flex items-center gap-0.5">
                                      <span
                                        className={`p-1 rounded ${
                                          canReorder
                                            ? 'cursor-grab active:cursor-grabbing text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                                            : 'text-slate-200 dark:text-slate-700'
                                        }`}
                                        title={canReorder ? 'Seret untuk pindah urutan pallet' : 'Hanya 1 pallet di bin'}
                                      >
                                        <GripVertical className="w-4 h-4" />
                                      </span>
                                      <button
                                        type="button"
                                        disabled={!canReorder || rowIdx === 0 || isReordering}
                                        onClick={() =>
                                          applyReorderInBin(binGroup.binCode, sortedItems, rowIdx, rowIdx - 1)
                                        }
                                        className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                                        title="Naikkan 1 posisi"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          !canReorder || rowIdx === sortedItems.length - 1 || isReordering
                                        }
                                        onClick={() =>
                                          applyReorderInBin(binGroup.binCode, sortedItems, rowIdx, rowIdx + 1)
                                        }
                                        className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                                        title="Turunkan 1 posisi"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                )}
                                <td className="py-2.5 px-3 text-center font-bold text-slate-500 font-mono">
                                  {rowIdx + 1}
                                </td>
                                <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100">
                                  {(() => {
                                    const stockStatus = computePalletStockStatus(
                                      item,
                                      findLinkedSj(item)
                                    );
                                    const qcStatus = resolvePalletQcStatus(item);
                                    const qcClass =
                                      qcStatus === 'OK'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : qcStatus === 'BO'
                                        ? 'bg-amber-500 text-white border-amber-500'
                                        : 'bg-rose-600 text-white border-rose-600';
                                    return (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span
                                          className={`px-2 py-0.5 rounded border text-xs ${
                                            item.status === 'OUT'
                                              ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 line-through'
                                              : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-900'
                                          }`}
                                        >
                                          {item.nomorPallet || '-'}
                                        </span>
                                        <span
                                          className={`text-[10px] font-sans font-extrabold px-1.5 py-0.5 rounded border ${qcClass}`}
                                          title={`Status Pallet: ${qcStatus}`}
                                        >
                                          {qcStatus}
                                        </span>
                                        <span
                                          className={`text-[10px] font-sans font-bold px-1.5 py-0.5 rounded border ${
                                            stockStatus === 'Ada'
                                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                          }`}
                                          title={
                                            stockStatus === 'Ada'
                                              ? 'Stok masih tersedia atau dioper ke SJA Sukodono'
                                              : `Stok habis (dikirim ke ${item.tujuanPengambilan || 'tujuan lain'})`
                                          }
                                        >
                                          Stok: {stockStatus}
                                        </span>
                                        {item.status === 'OUT' && (
                                          <span className="text-[10px] font-sans font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                                            OUT: {item.tujuanPengambilan || 'Diambil'}
                                          </span>
                                        )}
                                        {isPalletPendingBinPlot(item) && (
                                          <span className="text-[10px] font-sans font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800">
                                            Menunggu Plot Bin
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-3 font-sans text-[11px]">
                                  {(() => {
                                    const whLoc = resolvePalletWarehouseLocation(
                                      item,
                                      masterWarehouses
                                    );
                                    const ops = item.operHistory || [];
                                    return (
                                      <div className="space-y-1">
                                        <span className="inline-block px-2 py-0.5 rounded font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                          {whLoc}
                                        </span>
                                        {ops.length > 0 && (
                                          <div className="space-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                            {ops.slice(0, 2).map((op, opIdx) => (
                                              <div key={opIdx} className="whitespace-nowrap">
                                                <strong>Oper #{opIdx + 1}:</strong> {op.dariGudang} →{' '}
                                                {op.keGudang}
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-3 font-bold text-blue-600 dark:text-blue-400">
                                  {item.kodeItem || '-'}
                                </td>
                                <td className="py-2.5 px-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                                  {item.namaBarang}
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                                  {item.qtyPallet}{' '}
                                  <span className="text-[11px] font-normal text-slate-500 font-sans">
                                    {item.unit}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 font-bold text-blue-700 dark:text-blue-400">
                                  {(() => {
                                    const batches = getPalletBatches(item);
                                    if (batches.length > 1) {
                                      return (
                                        <div className="space-y-0.5">
                                          {batches.map((b, bIdx) => {
                                            const pk = deriveAsalPacking(b.noBatch);
                                            return (
                                              <div key={bIdx} className="whitespace-nowrap flex items-center gap-1">
                                                <span className="text-[10px] text-slate-400">#{bIdx + 1}</span>
                                                <span>{b.noBatch || '-'}</span>
                                                {pk !== '-' && (
                                                  <span className="text-[9px] font-sans font-bold px-1 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                                    {pk}
                                                  </span>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      );
                                    }
                                    const pk = deriveAsalPacking(item.noBatch);
                                    return (
                                      <div className="space-y-0.5">
                                        <div>{item.noBatch || '-'}</div>
                                        {pk !== '-' && (
                                          <span className="inline-block text-[10px] font-sans font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                            {pk}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-slate-600 dark:text-slate-400">
                                  {(() => {
                                    const batches = getPalletBatches(item);
                                    if (batches.length > 1) {
                                      return (
                                        <div className="space-y-0.5">
                                          {batches.map((b, bIdx) => (
                                            <div key={bIdx} className="whitespace-nowrap">
                                              {b.boxAwal || '-'} - {b.boxAkhir || '-'}
                                            </div>
                                          ))}
                                        </div>
                                      );
                                    }
                                    return `${item.boxAwal || item.batchAwal || '-'} - ${item.boxAkhir || item.batchAkhir || '-'}`;
                                  })()}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-slate-800 dark:text-slate-200 font-bold">
                                  {item.barcodeNumber}
                                </td>
                                <td className="py-2.5 px-3 text-slate-500 text-[11px] font-sans">
                                  {new Date(item.submittedAt).toLocaleDateString('id-ID', {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}
                                </td>
                                <td className="py-2.5 px-3 text-center font-sans">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {onUpdateRecord && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenTransferModal(item)}
                                          className="p-1.5 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg transition-colors cursor-pointer"
                                          title="Catat Oper Gudang (SJA 3 ↔ Gd 137 / Gd Krian)"
                                        >
                                          <ArrowRightLeft className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleStartEditRecord(item)}
                                          className="p-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 rounded-lg transition-colors cursor-pointer"
                                          title="Edit data pallet (No. Box, Lokasi Bin, Lokasi Gudang, Batch, Oper Gudang)"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handlePrintRecord(item)}
                                      className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors"
                                      title="Cetak label pallet thermal (100x150 mm)"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleQuickDownloadPdf(item)}
                                      disabled={isExportingPdf}
                                      className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg transition-colors disabled:opacity-40"
                                      title="Unduh file PDF label pallet thermal"
                                    >
                                      <FileDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDeleteRecord(item.id)}
                                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                                      title="Hapus baris ini"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* ============================================================ */
          /* MODE 2: TABEL FLAT SEMUA BARIS                                */
          /* ============================================================ */
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-3 px-3 w-10 text-center">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-slate-500 hover:text-slate-900"
                    >
                      {selectedIds.size > 0 && selectedIds.size === filteredRecords.length ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">No Pallet &amp; Status Stok</th>
                  <th className="py-3 px-3">Lokasi Bin</th>
                  <th className="py-3 px-3">Lokasi Gudang</th>
                  <th className="py-3 px-3">History Oper Gudang</th>
                  <th className="py-3 px-3">Kode Item</th>
                  <th className="py-3 px-3">Nama Barang</th>
                  <th className="py-3 px-3">No Barcode</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3">No. Batch</th>
                  <th className="py-3 px-3">Rentang No. Box</th>
                  <th className="py-3 px-3">Waktu Input</th>
                  <th className="py-3 px-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                {filteredRecords.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  const stockStatus = computePalletStockStatus(item, findLinkedSj(item));
                  const whLoc = resolvePalletWarehouseLocation(item, masterWarehouses);
                  const ops = item.operHistory || [];

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => handleToggleSelect(item.id)}
                          className="text-slate-400 hover:text-slate-700"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-slate-100">
                        {(() => {
                          const qcStatus = resolvePalletQcStatus(item);
                          const qcClass =
                            qcStatus === 'OK'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : qcStatus === 'BO'
                              ? 'bg-amber-500 text-white border-amber-500'
                              : 'bg-rose-600 text-white border-rose-600';
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded font-bold border text-xs ${
                                  item.status === 'OUT'
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 line-through'
                                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-900'
                                }`}
                              >
                                {item.nomorPallet || '-'}
                              </span>
                              <span
                                className={`text-[10px] font-sans font-extrabold px-1.5 py-0.5 rounded border ${qcClass}`}
                                title={`Status Pallet: ${qcStatus}`}
                              >
                                {qcStatus}
                              </span>
                              <span
                                className={`text-[10px] font-sans font-bold px-1.5 py-0.5 rounded border ${
                                  stockStatus === 'Ada'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                    : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                                }`}
                              >
                                Stok: {stockStatus}
                              </span>
                              {item.status === 'OUT' && (
                                <span className="text-[10px] font-sans font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">
                                  OUT: {item.tujuanPengambilan || 'Diambil'}
                                </span>
                              )}
                              {isPalletPendingBinPlot(item) && (
                                <span className="text-[10px] font-sans font-bold px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800">
                                  Menunggu Plot Bin
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded border ${
                            isPalletPendingBinPlot(item)
                              ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-900'
                              : 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-900'
                          }`}
                        >
                          {item.lokasiBin}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-sans">
                        <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                          {whLoc}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                        {ops.length === 0 ? (
                          <span className="text-slate-400">
                            {item.gudangAsal ? `Asal: ${item.gudangAsal}` : '-'}
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            {ops.slice(0, 2).map((op, opIdx) => (
                              <div key={opIdx} className="whitespace-nowrap">
                                <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                  Oper #{opIdx + 1}:
                                </span>{' '}
                                {op.dariGudang} → {op.keGudang}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 font-bold text-blue-600 dark:text-blue-400">
                        {item.kodeItem || '-'}
                      </td>
                      <td className="py-3 px-3 font-sans font-medium text-slate-800 dark:text-slate-200">
                        {item.namaBarang}
                      </td>
                      <td className="py-3 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        {item.barcodeNumber}
                      </td>
                      <td className="py-3 px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                        {item.qtyPallet}{' '}
                        <span className="text-[11px] font-normal text-slate-500 font-sans">{item.unit}</span>
                      </td>
                      <td className="py-3 px-3 font-bold text-blue-700 dark:text-blue-400">
                        {(() => {
                          const batches = getPalletBatches(item);
                          if (batches.length > 1) {
                            return (
                              <div className="space-y-0.5">
                                {batches.map((b, bIdx) => {
                                  const pk = deriveAsalPacking(b.noBatch);
                                  return (
                                    <div key={bIdx} className="whitespace-nowrap flex items-center gap-1">
                                      <span className="text-[10px] text-slate-400">#{bIdx + 1}</span>
                                      <span>{b.noBatch || '-'}</span>
                                      {pk !== '-' && (
                                        <span className="text-[9px] font-sans font-bold px-1 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                          {pk}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          }
                          const pk = deriveAsalPacking(item.noBatch);
                          return (
                            <div className="space-y-0.5">
                              <div>{item.noBatch || '-'}</div>
                              {pk !== '-' && (
                                <span className="inline-block text-[10px] font-sans font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                  {pk}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-600 dark:text-slate-400">
                        {(() => {
                          const batches = getPalletBatches(item);
                          if (batches.length > 1) {
                            return (
                              <div className="space-y-0.5">
                                {batches.map((b, bIdx) => (
                                  <div key={bIdx} className="whitespace-nowrap">
                                    {b.boxAwal || '-'} - {b.boxAkhir || '-'}
                                  </div>
                                ))}
                              </div>
                            );
                          }
                          return `${item.boxAwal || item.batchAwal || '-'} - ${item.boxAkhir || item.batchAkhir || '-'}`;
                        })()}
                      </td>
                      <td className="py-3 px-3 text-slate-500 text-[11px] font-sans">
                        {new Date(item.submittedAt).toLocaleDateString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </td>
                      <td className="py-3 px-3 text-center font-sans">
                        <div className="flex items-center justify-center gap-1.5">
                          {onUpdateRecord && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenTransferModal(item)}
                                className="p-1.5 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg transition-colors cursor-pointer"
                                title="Catat Oper Gudang (SJA 3 ↔ Gd 137 / Gd Krian)"
                              >
                                <ArrowRightLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartEditRecord(item)}
                                className="p-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 rounded-lg transition-colors cursor-pointer"
                                title="Edit data pallet (No. Box, Lokasi Bin, Lokasi Gudang, Batch)"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handlePrintRecord(item)}
                            className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors"
                            title="Buka dialog Cetak ke Printer / Unduh PDF"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDownloadPdf(item)}
                            disabled={isExportingPdf}
                            className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg transition-colors disabled:opacity-40"
                            title="Unduh langsung file PDF label thermal (100x150 mm)"
                          >
                            <FileDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRecord(item.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                            title="Hapus baris ini"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Data Pallet Modal */}
      {editingRecord && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 my-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 rounded-xl">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Edit Data Pallet ({editingRecord.nomorPallet || editingRecord.barcodeNumber})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ubah Nomor Box, Lokasi Bin, Qty, atau tambahkan hingga 2+ Batch dalam 1 Pallet
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsSavingEdit(false);
                  setEditingRecord(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditRecord} className="space-y-4 text-xs">
              {editError && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    No Pallet *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingRecord.nomorPallet}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        nomorPallet: e.target.value.toUpperCase()
                      })
                    }
                    className="w-full font-mono font-bold bg-amber-50/70 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Status Pallet *
                  </label>
                  <select
                    value={resolvePalletQcStatus(editingRecord)}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        statusQc: e.target.value as PalletQcStatus
                      })
                    }
                    className="w-full font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    {PALLET_QC_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Bin *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingRecord.lokasiBin}
                    onChange={(e) => {
                      const editIsRack = getWarehouseBinGroups(editingRecord.lokasiGudang).some(
                        ({ wh }) => isRackModeWarehouse(wh)
                      );
                      const formatted = sanitizeBinInputValue(e.target.value, editIsRack);
                      setEditingRecord({
                        ...editingRecord,
                        lokasiBin: formatted
                      });
                    }}
                    onBlur={() => {
                      if (editingRecord.lokasiBin.trim()) {
                        setEditingRecord({
                          ...editingRecord,
                          lokasiBin: normalizeBinCode(editingRecord.lokasiBin)
                        });
                      }
                    }}
                    placeholder="Contoh: 5A.01 atau A.1a"
                    className="w-full font-mono font-extrabold text-blue-700 dark:text-blue-300 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Pilih Cepat Lokasi Bin
                  </label>
                  <select
                    value={normalizeBinCode(editingRecord.lokasiBin || '')}
                    onChange={(e) => {
                      if (e.target.value) {
                        setEditingRecord({
                          ...editingRecord,
                          lokasiBin: e.target.value,
                          pendingBinPlot: e.target.value.toUpperCase() === 'BELUM PLOT'
                        });
                      }
                    }}
                    className="w-full font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-800 dark:text-slate-200"
                  >
                    <option value="">-- Pilih Bin --</option>
                    {getWarehouseBinGroups(editingRecord.lokasiGudang).map(({ wh, cfg }) => (
                      <React.Fragment key={wh.id}>
                        {isRackModeWarehouse(wh) ? (
                          getRackDefinitionsForWarehouse(wh).map((rack) => (
                            <optgroup
                              key={`${wh.id}-rack-${rack.code}`}
                              label={`${wh.namaGudang} · Rak ${rack.code} (${rack.levels.length} tingkat × ${rack.rowCount} baris)`}
                            >
                              {getRackSlotCodes(rack).map((b) => {
                                const used = binUniqueCountMap.get(b.toUpperCase()) || 0;
                                const cap = getBinMaxCapacity(b, wh);
                                return (
                                  <option key={b} value={b}>
                                    {b} ({used}/{cap})
                                  </option>
                                );
                              })}
                            </optgroup>
                          ))
                        ) : (
                          <>
                            <optgroup label={`${wh.namaGudang} Kiri (${cfg.leftPrefix}) · Maks ${cfg.leftMaxPalletsPerBin}`}>
                              {expandBinOptionsForWarehouse(cfg.slotsA, wh).map((b) => {
                                const used = binUniqueCountMap.get(b.toUpperCase()) || 0;
                                const cap = getBinMaxCapacity(b, wh);
                                const fl = parseBinCode(b).floor;
                                return (
                                  <option key={b} value={b}>
                                    Bin {b}{fl === 'a' ? ' [Lt 1]' : fl === 'b' ? ' [Lt 2]' : ''} ({used}/{cap})
                                  </option>
                                );
                              })}
                            </optgroup>
                            <optgroup label={`${wh.namaGudang} Kanan (${cfg.rightPrefix}) · Maks ${cfg.rightMaxPalletsPerBin}`}>
                              {expandBinOptionsForWarehouse(cfg.slotsB, wh).map((b) => {
                                const used = binUniqueCountMap.get(b.toUpperCase()) || 0;
                                const cap = getBinMaxCapacity(b, wh);
                                const fl = parseBinCode(b).floor;
                                return (
                                  <option key={b} value={b}>
                                    Bin {b}{fl === 'a' ? ' [Lt 1]' : fl === 'b' ? ' [Lt 2]' : ''} ({used}/{cap})
                                  </option>
                                );
                              })}
                            </optgroup>
                          </>
                        )}
                      </React.Fragment>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Gudang *
                  </label>
                  <select
                    value={editingRecord.lokasiGudang || 'Gd Krian'}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        lokasiGudang: e.target.value
                      })
                    }
                    className="w-full font-semibold bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                      <option key={wh} value={wh}>
                        {wh}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Gudang Asal Stock IC (Opsional)
                  </label>
                  <select
                    value={editingRecord.gudangAsal || ''}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        gudangAsal: e.target.value
                      })
                    }
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- Belum Ditentukan --</option>
                    {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                      <option key={wh} value={wh}>
                        {wh}
                      </option>
                    ))}
                  </select>
                </div>

                {masterItems.length > 0 && (
                  <div className="sm:col-span-12">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Pilih dari Master Barang (Opsional)
                    </label>
                    <select
                      value={
                        masterItems.find(
                          (m) =>
                            m.kodeItem === editingRecord.kodeItem &&
                            m.namaBarang === editingRecord.namaBarang
                        )?.id || ''
                      }
                      onChange={(e) => {
                        const found = masterItems.find((m) => m.id === e.target.value);
                        if (found) {
                          setEditingRecord({
                            ...editingRecord,
                            kodeItem: found.kodeItem,
                            namaBarang: found.namaBarang,
                            unit: found.satuan || editingRecord.unit || 'Box'
                          });
                        }
                      }}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">-- Pertahankan / Isi Manual di Bawah --</option>
                      {masterItems.map((m) => (
                        <option key={m.id} value={m.id}>
                          [{m.kodeItem}] {m.namaBarang}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="sm:col-span-4">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Kode Item
                  </label>
                  <input
                    type="text"
                    value={editingRecord.kodeItem}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        kodeItem: e.target.value.toUpperCase()
                      })
                    }
                    className="w-full font-mono font-bold text-blue-700 dark:text-blue-300 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2"
                  />
                </div>

                <div className="sm:col-span-5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Barang *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingRecord.namaBarang}
                    onChange={(e) =>
                      setEditingRecord({
                        ...editingRecord,
                        namaBarang: e.target.value
                      })
                    }
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-medium"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Qty / Pallet *
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={1}
                      required
                      value={editingRecord.qtyPallet}
                      onChange={(e) =>
                        setEditingRecord({
                          ...editingRecord,
                          qtyPallet: Number(e.target.value) || 0
                        })
                      }
                      className="w-full font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
                    />
                    <select
                      value={editingRecord.unit || 'Box'}
                      onChange={(e) =>
                        setEditingRecord({
                          ...editingRecord,
                          unit: e.target.value
                        })
                      }
                      className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-2 text-slate-800 dark:text-slate-200"
                    >
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Batches & Box Ranges Section */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      Daftar Batch &amp; Nomor Box dalam Pallet Ini ({editBatches.length} Batch)
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Edit No. Batch / No. Box Awal &amp; Akhir, atau tambah batch ke-2 dalam 1 pallet
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setEditBatches((prev) => [
                        ...prev,
                        { noBatch: '', boxAwal: '', boxAkhir: '' }
                      ])
                    }
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold text-[11px] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Batch</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {editBatches.map((eb, bIdx) => {
                    const bCalc = calculateBatchBoxCount(eb.boxAwal, eb.boxAkhir);
                    return (
                      <div
                        key={bIdx}
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                      >
                        <div className="sm:col-span-2 flex items-center gap-1.5 self-center">
                          <span className="px-2 py-0.5 rounded bg-slate-800 dark:bg-blue-600 text-white font-mono font-bold text-[11px]">
                            Batch #{bIdx + 1}
                          </span>
                          {bCalc?.isValid && (
                            <span className="text-[10px] font-mono font-bold text-emerald-600">
                              ({bCalc.totalBox} Box)
                            </span>
                          )}
                        </div>

                        <div className="sm:col-span-3">
                          <div className="flex items-center justify-between gap-1 mb-0.5">
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                              No. Batch *
                            </label>
                            {deriveAsalPacking(eb.noBatch) !== '-' && (
                              <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                {deriveAsalPacking(eb.noBatch)}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            required
                            value={eb.noBatch}
                            onChange={(e) =>
                              setEditBatches((prev) =>
                                prev.map((item, idx) =>
                                  idx === bIdx
                                    ? { ...item, noBatch: e.target.value.toUpperCase() }
                                    : item
                                )
                              )
                            }
                            className="w-full font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                            No. Box Awal *
                          </label>
                          <input
                            type="text"
                            required
                            value={eb.boxAwal}
                            onChange={(e) => {
                              const nextVal = e.target.value.toUpperCase();
                              const nextBatches = editBatches.map((item, idx) =>
                                idx === bIdx ? { ...item, boxAwal: nextVal } : item
                              );
                              setEditBatches(nextBatches);
                              const nextTotal = nextBatches.reduce((sum, b) => {
                                const c = calculateBatchBoxCount(b.boxAwal, b.boxAkhir);
                                return sum + (c?.isValid ? c.totalBox : 0);
                              }, 0);
                              if (nextTotal > 0 && editingRecord) {
                                setEditingRecord({ ...editingRecord, qtyPallet: nextTotal });
                              }
                            }}
                            className="w-full font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                            No. Box Akhir *
                          </label>
                          <input
                            type="text"
                            required
                            value={eb.boxAkhir}
                            onChange={(e) => {
                              const nextVal = e.target.value.toUpperCase();
                              const nextBatches = editBatches.map((item, idx) =>
                                idx === bIdx ? { ...item, boxAkhir: nextVal } : item
                              );
                              setEditBatches(nextBatches);
                              const nextTotal = nextBatches.reduce((sum, b) => {
                                const c = calculateBatchBoxCount(b.boxAwal, b.boxAkhir);
                                return sum + (c?.isValid ? c.totalBox : 0);
                              }, 0);
                              if (nextTotal > 0 && editingRecord) {
                                setEditingRecord({ ...editingRecord, qtyPallet: nextTotal });
                              }
                            }}
                            className="w-full font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="sm:col-span-1 flex justify-end">
                          {editBatches.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextBatches = editBatches.filter((_, idx) => idx !== bIdx);
                                setEditBatches(nextBatches);
                                const nextTotal = nextBatches.reduce((sum, b) => {
                                  const c = calculateBatchBoxCount(b.boxAwal, b.boxAkhir);
                                  return sum + (c?.isValid ? c.totalBox : 0);
                                }, 0);
                                if (nextTotal > 0 && editingRecord) {
                                  setEditingRecord({ ...editingRecord, qtyPallet: nextTotal });
                                }
                              }}
                              className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                              title={`Hapus Batch #${bIdx + 1}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const totalBoxSum = editBatches.reduce((sum, b) => {
                    const c = calculateBatchBoxCount(b.boxAwal, b.boxAkhir);
                    return sum + (c?.isValid ? c.totalBox : 0);
                  }, 0);
                  if (totalBoxSum <= 0) return null;
                  const isSynced = totalBoxSum === Number(editingRecord.qtyPallet);
                  return (
                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <span className="text-slate-600 dark:text-slate-400">
                        Total hitungan rentang No. Box:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-300">
                          {totalBoxSum} Box
                        </strong>
                        {isSynced && (
                          <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                            (Otomatis sinkron ke Qty)
                          </span>
                        )}
                      </span>
                      {!isSynced && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingRecord({ ...editingRecord, qtyPallet: totalBoxSum })
                          }
                          className="px-2.5 py-1 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-bold cursor-pointer"
                        >
                          ← Terapkan Total ({totalBoxSum} Box) ke Qty
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* 2-Stage Oper Gudang History Editor */}
              <div className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/60 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                      <Warehouse className="w-3.5 h-3.5 text-indigo-600" />
                      <span>
                        Riwayat Oper Gudang ({editOperHistory.length}/2 Kali)
                      </span>
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Alur IC: SJA 3 → Gd 137 / Gd Krian (Oper 1) → kembali ke SJA 3 (Oper 2)
                    </p>
                  </div>
                  {editOperHistory.length < 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        const isSecond = editOperHistory.length === 1;
                        const prevKe = editOperHistory[0]?.keGudang || editingRecord.lokasiGudang || 'Gd 137';
                        setEditOperHistory((prev) => [
                          ...prev,
                          {
                            dariGudang: isSecond ? prevKe : editingRecord.gudangAsal || 'SJA 3 (SJA Sukodono)',
                            keGudang: isSecond ? 'SJA 3 (SJA Sukodono)' : 'Gd 137',
                            tanggalOper: new Date().toISOString(),
                            binBaru: editingRecord.lokasiBin || ''
                          }
                        ]);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Oper Gudang #{editOperHistory.length + 1}</span>
                    </button>
                  )}
                </div>

                {editOperHistory.length > 0 && (
                  <div className="space-y-2">
                    {editOperHistory.map((op, opIdx) => (
                      <div
                        key={opIdx}
                        className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                      >
                        <div className="sm:col-span-2 self-center">
                          <span className="px-2 py-0.5 rounded bg-indigo-600 text-white font-mono font-bold text-[11px]">
                            Oper #{opIdx + 1}
                          </span>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Dari Gudang
                          </label>
                          <select
                            value={op.dariGudang}
                            onChange={(e) =>
                              setEditOperHistory((prev) =>
                                prev.map((x, idx) =>
                                  idx === opIdx ? { ...x, dariGudang: e.target.value } : x
                                )
                              )
                            }
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px]"
                          >
                            {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                              <option key={wh} value={wh}>
                                {wh}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Ke Gudang
                          </label>
                          <select
                            value={op.keGudang}
                            onChange={(e) =>
                              setEditOperHistory((prev) =>
                                prev.map((x, idx) =>
                                  idx === opIdx ? { ...x, keGudang: e.target.value } : x
                                )
                              )
                            }
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px]"
                          >
                            {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                              <option key={wh} value={wh}>
                                {wh}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                            Tgl Oper Gudang
                          </label>
                          <input
                            type="datetime-local"
                            value={toDatetimeLocalValue(op.tanggalOper)}
                            onChange={(e) =>
                              setEditOperHistory((prev) =>
                                prev.map((x, idx) =>
                                  idx === opIdx
                                    ? {
                                        ...x,
                                        tanggalOper: e.target.value
                                          ? new Date(e.target.value).toISOString()
                                          : new Date().toISOString()
                                      }
                                    : x
                                )
                              )
                            }
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-[11px]"
                          />
                        </div>
                        <div className="sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setEditOperHistory((prev) => prev.filter((_, idx) => idx !== opIdx))
                            }
                            className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                            title={`Hapus Oper #${opIdx + 1}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan / Catatan
                </label>
                <input
                  type="text"
                  value={editingRecord.keterangan || ''}
                  onChange={(e) =>
                    setEditingRecord({ ...editingRecord, keterangan: e.target.value })
                  }
                  placeholder="Catatan opsional"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsSavingEdit(false);
                    setEditingRecord(null);
                  }}
                  className="px-4 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Oper Gudang Modal */}
      {transferRecord && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 my-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 rounded-xl">
                  <ArrowRightLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Catat Oper Gudang ke-{(transferRecord.operHistory?.length || 0) + 1}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pallet {transferRecord.nomorPallet || transferRecord.barcodeNumber} &middot;{' '}
                    {transferRecord.namaBarang}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTransferRecord(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(transferRecord.operHistory || []).length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1 text-xs">
                <div className="font-bold text-slate-700 dark:text-slate-300">
                  Riwayat Oper Sebelumnya:
                </div>
                {(transferRecord.operHistory || []).map((op, i) => (
                  <div key={i} className="text-[11px] text-slate-600 dark:text-slate-300">
                    <strong>Oper #{i + 1}:</strong> {op.dariGudang} → {op.keGudang} (
                    {new Date(op.tanggalOper).toLocaleString('id-ID')})
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleConfirmTransfer} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Gudang Asal Stock IC
                </label>
                <select
                  value={transferGudangAsal}
                  onChange={(e) => setTransferGudangAsal(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-semibold"
                >
                  {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                    <option key={wh} value={wh}>
                      {wh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Dari Gudang Saat Ini *
                  </label>
                  <select
                    value={transferDari}
                    onChange={(e) => setTransferDari(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-semibold"
                  >
                    {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                      <option key={wh} value={wh}>
                        {wh}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                    Oper Ke Gudang Tujuan *
                  </label>
                  <select
                    value={transferKe}
                    onChange={(e) => setTransferKe(e.target.value)}
                    className="w-full bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-300 dark:border-indigo-800 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-bold"
                  >
                    {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                      <option key={wh} value={wh}>
                        {wh}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal &amp; Jam Oper
                  </label>
                  <input
                    type="datetime-local"
                    value={transferTanggal}
                    onChange={(e) => setTransferTanggal(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Bin Tujuan (Opsional)
                  </label>
                  <div className="space-y-1.5">
                    <select
                      value={transferBinBaru}
                      onChange={(e) => setTransferBinBaru(e.target.value)}
                      className="w-full font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">-- Kosongkan (Tim {transferKe} yang plot Bin) --</option>
                      {getWarehouseBinGroups(transferKe).map(({ wh, cfg }) => (
                        <React.Fragment key={wh.id}>
                          {isRackModeWarehouse(wh) ? (
                            getRackDefinitionsForWarehouse(wh).map((rack) => (
                              <optgroup
                                key={`${wh.id}-tr-${rack.code}`}
                                label={`${wh.namaGudang} · Rak ${rack.code}`}
                              >
                                {getRackSlotCodes(rack).map((b) => {
                                  const used = binUniqueCountMap.get(b.toUpperCase()) || 0;
                                  const cap = getBinMaxCapacity(b, wh);
                                  return (
                                    <option key={b} value={b}>
                                      {b} ({used}/{cap}{used >= cap ? ' PENUH' : ''})
                                    </option>
                                  );
                                })}
                              </optgroup>
                            ))
                          ) : (
                            <>
                              <optgroup label={`${wh.namaGudang} Kiri (${cfg.leftPrefix}) · Maks ${cfg.leftMaxPalletsPerBin}`}>
                                {cfg.slotsA.map((b) => {
                                  const used = binUniqueCountMap.get(b) || 0;
                                  const cap = getBinMaxCapacity(b, wh);
                                  return (
                                    <option key={b} value={b}>
                                      Bin {b} ({used}/{cap}{used >= cap ? ' PENUH' : ''})
                                    </option>
                                  );
                                })}
                              </optgroup>
                              <optgroup label={`${wh.namaGudang} Kanan (${cfg.rightPrefix}) · Maks ${cfg.rightMaxPalletsPerBin}`}>
                                {cfg.slotsB.map((b) => {
                                  const used = binUniqueCountMap.get(b) || 0;
                                  const cap = getBinMaxCapacity(b, wh);
                                  return (
                                    <option key={b} value={b}>
                                      Bin {b} ({used}/{cap}{used >= cap ? ' PENUH' : ''})
                                    </option>
                                  );
                                })}
                              </optgroup>
                            </>
                          )}
                        </React.Fragment>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={transferBinBaru}
                      onChange={(e) => {
                        const isTrRack = getWarehouseBinGroups(transferKe).some(({ wh }) =>
                          isRackModeWarehouse(wh)
                        );
                        setTransferBinBaru(sanitizeBinInputValue(e.target.value, isTrRack));
                      }}
                      placeholder="Atau ketik manual (kosongkan = tunggu plot)"
                      className="w-full font-mono text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>
              </div>

              {!transferBinBaru.trim() && transferKe !== transferDari && (
                <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-200">
                  Data pallet akan otomatis berpindah ke <strong>{transferKe}</strong> dan muncul di antrean{' '}
                  <strong>Siap Plot ke Bin</strong> agar tim gudang {transferKe} tinggal memilih nomor Bin tujuan.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Petugas (Opsional)
                  </label>
                  <input
                    type="text"
                    value={transferPetugas}
                    onChange={(e) => setTransferPetugas(e.target.value)}
                    placeholder="Nama petugas lapangan"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={transferCatatan}
                    onChange={(e) => setTransferCatatan(e.target.value)}
                    placeholder="Keterangan perpindahan"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTransferRecord(null)}
                  disabled={isSavingTransfer}
                  className="px-4 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingTransfer}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{isSavingTransfer ? 'Menyimpan...' : 'Simpan Oper Gudang'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Oper Gudang Modal */}
      {isBulkTransferOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 my-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 rounded-xl">
                  <ArrowRightLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Oper Gudang Massal ({selectedIds.size} Pallet Terpilih)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pindahkan semua pallet terpilih ke gudang tujuan sekaligus
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkTransferOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmBulkTransfer} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-indigo-700 dark:text-indigo-300 mb-1">
                  Oper Ke Gudang Tujuan *
                </label>
                <select
                  value={bulkTransferKe}
                  onChange={(e) => setBulkTransferKe(e.target.value)}
                  className="w-full bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-300 dark:border-indigo-800 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-bold"
                >
                  {CANONICAL_WAREHOUSE_LOCATIONS.map((wh) => (
                    <option key={wh} value={wh}>
                      {wh}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tanggal &amp; Jam Oper
                  </label>
                  <input
                    type="datetime-local"
                    value={bulkTransferTanggal}
                    onChange={(e) => setBulkTransferTanggal(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lokasi Bin Tujuan (Opsional)
                  </label>
                  <select
                    value={bulkTransferBinBaru}
                    onChange={(e) => setBulkTransferBinBaru(e.target.value)}
                    className="w-full font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- Kosongkan (Tim {bulkTransferKe} plot per pallet) --</option>
                    {getWarehouseBinGroups(bulkTransferKe).map(({ wh, cfg }) => (
                      <React.Fragment key={wh.id}>
                        {isRackModeWarehouse(wh) ? (
                          getRackDefinitionsForWarehouse(wh).map((rack) => (
                            <optgroup
                              key={`${wh.id}-btr-${rack.code}`}
                              label={`${wh.namaGudang} · Rak ${rack.code}`}
                            >
                              {getRackSlotCodes(rack).map((b) => (
                                <option key={b} value={b}>
                                  {b} ({binUniqueCountMap.get(b.toUpperCase()) || 0}/{getBinMaxCapacity(b, wh)})
                                </option>
                              ))}
                            </optgroup>
                          ))
                        ) : (
                          <>
                            <optgroup label={`${wh.namaGudang} (${cfg.leftPrefix})`}>
                              {cfg.slotsA.map((b) => (
                                <option key={b} value={b}>
                                  Bin {b} ({binUniqueCountMap.get(b) || 0}/{getBinMaxCapacity(b, wh)})
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label={`${wh.namaGudang} (${cfg.rightPrefix})`}>
                              {cfg.slotsB.map((b) => (
                                <option key={b} value={b}>
                                  Bin {b} ({binUniqueCountMap.get(b) || 0}/{getBinMaxCapacity(b, wh)})
                                </option>
                              ))}
                            </optgroup>
                          </>
                        )}
                      </React.Fragment>
                    ))}
                  </select>
                </div>
              </div>

              {!bulkTransferBinBaru.trim() && (
                <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-200">
                  Semua pallet terpilih akan otomatis pindah ke <strong>{bulkTransferKe}</strong> dan masuk ke antrean{' '}
                  <strong>Siap Plot ke Bin</strong> di gudang tujuan.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Petugas (Opsional)
                  </label>
                  <input
                    type="text"
                    value={bulkTransferPetugas}
                    onChange={(e) => setBulkTransferPetugas(e.target.value)}
                    placeholder="Nama petugas"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Catatan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={bulkTransferCatatan}
                    onChange={(e) => setBulkTransferCatatan(e.target.value)}
                    placeholder="Catatan oper massal"
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBulkTransferOpen(false)}
                  disabled={isSavingBulkTransfer}
                  className="px-4 py-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSavingBulkTransfer}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{isSavingBulkTransfer ? 'Memproses...' : `Oper ${selectedIds.size} Pallet`}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Print & PDF Modal for Pallet Thermal Labels */}
      <PrintLabelModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        records={modalRecords}
      />

      {/* Print Bin Manifest Modal for Bin Card */}
      {binManifestTarget && (() => {
        const targetRecords =
          groupedBins.find((g) => g.binCode === binManifestTarget.binCode)?.items ??
          binManifestTarget.records;
        const targetWhLabel = resolveBinWarehouseDisplayLabel(
          binManifestTarget.binCode,
          masterWarehouses,
          targetRecords
        );
        return (
          <PrintBinManifestModal
            isOpen={true}
            onClose={() => setBinManifestTarget(null)}
            binCode={binManifestTarget.binCode}
            warehouseLabel={targetWhLabel}
            records={targetRecords}
            masterItems={masterItems}
            masterWarehouses={masterWarehouses}
            masterRoutes={masterRoutes}
            onAddPallets={onAddPallets}
            onReorderPallets={onReorderPallets}
            onProcessOutbound={onProcessOutbound}
            onRestoreOutbound={onRestoreOutbound}
          />
        );
      })()}

      {/* Print-Only Container */}
      <div className="print-only">
        {activePrintRecord ? (
          <div className="p-4 flex items-center justify-center">
            <ThermalLabelCard record={activePrintRecord} isPrintView={true} />
          </div>
        ) : (
          <div>
            {warehouseScopedRecords
              .filter((r) => selectedIds.has(r.id))
              .map((item, idx, arr) => (
                <div
                  key={item.id}
                  className={`p-4 flex items-center justify-center ${
                    idx < arr.length - 1 ? 'print-page-break' : ''
                  }`}
                >
                  <ThermalLabelCard record={item} isPrintView={true} />
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
