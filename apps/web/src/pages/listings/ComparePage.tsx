import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CheckCircle2,
  MapPin,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { formatKobo } from '@autodey/shared';
import { apiRequest } from '../../lib/api';
import { formatConditionLabel, isSalvageCondition } from '../../components/listings/ListingCards';
import { useAppStore } from '../../stores/useAppStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PriceTag,
  Select,
  Skeleton,
} from '../../components/ui';

interface ComparedVehicle {
  id: string;
  slug: string;
  title: string;
  make: string;
  model: string;
  trim?: string;
  year: number;
  condition: string;
  mileageKm: number;
  transmission: string;
  fuelType: string;
  bodyType: string;
  driveSide: string;
  drivetrain?: string;
  engineSize?: string;
  exteriorColor: string;
  interiorColor: string;
  ownersCount: number;
  accidentHistory: string;
  preferences?: string[];
  customsStatus: string;
  vin?: string;
  state: string;
  lga: string;
  priceKobo: number;
  negotiable: boolean;
  swapAccepted: boolean;
  features: string[];
  coverPhotoUrl: string;
  badges: {
    vinChecked: boolean;
    customsReviewed: boolean;
    inspected: boolean;
  };
  fairPrice: {
    available: boolean;
    comparableCount: number;
    medianPriceKobo: number | null;
    verdict: 'below_market' | 'fair_price' | 'above_market' | 'insufficient_data';
    deltaPercent: number | null;
  };
  seller: {
    id: string;
    displayName: string;
    verification: {
      phoneVerified: boolean;
      idVerified: boolean;
      dealerVerified: boolean;
    };
    ratingAvg: number;
    ratingCount: number;
    responseRatePercent: number;
  } | null;
}

export function ComparePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAppStore((s) => s.user);
  const storeCompareIds = useAppStore((s) => s.compareIds);
  const setCompareIds = useAppStore((s) => s.setCompareIds);

  const urlIds = (searchParams.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);

  const [selectedIds, setSelectedIds] = useState<string[]>(
    urlIds.length > 0 ? urlIds : storeCompareIds,
  );
  const [highlightDiffsOnly, setHighlightDiffsOnly] = useState(false);

  // Sync from server-saved comparison list when logged in and no explicit URL override
  useEffect(() => {
    if (!user || urlIds.length > 0) return;
    apiRequest<{ listingIds: string[] }>('/comparisons/me')
      .then((res) => {
        if (res.listingIds && res.listingIds.length > 0 && selectedIds.length === 0) {
          setSelectedIds(res.listingIds);
          setCompareIds(res.listingIds);
          setSearchParams({ ids: res.listingIds.join(',') }, { replace: true });
        }
      })
      .catch(() => null);
  }, [user]);

  const { data: catalogData } = useQuery({
    queryKey: ['compare-catalog-options'],
    queryFn: () =>
      apiRequest<{
        items: Array<{ id: string; title: string; priceKobo: number; state: string }>;
      }>('/search?limit=40'),
  });

  const { data: compareData, isLoading } = useQuery({
    queryKey: ['compare-vehicles', selectedIds.join(',')],
    queryFn: () =>
      apiRequest<{ vehicles: ComparedVehicle[] }>(
        `/compare?ids=${encodeURIComponent(selectedIds.join(','))}`,
      ),
    enabled: selectedIds.length > 0,
  });

  const vehicles = compareData?.vehicles ?? [];
  const availableOptions = (catalogData?.items ?? []).filter(
    (item) => !selectedIds.includes(item.id),
  );

  const syncSelection = (next: string[]) => {
    setSelectedIds(next);
    setCompareIds(next);
    setSearchParams(next.length > 0 ? { ids: next.join(',') } : {});
    if (user) {
      void apiRequest('/comparisons/me', {
        method: 'PUT',
        body: JSON.stringify({ listingIds: next }),
      }).catch(() => null);
    }
  };

  const handleAddVehicle = (id: string) => {
    if (!id || selectedIds.includes(id) || selectedIds.length >= 4) return;
    syncSelection([...selectedIds, id].slice(0, 4));
  };

  const handleRemoveVehicle = (id: string) => {
    syncSelection(selectedIds.filter((x) => x !== id));
  };

  const rows: Array<{
    label: string;
    getValue: (v: ComparedVehicle) => string;
  }> = [
    { label: 'Make & Model', getValue: (v) => `${v.make} ${v.model}${v.trim ? ` ${v.trim}` : ''}` },
    { label: 'Manufacturing Year', getValue: (v) => String(v.year) },
    { label: 'Asking Price', getValue: (v) => formatKobo(v.priceKobo) },
    { label: 'Mileage', getValue: (v) => `${v.mileageKm.toLocaleString()} km` },
    { label: 'Engine Capacity', getValue: (v) => v.engineSize || 'Standard' },
    { label: 'Transmission', getValue: (v) => v.transmission.toUpperCase() },
    { label: 'Fuel Type', getValue: (v) => v.fuelType.toUpperCase() },
    { label: 'Body Type', getValue: (v) => v.bodyType.toUpperCase() },
    {
      label: 'Drive Configuration',
      getValue: (v) =>
        `${(v.drivetrain || 'FWD').toUpperCase()} • ${v.driveSide === 'lhd' ? 'LHD' : 'RHD'}`,
    },
    { label: 'Vehicle Condition', getValue: (v) => formatConditionLabel(v.condition) },
    {
      label: 'Customs Clearance',
      getValue: (v) =>
        v.badges.customsReviewed ? 'Verified on File' : v.customsStatus.toUpperCase(),
    },
    { label: 'Swap Accepted', getValue: (v) => (v.swapAccepted ? 'Yes' : 'No') },
  ];

  const rowDiffers = (getter: (v: ComparedVehicle) => string): boolean => {
    if (vehicles.length < 2) return true;
    const vals = new Set(vehicles.map((v) => getter(v).toLowerCase()));
    return vals.size > 1;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-600 mb-1">
            <ArrowLeftRight className="w-4 h-4" />
            Side-by-Side Vehicle Comparison
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-ink">
            Compare Up to 4 Vehicles Side by Side
          </h1>
          <p className="text-sm text-ink-secondary mt-1">
            Compare Naira prices, engine capacity, drivetrain, mileage, verification status, and
            equipment differences.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          {vehicles.length >= 2 && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink px-3 py-2.5 rounded-control bg-surface border border-line cursor-pointer">
              <input
                type="checkbox"
                checked={highlightDiffsOnly}
                onChange={(e) => setHighlightDiffsOnly(e.target.checked)}
                className="rounded border-line text-brand-600"
              />
              <span>Highlight Differences Only</span>
            </label>
          )}

          {selectedIds.length < 4 && availableOptions.length > 0 && (
            <div className="w-full sm:w-72">
              <Select
                label={`Add Vehicle (${selectedIds.length}/4)`}
                value=""
                onChange={(e) => handleAddVehicle(e.target.value)}
                options={[
                  { value: '', label: '+ Add vehicle to compare...' },
                  ...availableOptions.map((o) => ({
                    value: o.id,
                    label: `${o.title} (${formatKobo(o.priceKobo)})`,
                  })),
                ]}
              />
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-[540px] rounded-card" />
          ))}
        </div>
      ) : vehicles.length === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight className="w-8 h-8 text-brand-600" />}
          title="No vehicles in your comparison list"
          description="Select vehicles from the dropdown above or tap the compare icon on any vehicle card while browsing."
        />
      ) : (
        <div
          className={`grid grid-cols-1 gap-5 ${
            vehicles.length === 4
              ? 'md:grid-cols-2 xl:grid-cols-4'
              : vehicles.length === 3
                ? 'md:grid-cols-3'
                : 'md:grid-cols-2'
          }`}
        >
          {vehicles.map((v) => (
            <Card key={v.id} padding="none" className="overflow-hidden flex flex-col">
              <div className="relative aspect-[16/10] bg-elevated">
                <img
                  src={v.coverPhotoUrl}
                  alt={v.title}
                  className="w-full h-full object-cover"
                />
                {isSalvageCondition(v.condition) && (
                  <div className="absolute top-2.5 left-2.5">
                    <Badge variant="salvage_warning">SALVAGE</Badge>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleRemoveVehicle(v.id)}
                  aria-label="Remove from comparison"
                  className="absolute top-2.5 right-2.5 p-2 rounded-full bg-black/60 text-white hover:bg-red-600 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-5">
                <div>
                  <PriceTag kobo={v.priceKobo} size="lg" negotiable={v.negotiable} />
                  <Link
                    to={`/cars/${v.state.toLowerCase()}/${v.slug}`}
                    className="block mt-1 font-bold text-base text-ink hover:text-brand-600 line-clamp-2"
                  >
                    {v.title}
                  </Link>
                  <p className="text-xs text-ink-secondary mt-1 inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-brand-600" />
                    {v.lga}, {v.state}
                  </p>
                </div>

                {/* Fair Price Market Insight */}
                <div className="p-3 rounded-control bg-elevated border border-line text-xs space-y-1">
                  <div className="font-semibold text-ink flex items-center justify-between">
                    <span>Fair Price Insight</span>
                    {v.fairPrice.available ? (
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          v.fairPrice.verdict === 'below_market'
                            ? 'text-brand-600'
                            : v.fairPrice.verdict === 'above_market'
                              ? 'text-amber-600'
                              : 'text-sky-600'
                        }`}
                      >
                        {v.fairPrice.verdict === 'below_market' && (
                          <TrendingDown className="w-3.5 h-3.5" />
                        )}
                        {v.fairPrice.verdict === 'above_market' && (
                          <TrendingUp className="w-3.5 h-3.5" />
                        )}
                        {(v.fairPrice.verdict || 'FAIR').replace(/_/g, ' ').toUpperCase()}
                      </span>
                    ) : (
                      <span className="text-ink-muted">Unique Spec</span>
                    )}
                  </div>
                  {v.fairPrice.available && v.fairPrice.medianPriceKobo && (
                    <div className="text-ink-secondary font-mono tabular-nums">
                      Median ({v.fairPrice.comparableCount} cars):{' '}
                      <strong>{formatKobo(v.fairPrice.medianPriceKobo)}</strong>
                    </div>
                  )}
                </div>

                {/* Trust Badges */}
                <div className="flex flex-wrap gap-1.5">
                  {v.badges.vinChecked ? (
                    <Badge variant="vin_checked" />
                  ) : (
                    <Badge variant="neutral">No VIN Badge</Badge>
                  )}
                  {v.badges.customsReviewed ? (
                    <Badge variant="customs_reviewed" />
                  ) : (
                    <Badge variant="neutral">Customs Unverified</Badge>
                  )}
                  {v.badges.inspected && <Badge variant="inspected" />}
                </div>

                {/* Structured Attribute Rows with Difference Highlighting */}
                <div className="divide-y divide-line text-xs">
                  {rows.map((r) => {
                    const isDiff = rowDiffers(r.getValue);
                    if (highlightDiffsOnly && !isDiff) return null;
                    return (
                      <div
                        key={r.label}
                        className={`py-2 px-2 rounded flex justify-between gap-2 ${
                          isDiff && vehicles.length >= 2 ? 'bg-brand-600/5' : ''
                        }`}
                      >
                        <span className="text-ink-muted">{r.label}</span>
                        <span className="font-semibold text-ink text-right">{r.getValue(v)}</span>
                      </div>
                    );
                  })}
                </div>

                {/* Features & Specifications */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block">
                    Features ({v.features.length})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {v.features.slice(0, 6).map((f) => (
                      <span
                        key={f}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-elevated text-[11px] text-ink"
                      >
                        <CheckCircle2 className="w-3 h-3 text-brand-600" /> {f}
                      </span>
                    ))}
                  </div>
                </div>

                <Link to={`/cars/${v.state.toLowerCase()}/${v.slug}`}>
                  <Button variant="primary" fullWidth>
                    View Vehicle Details
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
