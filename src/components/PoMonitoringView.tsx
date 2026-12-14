import React, { useMemo, useState } from 'react';
import kapalApiLogo from '../assets/kapal-api-logo.png';
import {
  MasterItem,
  PO_SITES,
  PoRequestRecord,
  PoRequestStatus,
  PoSiteName,
  SuratJalanRecord
} from '../types/warehouse';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Cloud,
  Edit3,
  Moon,
  Package,
  Plus,
  Search,
  Sun,
  Trash2,
  Truck,
  X,
  AlertCircle
} from 'lucide-react';

interface PoMonitoringViewProps {
  poRequests: PoRequestRecord[];
  masterItems: MasterItem[];
  suratJalanHistory: SuratJalanRecord[];
  onAddPoRequest: (record: PoRequestRecord) => Promise<void>;
  onUpdatePoRequest: (record: PoRequestRecord) => Promise<void>;
  onDeletePoRequest: (id: string) => Promise<void>;
  onBackToPortal?: () => void;
  isCloudConnected?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

interface MatchedRitAllocation {
  suratJalanId: string;
  noSuratJalan: string;
  tanggal: string;
  noPolisi: string;
  qtyAllocated: number;
  isExplicitPoMatch?: boolean;
}

interface EnrichedPoRow extends PoRequestRecord {
  sequenceNumber: number;
  realisasiQty: number;
  remainingQty: number;
  percentPo: number;
  computedStatus: PoRequestStatus;
  completedBySpillover: boolean;
  spilloverNote?: string;
  matchedRits: MatchedRitAllocation[];
}

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' }
];

function getMonthLabel(bulan: number): string {
  return MONTH_OPTIONS.find((m) => m.value === bulan)?.label || `Bulan ${bulan}`;
}

function normalizeText(value?: string): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeCode(value?: string): string {
  return (value || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function normalizePoSiteFromSj(sj: SuratJalanRecord): PoSiteName | null {
  const combined = normalizeText(`${sj.ruteTujuanKode || ''} ${sj.ruteTujuanNama || ''}`);
  if (!combined) return null;
  if (combined.includes('sepanjang')) return 'SJA Sepanjang';
  if (combined.includes('karawang')) return 'SJA Karawang';
  if (combined.includes('semarang')) return 'SJA Semarang';
  return null;
}

function parseSjYearMonth(sj: SuratJalanRecord): { year: number; month: number; sortKey: string } {
  const rawDate = (sj.tanggal || '').trim();
  const isoMatch = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    return {
      year,
      month,
      sortKey: `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}|${sj.createdAt || ''}`
    };
  }
  const slashMatch = rawDate.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (slashMatch) {
    const year = Number(slashMatch[3]);
    const month = Number(slashMatch[2]);
    return {
      year,
      month,
      sortKey: `${slashMatch[3]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[1].padStart(2, '0')}|${sj.createdAt || ''}`
    };
  }
  const created = new Date(sj.createdAt || Date.now());
  const y = Number.isNaN(created.getTime()) ? new Date().getFullYear() : created.getFullYear();
  const m = Number.isNaN(created.getTime()) ? new Date().getMonth() + 1 : created.getMonth() + 1;
  return {
    year: y,
    month: m,
    sortKey: sj.createdAt || ''
  };
}

function parsePoSequence(noPo: string, tahun: number): number {
  const yy = String(tahun).slice(-2).padStart(2, '0');
  const match = (noPo || '').trim().toUpperCase().match(new RegExp(`^K${yy}(\\d+)$`));
  if (match?.[1]) {
    return parseInt(match[1], 10) || 0;
  }
  const fallback = (noPo || '').match(/(\d{3,})$/);
  return fallback ? parseInt(fallback[1], 10) || 0 : 0;
}

export function generateNextPoNumber(
  requests: PoRequestRecord[],
  tahun: number,
  site?: PoSiteName
): string {
  const yy = String(tahun).slice(-2).padStart(2, '0');
  const prefix = `K${yy}`;
  let maxSeq = 0;

  for (const req of requests) {
    if (site && req.site !== site) continue;
    if (req.tahun === tahun || (req.noPo || '').toUpperCase().startsWith(prefix)) {
      const seq = parsePoSequence(req.noPo, tahun);
      if (seq > maxSeq) maxSeq = seq;
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function normalizePoNumbersPerSiteAndYear(requests: PoRequestRecord[]): {
  normalized: PoRequestRecord[];
  changedCount: number;
} {
  if (!Array.isArray(requests) || requests.length === 0) {
    return { normalized: [], changedCount: 0 };
  }

  const buckets = new Map<string, PoRequestRecord[]>();
  for (const req of requests) {
    const safeTahun =
      Number.isInteger(req.tahun) && req.tahun >= 2020 && req.tahun <= 2099
        ? req.tahun
        : new Date(req.createdAt || Date.now()).getFullYear();
    const key = `${req.site || 'SJA Sepanjang'}::${safeTahun}`;
    const list = buckets.get(key) || [];
    list.push(req);
    buckets.set(key, list);
  }

  const assignedNoPoById = new Map<string, string>();
  buckets.forEach((group, key) => {
    const tahunStr = key.split('::')[1] || String(new Date().getFullYear());
    const tahunNum = Number(tahunStr) || new Date().getFullYear();
    const yy = String(tahunNum).slice(-2).padStart(2, '0');

    const sortedOldestFirst = [...group].sort((a, b) => {
      const timeA = Date.parse(a.createdAt || '');
      const timeB = Date.parse(b.createdAt || '');
      const hasTimeA = Number.isFinite(timeA);
      const hasTimeB = Number.isFinite(timeB);
      if (hasTimeA && hasTimeB && timeA !== timeB) {
        return timeA - timeB;
      }
      const seqA = parsePoSequence(a.noPo, tahunNum);
      const seqB = parsePoSequence(b.noPo, tahunNum);
      if (seqA !== seqB) return seqA - seqB;
      if (a.bulan !== b.bulan) return a.bulan - b.bulan;
      return a.id.localeCompare(b.id);
    });

    sortedOldestFirst.forEach((req, idx) => {
      const expectedNoPo = `K${yy}${String(idx + 1).padStart(3, '0')}`;
      assignedNoPoById.set(req.id, expectedNoPo);
    });
  });

  let changedCount = 0;
  const normalized = requests.map((req) => {
    const expectedNoPo = assignedNoPoById.get(req.id);
    if (expectedNoPo && req.noPo !== expectedNoPo) {
      changedCount += 1;
      return {
        ...req,
        noPo: expectedNoPo
      };
    }
    return req;
  });

  return { normalized, changedCount };
}

function formatNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val)
    ? val.toLocaleString('id-ID')
    : val.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function getItemMatchKey(kodeItem?: string, namaBarang?: string): string {
  const code = normalizeCode(kodeItem);
  if (code && code !== '-') return `CODE:${code}`;
  return `NAME:${normalizeText(namaBarang)}`;
}

function getSjItemQtyForPo(
  sj: SuratJalanRecord,
  po: Pick<PoRequestRecord, 'kodeItem' | 'namaBarang' | 'satuan'>
): number {
  const poCode = normalizeCode(po.kodeItem);
  const poName = normalizeText(po.namaBarang);
  let total = 0;

  for (const line of sj.itemsSummary || []) {
    const lineCode = normalizeCode(line.kodeItem);
    const lineName = normalizeText(line.namaBarang);
    const codeMatch = Boolean(poCode && poCode !== '-' && lineCode && lineCode === poCode);
    const nameMatch = Boolean(poName && lineName && lineName === poName);

    if (codeMatch || nameMatch) {
      if (po.satuan === 'Box') {
        total += Number(line.qtyBox) || 0;
      } else {
        const kg = Number(line.totalKg);
        if (Number.isFinite(kg) && kg > 0) {
          total += kg;
        } else {
          total += (Number(line.qtyBox) || 0) * (Number(line.beratPerBoxKg) || 30);
        }
      }
    }
  }

  return Math.round(total * 100) / 100;
}

export const PoMonitoringView: React.FC<PoMonitoringViewProps> = ({
  poRequests,
  masterItems,
  suratJalanHistory,
  onAddPoRequest,
  onUpdatePoRequest,
  onDeletePoRequest,
  onBackToPortal,
  isCloudConnected = false,
  isDarkMode = false,
  onToggleDarkMode
}) => {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const [selectedSite, setSelectedSite] = useState<PoSiteName>('SJA Sepanjang');

  // Form Pengisian Permintaan PO
  const [bulan, setBulan] = useState<number>(currentMonth);
  const [tahun, setTahun] = useState<number>(currentYear);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [customNamaBarang, setCustomNamaBarang] = useState<string>('');
  const [qtyPermintaan, setQtyPermintaan] = useState<string>('');
  const [satuan, setSatuan] = useState<'Kg' | 'Box'>('Kg');
  const [catatan, setCatatan] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  // Filter & table state (default mengikuti bulan & tahun berjalan)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PoRequestStatus>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>(String(currentMonth));
  const [yearFilter, setYearFilter] = useState<string>(String(currentYear));
  const [expandedPoId, setExpandedPoId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Edit modal/inline state
  const [editingPo, setEditingPo] = useState<PoRequestRecord | null>(null);
  const [editMasterItemId, setEditMasterItemId] = useState<string>('');
  const [editKodeItem, setEditKodeItem] = useState<string>('');
  const [editNamaBarang, setEditNamaBarang] = useState<string>('');
  const [editBulan, setEditBulan] = useState<number>(currentMonth);
  const [editTahun, setEditTahun] = useState<number>(currentYear);
  const [editQty, setEditQty] = useState<string>('');
  const [editSatuan, setEditSatuan] = useState<'Kg' | 'Box'>('Kg');
  const [editCatatan, setEditCatatan] = useState<string>('');
  const [editManualCompleted, setEditManualCompleted] = useState<boolean>(false);

  // Strict filter: HANYA kategori "Bahan Baku SJA"
  const bahanBakuSjaItems = useMemo(() => {
    return masterItems
      .filter((item) => normalizeText(item.kategori) === 'bahan baku sja')
      .sort((a, b) => (a.namaBarang || '').localeCompare(b.namaBarang || '', 'id'));
  }, [masterItems]);

  const activeSelectedItem = useMemo(() => {
    if (bahanBakuSjaItems.length === 0) return null;
    return (
      bahanBakuSjaItems.find((item) => item.id === selectedItemId) || bahanBakuSjaItems[0]
    );
  }, [bahanBakuSjaItems, selectedItemId]);

  const effectiveNamaBarang = customNamaBarang.trim()
    ? customNamaBarang
    : activeSelectedItem?.namaBarang || '';

  const previewNoPo = useMemo(() => {
    return generateNextPoNumber(poRequests, tahun, selectedSite);
  }, [poRequests, tahun, selectedSite]);

  // FIFO & 1-Rit Spillover Allocation Engine
  const enrichedRows = useMemo<EnrichedPoRow[]>(() => {
    // Group PO requests by (site + itemKey)
    const groupMap = new Map<string, PoRequestRecord[]>();
    for (const po of poRequests) {
      const key = `${po.site}::${getItemMatchKey(po.kodeItem, po.namaBarang)}`;
      const list = groupMap.get(key) || [];
      list.push(po);
      groupMap.set(key, list);
    }

    // Prepare sorted SJs chronologically oldest-first
    const sortedSjs = [...suratJalanHistory].sort((a, b) => {
      const pa = parseSjYearMonth(a);
      const pb = parseSjYearMonth(b);
      return pa.sortKey.localeCompare(pb.sortKey);
    });

    const resultMap = new Map<string, EnrichedPoRow>();

    groupMap.forEach((groupPos) => {
      // Chronological FIFO order (PO awal terisi terlebih dahulu)
      const fifoPos = [...groupPos].sort((a, b) => {
        if (a.tahun !== b.tahun) return a.tahun - b.tahun;
        if (a.bulan !== b.bulan) return a.bulan - b.bulan;
        const seqA = parsePoSequence(a.noPo, a.tahun);
        const seqB = parsePoSequence(b.noPo, b.tahun);
        if (seqA !== seqB) return seqA - seqB;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });

      const poState = fifoPos.map((po) => ({
        po,
        realisasiQty: 0,
        completedBySpillover: false,
        spilloverNote: undefined as string | undefined,
        matchedRits: [] as MatchedRitAllocation[]
      }));

      const usedSjIds = new Set<string>();

      // Pass 1: Direct explicit No. PO match on Surat Jalan (if operator explicitly typed No PO on SJ)
      for (const state of poState) {
        const targetPoNo = (state.po.noPo || '').trim().toUpperCase();
        if (!targetPoNo || targetPoNo === '-') continue;

        for (const sj of sortedSjs) {
          const sjSite = normalizePoSiteFromSj(sj);
          if (sjSite !== state.po.site) continue;
          const sjPoNo = (sj.noPo || '').trim().toUpperCase();
          if (sjPoNo !== targetPoNo) continue;

          const ritQty = getSjItemQtyForPo(sj, state.po);
          if (ritQty <= 0) continue;

          usedSjIds.add(sj.id);
          state.realisasiQty = Math.round((state.realisasiQty + ritQty) * 100) / 100;
          state.matchedRits.push({
            suratJalanId: sj.id,
            noSuratJalan: sj.noSuratJalan,
            tanggal: sj.tanggalPengambilanFormatted || sj.tanggal,
            noPolisi: sj.noPolisi || '-',
            qtyAllocated: ritQty,
            isExplicitPoMatch: true
          });
        }
      }

      // Pass 2: Chronological FIFO 1-Rit allocation for remaining SJs matching site & item
      for (const sj of sortedSjs) {
        if (usedSjIds.has(sj.id)) continue;
        const sjSite = normalizePoSiteFromSj(sj);
        if (!sjSite || sjSite !== fifoPos[0].site) continue;

        const { year: sjYear, month: sjMonth } = parseSjYearMonth(sj);
        const sjPeriod = sjYear * 100 + sjMonth;

        // Find first eligible active PO (FIFO oldest-first; stops once >= 90% tolerance achieved)
        let targetIdx = -1;
        for (let i = 0; i < poState.length; i++) {
          const st = poState[i];
          const poPeriod = st.po.tahun * 100 + st.po.bulan;
          if (poPeriod > sjPeriod) continue;
          if (st.po.manualCompleted || st.completedBySpillover) continue;
          const minCompleted = Math.round((Number(st.po.qtyPermintaan) || 0) * 0.9 * 100) / 100;
          if (minCompleted > 0 && st.realisasiQty >= minCompleted) continue;
          targetIdx = i;
          break;
        }

        if (targetIdx === -1) continue;

        // Determine rit quantity for the target PO's unit
        let ritQty = getSjItemQtyForPo(sj, poState[targetIdx].po);
        if (ritQty <= 0) continue;

        // Apply 1-Rit Spillover Rule + batas ±10% QTY PO:
        // Jika PO sebelumnya sudah ada progress (realisasi > 0), sisa < 1 rit,
        // dan penambahan 1 rit melewati batas atas +10% (110% QTY PO),
        // maka pengiriman selanjutnya 1 rit masuk ke PO selanjutnya dan PO sebelumnya Completed.
        while (targetIdx < poState.length) {
          const current = poState[targetIdx];
          const qtyPo = Number(current.po.qtyPermintaan) || 0;
          const maxToleranceQty = Math.round(qtyPo * 1.1 * 100) / 100;
          const remaining = Math.round((qtyPo - current.realisasiQty) * 100) / 100;
          const unitRitQty = getSjItemQtyForPo(sj, current.po);

          const hasNextPo = targetIdx + 1 < poState.length;
          if (
            hasNextPo &&
            current.realisasiQty > 0 &&
            remaining > 0 &&
            remaining < unitRitQty &&
            current.realisasiQty + unitRitQty > maxToleranceQty
          ) {
            const nextState = poState[targetIdx + 1];
            current.completedBySpillover = true;
            current.spilloverNote = `Sisa ${formatNumber(remaining)} ${current.po.satuan} (< 1 rit ${formatNumber(unitRitQty)} ${current.po.satuan}) — 1 rit dialihkan ke ${nextState.po.noPo}`;
            targetIdx += 1;
            continue;
          }

          ritQty = unitRitQty;
          current.realisasiQty = Math.round((current.realisasiQty + ritQty) * 100) / 100;
          current.matchedRits.push({
            suratJalanId: sj.id,
            noSuratJalan: sj.noSuratJalan,
            tanggal: sj.tanggalPengambilanFormatted || sj.tanggal,
            noPolisi: sj.noPolisi || '-',
            qtyAllocated: ritQty,
            isExplicitPoMatch: false
          });
          usedSjIds.add(sj.id);
          break;
        }
      }

      // Compute final metrics & status per PO (batas toleransi ±10%: realisasi >= 90% => Completed)
      for (const st of poState) {
        const { po, realisasiQty, completedBySpillover, spilloverNote, matchedRits } = st;
        const qtyPo = Number(po.qtyPermintaan) || 0;
        const minCompletedQty = Math.round(qtyPo * 0.9 * 100) / 100;
        const remainingQty = Math.max(0, Math.round((qtyPo - realisasiQty) * 100) / 100);
        const percentPo = qtyPo > 0 ? Math.round((realisasiQty / qtyPo) * 1000) / 10 : 0;

        let computedStatus: PoRequestStatus = 'OPEN';
        if (
          po.manualCompleted ||
          completedBySpillover ||
          (qtyPo > 0 && realisasiQty >= minCompletedQty)
        ) {
          computedStatus = 'Completed';
        } else if (realisasiQty > 0) {
          computedStatus = 'Outstanding';
        }

        resultMap.set(po.id, {
          ...po,
          sequenceNumber: parsePoSequence(po.noPo, po.tahun),
          realisasiQty,
          remainingQty,
          percentPo,
          computedStatus,
          completedBySpillover,
          spilloverNote,
          matchedRits
        });
      }
    });

    // PO terbaru selalu di bagian atas
    return Array.from(resultMap.values()).sort((a, b) => {
      if (b.tahun !== a.tahun) return b.tahun - a.tahun;
      if (b.sequenceNumber !== a.sequenceNumber) return b.sequenceNumber - a.sequenceNumber;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [poRequests, suratJalanHistory]);

  const siteCounts = useMemo(() => {
    const counts: Record<PoSiteName, { total: number; open: number; outstanding: number }> = {
      'SJA Sepanjang': { total: 0, open: 0, outstanding: 0 },
      'SJA Karawang': { total: 0, open: 0, outstanding: 0 },
      'SJA Semarang': { total: 0, open: 0, outstanding: 0 }
    };
    for (const row of enrichedRows) {
      if (counts[row.site]) {
        counts[row.site].total += 1;
        if (row.computedStatus === 'OPEN') counts[row.site].open += 1;
        if (row.computedStatus === 'Outstanding') counts[row.site].outstanding += 1;
      }
    }
    return counts;
  }, [enrichedRows]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentYear]);
    for (const po of poRequests) {
      if (po.tahun) yrs.add(po.tahun);
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [poRequests, currentYear]);

  const filteredRows = useMemo(() => {
    const q = normalizeText(searchQuery);
    return enrichedRows.filter((row) => {
      if (row.site !== selectedSite) return false;
      if (statusFilter !== 'ALL' && row.computedStatus !== statusFilter) return false;
      if (monthFilter !== 'ALL' && String(row.bulan) !== monthFilter) return false;
      if (yearFilter !== 'ALL' && String(row.tahun) !== yearFilter) return false;
      if (q) {
        const haystack = normalizeText(
          `${row.noPo} ${row.namaBarang} ${row.kodeItem} ${row.site} ${getMonthLabel(row.bulan)} ${row.catatan || ''}`
        );
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, selectedSite, statusFilter, monthFilter, yearFilter, searchQuery]);

  const convertPoQtyToKg = useMemo(() => {
    const itemMapById = new Map<string, MasterItem>();
    const itemMapByCode = new Map<string, MasterItem>();
    const itemMapByName = new Map<string, MasterItem>();
    for (const item of masterItems) {
      if (item.id) itemMapById.set(item.id, item);
      const code = normalizeCode(item.kodeItem);
      if (code) itemMapByCode.set(code, item);
      const name = normalizeText(item.namaBarang);
      if (name) itemMapByName.set(name, item);
    }

    return (qty: number, row: Pick<PoRequestRecord, 'satuan' | 'masterItemId' | 'kodeItem' | 'namaBarang'>): number => {
      if (!Number.isFinite(qty)) return 0;
      if (row.satuan !== 'Box') return qty;
      const matched =
        (row.masterItemId ? itemMapById.get(row.masterItemId) : undefined) ||
        (row.kodeItem ? itemMapByCode.get(normalizeCode(row.kodeItem)) : undefined) ||
        itemMapByName.get(normalizeText(row.namaBarang));
      const beratPerBox =
        matched?.beratPerBoxKg && matched.beratPerBoxKg > 0 ? matched.beratPerBoxKg : 30;
      return qty * beratPerBox;
    };
  }, [masterItems]);

  const summaryMetrics = useMemo(() => {
    const scope = enrichedRows.filter((r) => r.site === selectedSite);

    let filteredQtyPoKg = 0;
    let filteredRealisasiKg = 0;
    for (const row of filteredRows) {
      filteredQtyPoKg += convertPoQtyToKg(row.qtyPermintaan, row);
      filteredRealisasiKg += convertPoQtyToKg(row.realisasiQty, row);
    }

    return {
      total: scope.length,
      open: scope.filter((r) => r.computedStatus === 'OPEN').length,
      outstanding: scope.filter((r) => r.computedStatus === 'Outstanding').length,
      completed: scope.filter((r) => r.computedStatus === 'Completed').length,
      filteredQtyPoKg: Math.round(filteredQtyPoKg * 100) / 100,
      filteredRealisasiKg: Math.round(filteredRealisasiKg * 100) / 100
    };
  }, [enrichedRows, filteredRows, selectedSite, convertPoQtyToKg]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessNotice(null);

    if (!activeSelectedItem) {
      setFormError(
        'Belum ada item berkategori "Bahan Baku SJA" di User Management → Barang.'
      );
      return;
    }

    const parsedQty = Number(qtyPermintaan);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('QTY Permintaan wajib diisi dengan angka lebih dari 0.');
      return;
    }

    if (!Number.isInteger(tahun) || tahun < 2020 || tahun > 2099) {
      setFormError('Tahun tidak valid (gunakan 4 digit tahun, mis. 2026).');
      return;
    }

    setIsSubmitting(true);
    try {
      const finalNamaBarang = effectiveNamaBarang.trim();
      if (!finalNamaBarang) {
        setFormError('Nama Item wajib diisi.');
        setIsSubmitting(false);
        return;
      }

      const noPo = generateNextPoNumber(poRequests, tahun, selectedSite);
      const nowIso = new Date().toISOString();
      const record: PoRequestRecord = {
        id: `po-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        noPo,
        site: selectedSite,
        bulan,
        tahun,
        masterItemId: activeSelectedItem.id,
        kodeItem: activeSelectedItem.kodeItem,
        namaBarang: finalNamaBarang,
        qtyPermintaan: Math.round(parsedQty * 100) / 100,
        satuan,
        ...(catatan.trim() ? { catatan: catatan.trim() } : {}),
        createdAt: nowIso,
        updatedAt: nowIso
      };

      await onAddPoRequest(record);
      setQtyPermintaan('');
      setCustomNamaBarang('');
      setCatatan('');
      setSuccessNotice(
        `Order ${noPo} (${selectedSite} · ${finalNamaBarang} · ${formatNumber(record.qtyPermintaan)} ${satuan}) berhasil disimpan.`
      );
    } catch (err) {
      console.error(err);
      setFormError('Gagal menyimpan permintaan Order. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditModal = (row: EnrichedPoRow) => {
    setEditingPo(row);
    setEditMasterItemId(row.masterItemId || '');
    setEditKodeItem(row.kodeItem || '');
    setEditNamaBarang(row.namaBarang || '');
    setEditBulan(row.bulan);
    setEditTahun(row.tahun);
    setEditQty(String(row.qtyPermintaan));
    setEditSatuan(row.satuan);
    setEditCatatan(row.catatan || '');
    setEditManualCompleted(Boolean(row.manualCompleted));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPo) return;
    const parsedQty = Number(editQty);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) return;
    const trimmedName = editNamaBarang.trim();
    if (!trimmedName) return;

    const updated: PoRequestRecord = {
      ...editingPo,
      masterItemId: editMasterItemId || editingPo.masterItemId,
      kodeItem: editKodeItem || editingPo.kodeItem,
      namaBarang: trimmedName,
      bulan: editBulan,
      tahun: editTahun,
      qtyPermintaan: Math.round(parsedQty * 100) / 100,
      satuan: editSatuan,
      manualCompleted: editManualCompleted,
      updatedAt: new Date().toISOString()
    };
    if (editCatatan.trim()) {
      updated.catatan = editCatatan.trim();
    } else {
      delete updated.catatan;
    }
    const updatedNoPo =
      editTahun !== editingPo.tahun
        ? generateNextPoNumber(
            poRequests.filter((p) => p.id !== editingPo.id),
            editTahun,
            editingPo.site
          )
        : updated.noPo;

    // Strip EnrichedPoRow computed fields before persisting
    const cleanRecord: PoRequestRecord = {
      id: updated.id,
      noPo: updatedNoPo,
      site: updated.site,
      bulan: updated.bulan,
      tahun: updated.tahun,
      masterItemId: updated.masterItemId,
      kodeItem: updated.kodeItem,
      namaBarang: updated.namaBarang,
      qtyPermintaan: updated.qtyPermintaan,
      satuan: updated.satuan,
      manualCompleted: updated.manualCompleted,
      ...(updated.catatan ? { catatan: updated.catatan } : {}),
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    };

    await onUpdatePoRequest(cleanRecord);
    setEditingPo(null);
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200">
      {/* Standalone Top Bar (Terpisah tanpa sidebar & tanpa akses menu gudang lain) */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0f141c]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={kapalApiLogo}
              alt="Kapal Api"
              className="h-10 w-auto object-contain bg-white rounded-md shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-extrabold tracking-tight text-slate-950 dark:text-white truncate">
                Monitoring Permintaan Order Produk Instant Coffee SJA 3
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Pengisian permintaan Order Bahan Baku SJA · Penomoran otomatis per SJA &amp; per tahun · Realisasi 1 rit FIFO
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                isCloudConnected
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{isCloudConnected ? 'Cloud Real-time' : 'Menyambungkan'}</span>
            </div>

            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title={isDarkMode ? 'Mode Terang' : 'Mode Gelap'}
                aria-label="Ubah Tema"
              >
                {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}

            {onBackToPortal && (
              <button
                type="button"
                onClick={onBackToPortal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali ke Portal</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Top Bar: Site Selector (SJA Sepanjang, SJA Karawang, SJA Semarang) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block">
              Pilihan Site Tujuan Pengiriman
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-950 dark:text-white tracking-tight">
              {selectedSite}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {PO_SITES.map((site) => {
              const isSelected = selectedSite === site;
              const stats = siteCounts[site];
              return (
                <button
                  key={site}
                  type="button"
                  onClick={() => {
                    setSelectedSite(site);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500'
                  }`}
                >
                  <span>{site}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded-md ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {stats.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Form Pengisian Permintaan PO */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-950 dark:text-white">
                Pengisian Permintaan Order · {selectedSite}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Item diambil dari User Management → Barang kategori{' '}
                <span className="font-bold text-slate-700 dark:text-slate-200">Bahan Baku SJA</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2 self-start sm:self-auto">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              No. Order Berikutnya
            </span>
            <span className="font-mono tabular-nums text-sm font-extrabold text-blue-600 dark:text-cyan-400">
              {previewNoPo}
            </span>
          </div>
        </div>

        {bahanBakuSjaItems.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <p className="font-bold">
                Belum ada data barang dengan kategori &quot;Bahan Baku SJA&quot;.
              </p>
              <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                Hubungi admin gudang untuk menambahkan kategori <strong>Bahan Baku SJA</strong> pada
                master barang agar muncul di pilihan item Order.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4">
              {/* Bulan */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Bulan *
                </label>
                <select
                  value={bulan}
                  onChange={(e) => setBulan(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tahun */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Tahun *
                </label>
                <input
                  type="number"
                  min={2020}
                  max={2099}
                  value={tahun}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    setTahun(Number.isNaN(v) ? currentYear : v);
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Nama Item (Kategori Bahan Baku SJA) */}
              <div className="sm:col-span-2 lg:col-span-4 space-y-2">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                    Pilih Item (Bahan Baku SJA) *
                  </label>
                  <select
                    value={activeSelectedItem?.id || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedItemId(nextId);
                      setCustomNamaBarang('');
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {bahanBakuSjaItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.kodeItem ? `[${item.kodeItem}] ` : ''}
                        {item.namaBarang}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    Nama Item di Order (Dapat Diedit)
                  </label>
                  <input
                    type="text"
                    value={effectiveNamaBarang}
                    onChange={(e) => setCustomNamaBarang(e.target.value)}
                    placeholder="Nama item untuk Order"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* QTY Permintaan + Satuan */}
              <div className="lg:col-span-4">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  QTY Permintaan *
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={qtyPermintaan}
                    onChange={(e) => setQtyPermintaan(e.target.value)}
                    placeholder="Contoh: 25000"
                    className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <select
                    value={satuan}
                    onChange={(e) => setSatuan(e.target.value as 'Kg' | 'Box')}
                    className="w-24 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Kg">Kg</option>
                    <option value="Box">Box</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <input
                type="text"
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Catatan permintaan Order (opsional)"
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white shadow-sm transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{isSubmitting ? 'Menyimpan...' : `Buat Order ${previewNoPo}`}</span>
              </button>
            </div>

            {formError && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {successNotice && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{successNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSuccessNotice(null)}
                  className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Monitoring Summary + Filters + Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* Header & Filters */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-950 dark:text-white">
                Daftar Monitoring Permintaan Order · {selectedSite}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Total: <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{summaryMetrics.total}</strong>
                </span>
                <span>·</span>
                <span>
                  OPEN: <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">{summaryMetrics.open}</strong>
                </span>
                <span>·</span>
                <span>
                  Outstanding: <strong className="font-mono tabular-nums text-amber-600 dark:text-amber-400">{summaryMetrics.outstanding}</strong>
                </span>
                <span>·</span>
                <span>
                  Completed: <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{summaryMetrics.completed}</strong>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari No Order atau item..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PoRequestStatus)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">Semua Status</option>
                <option value="OPEN">OPEN</option>
                <option value="Outstanding">Outstanding</option>
                <option value="Completed">Completed</option>
              </select>

              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">Semua Bulan</option>
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {m.label}
                  </option>
                ))}
              </select>

              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">Semua Tahun</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={String(yr)}>
                    {yr}
                  </option>
                ))}
              </select>

              {(statusFilter !== 'ALL' ||
                monthFilter !== String(currentMonth) ||
                yearFilter !== String(currentYear) ||
                searchQuery.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('ALL');
                    setMonthFilter(String(currentMonth));
                    setYearFilter(String(currentYear));
                    setSearchQuery('');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Ringkasan Total QTY Pesanan (Kg) Sesuai Filter */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 px-4 py-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                Total QTY Pesanan (Sesuai Filter)
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-lg sm:text-xl font-mono tabular-nums font-extrabold text-blue-700 dark:text-cyan-300">
                  {formatNumber(summaryMetrics.filteredQtyPoKg)}
                </span>
                <span className="text-xs font-bold text-blue-600 dark:text-cyan-400">Kg</span>
              </div>
              <div className="text-[11px] text-blue-700/80 dark:text-cyan-300/80 mt-0.5 font-mono tabular-nums">
                {selectedSite} · {filteredRows.length} Order tampil
                {monthFilter !== 'ALL' ? ` · ${getMonthLabel(Number(monthFilter))}` : ''}
                {yearFilter !== 'ALL' ? ` ${yearFilter}` : ''}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 px-4 py-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Realisasi &amp; Sisa (Sesuai Filter)
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-lg sm:text-xl font-mono tabular-nums font-extrabold text-emerald-700 dark:text-emerald-300">
                  {formatNumber(summaryMetrics.filteredRealisasiKg)}
                </span>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">Kg</span>
              </div>
              <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80 mt-0.5 font-mono tabular-nums">
                Sisa:{' '}
                {formatNumber(
                  Math.max(
                    0,
                    Math.round((summaryMetrics.filteredQtyPoKg - summaryMetrics.filteredRealisasiKg) * 100) /
                      100
                  )
                )}{' '}
                Kg
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 rounded-xl px-3.5 py-2">
            Realisasi dihitung otomatis dari total pengiriman Surat Jalan (FIFO Order awal terisi lebih
            dulu). Batas toleransi QTY Order adalah <strong>±10%</strong> (realisasi ≥ 90% otomatis
            berstatus <strong>Completed</strong>), dan jika sisa belum genap 1 rit serta melewati
            batas +10%, seluruh 1 rit dialihkan ke Order selanjutnya dan Order sebelumnya otomatis{' '}
            <strong>Completed</strong>.
          </div>
        </div>

        {/* Table */}
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center">
            <Package className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2.5" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              Belum ada data permintaan Order yang sesuai filter
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Isi form Pengisian Permintaan di atas untuk menerbitkan No Order baru (contoh: {previewNoPo}).
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">No Order</th>
                  <th className="py-3 px-4">Bulan</th>
                  <th className="py-3 px-4">Nama Item</th>
                  <th className="py-3 px-4 text-right">QTY Order</th>
                  <th className="py-3 px-4 text-right">QTY Realisasi</th>
                  <th className="py-3 px-4 w-36">% Order</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs sm:text-sm">
                {filteredRows.map((row) => {
                  const isExpanded = expandedPoId === row.id;
                  const statusStyle =
                    row.computedStatus === 'Completed'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : row.computedStatus === 'Outstanding'
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';

                  const barColor =
                    row.computedStatus === 'Completed'
                      ? 'bg-emerald-500'
                      : row.computedStatus === 'Outstanding'
                      ? 'bg-amber-500'
                      : 'bg-slate-300 dark:bg-slate-700';

                  return (
                    <React.Fragment key={row.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-mono tabular-nums font-extrabold text-slate-950 dark:text-white">
                            {row.noPo}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 mt-0.5">
                            {row.tahun}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {getMonthLabel(row.bulan)} {row.tahun}
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {row.namaBarang}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                            {row.kodeItem || '-'}
                            {row.catatan ? ` · ${row.catatan}` : ''}
                          </div>
                          {row.spilloverNote && (
                            <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                              {row.spilloverNote}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          <div>
                            {formatNumber(row.qtyPermintaan)}{' '}
                            <span className="text-[11px] font-semibold text-slate-500">{row.satuan}</span>
                          </div>
                          <div className="text-[10px] font-normal text-slate-400 dark:text-slate-500 mt-0.5">
                            ±10%: {formatNumber(Math.round(row.qtyPermintaan * 0.9 * 100) / 100)}–
                            {formatNumber(Math.round(row.qtyPermintaan * 1.1 * 100) / 100)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="font-mono tabular-nums font-extrabold text-blue-600 dark:text-cyan-400">
                            {formatNumber(row.realisasiQty)}{' '}
                            <span className="text-[11px] font-semibold text-slate-500">{row.satuan}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedPoId(isExpanded ? null : row.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-cyan-400 mt-0.5 cursor-pointer"
                          >
                            <Truck className="w-3 h-3" />
                            <span className="font-mono tabular-nums">{row.matchedRits.length} rit</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 mb-1">
                            <span>{row.percentPo}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-sm bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${barColor}`}
                              style={{ width: `${Math.min(100, Math.max(0, row.percentPo))}%` }}
                            />
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md text-[11px] font-bold border ${statusStyle}`}
                          >
                            {row.computedStatus}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                              title="Edit Permintaan Order"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            {deleteConfirmId === row.id ? (
                              <div className="inline-flex items-center gap-1 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg px-2 py-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeletePoRequest(row.id);
                                    setDeleteConfirmId(null);
                                  }}
                                  className="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                                >
                                  Hapus
                                </button>
                                <span className="text-slate-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmId(null)}
                                  className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(row.id)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                title="Hapus Order"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/80 dark:bg-slate-800/30">
                          <td colSpan={8} className="px-4 py-3">
                            {row.matchedRits.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Belum ada Surat Jalan pengiriman yang masuk ke Order {row.noPo}.
                              </p>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Rincian Pengiriman Surat Jalan Masuk ke {row.noPo}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                  {row.matchedRits.map((rit, idx) => (
                                    <div
                                      key={`${rit.suratJalanId}-${idx}`}
                                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                                          {rit.noSuratJalan}
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                          {rit.tanggal} · {rit.noPolisi}
                                        </div>
                                      </div>
                                      <div className="font-mono tabular-nums font-extrabold text-blue-600 dark:text-cyan-400 shrink-0">
                                        +{formatNumber(rit.qtyAllocated)} {row.satuan}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit PO Modal */}
      {editingPo && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-5 sm:p-6">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-base font-extrabold text-slate-950 dark:text-white">
                  Edit Permintaan Order · {editingPo.noPo}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {editingPo.site} · {editingPo.namaBarang}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPo(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              {bahanBakuSjaItems.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Pilih Item (Bahan Baku SJA)
                  </label>
                  <select
                    value={editMasterItemId}
                    onChange={(e) => {
                      const chosen = bahanBakuSjaItems.find((i) => i.id === e.target.value);
                      if (chosen) {
                        setEditMasterItemId(chosen.id);
                        setEditKodeItem(chosen.kodeItem);
                        setEditNamaBarang(chosen.namaBarang);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {!bahanBakuSjaItems.some((i) => i.id === editMasterItemId) && (
                      <option value={editMasterItemId}>
                        {editKodeItem ? `[${editKodeItem}] ` : ''}
                        {editNamaBarang}
                      </option>
                    )}
                    {bahanBakuSjaItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.kodeItem ? `[${item.kodeItem}] ` : ''}
                        {item.namaBarang}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Nama Item *
                </label>
                <input
                  type="text"
                  required
                  value={editNamaBarang}
                  onChange={(e) => setEditNamaBarang(e.target.value)}
                  placeholder="Nama item Order"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Bulan
                  </label>
                  <select
                    value={editBulan}
                    onChange={(e) => setEditBulan(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Tahun
                  </label>
                  <input
                    type="number"
                    min={2020}
                    max={2099}
                    value={editTahun}
                    onChange={(e) => setEditTahun(Number(e.target.value) || currentYear)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    QTY Permintaan
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Satuan
                  </label>
                  <select
                    value={editSatuan}
                    onChange={(e) => setEditSatuan(e.target.value as 'Kg' | 'Box')}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="Kg">Kg</option>
                    <option value="Box">Box</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                  Catatan
                </label>
                <input
                  type="text"
                  value={editCatatan}
                  onChange={(e) => setEditCatatan(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editManualCompleted}
                  onChange={(e) => setEditManualCompleted(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Tandai status Completed secara manual</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPo(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </main>
    </div>
  );
};
