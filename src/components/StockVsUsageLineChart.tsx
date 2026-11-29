import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, TrendingUp } from 'lucide-react';
import { StockVsUsageSeriesResult, UsageWindowMode } from '../utils/stockEnduranceUtils';

interface StockVsUsageLineChartProps {
  series: StockVsUsageSeriesResult;
  safetyStockTons: number;
  usageWindow: UsageWindowMode;
  onOpenOutgoing?: () => void;
}

const CHART_WIDTH = 760;
const CHART_HEIGHT = 224;
const PAD_LEFT = 58;
const PAD_RIGHT = 24;
const PAD_TOP = 18;
const PAD_BOTTOM = 34;

const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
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
  onOpenOutgoing,
}) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const { points, windowFallbackUsed, totalUsageInSeriesTons, totalIncomingInSeriesTons } = series;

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
      if (points.length <= 1) return PAD_LEFT + PLOT_WIDTH / 2;
      return PAD_LEFT + (idx / (points.length - 1)) * PLOT_WIDTH;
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

    // Choose non-overlapping X-axis labels (max 7 labels across plot width)
    const maxLabels = 7;
    const step = points.length <= maxLabels ? 1 : Math.ceil((points.length - 1) / (maxLabels - 1));
    const xLabelIndices = new Set<number>();
    for (let i = 0; i < points.length; i += step) {
      xLabelIndices.add(i);
    }
    xLabelIndices.add(points.length - 1);
    // Avoid crowding the second-to-last label if it's too close to the last label
    if (points.length > maxLabels) {
      const sorted = Array.from(xLabelIndices).sort((a, b) => a - b);
      if (sorted.length >= 2) {
        const last = sorted[sorted.length - 1];
        const prev = sorted[sorted.length - 2];
        if (last - prev < Math.max(1, Math.floor(step * 0.55))) {
          xLabelIndices.delete(prev);
        }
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
  }, [points, safetyStockTons]);

  const activeCoord =
    geometry && hoveredIdx !== null && geometry.coords[hoveredIdx]
      ? geometry.coords[hoveredIdx]
      : null;

  const windowBadgeText =
    usageWindow === '7D'
      ? windowFallbackUsed
        ? '7 Hari Terakhir Data'
        : '7 Hari Terakhir'
      : usageWindow === '30D'
        ? windowFallbackUsed
          ? '30 Hari Terakhir Data'
          : '30 Hari Terakhir'
        : 'Seluruh Periode';

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      {/* Compact Header & Legend */}
      <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white border-b border-slate-200/80">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <TrendingUp className="w-3.5 h-3.5 text-lime-700 shrink-0" />
            <span>Grafik Tren Saldo Stok vs Pemakaian</span>
          </div>
          <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
            {windowBadgeText}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 rounded-full bg-lime-600 inline-block" />
            <span>Saldo Stok (Ton)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 rounded-full bg-blue-600 inline-block" />
            <span>Pemakaian (Ton/Hr)</span>
          </span>
          {safetyStockTons > 0 && (
            <span className="inline-flex items-center gap-1.5 text-red-700">
              <span className="w-3.5 border-t-2 border-dashed border-red-500 inline-block" />
              <span>Batas Min ({safetyStockTons.toLocaleString('id-ID')} T)</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[10.5px] font-bold text-slate-700 transition-colors cursor-pointer"
          >
            {isExpanded ? (
              <>
                <span>Sembunyikan</span>
                <ChevronUp className="w-3 h-3" />
              </>
            ) : (
              <>
                <span>Tampilkan</span>
                <ChevronDown className="w-3 h-3" />
              </>
            )}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="p-3 sm:p-4 bg-white">
          {!geometry || points.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Belum ada data penerimaan atau pemakaian batubara untuk ditampilkan pada grafik.
            </div>
          ) : (
            <div className="relative">
              <svg
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                className="w-full h-auto max-h-[250px] select-none overflow-visible"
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
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y2={tick.y}
                      stroke={idx === 0 ? '#cbd5e1' : '#e2e8f0'}
                      strokeWidth={idx === 0 ? 1.25 : 1}
                      strokeDasharray={idx === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={tick.y + 3.5}
                      textAnchor="end"
                      fill="#475569"
                      fontSize="10.5"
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
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y2={geometry.safetyY}
                      stroke="#ef4444"
                      strokeWidth={1.75}
                      strokeDasharray="6 4"
                    />
                    <g transform={`translate(${CHART_WIDTH - PAD_RIGHT - 74}, ${Math.max(PAD_TOP + 2, geometry.safetyY - 19)})`}>
                      <rect
                        width="74"
                        height="16"
                        rx="4"
                        fill="#fee2e2"
                        stroke="#ef4444"
                        strokeWidth="1"
                      />
                      <text
                        x="37"
                        y="11"
                        textAnchor="middle"
                        fill="#991b1b"
                        fontSize="9.5"
                        fontWeight="700"
                        className="font-mono-num"
                      >
                        Min {safetyStockTons.toLocaleString('id-ID')} T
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
                  const showRegularDot =
                    points.length <= 18 || c.point.incomingTons > 0 || c.point.usageTons > 0 || c.idx === points.length - 1;

                  return (
                    <g key={c.point.dateKey}>
                      {(showRegularDot || isActive) && (
                        <circle
                          cx={c.x}
                          cy={c.yStock}
                          r={isActive ? 5.5 : 3.2}
                          fill={c.point.isBelowSafety ? '#dc2626' : '#65a30d'}
                          stroke="#ffffff"
                          strokeWidth={isActive ? 2 : 1.5}
                        />
                      )}
                      {(showRegularDot || isActive) && (
                        <circle
                          cx={c.x}
                          cy={c.yUsage}
                          r={isActive ? 5 : 2.8}
                          fill="#2563eb"
                          stroke="#ffffff"
                          strokeWidth={isActive ? 2 : 1.25}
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
                      textAnchor={
                        c.idx === 0
                          ? 'start'
                          : c.idx === points.length - 1
                            ? 'end'
                            : 'middle'
                      }
                      fill={hoveredIdx === c.idx ? '#0f172a' : '#475569'}
                      fontSize="10.5"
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
                      ? CHART_WIDTH - PAD_RIGHT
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

              {/* Floating Hover Tooltip Card */}
              {activeCoord && (
                <div
                  className="pointer-events-none absolute top-2 z-20 w-56 rounded-xl bg-white border border-slate-200 shadow-lg p-3 text-[11px] text-slate-800"
                  style={{
                    left:
                      activeCoord.x > CHART_WIDTH * 0.58
                        ? `max(8px, calc(${(activeCoord.x / CHART_WIDTH) * 100}% - 240px))`
                        : `min(calc(100% - 232px), calc(${(activeCoord.x / CHART_WIDTH) * 100}% + 14px))`,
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
                  <div className="space-y-1 font-mono-num">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
                        <span className="w-2 h-2 rounded-full bg-lime-600 inline-block" />
                        Saldo Stok
                      </span>
                      <span
                        className={`font-bold ${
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-sans text-slate-600">
                        <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                        Pemakaian
                      </span>
                      <span className="font-bold text-blue-700">
                        {activeCoord.point.usageTons.toLocaleString('id-ID', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Ton
                      </span>
                    </div>
                    {activeCoord.point.incomingTons > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <span className="font-sans text-slate-500">Penerimaan Hari Ini</span>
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
                  </div>
                </div>
              )}

              {/* Subtle Footer Summary Strip */}
              <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <div className="flex flex-wrap items-center gap-3 font-mono-num">
                  <span>
                    Total Masuk Periode:{' '}
                    <strong className="text-slate-900">
                      {totalIncomingInSeriesTons.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      Ton
                    </strong>
                  </span>
                  <span>
                    Total Pemakaian:{' '}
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
                    Arahkan kursor ke titik grafik untuk detail harian
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
