import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, TrendingUp } from 'lucide-react';
import {
  DailyBreakdownRange,
  MonthlyBreakdownRange,
  StockChartPeriodMode,
  StockVsUsageSeriesResult,
  UsageWindowMode,
  YearlyChartSelection,
} from '../utils/stockEnduranceUtils';

interface StockVsUsageLineChartProps {
  series: StockVsUsageSeriesResult;
  safetyStockTons: number;
  usageWindow: UsageWindowMode;
  periodMode: StockChartPeriodMode;
  onChangePeriodMode: (mode: StockChartPeriodMode) => void;
  dailyRange: DailyBreakdownRange;
  onChangeDailyRange: (range: DailyBreakdownRange) => void;
  monthlyRange: MonthlyBreakdownRange;
  onChangeMonthlyRange: (range: MonthlyBreakdownRange) => void;
  yearlySelection: YearlyChartSelection;
  onChangeYearlySelection: (selection: YearlyChartSelection) => void;
  onOpenOutgoing?: () => void;
}

const DEFAULT_CHART_WIDTH = 1080;
const MIN_CHART_WIDTH = 560;
const CHART_HEIGHT = 272;
const PAD_LEFT = 64;
const PAD_RIGHT = 36;
const PAD_TOP = 20;
const PAD_BOTTOM = 36;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

function computeNiceAxisMax(rawMax: number): number {
  const safeMax = Math.max(rawMax, 10);
  const magnitude = Math.pow(10, Math.floor(Math.log10(safeMax)));
  const normalized = safeMax / magnitude;
  let niceNormalized = 10;
  if (normalized <= 1.2) niceNormalized = 1.2;
  else if (normalized <= 1.5) niceNormalized = 1.5;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 3) niceNormalized = 3;
  else if (normalized <= 4) niceNormalized = 4;
  else if (normalized <= 5) niceNormalized = 5;
  else if (normalized <= 6) niceNormalized = 6;
  else if (normalized <= 8) niceNormalized = 8;
  return Math.ceil(niceNormalized * magnitude);
}

export const StockVsUsageLineChart: React.FC<StockVsUsageLineChartProps> = ({
  series,
  safetyStockTons,
  usageWindow,
  periodMode,
  onChangePeriodMode,
  dailyRange,
  onChangeDailyRange,
  monthlyRange,
  onChangeMonthlyRange,
  yearlySelection,
  onChangeYearlySelection,
  onOpenOutgoing,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const chartWrapperRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number>(DEFAULT_CHART_WIDTH);

  useEffect(() => {
    setHoveredIdx(null);
  }, [periodMode, usageWindow, dailyRange, monthlyRange, yearlySelection]);

  useEffect(() => {
    const el = chartWrapperRef.current;
    if (!el) return;

    const updateWidth = () => {
      const nextWidth = Math.round(el.getBoundingClientRect().width);
      if (nextWidth > 0) {
        setMeasuredWidth(nextWidth);
      }
    };

    updateWidth();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.round(entry.contentRect.width);
          if (w > 0) {
            setMeasuredWidth(w);
          }
        }
      });
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  const chartWidth = Math.max(MIN_CHART_WIDTH, measuredWidth);
  const plotWidth = chartWidth - PAD_LEFT - PAD_RIGHT;

  const {
    points,
    totalUsageInSeriesTons,
    totalIncomingInSeriesTons,
    availableYears,
    resolvedYear,
  } = series;

  const geometry = useMemo(() => {
    if (points.length === 0) return null;

    const maxStock = Math.max(...points.map((p) => Math.max(0, p.stockBalanceTons)), 0);
    const maxUsage = Math.max(...points.map((p) => Math.max(0, p.usageTons)), 0);
    const rawMax = Math.max(maxStock, maxUsage, safetyStockTons * 1.15, 50) * 1.12;
    const yMax = computeNiceAxisMax(rawMax);

    const tickCount = 4;
    const yTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
      const value = (yMax / tickCount) * i;
      const y = PAD_TOP + PLOT_HEIGHT - (value / yMax) * PLOT_HEIGHT;
      return { value, y };
    });

    const getX = (idx: number) => {
      if (points.length <= 1) return PAD_LEFT + plotWidth / 2;
      return PAD_LEFT + (idx / (points.length - 1)) * plotWidth;
    };

    const getY = (val: number) => {
      const clamped = Math.max(0, Math.min(yMax, val));
      return PAD_TOP + PLOT_HEIGHT - (clamped / yMax) * PLOT_HEIGHT;
    };

    const coords = points.map((p, idx) => ({
      point: p,
      idx,
      x: getX(idx),
      yStock: getY(p.stockBalanceTons),
      yUsage: getY(p.usageTons),
    }));

    const stockPath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yStock.toFixed(1)}`)
      .join(' ');

    const stockAreaPath =
      coords.length > 0
        ? `${stockPath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD_TOP + PLOT_HEIGHT).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD_TOP + PLOT_HEIGHT).toFixed(1)} Z`
        : '';

    const usagePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yUsage.toFixed(1)}`)
      .join(' ');

    const safetyY = safetyStockTons > 0 ? getY(safetyStockTons) : null;

    // Pixel-accurate non-overlapping X-axis date label selection (all labels center-aligned under their dot)
    const MIN_LABEL_GAP_PX = 56;
    const xLabelIndices = new Set<number>();

    if (coords.length === 1) {
      xLabelIndices.add(0);
    } else {
      const pxPerStep = plotWidth / (coords.length - 1);
      const step = Math.max(1, Math.ceil(MIN_LABEL_GAP_PX / Math.max(pxPerStep, 1)));

      for (let i = 0; i < coords.length; i += step) {
        xLabelIndices.add(i);
      }

      const lastIdx = coords.length - 1;
      if (!xLabelIndices.has(lastIdx)) {
        const sorted = Array.from(xLabelIndices).sort((a, b) => a - b);
        const prevIdx = sorted[sorted.length - 1];
        if (
          prevIdx !== undefined &&
          prevIdx !== 0 &&
          coords[lastIdx].x - coords[prevIdx].x < MIN_LABEL_GAP_PX
        ) {
          xLabelIndices.delete(prevIdx);
        }
        xLabelIndices.add(lastIdx);
      }
    }

    return {
      yMax,
      yTicks,
      coords,
      stockPath,
      stockAreaPath,
      usagePath,
      safetyY,
      xLabelIndices,
    };
  }, [points, safetyStockTons, plotWidth]);

  const activeCoord =
    geometry && hoveredIdx !== null && geometry.coords[hoveredIdx]
      ? geometry.coords[hoveredIdx]
      : null;

  const safetyBadgeText = `Min ${safetyStockTons.toLocaleString('id-ID')} T`;
  const safetyBadgeWidth = Math.max(78, Math.round(safetyBadgeText.length * 6.8 + 16));

  const isMonthlyDaily1M = periodMode === 'MONTHLY' && monthlyRange === '1M';
  const isYearlySingleYear = periodMode === 'YEARLY' && yearlySelection !== 'ALL_YEARS' && resolvedYear !== null;

  const usageLegendLabel =
    periodMode === 'WEEKLY'
      ? 'Pemakaian (Ton/Mgg)'
      : periodMode === 'MONTHLY'
        ? isMonthlyDaily1M
          ? 'Pemakaian (Ton/Hr)'
          : 'Pemakaian (Ton/Bln)'
        : periodMode === 'YEARLY'
          ? isYearlySingleYear
            ? `Pemakaian ${resolvedYear} (Ton/Bln)`
            : 'Pemakaian (Ton/Thn)'
          : 'Pemakaian (Ton/Hr)';

  const footerHintText =
    periodMode === 'DAILY'
      ? `Grafik tren harian ${dailyRange === '7D' ? '7' : dailyRange === '30D' ? '30' : '14'} hari terakhir · Arahkan kursor untuk detail`
      : periodMode === 'WEEKLY'
        ? 'Arahkan kursor ke titik grafik untuk detail mingguan'
        : periodMode === 'MONTHLY'
          ? isMonthlyDaily1M
            ? 'Arahkan kursor ke titik grafik untuk detail harian (1 Bulan terakhir)'
            : monthlyRange === '3M'
              ? 'Arahkan kursor ke titik grafik untuk detail breakdown 3 bulan terakhir'
              : monthlyRange === '6M'
                ? 'Arahkan kursor ke titik grafik untuk detail breakdown 6 bulan terakhir'
                : 'Arahkan kursor ke titik grafik untuk detail bulanan'
          : periodMode === 'YEARLY'
            ? isYearlySingleYear
              ? `Grafik tren bulanan Jan–Des Tahun ${resolvedYear} · Arahkan kursor untuk detail`
              : 'Perbandingan total tahunan · Arahkan kursor ke titik grafik untuk detail'
            : 'Arahkan kursor ke titik grafik untuk detail harian';

  const DAILY_RANGE_OPTIONS: Array<{ value: DailyBreakdownRange; label: string }> = [
    { value: '7D', label: '7 Hari' },
    { value: '14D', label: '14 Hari' },
    { value: '30D', label: '30 Hari' },
  ];

  const MONTHLY_RANGE_OPTIONS: Array<{ value: MonthlyBreakdownRange; label: string }> = [
    { value: '1M', label: '1 Bulan' },
    { value: '3M', label: '3 Bulan' },
    { value: '6M', label: '6 Bulan' },
    { value: 'ALL', label: 'Semua' },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      {/* Compact Header & Legend */}
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white border-b border-slate-200/80">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <TrendingUp className="w-3.5 h-3.5 text-lime-700 shrink-0" />
            <span>Grafik Tren Saldo Stok vs Pemakaian</span>
          </div>
          <div className="relative inline-flex items-center">
            <select
              aria-label="Filter Periode Grafik Tren Saldo Stok"
              value={periodMode}
              onChange={(e) => onChangePeriodMode(e.target.value as StockChartPeriodMode)}
              className="appearance-none text-[11px] font-semibold pl-2.5 pr-7 py-1 rounded-md bg-slate-100 hover:bg-slate-200/80 text-slate-800 border border-slate-300 focus:outline-none focus:ring-1 focus:ring-lime-600 focus:border-lime-600 transition-colors cursor-pointer"
            >
              <option value="DAILY">Harian</option>
              <option value="WEEKLY">Mingguan</option>
              <option value="MONTHLY">Bulanan</option>
              <option value="YEARLY">Tahunan</option>
            </select>
            <ChevronDown className="w-3 h-3 text-slate-600 pointer-events-none absolute right-2" />
          </div>
          {periodMode === 'DAILY' && (
            <div
              role="group"
              aria-label="Filter Rentang Periode Harian"
              className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md border border-slate-300"
            >
              {DAILY_RANGE_OPTIONS.map((opt) => {
                const isActive = dailyRange === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeDailyRange(opt.value)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-lime-600 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <span className={isActive ? 'text-white! font-bold' : ''}>
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {periodMode === 'MONTHLY' && (
            <div
              role="group"
              aria-label="Filter Breakdown Periode Bulanan"
              className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md border border-slate-300"
            >
              {MONTHLY_RANGE_OPTIONS.map((opt) => {
                const isActive = monthlyRange === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeMonthlyRange(opt.value)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-lime-600 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <span className={isActive ? 'text-white! font-bold' : ''}>
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {periodMode === 'YEARLY' && availableYears.length > 0 && (
            <div
              role="group"
              aria-label="Filter Tahun Grafik Tren Tahunan"
              className="inline-flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md border border-slate-300"
            >
              {availableYears.map((yr) => {
                const isActive = yearlySelection !== 'ALL_YEARS' && resolvedYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => onChangeYearlySelection(yr)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold font-mono-num transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-lime-600 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <span className={isActive ? 'text-white! font-bold' : ''}>
                      {yr}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onChangeYearlySelection('ALL_YEARS')}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                  yearlySelection === 'ALL_YEARS'
                    ? 'bg-lime-600 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <span className={yearlySelection === 'ALL_YEARS' ? 'text-white! font-bold' : ''}>
                  Antar Tahun
                </span>
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 rounded-full bg-lime-600 inline-block" />
            <span>Saldo Stok (Ton)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 rounded-full bg-blue-600 inline-block" />
            <span>{usageLegendLabel}</span>
          </span>
          {safetyStockTons > 0 && (
            <span className="inline-flex items-center gap-1.5 text-red-700">
              <span className="w-3.5 border-t-2 border-dashed border-red-500 inline-block" />
              <span>Batas Min ({safetyStockTons.toLocaleString('id-ID')} T)</span>
            </span>
          )}
        </div>
      </div>

      <div className="p-3 sm:p-4 bg-white">
          {!geometry || points.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Belum ada data penerimaan atau pemakaian batubara untuk ditampilkan pada grafik.
            </div>
          ) : (
            <div className="relative">
              <div ref={chartWrapperRef} className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
                  width="100%"
                  height={CHART_HEIGHT}
                  className="block w-full min-w-[560px] select-none overflow-visible"
                  role="img"
                  aria-label="Grafik line chart saldo stok batubara versus pemakaian harian"
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <defs>
                    <linearGradient id="simotubaStockAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#84cc16" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="#84cc16" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Gridlines & Y-Axis Labels */}
                  {geometry.yTicks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={PAD_LEFT}
                        y1={tick.y}
                        x2={chartWidth - PAD_RIGHT}
                        y2={tick.y}
                        stroke={idx === 0 ? '#cbd5e1' : '#e2e8f0'}
                        strokeWidth={idx === 0 ? 1.25 : 1}
                        strokeDasharray={idx === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={PAD_LEFT - 10}
                        y={tick.y + 4}
                        textAnchor="end"
                        fill="#475569"
                        fontSize="11.5"
                        fontWeight="600"
                        className="font-mono-num"
                      >
                        {Math.round(tick.value).toLocaleString('id-ID')} T
                      </text>
                    </g>
                  ))}

                  {/* Safety Stock Minimum Dashed Threshold Line */}
                  {geometry.safetyY !== null && (
                    <g>
                      <line
                        x1={PAD_LEFT}
                        y1={geometry.safetyY}
                        x2={chartWidth - PAD_RIGHT}
                        y2={geometry.safetyY}
                        stroke="#ef4444"
                        strokeWidth={1.75}
                        strokeDasharray="6 4"
                      />
                      <g
                        transform={`translate(${chartWidth - PAD_RIGHT - safetyBadgeWidth}, ${Math.max(PAD_TOP + 2, geometry.safetyY - 22)})`}
                      >
                        <rect
                          width={safetyBadgeWidth}
                          height="18"
                          rx="4"
                          fill="#fee2e2"
                          stroke="#ef4444"
                          strokeWidth="1"
                        />
                        <text
                          x={safetyBadgeWidth / 2}
                          y="12.5"
                          textAnchor="middle"
                          fill="#991b1b"
                          fontSize="10.5"
                          fontWeight="700"
                          className="font-mono-num"
                        >
                          {safetyBadgeText}
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Soft Area Fill Under Stock Line */}
                  <path d={geometry.stockAreaPath} fill="url(#simotubaStockAreaGrad)" />

                  {/* Line 1: Saldo Stok (Ton) */}
                  <path
                    d={geometry.stockPath}
                    fill="none"
                    stroke="#65a30d"
                    strokeWidth={2.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Line 2: Pemakaian Harian (Ton) */}
                  <path
                    d={geometry.usagePath}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth={2.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />

                  {/* Active Vertical Hover Guide Line */}
                  {activeCoord && (
                    <line
                      x1={activeCoord.x}
                      y1={PAD_TOP}
                      x2={activeCoord.x}
                      y2={PAD_TOP + PLOT_HEIGHT}
                      stroke="#64748b"
                      strokeWidth={1.25}
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Data Point Dots (visible for compact point counts or on active/event points) */}
                  {geometry.coords.map((c) => {
                    const isActive = hoveredIdx === c.idx;
                    const isSinglePoint = geometry.coords.length === 1;
                    const showRegularDot =
                      points.length <= 24 || c.point.incomingTons > 0 || c.point.usageTons > 0 || c.idx === points.length - 1;

                    return (
                      <g key={c.point.dateKey}>
                        {(showRegularDot || isActive) && (
                          <circle
                            cx={c.x}
                            cy={c.yStock}
                            r={isActive ? 6 : isSinglePoint ? 5.2 : 3.6}
                            fill={c.point.isBelowSafety ? '#dc2626' : '#65a30d'}
                            stroke="#ffffff"
                            strokeWidth={isActive || isSinglePoint ? 2 : 1.5}
                          />
                        )}
                        {isSinglePoint && (
                          <text
                            x={c.x}
                            y={Math.max(PAD_TOP + 12, c.yStock - 10)}
                            textAnchor="middle"
                            fill="#3f6212"
                            fontSize="11"
                            fontWeight="700"
                            className="font-mono-num"
                          >
                            {c.point.stockBalanceTons.toLocaleString('id-ID', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{' '}
                            Ton
                          </text>
                        )}
                        {(showRegularDot || isActive) && (
                          <circle
                            cx={c.x}
                            cy={c.yUsage}
                            r={isActive ? 5.5 : isSinglePoint ? 4.5 : 3.1}
                            fill="#2563eb"
                            stroke="#ffffff"
                            strokeWidth={isActive || isSinglePoint ? 2 : 1.25}
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* X-Axis Date Labels */}
                  {geometry.coords.map((c) =>
                    geometry.xLabelIndices.has(c.idx) ? (
                      <text
                        key={`x-${c.point.dateKey}`}
                        x={c.x}
                        y={CHART_HEIGHT - 10}
                        textAnchor="middle"
                        fill={hoveredIdx === c.idx ? '#0f172a' : '#475569'}
                        fontSize="11"
                        fontWeight={hoveredIdx === c.idx ? '700' : '600'}
                        className="font-mono-num"
                      >
                        {c.point.shortLabel}
                      </text>
                    ) : null
                  )}

                  {/* Invisible Interactive Hover Columns */}
                  {geometry.coords.map((c, idx) => {
                    const prevX = idx === 0 ? PAD_LEFT : (geometry.coords[idx - 1].x + c.x) / 2;
                    const nextX =
                      idx === geometry.coords.length - 1
                        ? chartWidth - PAD_RIGHT
                        : (c.x + geometry.coords[idx + 1].x) / 2;
                    return (
                      <rect
                        key={`hit-${c.point.dateKey}`}
                        x={prevX}
                        y={PAD_TOP}
                        width={Math.max(4, nextX - prevX)}
                        height={PLOT_HEIGHT + PAD_BOTTOM}
                        fill="transparent"
                        className="cursor-crosshair"
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onClick={() => setHoveredIdx((prev) => (prev === idx ? null : idx))}
                      />
                    );
                  })}
                </svg>
              </div>

              {/* Floating Hover Tooltip Card */}
              {activeCoord && (
                <div
                  className="pointer-events-none absolute top-2 z-20 w-56 rounded-xl bg-white border border-slate-200 shadow-lg p-3 text-[11px] text-slate-800"
                  style={{
                    left:
                      activeCoord.x > chartWidth * 0.58
                        ? `max(8px, calc(${(activeCoord.x / chartWidth) * 100}% - 240px))`
                        : `min(calc(100% - 232px), calc(${(activeCoord.x / chartWidth) * 100}% + 14px))`,
                  }}
                >
                  <div className="font-bold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100 flex items-center justify-between gap-2">
                    <span>{activeCoord.point.fullLabel}</span>
                    {activeCoord.point.isBelowSafety ? (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-900 border border-red-300">
                        Alert Min
                      </span>
                    ) : (
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-lime-100 text-lime-900 border border-lime-300">
                        Aman
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5 font-mono-num">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-sans text-slate-600">Saldo Awal</span>
                      <span className="font-semibold text-slate-800">
                        {(activeCoord.point.openingStockTons ?? 0).toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </span>
                    </div>
                    {activeCoord.point.incomingTons > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-600">Penerimaan</span>
                        <span className="font-bold text-emerald-700">
                          +
                          {activeCoord.point.incomingTons.toLocaleString('id-ID', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          Ton
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
                        <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                        Pemakaian
                      </span>
                      <span className="font-bold text-blue-700">
                        {activeCoord.point.usageTons > 0 ? '-' : ''}
                        {activeCoord.point.usageTons.toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </span>
                    </div>
                    {(activeCoord.point.adjustmentTons || 0) > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-slate-600">Penyesuaian</span>
                        <span className="font-bold text-amber-700">
                          -
                          {(activeCoord.point.adjustmentTons || 0).toLocaleString('id-ID', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          Ton
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200">
                      <span className="inline-flex items-center gap-1.5 font-sans font-bold text-slate-800">
                        <span className="w-2 h-2 rounded-full bg-lime-600 inline-block" />
                        Saldo Akhir
                      </span>
                      <span
                        className={`font-extrabold ${
                          activeCoord.point.isBelowSafety ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {activeCoord.point.stockBalanceTons.toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </span>
                    </div>
                    {activeCoord.point.hasHistoricalOpeningGap && (
                      <div className="pt-1 border-t border-slate-100 font-sans text-[10px] leading-snug text-slate-500">
                        Pengeluaran tercatat sebelum data penerimaan masuk di sistem (saldo dibulatkan minimal 0,00 Ton).
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Subtle Footer Summary Strip */}
              <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <div className="flex flex-wrap items-center gap-3 font-mono-num">
                  <span>
                    {isYearlySingleYear ? `Total Masuk Tahun ${resolvedYear}:` : 'Total Masuk Periode:'}{' '}
                    <strong className="text-slate-900">
                      {totalIncomingInSeriesTons.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton
                    </strong>
                  </span>
                  <span>
                    {isYearlySingleYear ? `Total Pemakaian Tahun ${resolvedYear}:` : 'Total Pemakaian:'}{' '}
                    <strong className="text-blue-700">
                      {totalUsageInSeriesTons.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton
                    </strong>
                  </span>
                </div>
                {totalUsageInSeriesTons === 0 && onOpenOutgoing ? (
                  <button
                    type="button"
                    onClick={onOpenOutgoing}
                    className="text-blue-700 hover:text-blue-900 font-semibold underline cursor-pointer"
                  >
                    Belum ada pemakaian · Catat Pengeluaran →
                  </button>
                ) : (
                  <span className="text-[10.5px] text-slate-500">
                    {footerHintText}
                  </span>
                )}
              </div>
            </div>
          )}
      </div>
    </div>
  );
};
