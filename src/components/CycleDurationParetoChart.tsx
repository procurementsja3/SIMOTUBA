import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Clock, History } from 'lucide-react';
import { ArrivalSchedule, CoalTransaction } from '../types/coal';
import { getOperationalTimeline } from '../utils/timeUtils';
import { resolveTransactionRitInfo } from '../utils/ritUtils';

interface CycleDurationParetoChartProps {
  transactions: CoalTransaction[];
  allTransactions: CoalTransaction[];
  schedules: ArrivalSchedule[];
  selectedVendorLabel: string;
  isOpen: boolean;
  onToggleOpen: () => void;
  onSelectTransaction?: (tx: CoalTransaction) => void;
}

interface ParetoRowItem {
  rank: number;
  tx: CoalTransaction;
  ritCategory: string;
  dateLabel: string;
  totalSeconds: number;
  totalMinutes: number;
  sharePct: number;
  cumulativePct: number;
  stage1Min: number | null;
  stage2Min: number | null;
  stage3Min: number | null;
  stage4Min: number | null;
}

const DEFAULT_CHART_WIDTH = 920;
const MIN_CHART_WIDTH = 520;
const CHART_HEIGHT = 252;
const PAD_LEFT = 62;
const PAD_RIGHT = 52;
const PAD_TOP = 30;
const PAD_BOTTOM = 54;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

function formatCompactDuration(totalMinutes: number | null): string {
  if (totalMinutes === null || !Number.isFinite(totalMinutes)) return '-';
  const safeMin = Math.max(0, Math.round(totalMinutes));
  if (safeMin < 60) return `${safeMin} mnt`;
  const h = Math.floor(safeMin / 60);
  const m = safeMin % 60;
  return m > 0 ? `${h}j ${m}m` : `${h}j`;
}

function computeNiceMinutesMax(rawMaxMinutes: number): number {
  const safe = Math.max(rawMaxMinutes, 30);
  if (safe <= 60) return Math.ceil(safe / 10) * 10;
  if (safe <= 180) return Math.ceil(safe / 30) * 30;
  if (safe <= 600) return Math.ceil(safe / 60) * 60;
  if (safe <= 1440) return Math.ceil(safe / 120) * 120;
  return Math.ceil(safe / 240) * 240;
}

type ParetoSortMode = 'LONGEST_TO_FASTEST' | 'FASTEST_TO_LONGEST';

const BAR_COLORS_LONGEST = [
  { fill: '#e11d48', stroke: '#be123c', badge: 'bg-rose-100 text-rose-900 border-rose-300' },
  { fill: '#d97706', stroke: '#b45309', badge: 'bg-amber-100 text-amber-900 border-amber-300' },
  { fill: '#f59e0b', stroke: '#d97706', badge: 'bg-amber-50 text-amber-800 border-amber-300' },
  { fill: '#0284c7', stroke: '#0369a1', badge: 'bg-sky-50 text-sky-900 border-sky-300' },
  { fill: '#0d9488', stroke: '#0f766e', badge: 'bg-teal-50 text-teal-900 border-teal-300' },
];

const BAR_COLORS_FASTEST = [
  { fill: '#059669', stroke: '#047857', badge: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  { fill: '#0d9488', stroke: '#0f766e', badge: 'bg-teal-100 text-teal-900 border-teal-300' },
  { fill: '#0284c7', stroke: '#0369a1', badge: 'bg-sky-100 text-sky-900 border-sky-300' },
  { fill: '#f59e0b', stroke: '#d97706', badge: 'bg-amber-50 text-amber-900 border-amber-300' },
  { fill: '#ea580c', stroke: '#c2410c', badge: 'bg-orange-50 text-orange-900 border-orange-300' },
];

export const CycleDurationParetoChart: React.FC<CycleDurationParetoChartProps> = ({
  transactions,
  allTransactions,
  schedules,
  selectedVendorLabel,
  isOpen,
  onToggleOpen,
  onSelectTransaction,
}) => {
  const [sortMode, setSortMode] = useState<ParetoSortMode>('LONGEST_TO_FASTEST');
  const [hoveredRank, setHoveredRank] = useState<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(DEFAULT_CHART_WIDTH);

  useEffect(() => {
    setHoveredRank(null);
  }, [selectedVendorLabel, transactions.length, isOpen, sortMode]);

  useEffect(() => {
    if (!isOpen) return;
    const el = wrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setMeasuredWidth(w);
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.round(entry.contentRect.width);
          if (w > 0) setMeasuredWidth(w);
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, [isOpen]);

  const paretoData = useMemo(() => {
    const validEntries = transactions
      .filter((tx) => Boolean(tx.gateInTime && tx.gateOutTime))
      .map((tx) => {
        const { checkpoints, totalDuration } = getOperationalTimeline(tx);
        const totalSeconds = Math.max(0, totalDuration.totalSeconds || 0);
        const stageMin = (idx: number): number | null => {
          const cp = checkpoints[idx];
          if (!cp || cp.status !== 'COMPLETED' || !cp.hasDirectPrevious || cp.isInverted) {
            return null;
          }
          const sec = cp.durationSecondsFromPrevious ?? (cp.durationMinutesFromPrevious || 0) * 60;
          return Math.round(sec / 60);
        };
        const gateInDate = tx.gateInTime ? new Date(tx.gateInTime) : null;
        const dateLabel =
          gateInDate && !Number.isNaN(gateInDate.getTime())
            ? `${String(gateInDate.getDate()).padStart(2, '0')}/${String(
                gateInDate.getMonth() + 1
              ).padStart(2, '0')}`
            : '-';

        return {
          tx,
          totalSeconds,
          totalMinutes: Math.max(1, Math.round(totalSeconds / 60)),
          dateLabel,
          stage1Min: stageMin(1),
          stage2Min: stageMin(2),
          stage3Min: stageMin(3),
          stage4Min: stageMin(4),
        };
      })
      .filter((entry) => entry.totalSeconds > 0)
      .sort((a, b) =>
        sortMode === 'LONGEST_TO_FASTEST'
          ? b.totalSeconds - a.totalSeconds
          : a.totalSeconds - b.totalSeconds
      );

    const totalValidCount = validEntries.length;
    const top5Raw = validEntries.slice(0, 5);
    const top5TotalSeconds = top5Raw.reduce((sum, item) => sum + item.totalSeconds, 0);

    let runningSeconds = 0;
    const items: ParetoRowItem[] = top5Raw.map((entry, idx) => {
      runningSeconds += entry.totalSeconds;
      const ritInfo = resolveTransactionRitInfo(entry.tx, allTransactions, schedules);
      const sharePct = top5TotalSeconds > 0 ? (entry.totalSeconds / top5TotalSeconds) * 100 : 0;
      const cumulativePct =
        top5TotalSeconds > 0 ? Math.min(100, (runningSeconds / top5TotalSeconds) * 100) : 0;
      return {
        rank: idx + 1,
        tx: entry.tx,
        ritCategory: ritInfo.ritCategory,
        dateLabel: entry.dateLabel,
        totalSeconds: entry.totalSeconds,
        totalMinutes: entry.totalMinutes,
        sharePct,
        cumulativePct,
        stage1Min: entry.stage1Min,
        stage2Min: entry.stage2Min,
        stage3Min: entry.stage3Min,
        stage4Min: entry.stage4Min,
      };
    });

    const maxMinutes =
      items.length > 0 ? Math.max(...items.map((item) => item.totalMinutes)) : 60;
    const axisMaxMinutes = computeNiceMinutesMax(maxMinutes * 1.12);

    return {
      items,
      totalValidCount,
      axisMaxMinutes,
    };
  }, [transactions, allTransactions, schedules, sortMode]);

  const activePaletteList =
    sortMode === 'LONGEST_TO_FASTEST' ? BAR_COLORS_LONGEST : BAR_COLORS_FASTEST;
  const modeDirectionLabel =
    sortMode === 'LONGEST_TO_FASTEST' ? 'Terlama → Tercepat' : 'Tercepat → Terlama';

  const chartWidth = Math.max(MIN_CHART_WIDTH, measuredWidth);
  const plotWidth = chartWidth - PAD_LEFT - PAD_RIGHT;
  const activeHoverItem =
    paretoData.items.find((it) => it.rank === hoveredRank) || paretoData.items[0] || null;

  const slotCount = Math.max(1, paretoData.items.length);
  const slotWidth = plotWidth / slotCount;
  const barWidth = Math.min(72, Math.max(36, slotWidth * 0.46));

  const yForMinutes = (min: number) => {
    const ratio = Math.min(1, Math.max(0, min / paretoData.axisMaxMinutes));
    return PAD_TOP + PLOT_HEIGHT * (1 - ratio);
  };

  const yForPct = (pct: number) => {
    const ratio = Math.min(100, Math.max(0, pct)) / 100;
    return PAD_TOP + PLOT_HEIGHT * (1 - ratio);
  };

  const polylinePoints = paretoData.items
    .map((item, idx) => {
      const cx = PAD_LEFT + slotWidth * idx + slotWidth / 2;
      const cy = yForPct(item.cumulativePct);
      return `${cx},${cy}`;
    })
    .join(' ');

  const isLongestMode = sortMode === 'LONGEST_TO_FASTEST';

  return (
    <div
      className={`rounded-xl border shadow-2xs overflow-hidden transition-colors ${
        isLongestMode
          ? 'border-amber-300/80 bg-amber-50/20'
          : 'border-sky-300/80 bg-sky-50/20'
      }`}
    >
      {/* Header Bar + Toggle Tampilkan / Sembunyikan */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors ${
          isLongestMode
            ? 'bg-gradient-to-r from-amber-50/90 via-stone-50/95 to-amber-50/50'
            : 'bg-gradient-to-r from-sky-50/90 via-slate-50/95 to-sky-50/50'
        } ${isOpen ? (isLongestMode ? 'border-b border-amber-200/80' : 'border-b border-sky-200/80') : ''}`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-900">
            <BarChart3
              className={`w-3.5 h-3.5 shrink-0 ${isLongestMode ? 'text-amber-700' : 'text-sky-700'}`}
            />
            <span>Grafik Pareto Durasi Siklus (Top 5 {modeDirectionLabel})</span>
          </span>
          <span
            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold truncate max-w-[220px] ${
              isLongestMode
                ? 'bg-amber-100/90 border-amber-300 text-amber-950'
                : 'bg-sky-100/90 border-sky-300 text-sky-950'
            }`}
          >
            {selectedVendorLabel || 'Semua Vendor'}
          </span>
          <span className="text-[10.5px] font-mono-num font-semibold text-slate-600">
            {paretoData.items.length} dari {paretoData.totalValidCount} Armada
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Pilihan Urutan Grafik Pareto"
            className="inline-flex items-center gap-1 rounded-lg bg-white/95 p-0.5 border border-slate-300/90 shadow-2xs"
          >
            <button
              type="button"
              onClick={() => setSortMode('LONGEST_TO_FASTEST')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-bold border transition-colors cursor-pointer ${
                isLongestMode
                  ? 'bg-amber-100/90 border-amber-300 text-amber-950 shadow-2xs'
                  : 'bg-transparent border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isLongestMode ? 'bg-amber-600' : 'bg-slate-400'
                }`}
              />
              <span>Top 5 Terlama → Tercepat</span>
            </button>
            <button
              type="button"
              onClick={() => setSortMode('FASTEST_TO_LONGEST')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10.5px] font-bold border transition-colors cursor-pointer ${
                !isLongestMode
                  ? 'bg-sky-100/90 border-sky-300 text-sky-950 shadow-2xs'
                  : 'bg-transparent border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  !isLongestMode ? 'bg-sky-600' : 'bg-slate-400'
                }`}
              />
              <span>Top 5 Tercepat → Terlama</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleOpen}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-b-2 bg-white text-[11px] font-bold text-slate-800 transition-colors cursor-pointer shrink-0 ${
              isLongestMode
                ? 'border-amber-300 border-b-amber-400 hover:bg-amber-50'
                : 'border-sky-300 border-b-sky-400 hover:bg-sky-50'
            }`}
            aria-expanded={isOpen}
          >
            <span>{isOpen ? 'Sembunyikan Grafik Pareto' : 'Tampilkan Grafik Pareto'}</span>
            {isOpen ? (
              <ChevronUp
                className={`w-3.5 h-3.5 ${isLongestMode ? 'text-amber-700' : 'text-sky-700'}`}
              />
            ) : (
              <ChevronDown
                className={`w-3.5 h-3.5 ${isLongestMode ? 'text-amber-700' : 'text-sky-700'}`}
              />
            )}
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="p-3.5 space-y-3 bg-white">
          {paretoData.items.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg bg-slate-50/70">
              <Clock className="w-6 h-6 mx-auto mb-1.5 text-slate-400" />
              Belum ada data armada selesai checkout untuk membuat grafik Pareto pada vendor ini.
            </div>
          ) : (
            <>
              {/* Legend & Active Item Inspector */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] bg-slate-50/80 border border-slate-200 rounded-lg px-3 py-2">
                <div className="flex flex-wrap items-center gap-3 text-slate-700 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-xs inline-block ${
                        isLongestMode ? 'bg-amber-600' : 'bg-sky-600'
                      }`}
                    />
                    <span>Durasi Siklus Armada ({modeDirectionLabel})</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 h-0.5 bg-[#7c2d12] inline-block" />
                    <span>Kumulatif Pareto (%)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 border-t border-dashed border-amber-700 inline-block" />
                    <span>Batas 80%</span>
                  </span>
                </div>
                {activeHoverItem && (
                  <div className="font-mono-num text-[10.5px] text-slate-700">
                    <strong className="text-slate-900">
                      #{activeHoverItem.rank} {activeHoverItem.tx.vehiclePlate}
                    </strong>{' '}
                    ({activeHoverItem.ritCategory}) ·{' '}
                    <strong className="text-amber-900">
                      {formatCompactDuration(activeHoverItem.totalMinutes)}
                    </strong>{' '}
                    · Kontribusi{' '}
                    <strong className="text-slate-900">
                      {activeHoverItem.sharePct.toFixed(1)}%
                    </strong>{' '}
                    (Kum. {activeHoverItem.cumulativePct.toFixed(1)}%)
                  </div>
                )}
              </div>

              {/* Dual-Axis Pareto SVG Chart */}
              <div ref={wrapperRef} className="w-full overflow-x-auto">
                <svg
                  width={chartWidth}
                  height={CHART_HEIGHT}
                  viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
                  className="block select-none"
                  role="img"
                  aria-label={`Grafik Pareto Top 5 Durasi Siklus ${modeDirectionLabel}`}
                >
                  {/* Gridlines (Left Duration & Right Cumulative %) */}
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                    const y = PAD_TOP + PLOT_HEIGHT * (1 - ratio);
                    const minVal = Math.round(paretoData.axisMaxMinutes * ratio);
                    const pctVal = Math.round(ratio * 100);
                    return (
                      <g key={idx}>
                        <line
                          x1={PAD_LEFT}
                          y1={y}
                          x2={chartWidth - PAD_RIGHT}
                          y2={y}
                          stroke={ratio === 0 ? '#94a3b8' : '#e2e8f0'}
                          strokeWidth={ratio === 0 ? 1.25 : 1}
                        />
                        <text
                          x={PAD_LEFT - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-600 text-[10px] font-mono"
                        >
                          {formatCompactDuration(minVal)}
                        </text>
                        <text
                          x={chartWidth - PAD_RIGHT + 8}
                          y={y + 3.5}
                          textAnchor="start"
                          className="fill-amber-900 text-[10px] font-mono font-semibold"
                        >
                          {pctVal}%
                        </text>
                      </g>
                    );
                  })}

                  {/* 80% Pareto Reference Line */}
                  <line
                    x1={PAD_LEFT}
                    y1={yForPct(80)}
                    x2={chartWidth - PAD_RIGHT}
                    y2={yForPct(80)}
                    stroke="#b45309"
                    strokeWidth={1.2}
                    strokeDasharray="4 4"
                    opacity={0.75}
                  />
                  <text
                    x={chartWidth - PAD_RIGHT + 8}
                    y={yForPct(80) + 3}
                    textAnchor="start"
                    className="fill-amber-700 text-[9.5px] font-mono font-bold"
                  >
                    80%
                  </text>

                  {/* Vertical Bars */}
                  {paretoData.items.map((item, idx) => {
                    const cx = PAD_LEFT + slotWidth * idx + slotWidth / 2;
                    const barTop = yForMinutes(item.totalMinutes);
                    const barBase = PAD_TOP + PLOT_HEIGHT;
                    const barHeight = Math.max(4, barBase - barTop);
                    const bx = cx - barWidth / 2;
                    const palette = activePaletteList[idx] || activePaletteList[activePaletteList.length - 1];
                    const isHovered = hoveredRank === item.rank;

                    return (
                      <g
                        key={item.tx.id}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredRank(item.rank)}
                        onMouseLeave={() => setHoveredRank(null)}
                        onClick={() => onSelectTransaction?.(item.tx)}
                      >
                        <rect
                          x={bx}
                          y={barTop}
                          width={barWidth}
                          height={barHeight}
                          rx={6}
                          fill={palette.fill}
                          stroke={palette.stroke}
                          strokeWidth={isHovered ? 2 : 1}
                          opacity={hoveredRank !== null && !isHovered ? 0.65 : 0.92}
                        />
                        {/* Duration label above bar */}
                        <text
                          x={cx}
                          y={Math.max(14, barTop - 6)}
                          textAnchor="middle"
                          className="fill-slate-900 text-[10.5px] font-mono font-bold"
                        >
                          {formatCompactDuration(item.totalMinutes)}
                        </text>

                        {/* X-axis label: Rank + Plate + Rit/Date */}
                        <text
                          x={cx}
                          y={barBase + 16}
                          textAnchor="middle"
                          className="fill-slate-900 text-[10.5px] font-mono font-bold"
                        >
                          #{item.rank} {item.tx.vehiclePlate}
                        </text>
                        <text
                          x={cx}
                          y={barBase + 30}
                          textAnchor="middle"
                          className="fill-slate-500 text-[9.5px] font-mono"
                        >
                          {item.ritCategory} · {item.dateLabel}
                        </text>
                        <text
                          x={cx}
                          y={barBase + 43}
                          textAnchor="middle"
                          className="fill-slate-500 text-[9px] font-sans"
                        >
                          {(item.tx.supplierName || '').slice(0, 18)}
                          {(item.tx.supplierName || '').length > 18 ? '…' : ''}
                        </text>
                      </g>
                    );
                  })}

                  {/* Cumulative Pareto Line */}
                  {paretoData.items.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#7c2d12"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />
                  )}

                  {/* Cumulative % Nodes & Pill Labels */}
                  {paretoData.items.map((item, idx) => {
                    const cx = PAD_LEFT + slotWidth * idx + slotWidth / 2;
                    const cy = yForPct(item.cumulativePct);
                    const barTop = yForMinutes(item.totalMinutes);
                    const barBase = PAD_TOP + PLOT_HEIGHT;
                    // Avoid colliding with bar top duration label or X-axis
                    const placeBelow =
                      cy < PAD_TOP + 20 || (Math.abs(cy - barTop) < 22 && cy < barBase - 24);
                    const labelY = placeBelow ? cy + 16 : cy - 10;

                    return (
                      <g key={`pt-${item.tx.id}`} className="pointer-events-none">
                        <circle
                          cx={cx}
                          cy={cy}
                          r={4.5}
                          fill="#ffffff"
                          stroke="#7c2d12"
                          strokeWidth={2.5}
                        />
                        <rect
                          x={cx - 19}
                          y={labelY - 10}
                          width={38}
                          height={14}
                          rx={3}
                          fill="#fffbeb"
                          stroke="#fcd34d"
                          strokeWidth={0.8}
                        />
                        <text
                          x={cx}
                          y={labelY}
                          textAnchor="middle"
                          className="fill-amber-950 text-[9.5px] font-mono font-bold"
                        >
                          {item.cumulativePct.toFixed(0)}%
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Compact Top-5 Summary Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-slate-50 text-slate-600 uppercase text-[9.5px] border-b border-slate-200">
                    <tr>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Urutan</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Nopol &amp; Rit</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Vendor &amp; PO</th>
                      <th className="py-1.5 px-2.5 whitespace-nowrap">Breakdown Tahapan (1→4)</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Durasi Siklus</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Porsi / Kumulatif</th>
                      <th className="py-1.5 px-2.5 text-right whitespace-nowrap">Timeline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono-num">
                    {paretoData.items.map((item, idx) => {
                      const palette =
                        activePaletteList[idx] || activePaletteList[activePaletteList.length - 1];
                      const isHovered = hoveredRank === item.rank;
                      const rankEdgeLabel =
                        sortMode === 'LONGEST_TO_FASTEST'
                          ? idx === 0
                            ? 'Terlama'
                            : idx === paretoData.items.length - 1
                              ? 'Tercepat (Top 5)'
                              : ''
                          : idx === 0
                            ? 'Tercepat'
                            : idx === paretoData.items.length - 1
                              ? 'Terlama (Top 5)'
                              : '';
                      return (
                        <tr
                          key={item.tx.id}
                          onMouseEnter={() => setHoveredRank(item.rank)}
                          onMouseLeave={() => setHoveredRank(null)}
                          onClick={() => onSelectTransaction?.(item.tx)}
                          className={`cursor-pointer transition-colors ${
                            isHovered ? 'bg-amber-50/70' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${palette.badge}`}
                            >
                              #{item.rank} {rankEdgeLabel}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            <span className="font-bold text-slate-900">{item.tx.vehiclePlate}</span>{' '}
                            <span className="text-[10px] text-amber-800 font-semibold">
                              · {item.ritCategory}
                            </span>
                            <span className="text-[10px] text-slate-500 ml-1">({item.dateLabel})</span>
                          </td>
                          <td className="py-1.5 px-2.5 font-sans">
                            <div className="font-semibold text-slate-800 truncate max-w-[200px]" title={item.tx.supplierName}>
                              {item.tx.supplierName}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">{item.tx.poNumber}</div>
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-[10px] text-slate-600">
                            <span>1: {formatCompactDuration(item.stage1Min)}</span>
                            <span className="mx-1 text-slate-300">|</span>
                            <span>2: {formatCompactDuration(item.stage2Min)}</span>
                            <span className="mx-1 text-slate-300">|</span>
                            <span>3: {formatCompactDuration(item.stage3Min)}</span>
                            <span className="mx-1 text-slate-300">|</span>
                            <span>4: {formatCompactDuration(item.stage4Min)}</span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap font-bold text-slate-900">
                            {formatCompactDuration(item.totalMinutes)}
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                            <span className="text-slate-700 font-semibold">
                              {item.sharePct.toFixed(1)}%
                            </span>
                            <span className="mx-1 text-slate-300">/</span>
                            <span className="text-amber-900 font-bold">
                              {item.cumulativePct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectTransaction?.(item.tx);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-amber-100 border border-slate-300 text-slate-800 text-[10px] font-sans font-semibold cursor-pointer"
                              title="Lihat rincian timeline armada ini"
                            >
                              <History className="w-3 h-3 text-amber-700" />
                              <span>Detail</span>
                            </button>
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
      )}
    </div>
  );
};
