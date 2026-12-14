import React, { useMemo, useState } from 'react';
import {
  MasterItem,
  MasterRoute,
  PalletRecord,
  SuratJalanRecord
} from '../types/warehouse';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Printer,
  RotateCcw,
  Search
} from 'lucide-react';

export type SjCodeGroup = 'FGW' | 'RMW' | 'GBJ' | 'LAINNYA';

interface SuratJalanDashboardProps {
  suratJalanHistory: SuratJalanRecord[];
  records: PalletRecord[];
  masterItems: MasterItem[];
  masterRoutes: MasterRoute[];
  onPreviewSuratJalan: (sj: SuratJalanRecord) => void;
  onEditSuratJalan: (sj: SuratJalanRecord) => void;
  onCreateSuratJalan: () => void;
}

interface EnrichedItemDetail {
  namaBarang: string;
  qty: number;
  unitLabel: 'Box' | 'Sak';
  totalKg: number;
}

interface EnrichedSjRow {
  sj: SuratJalanRecord;
  isoDate: string;
  code: SjCodeGroup;
  originShort: string;
  originFull: string;
  destShort: string;
  destFull: string;
  routeKey: string;
  routeLabel: string;
  boxQty: number;
  sakQty: number;
  totalKg: number;
  itemNames: string[];
  itemDetails: EnrichedItemDetail[];
  hasEmptyNopol: boolean;
}

interface DateRouteCluster {
  key: string;
  routeLabel: string;
  originShort: string;
  destShort: string;
  code: SjCodeGroup;
  sjCount: number;
  boxQty: number;
  sakQty: number;
  totalKg: number;
  itemNames: string[];
  rows: EnrichedSjRow[];
}

interface DailyShipmentGroup {
  isoDate: string;
  formattedDate: string;
  shortDate: string;
  sjCount: number;
  boxQty: number;
  sakQty: number;
  totalKg: number;
  codeCounts: Record<SjCodeGroup, number>;
  rows: EnrichedSjRow[];
  clusters: DateRouteCluster[];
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

const ID_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const ID_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des'
];

function extractSjIsoDate(sj: SuratJalanRecord): string {
  const formatted = (sj.tanggalPengambilanFormatted || '').trim();
  const ddMmYyyy = formatted.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (ddMmYyyy) {
    return `${ddMmYyyy[3]}-${ddMmYyyy[2]}-${ddMmYyyy[1]}`;
  }
  const rawTanggal = (sj.tanggal || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(rawTanggal)) {
    return rawTanggal.slice(0, 10);
  }
  const rawDdMm = rawTanggal.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (rawDdMm) {
    return `${rawDdMm[3]}-${rawDdMm[2]}-${rawDdMm[1]}`;
  }
  return (sj.createdAt || '').slice(0, 10);
}

function formatIndoDateLong(isoDate: string): { long: string; short: string } {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return { long: isoDate || 'Tanpa Tanggal', short: isoDate || '-' };
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  const dayName = ID_DAYS[dt.getDay()] || '';
  const monthShort = ID_MONTHS_SHORT[mo - 1] || m[2];
  return {
    long: `${dayName}, ${d} ${monthShort} ${y}`,
    short: `${m[3]}/${m[2]}/${m[1]}`
  };
}

function extractSjCode(noSuratJalan?: string): SjCodeGroup {
  const upper = (noSuratJalan || '').trim().toUpperCase();
  if (upper.startsWith('FGW') || upper.includes('/FGW') || upper.includes('FGW/')) return 'FGW';
  if (upper.startsWith('RMW') || upper.includes('/RMW') || upper.includes('RMW/')) return 'RMW';
  if (upper.startsWith('GBJ') || upper.includes('/GBJ') || upper.includes('GBJ/')) return 'GBJ';
  if (upper.includes('FGW')) return 'FGW';
  if (upper.includes('RMW')) return 'RMW';
  if (upper.includes('GBJ')) return 'GBJ';
  return 'LAINNYA';
}

function shortenLocationName(rawName?: string, fallbackCode?: string): string {
  const code = (fallbackCode || '').trim();
  if (code) return code;
  const raw = (rawName || '').trim();
  if (!raw) return '-';

  const upper = raw.toUpperCase();
  if (upper.includes('SUKODONO') || upper.includes('SJA 3')) return 'SJA Sukodono';
  if (upper.includes('SEMARANG')) return 'SJA Semarang';
  if (upper.includes('SEPANJANG')) return 'SJA Sepanjang';
  if (upper.includes('KARAWANG')) return 'SJA Karawang';
  if (upper.includes('KRIAN')) return 'Gd Krian';
  if (upper.includes('137')) return 'Gd 137';
  if (upper.includes('MERGONOTO')) return 'Gd Mergonoto Land';

  const cleaned = raw
    .replace(/^PT\.?\s*SANTOS\s+JAYA\s+ABADI\s*(GUDANG\s+KONVERSI\s*\d*\s*)?[-–—]?\s*/i, '')
    .trim();
  return cleaned || raw;
}

function isSakUnit(unit?: string, namaBarang?: string, detailBarang?: string): boolean {
  const u = (unit || '').trim().toUpperCase();
  if (u === 'SAK' || u === 'ZAK' || u.includes('SAK') || u.includes('ZAK')) {
    return true;
  }
  const combined = `${namaBarang || ''} ${detailBarang || ''}`.toUpperCase();
  return /\b(SAK|ZAK)\b/.test(combined);
}

function formatNum(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val)
    ? val.toLocaleString('id-ID')
    : val.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatQtyBoxSak(boxQty: number, sakQty: number): string {
  const parts: string[] = [];
  if (boxQty > 0) parts.push(`${formatNum(boxQty)} Box`);
  if (sakQty > 0) parts.push(`${formatNum(sakQty)} Sak`);
  return parts.length > 0 ? parts.join(' · ') : '0 Box';
}

function getCodeTextClass(code: SjCodeGroup): string {
  switch (code) {
    case 'FGW':
      return 'text-blue-700 dark:text-blue-400';
    case 'RMW':
      return 'text-amber-700 dark:text-amber-400';
    case 'GBJ':
      return 'text-emerald-700 dark:text-emerald-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

function getCodeBarClass(code: SjCodeGroup): string {
  switch (code) {
    case 'FGW':
      return 'bg-blue-600 dark:bg-blue-500';
    case 'RMW':
      return 'bg-amber-500 dark:bg-amber-400';
    case 'GBJ':
      return 'bg-emerald-600 dark:bg-emerald-500';
    default:
      return 'bg-slate-400 dark:bg-slate-500';
  }
}

export const SuratJalanDashboard: React.FC<SuratJalanDashboardProps> = ({
  suratJalanHistory,
  records,
  masterItems,
  masterRoutes,
  onPreviewSuratJalan,
  onEditSuratJalan,
  onCreateSuratJalan
}) => {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const todayIso = `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  // Period & filter state (default mengikuti bulan & tahun berjalan)
  const [periodMode, setPeriodMode] = useState<'month' | 'today' | 'range' | 'all'>('month');
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [codeFilter, setCodeFilter] = useState<'ALL' | SjCodeGroup>('ALL');
  const [routeFilter, setRouteFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [detailViewMode, setDetailViewMode] = useState<'per_sj' | 'per_route'>('per_sj');
  const [collapsedDates, setCollapsedDates] = useState<Record<string, boolean>>({});
  const [expandedRoutes, setExpandedRoutes] = useState<Record<string, boolean>>({});

  // Build lookup maps for fast route & unit resolution
  const routeById = useMemo(() => {
    const map = new Map<string, MasterRoute>();
    masterRoutes.forEach((r) => map.set(r.id, r));
    return map;
  }, [masterRoutes]);

  const routeByNormalizedName = useMemo(() => {
    const map = new Map<string, MasterRoute>();
    masterRoutes.forEach((r) => {
      if (r.namaLokasi) {
        map.set(r.namaLokasi.trim().toUpperCase(), r);
      }
    });
    return map;
  }, [masterRoutes]);

  const masterItemUnitByCode = useMemo(() => {
    const byCode = new Map<string, string>();
    const byName = new Map<string, string>();
    masterItems.forEach((it) => {
      if (it.kodeItem) byCode.set(it.kodeItem.trim().toUpperCase(), it.satuan || '');
      if (it.namaBarang) byName.set(it.namaBarang.trim().toUpperCase(), it.satuan || '');
    });
    return { byCode, byName };
  }, [masterItems]);

  const palletById = useMemo(() => {
    const map = new Map<string, PalletRecord>();
    records.forEach((r) => map.set(r.id, r));
    return map;
  }, [records]);

  // Enrich all Surat Jalan records once
  const allEnriched = useMemo<EnrichedSjRow[]>(() => {
    return suratJalanHistory.map((sj) => {
      const isoDate = extractSjIsoDate(sj);
      const code = extractSjCode(sj.noSuratJalan);

      const matchedOrigin =
        routeById.get(sj.ruteDariId) ||
        routeByNormalizedName.get((sj.ruteDariNama || '').trim().toUpperCase());
      const matchedDest =
        routeById.get(sj.ruteTujuanId) ||
        routeByNormalizedName.get((sj.ruteTujuanNama || '').trim().toUpperCase());

      const originFull = (sj.ruteDariNama || matchedOrigin?.namaLokasi || '-').trim();
      const destFull = (sj.ruteTujuanNama || matchedDest?.namaLokasi || sj.ruteTujuanKode || '-').trim();
      const originShort = shortenLocationName(originFull, matchedOrigin?.kodeLokasi);
      const destShort = shortenLocationName(destFull, sj.ruteTujuanKode || matchedDest?.kodeLokasi);
      const routeLabel = `${originShort} → ${destShort}`;
      const routeKey = `${originShort.toUpperCase()}::${destShort.toUpperCase()}`;

      // Map linked pallets to resolve exact unit per item if present
      const linkedPalletUnitsByCode = new Map<string, string>();
      const linkedPalletUnitsByName = new Map<string, string>();
      (sj.palletIds || []).forEach((pid) => {
        const p = palletById.get(pid);
        if (!p) return;
        if (p.kodeItem && p.unit) linkedPalletUnitsByCode.set(p.kodeItem.trim().toUpperCase(), p.unit);
        if (p.namaBarang && p.unit) linkedPalletUnitsByName.set(p.namaBarang.trim().toUpperCase(), p.unit);
      });

      let boxQty = 0;
      let sakQty = 0;
      const itemNames: string[] = [];
      const itemDetails: EnrichedItemDetail[] = [];

      if (sj.itemsSummary && sj.itemsSummary.length > 0) {
        sj.itemsSummary.forEach((line) => {
          const qty = Number(line.qtyBox) || 0;
          const codeKey = (line.kodeItem || '').trim().toUpperCase();
          const nameKey = (line.namaBarang || '').trim().toUpperCase();
          const cleanName = (line.namaBarang || '').trim() || '-';
          if (line.namaBarang?.trim()) {
            itemNames.push(line.namaBarang.trim());
          }
          const resolvedUnit =
            linkedPalletUnitsByCode.get(codeKey) ||
            linkedPalletUnitsByName.get(nameKey) ||
            masterItemUnitByCode.byCode.get(codeKey) ||
            masterItemUnitByCode.byName.get(nameKey) ||
            '';

          const sak = isSakUnit(resolvedUnit, line.namaBarang, line.detailBarang);
          if (sak) {
            sakQty += qty;
          } else {
            boxQty += qty;
          }
          itemDetails.push({
            namaBarang: cleanName,
            qty: Math.round(qty * 100) / 100,
            unitLabel: sak ? 'Sak' : 'Box',
            totalKg: Math.round((Number(line.totalKg) || 0) * 100) / 100
          });
        });
      } else {
        boxQty = Number(sj.grandTotalBox) || 0;
      }

      const totalKg = Math.round((Number(sj.grandTotalKg) || 0) * 100) / 100;
      const hasEmptyNopol = !sj.noPolisi || !sj.noPolisi.trim() || sj.noPolisi.trim() === '-';

      return {
        sj,
        isoDate,
        code,
        originShort,
        originFull,
        destShort,
        destFull,
        routeKey,
        routeLabel,
        boxQty: Math.round(boxQty * 100) / 100,
        sakQty: Math.round(sakQty * 100) / 100,
        totalKg,
        itemNames: Array.from(new Set(itemNames)),
        itemDetails,
        hasEmptyNopol
      };
    });
  }, [suratJalanHistory, routeById, routeByNormalizedName, palletById, masterItemUnitByCode]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([currentYear]);
    allEnriched.forEach((row) => {
      const y = Number(row.isoDate.slice(0, 4));
      if (Number.isInteger(y) && y >= 2020 && y <= 2099) yrs.add(y);
    });
    return Array.from(yrs).sort((a, b) => b - a);
  }, [allEnriched, currentYear]);

  // Period-filtered rows (before code/route filter, used for counts and route dropdown options)
  const periodRows = useMemo(() => {
    return allEnriched.filter((row) => {
      if (periodMode === 'today') {
        return row.isoDate === todayIso;
      }
      if (periodMode === 'month') {
        const targetPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
        return row.isoDate.startsWith(targetPrefix);
      }
      if (periodMode === 'range') {
        if (dateFrom && row.isoDate < dateFrom) return false;
        if (dateTo && row.isoDate > dateTo) return false;
        return true;
      }
      return true;
    });
  }, [allEnriched, periodMode, todayIso, selectedMonth, selectedYear, dateFrom, dateTo]);

  const periodCodeCounts = useMemo(() => {
    const counts: Record<'ALL' | SjCodeGroup, number> = {
      ALL: periodRows.length,
      FGW: 0,
      RMW: 0,
      GBJ: 0,
      LAINNYA: 0
    };
    periodRows.forEach((r) => {
      counts[r.code] += 1;
    });
    return counts;
  }, [periodRows]);

  const routeOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    periodRows.forEach((r) => {
      const existing = map.get(r.routeKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(r.routeKey, { key: r.routeKey, label: r.routeLabel, count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [periodRows]);

  // Final filtered rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodRows
      .filter((row) => {
        if (codeFilter !== 'ALL' && row.code !== codeFilter) return false;
        if (routeFilter !== 'ALL' && row.routeKey !== routeFilter) return false;
        if (q) {
          const hay = [
            row.sj.noSuratJalan,
            row.code,
            row.originShort,
            row.originFull,
            row.destShort,
            row.destFull,
            row.sj.noPolisi,
            row.sj.namaVendorArmada,
            row.sj.namaDriver,
            ...row.itemNames
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isoDate !== b.isoDate) return b.isoDate.localeCompare(a.isoDate);
        return (b.sj.noSuratJalan || '').localeCompare(a.sj.noSuratJalan || '', undefined, {
          numeric: true
        });
      });
  }, [periodRows, codeFilter, routeFilter, searchQuery]);

  // KPI totals
  const totals = useMemo(() => {
    let boxQty = 0;
    let sakQty = 0;
    let totalKg = 0;
    const dates = new Set<string>();
    const routes = new Set<string>();
    const byCode: Record<
      SjCodeGroup,
      { count: number; boxQty: number; sakQty: number; totalKg: number }
    > = {
      FGW: { count: 0, boxQty: 0, sakQty: 0, totalKg: 0 },
      RMW: { count: 0, boxQty: 0, sakQty: 0, totalKg: 0 },
      GBJ: { count: 0, boxQty: 0, sakQty: 0, totalKg: 0 },
      LAINNYA: { count: 0, boxQty: 0, sakQty: 0, totalKg: 0 }
    };

    filteredRows.forEach((r) => {
      boxQty += r.boxQty;
      sakQty += r.sakQty;
      totalKg += r.totalKg;
      if (r.isoDate) dates.add(r.isoDate);
      routes.add(r.routeKey);
      byCode[r.code].count += 1;
      byCode[r.code].boxQty += r.boxQty;
      byCode[r.code].sakQty += r.sakQty;
      byCode[r.code].totalKg += r.totalKg;
    });

    return {
      sjCount: filteredRows.length,
      activeDays: dates.size,
      routeCount: routes.size,
      boxQty: Math.round(boxQty * 100) / 100,
      sakQty: Math.round(sakQty * 100) / 100,
      totalKg: Math.round(totalKg * 100) / 100,
      byCode
    };
  }, [filteredRows]);

  // Summary grouped by Route (Dari -> Ke) beserta daftar detail pengiriman & nama item
  const routeSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        routeKey: string;
        originShort: string;
        destShort: string;
        routeLabel: string;
        sjCount: number;
        boxQty: number;
        sakQty: number;
        totalKg: number;
        codeCounts: Record<SjCodeGroup, number>;
        itemNames: Set<string>;
        rows: EnrichedSjRow[];
      }
    >();

    filteredRows.forEach((r) => {
      let entry = map.get(r.routeKey);
      if (!entry) {
        entry = {
          routeKey: r.routeKey,
          originShort: r.originShort,
          destShort: r.destShort,
          routeLabel: r.routeLabel,
          sjCount: 0,
          boxQty: 0,
          sakQty: 0,
          totalKg: 0,
          codeCounts: { FGW: 0, RMW: 0, GBJ: 0, LAINNYA: 0 },
          itemNames: new Set<string>(),
          rows: []
        };
        map.set(r.routeKey, entry);
      }
      entry.sjCount += 1;
      entry.boxQty = Math.round((entry.boxQty + r.boxQty) * 100) / 100;
      entry.sakQty = Math.round((entry.sakQty + r.sakQty) * 100) / 100;
      entry.totalKg = Math.round((entry.totalKg + r.totalKg) * 100) / 100;
      entry.codeCounts[r.code] += 1;
      r.itemNames.forEach((n) => entry!.itemNames.add(n));
      entry.rows.push(r);
    });

    return Array.from(map.values())
      .map((entry) => ({
        ...entry,
        itemNamesList: Array.from(entry.itemNames)
      }))
      .sort((a, b) => b.totalKg - a.totalKg || b.sjCount - a.sjCount);
  }, [filteredRows]);

  // Daily grouped breakdown (newest date first)
  const dailyGroups = useMemo<DailyShipmentGroup[]>(() => {
    const dateMap = new Map<string, EnrichedSjRow[]>();
    filteredRows.forEach((r) => {
      const key = r.isoDate || 'UNKNOWN';
      const list = dateMap.get(key) || [];
      list.push(r);
      dateMap.set(key, list);
    });

    return Array.from(dateMap.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([isoDate, rows]) => {
        const { long, short } = formatIndoDateLong(isoDate);
        const codeCounts: Record<SjCodeGroup, number> = { FGW: 0, RMW: 0, GBJ: 0, LAINNYA: 0 };
        let boxQty = 0;
        let sakQty = 0;
        let totalKg = 0;

        const clusterMap = new Map<string, DateRouteCluster>();

        rows.forEach((r) => {
          codeCounts[r.code] += 1;
          boxQty += r.boxQty;
          sakQty += r.sakQty;
          totalKg += r.totalKg;

          const cKey = `${r.routeKey}::${r.code}`;
          let cluster = clusterMap.get(cKey);
          if (!cluster) {
            cluster = {
              key: cKey,
              routeLabel: r.routeLabel,
              originShort: r.originShort,
              destShort: r.destShort,
              code: r.code,
              sjCount: 0,
              boxQty: 0,
              sakQty: 0,
              totalKg: 0,
              itemNames: [],
              rows: []
            };
            clusterMap.set(cKey, cluster);
          }
          cluster.sjCount += 1;
          cluster.boxQty = Math.round((cluster.boxQty + r.boxQty) * 100) / 100;
          cluster.sakQty = Math.round((cluster.sakQty + r.sakQty) * 100) / 100;
          cluster.totalKg = Math.round((cluster.totalKg + r.totalKg) * 100) / 100;
          r.itemNames.forEach((n) => {
            if (!cluster!.itemNames.includes(n)) cluster!.itemNames.push(n);
          });
          cluster.rows.push(r);
        });

        return {
          isoDate,
          formattedDate: long,
          shortDate: short,
          sjCount: rows.length,
          boxQty: Math.round(boxQty * 100) / 100,
          sakQty: Math.round(sakQty * 100) / 100,
          totalKg: Math.round(totalKg * 100) / 100,
          codeCounts,
          rows,
          clusters: Array.from(clusterMap.values()).sort(
            (a, b) => b.totalKg - a.totalKg || a.routeLabel.localeCompare(b.routeLabel)
          )
        };
      });
  }, [filteredRows]);

  const activePeriodLabel = useMemo(() => {
    if (periodMode === 'today') return `Hari Ini (${formatIndoDateLong(todayIso).short})`;
    if (periodMode === 'month') {
      const mLabel = MONTH_OPTIONS.find((m) => m.value === selectedMonth)?.label || selectedMonth;
      return `${mLabel} ${selectedYear}`;
    }
    if (periodMode === 'range') {
      if (dateFrom && dateTo) return `${dateFrom} s/d ${dateTo}`;
      if (dateFrom) return `Mulai ${dateFrom}`;
      if (dateTo) return `Sampai ${dateTo}`;
      return 'Rentang Tanggal';
    }
    return 'Semua Tanggal';
  }, [periodMode, todayIso, selectedMonth, selectedYear, dateFrom, dateTo]);

  const hasActiveFilter =
    periodMode !== 'month' ||
    selectedMonth !== currentMonth ||
    selectedYear !== currentYear ||
    codeFilter !== 'ALL' ||
    routeFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const handleResetFilters = () => {
    setPeriodMode('month');
    setSelectedMonth(currentMonth);
    setSelectedYear(currentYear);
    setDateFrom('');
    setDateTo('');
    setCodeFilter('ALL');
    setRouteFilter('ALL');
    setSearchQuery('');
  };

  const toggleDateCollapse = (isoDate: string) => {
    setCollapsedDates((prev) => ({ ...prev, [isoDate]: !prev[isoDate] }));
  };

  const allCollapsed =
    dailyGroups.length > 0 && dailyGroups.every((g) => Boolean(collapsedDates[g.isoDate]));

  const handleToggleAllDates = () => {
    if (allCollapsed) {
      setCollapsedDates({});
    } else {
      const next: Record<string, boolean> = {};
      dailyGroups.forEach((g) => {
        next[g.isoDate] = true;
      });
      setCollapsedDates(next);
    }
  };

  const handleExportCsv = () => {
    if (filteredRows.length === 0) return;
    const headers = [
      'Tanggal',
      'No Surat Jalan',
      'Kode (FGW/RMW/GBJ)',
      'Rute Asal',
      'Rute Tujuan',
      'Qty Box',
      'Qty Sak',
      'Total Kg',
      'Nopol',
      'Vendor',
      'Driver',
      'Daftar Item'
    ];
    const escapeCsv = (val: string | number) => {
      const str = String(val ?? '');
      if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...filteredRows.map((r) =>
        [
          formatIndoDateLong(r.isoDate).short,
          r.sj.noSuratJalan,
          r.code,
          r.originShort,
          r.destShort,
          r.boxQty,
          r.sakQty,
          r.totalKg,
          r.hasEmptyNopol ? '' : r.sj.noPolisi,
          r.sj.namaVendorArmada,
          r.sj.namaDriver,
          r.itemNames.join('; ')
        ]
          .map(escapeCsv)
          .join(',')
      )
    ];

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dashboard-surat-jalan-${todayIso}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const codeRowsToDisplay: SjCodeGroup[] =
    totals.byCode.LAINNYA.count > 0 || periodCodeCounts.LAINNYA > 0
      ? ['FGW', 'RMW', 'GBJ', 'LAINNYA']
      : ['FGW', 'RMW', 'GBJ'];

  return (
    <div className="space-y-5">
      {/* Filter Toolbar (Single clean bordered surface) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Dashboard Pengiriman Surat Jalan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Periode: <span className="font-semibold text-slate-700 dark:text-slate-200">{activePeriodLabel}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{totals.sjCount}</span> dokumen tampil
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Period Segmented Switch */}
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
              {(
                [
                  { id: 'month', label: 'Per Bulan' },
                  { id: 'today', label: 'Hari Ini' },
                  { id: 'range', label: 'Rentang' },
                  { id: 'all', label: 'Semua' }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodMode(opt.id)}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    periodMode === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredRows.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Period controls, Code filter (FGW/RMW/GBJ), Route filter, Search */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
          {periodMode === 'month' && (
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                aria-label="Pilih Bulan"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                aria-label="Pilih Tahun"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          )}

          {periodMode === 'range' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  const v = e.target.value;
                  setDateFrom(v);
                  if (v && dateTo && v > dateTo) setDateTo(v);
                }}
                aria-label="Tanggal mulai"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-slate-400">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  const v = e.target.value;
                  setDateTo(v);
                  if (v && dateFrom && v < dateFrom) setDateFrom(v);
                }}
                aria-label="Tanggal akhir"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Code Segmented Filter: FGW / RMW / GBJ */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">
            {(['ALL', 'FGW', 'RMW', 'GBJ'] as const).map((code) => {
              const active = codeFilter === code;
              const count = periodCodeCounts[code];
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCodeFilter(code)}
                  className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer font-mono tabular-nums ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {code === 'ALL' ? 'Semua Kode' : code} ({count})
                </button>
              );
            })}
          </div>

          {/* Route Select */}
          <select
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
            aria-label="Filter Rute"
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white max-w-[240px] truncate focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="ALL">Semua Rute ({routeOptions.length})</option>
            {routeOptions.map((rt) => (
              <option key={rt.key} value={rt.key}>
                {rt.label} ({rt.count})
              </option>
            ))}
          </select>

          {/* Search input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari No. SJ, rute, nopol, atau item..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty States */}
      {suratJalanHistory.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Belum ada data Surat Jalan yang diterbitkan
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Setelah Surat Jalan diterbitkan, ringkasan pengiriman per tanggal, rute, kode FGW/RMW/GBJ, dan total muatan Box/Sak/Kg akan tampil otomatis di sini.
          </p>
          <button
            type="button"
            onClick={onCreateSuratJalan}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Buat Surat Jalan Pertama
          </button>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Tidak ada pengiriman pada filter yang dipilih ({activePeriodLabel})
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Total terdapat <span className="font-mono tabular-nums font-semibold">{suratJalanHistory.length}</span> Surat Jalan tersimpan di seluruh periode.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPeriodMode('all');
                setCodeFilter('ALL');
                setRouteFilter('ALL');
                setSearchQuery('');
              }}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Tampilkan Semua Tanggal
            </button>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Reset Filter
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* 4-Metric Horizontal KPI Strip (Single surface with clean hairline dividers) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Surat Jalan
              </div>
              <div className="mt-1.5 text-2xl font-mono tabular-nums font-bold text-slate-950 dark:text-white">
                {formatNum(totals.sjCount)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {totals.activeDays} hari aktif · {totals.routeCount} rute
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Sumber Dokumen (FGW · RMW · GBJ)
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono tabular-nums">
                {(['FGW', 'RMW', 'GBJ'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setCodeFilter((cur) => (cur === code ? 'ALL' : code))}
                    className={`text-left transition-opacity cursor-pointer ${
                      codeFilter !== 'ALL' && codeFilter !== code ? 'opacity-40' : 'opacity-100'
                    }`}
                  >
                    <span className={`text-xs font-bold ${getCodeTextClass(code)}`}>{code}</span>{' '}
                    <span className="text-lg font-bold text-slate-900 dark:text-white">
                      {totals.byCode[code].count}
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Klik kode untuk menyaring rincian
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Muatan (Box / Sak)
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono tabular-nums">
                <span className="text-2xl font-bold text-slate-950 dark:text-white">
                  {formatNum(totals.boxQty)}{' '}
                  <span className="text-xs font-sans font-semibold text-slate-500 dark:text-slate-400">
                    Box
                  </span>
                </span>
                {totals.sakQty > 0 && (
                  <span className="text-xl font-bold text-amber-700 dark:text-amber-400">
                    {formatNum(totals.sakQty)}{' '}
                    <span className="text-xs font-sans font-semibold text-amber-600/80 dark:text-amber-400/80">
                      Sak
                    </span>
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Box: {formatNum(totals.boxQty)} · Sak: {formatNum(totals.sakQty)}
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Berat Pengiriman
              </div>
              <div className="mt-1.5 text-2xl font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                {formatNum(totals.totalKg)}{' '}
                <span className="text-xs font-sans font-semibold">Kg</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {(totals.totalKg / 1000).toLocaleString('id-ID', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2
                })}{' '}
                Ton
              </div>
            </div>
          </div>

          {/* 2-Column Executive Breakdown: Rekap Rute & Rekap Kode (FGW / RMW / GBJ) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Rekap per Rute (Dari -> Ke) dengan droplist detail pengiriman saat diklik */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Rekap per Rute (Asal → Tujuan)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Klik baris rute untuk membuka daftar rincian pengiriman &amp; nama item
                  </p>
                </div>
                {routeFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setRouteFilter('ALL')}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Tampilkan semua rute
                  </button>
                )}
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                      <th className="py-2.5 px-4 font-semibold">Rute Pengiriman &amp; Item</th>
                      <th className="py-2.5 px-3 font-semibold text-right">SJ</th>
                      <th className="py-2.5 px-3 font-semibold">Kode SJ</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Box / Sak</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Total Kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {routeSummaries.map((rt) => {
                      const isExpanded = Boolean(expandedRoutes[rt.routeKey]);
                      const activeCodes = (['FGW', 'RMW', 'GBJ', 'LAINNYA'] as const).filter(
                        (c) => rt.codeCounts[c] > 0
                      );

                      return (
                        <React.Fragment key={rt.routeKey}>
                          <tr
                            onClick={() =>
                              setExpandedRoutes((prev) => ({
                                ...prev,
                                [rt.routeKey]: !prev[rt.routeKey]
                              }))
                            }
                            className={`transition-colors cursor-pointer ${
                              isExpanded
                                ? 'bg-blue-50/70 dark:bg-blue-950/35'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="flex items-start gap-1.5">
                                {isExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-white inline-flex flex-wrap items-center gap-1.5">
                                    <span>{rt.originShort}</span>
                                    <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                    <span>{rt.destShort}</span>
                                  </div>
                                  {rt.itemNamesList.length > 0 && (
                                    <div
                                      className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[300px] mt-0.5"
                                      title={rt.itemNamesList.join(', ')}
                                    >
                                      {rt.itemNamesList.join(', ')}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 align-top">
                              {rt.sjCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] whitespace-nowrap align-top">
                              {activeCodes.length === 1 ? (
                                <span className={`font-bold ${getCodeTextClass(activeCodes[0])}`}>
                                  {activeCodes[0]}
                                </span>
                              ) : (
                                activeCodes.map((c, idx) => (
                                  <React.Fragment key={c}>
                                    {idx > 0 && (
                                      <span className="text-slate-300 dark:text-slate-600 mx-1">
                                        ·
                                      </span>
                                    )}
                                    <span className={`font-bold ${getCodeTextClass(c)}`}>
                                      {c} ({rt.codeCounts[c]})
                                    </span>
                                  </React.Fragment>
                                ))
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap align-top">
                              {formatQtyBoxSak(rt.boxQty, rt.sakQty)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap align-top">
                              {formatNum(rt.totalKg)} Kg
                            </td>
                          </tr>

                          {/* Droplist rincian pengiriman per rute */}
                          {isExpanded && (
                            <tr className="bg-slate-50/80 dark:bg-slate-950/50">
                              <td colSpan={5} className="p-0">
                                <div className="border-t border-slate-200/80 dark:border-slate-800">
                                  <div className="px-4 py-2 flex items-center justify-between gap-2 bg-slate-100/70 dark:bg-slate-800/50 text-[11px] text-slate-600 dark:text-slate-300">
                                    <span>
                                      Rincian <strong className="font-mono tabular-nums">{rt.sjCount}</strong> pengiriman ·{' '}
                                      <strong className="text-slate-900 dark:text-white">{rt.routeLabel}</strong>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setRouteFilter((cur) =>
                                          cur === rt.routeKey ? 'ALL' : rt.routeKey
                                        );
                                      }}
                                      className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                                    >
                                      {routeFilter === rt.routeKey
                                        ? 'Hapus filter rute'
                                        : 'Fokuskan di rincian tanggal'}
                                    </button>
                                  </div>

                                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80 max-h-80 overflow-y-auto">
                                    {rt.rows.map((row) => (
                                      <div
                                        key={row.sj.id}
                                        className={`px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] ${
                                          row.hasEmptyNopol
                                            ? 'bg-rose-100/70 dark:bg-rose-950/40'
                                            : 'hover:bg-white dark:hover:bg-slate-900/70'
                                        }`}
                                      >
                                        <div className="min-w-0 space-y-0.5">
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                              {formatIndoDateLong(row.isoDate).short}
                                            </span>
                                            <span className="text-slate-300 dark:text-slate-600">·</span>
                                            <button
                                              type="button"
                                              onClick={() => onPreviewSuratJalan(row.sj)}
                                              className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                            >
                                              {row.sj.noSuratJalan}
                                            </button>
                                            <span className="text-slate-300 dark:text-slate-600">·</span>
                                            <span className={`font-mono font-bold ${getCodeTextClass(row.code)}`}>
                                              {row.code}
                                            </span>
                                            {!row.hasEmptyNopol && (
                                              <>
                                                <span className="text-slate-300 dark:text-slate-600">·</span>
                                                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                                  {row.sj.noPolisi}
                                                </span>
                                              </>
                                            )}
                                          </div>

                                          {/* Daftar Nama Item masing-masing SJ */}
                                          {row.itemDetails.length > 0 ? (
                                            <div className="text-slate-700 dark:text-slate-300 space-y-0.5">
                                              {row.itemDetails.map((it, iIdx) => (
                                                <div key={iIdx} className="flex items-baseline gap-1.5">
                                                  <span className="font-medium text-slate-800 dark:text-slate-200">
                                                    {it.namaBarang}
                                                  </span>
                                                  <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                                                    ({formatNum(it.qty)} {it.unitLabel} · {formatNum(it.totalKg)} Kg)
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          ) : (
                                            <div className="text-slate-400">-</div>
                                          )}
                                        </div>

                                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                          <div className="text-right font-mono tabular-nums whitespace-nowrap">
                                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                                              {formatQtyBoxSak(row.boxQty, row.sakQty)}
                                            </div>
                                            <div className="font-bold text-emerald-700 dark:text-emerald-400">
                                              {formatNum(row.totalKg)} Kg
                                            </div>
                                          </div>
                                          <div className="inline-flex items-center gap-0.5">
                                            <button
                                              type="button"
                                              onClick={() => onPreviewSuratJalan(row.sj)}
                                              className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                                              title="Lihat / Cetak Surat Jalan"
                                              aria-label={`Cetak ${row.sj.noSuratJalan}`}
                                            >
                                              <Printer className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => onEditSuratJalan(row.sj)}
                                              className="p-1 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 cursor-pointer"
                                              title="Edit Surat Jalan"
                                              aria-label={`Edit ${row.sj.noSuratJalan}`}
                                            >
                                              <Edit3 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>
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
                </table>
              </div>
            </div>

            {/* Right: Rekap per Kode (FGW / RMW / GBJ) */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Rekap per Kode (FGW · RMW · GBJ)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Proporsi volume pengiriman berdasarkan jenis dokumen
                  </p>
                </div>
                {codeFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setCodeFilter('ALL')}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Semua kode
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                {codeRowsToDisplay.map((code) => {
                  const data = totals.byCode[code];
                  const pct = totals.totalKg > 0 ? Math.round((data.totalKg / totals.totalKg) * 100) : 0;
                  const isActive = codeFilter === code;
                  const codeDesc =
                    code === 'FGW'
                      ? 'Finished Goods Warehouse'
                      : code === 'RMW'
                        ? 'Raw Material Warehouse'
                        : code === 'GBJ'
                          ? 'Gudang Barang Jadi'
                          : 'Kode Lainnya';

                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setCodeFilter((cur) => (cur === code ? 'ALL' : code))}
                      className={`w-full text-left px-4 sm:px-5 py-3.5 transition-colors cursor-pointer block ${
                        isActive
                          ? 'bg-blue-50/70 dark:bg-blue-950/35'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <span className={`font-mono font-bold text-sm ${getCodeTextClass(code)}`}>
                            {code}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 ml-2">
                            {codeDesc}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-white shrink-0">
                          {formatNum(data.totalKg)} Kg{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            ({pct}%)
                          </span>
                        </div>
                      </div>

                      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${getCodeBarClass(code)}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>{data.count} Surat Jalan</span>
                        <span>{formatQtyBoxSak(data.boxQty, data.sakQty)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Primary Focal Anchor: Jadwal & Detail Pengiriman per Tanggal */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Rincian Pengiriman per Tanggal
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Urut tanggal terbaru · Klik No. Surat Jalan untuk melihat atau mencetak dokumen
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Mode switch: Detail per No. SJ vs Ringkas per Rute */}
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDetailViewMode('per_sj')}
                    className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailViewMode === 'per_sj'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Detail per No. SJ
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailViewMode('per_route')}
                    className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      detailViewMode === 'per_route'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Ringkas per Rute
                  </button>
                </div>

                {dailyGroups.length > 1 && (
                  <button
                    type="button"
                    onClick={handleToggleAllDates}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {allCollapsed ? 'Buka Semua Tanggal' : 'Ringkas Semua'}
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {dailyGroups.map((day) => {
                const isCollapsed = Boolean(collapsedDates[day.isoDate]);
                const dayCodeBreakdown = (['FGW', 'RMW', 'GBJ', 'LAINNYA'] as const)
                  .filter((c) => day.codeCounts[c] > 0)
                  .map((c) => `${c}: ${day.codeCounts[c]}`)
                  .join(' · ');

                return (
                  <div key={day.isoDate}>
                    {/* Date Group Header */}
                    <button
                      type="button"
                      onClick={() => toggleDateCollapse(day.isoDate)}
                      className="w-full px-4 sm:px-5 py-3 bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {day.formattedDate}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {day.shortDate}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums pl-6 md:pl-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {day.sjCount} SJ
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">{dayCodeBreakdown}</span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatQtyBoxSak(day.boxQty, day.sakQty)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {formatNum(day.totalKg)} Kg
                        </span>
                      </div>
                    </button>

                    {/* Date Group Body */}
                    {!isCollapsed && (
                      <div className="overflow-x-auto">
                        {detailViewMode === 'per_sj' ? (
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="border-t border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-4 font-semibold">No. Surat Jalan</th>
                                <th className="py-2 px-3 font-semibold">Kode</th>
                                <th className="py-2 px-3 font-semibold">Rute (Asal → Tujuan)</th>
                                <th className="py-2 px-3 font-semibold">Item &amp; Armada</th>
                                <th className="py-2 px-3 font-semibold text-right">Box / Sak</th>
                                <th className="py-2 px-3 font-semibold text-right">Berat (Kg)</th>
                                <th className="py-2 px-4 font-semibold text-center w-20">Aksi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                              {day.rows.map((row) => {
                                const firstItem = row.itemNames[0] || '-';
                                const extraItems = row.itemNames.length > 1 ? row.itemNames.length - 1 : 0;

                                return (
                                  <tr
                                    key={row.sj.id}
                                    className={
                                      row.hasEmptyNopol
                                        ? 'bg-rose-100/80 hover:bg-rose-200/70 dark:bg-rose-950/45 dark:hover:bg-rose-950/65 transition-colors'
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors'
                                    }
                                  >
                                    <td className="py-2.5 px-4 whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => onPreviewSuratJalan(row.sj)}
                                        className="font-mono font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                      >
                                        {row.sj.noSuratJalan}
                                      </button>
                                    </td>
                                    <td className="py-2.5 px-3 whitespace-nowrap">
                                      <span className={`font-mono font-bold ${getCodeTextClass(row.code)}`}>
                                        {row.code}
                                      </span>
                                    </td>
                                    <td
                                      className="py-2.5 px-3 whitespace-nowrap text-slate-900 dark:text-slate-100 font-medium"
                                      title={`${row.originFull} → ${row.destFull}`}
                                    >
                                      <span className="inline-flex items-center gap-1.5">
                                        <span>{row.originShort}</span>
                                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span className="font-semibold">{row.destShort}</span>
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 min-w-[220px]">
                                      {row.itemDetails.length > 0 ? (
                                        <div className="space-y-0.5">
                                          {row.itemDetails.map((it, iIdx) => (
                                            <div
                                              key={iIdx}
                                              className="text-slate-800 dark:text-slate-200 font-medium leading-snug"
                                            >
                                              <span>{it.namaBarang}</span>
                                              {row.itemDetails.length > 1 && (
                                                <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 ml-1">
                                                  ({formatNum(it.qty)} {it.unitLabel})
                                                </span>
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      ) : (
                                        <div className="text-slate-400">-</div>
                                      )}
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[300px] mt-0.5">
                                        {!row.hasEmptyNopol && (
                                          <>
                                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                              {row.sj.noPolisi}
                                            </span>
                                            <span aria-hidden="true"> · </span>
                                          </>
                                        )}
                                        <span>{row.sj.namaVendorArmada || '-'}</span>
                                        {row.sj.namaDriver ? ` · ${row.sj.namaDriver}` : ''}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                      {formatQtyBoxSak(row.boxQty, row.sakQty)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                      {formatNum(row.totalKg)} Kg
                                    </td>
                                    <td className="py-2.5 px-4 text-center whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => onPreviewSuratJalan(row.sj)}
                                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer"
                                          title="Lihat / Cetak Surat Jalan"
                                          aria-label={`Cetak ${row.sj.noSuratJalan}`}
                                        >
                                          <Printer className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => onEditSuratJalan(row.sj)}
                                          className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors cursor-pointer"
                                          title="Edit Surat Jalan"
                                          aria-label={`Edit ${row.sj.noSuratJalan}`}
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        ) : (
                          /* Mode Ringkas per Rute x Kode pada Tanggal Tersebut */
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="border-t border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-4 font-semibold">Rute (Asal → Tujuan)</th>
                                <th className="py-2 px-3 font-semibold">Kode</th>
                                <th className="py-2 px-3 font-semibold text-right">SJ</th>
                                <th className="py-2 px-3 font-semibold text-right">Box / Sak</th>
                                <th className="py-2 px-3 font-semibold text-right">Berat (Kg)</th>
                                <th className="py-2 px-4 font-semibold">Detail No. Surat Jalan</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                              {day.clusters.map((cluster) => (
                                <tr
                                  key={cluster.key}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                                >
                                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                      <span>{cluster.originShort}</span>
                                      <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span className="font-semibold">{cluster.destShort}</span>
                                    </div>
                                    {cluster.itemNames.length > 0 && (
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal mt-0.5">
                                        {cluster.itemNames.join(', ')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <span className={`font-mono font-bold ${getCodeTextClass(cluster.code)}`}>
                                      {cluster.code}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                                    {cluster.sjCount}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                    {formatQtyBoxSak(cluster.boxQty, cluster.sakQty)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                    {formatNum(cluster.totalKg)} Kg
                                  </td>
                                  <td className="py-2.5 px-4">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px]">
                                      {cluster.rows.map((r, idx) => (
                                        <React.Fragment key={r.sj.id}>
                                          {idx > 0 && (
                                            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                                              ·
                                            </span>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => onPreviewSuratJalan(r.sj)}
                                            className={`font-semibold hover:underline cursor-pointer ${
                                              r.hasEmptyNopol
                                                ? 'text-rose-600 dark:text-rose-400'
                                                : 'text-blue-600 dark:text-blue-400'
                                            }`}
                                          >
                                            {r.sj.noSuratJalan}
                                          </button>
                                        </React.Fragment>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
