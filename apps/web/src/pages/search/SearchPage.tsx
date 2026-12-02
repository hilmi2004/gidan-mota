import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BellPlus,
  CarFront,
  Compass,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import {
  BODY_TYPE_CATALOG,
  NIGERIA_STATES_LGAS,
  VEHICLE_CATALOG,
  VEHICLE_PREFERENCE_CATALOG,
  formatKobo,
  nairaToKobo,
} from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Tabs,
  useToast,
} from '../../components/ui';
import {
  AuctionCard,
  ListingCard,
  type ListingSummaryItem,
} from '../../components/listings/ListingCards';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

type SearchMode = 'browse' | 'smart_budget' | 'salvage';

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);
  const compareIds = useAppStore((s) => s.compareIds);
  const setServerClockOffset = useAppStore((s) => s.setServerClockOffset);

  const initialMode: SearchMode =
    searchParams.get('salvageOnly') === 'true'
      ? 'salvage'
      : searchParams.get('mode') === 'smart_budget'
        ? 'smart_budget'
        : 'browse';

  const [mode, setMode] = useState<SearchMode>(initialMode);
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [make, setMake] = useState(searchParams.get('make') || 'All');
  const [model, setModel] = useState(searchParams.get('model') || 'All');
  const [stateName, setStateName] = useState(searchParams.get('state') || 'All');
  const [condition, setCondition] = useState(searchParams.get('condition') || 'all');

  // Multi-select body types & preferences (Module 2.2 & 2.3)
  const initialBodyTypes = (searchParams.get('bodyTypes') || searchParams.get('bodyType') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'all');
  const [selectedBodyTypes, setSelectedBodyTypes] = useState<string[]>(initialBodyTypes);

  const initialPrefs = (searchParams.get('preferences') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const [selectedPrefs, setSelectedPrefs] = useState<string[]>(initialPrefs);

  const [transmission, setTransmission] = useState(searchParams.get('transmission') || 'all');
  const [fuelType, setFuelType] = useState(searchParams.get('fuelType') || 'all');
  const [minPriceNaira, setMinPriceNaira] = useState(searchParams.get('minPrice') || '');
  const [maxPriceNaira, setMaxPriceNaira] = useState(searchParams.get('maxPrice') || '');
  const [yearMin, setYearMin] = useState(searchParams.get('yearMin') || '');
  const [yearMax, setYearMax] = useState(searchParams.get('yearMax') || '');
  const [includeNearbyAlternatives, setIncludeNearbyAlternatives] = useState(
    searchParams.get('includeNearbyAlternatives') === 'true',
  );

  const [vinChecked, setVinChecked] = useState(searchParams.get('vinChecked') === 'true');
  const [customsReviewed, setCustomsReviewed] = useState(
    searchParams.get('customsReviewed') === 'true',
  );
  const [verifiedSeller, setVerifiedSeller] = useState(
    searchParams.get('verifiedSeller') === 'true',
  );
  const [auctionOnly, setAuctionOnly] = useState(searchParams.get('auctionOnly') === 'true');
  const [sort, setSort] = useState(searchParams.get('sort') || 'newest');

  const [items, setItems] = useState<ListingSummaryItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const selectedCatalog = VEHICLE_CATALOG.find((v) => v.make === make);
  const availableModels = selectedCatalog ? selectedCatalog.models : [];

  const toggleBodyType = (bt: string) => {
    setSelectedBodyTypes((prev) =>
      prev.includes(bt) ? prev.filter((x) => x !== bt) : [...prev, bt],
    );
  };

  const togglePreference = (pref: string) => {
    setSelectedPrefs((prev) =>
      prev.includes(pref) ? prev.filter((x) => x !== pref) : [...prev, pref],
    );
  };

  const syncUrlAndFetch = async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (mode === 'smart_budget') params.set('mode', 'smart_budget');
    if (mode === 'salvage') params.set('salvageOnly', 'true');
    if (q.trim()) params.set('q', q.trim());
    if (make !== 'All') params.set('make', make);
    if (model !== 'All') params.set('model', model);
    if (stateName !== 'All') params.set('state', stateName);
    if (condition !== 'all') params.set('condition', condition);
    if (selectedBodyTypes.length > 0) params.set('bodyTypes', selectedBodyTypes.join(','));
    if (selectedPrefs.length > 0) params.set('preferences', selectedPrefs.join(','));
    if (transmission !== 'all') params.set('transmission', transmission);
    if (fuelType !== 'all') params.set('fuelType', fuelType);
    if (minPriceNaira && Number(minPriceNaira) > 0) params.set('minPrice', minPriceNaira);
    if (maxPriceNaira && Number(maxPriceNaira) > 0) params.set('maxPrice', maxPriceNaira);
    if (yearMin) params.set('yearMin', yearMin);
    if (yearMax) params.set('yearMax', yearMax);
    if (includeNearbyAlternatives) params.set('includeNearbyAlternatives', 'true');
    if (vinChecked) params.set('vinChecked', 'true');
    if (customsReviewed) params.set('customsReviewed', 'true');
    if (verifiedSeller) params.set('verifiedSeller', 'true');
    if (auctionOnly) params.set('auctionOnly', 'true');
    if (sort !== 'newest') params.set('sort', sort);

    setSearchParams(params, { replace: true });

    try {
      if (mode === 'smart_budget') {
        const recParams = new URLSearchParams();
        if (minPriceNaira && Number(minPriceNaira) > 0) {
          recParams.set('minBudgetKobo', String(nairaToKobo(Number(minPriceNaira))));
        }
        if (maxPriceNaira && Number(maxPriceNaira) > 0) {
          recParams.set('maxBudgetKobo', String(nairaToKobo(Number(maxPriceNaira))));
        }
        if (selectedBodyTypes.length > 0) {
          recParams.set('bodyTypes', selectedBodyTypes.join(','));
        }
        if (selectedPrefs.length > 0) {
          recParams.set('preferences', selectedPrefs.join(','));
        }
        if (transmission !== 'all') recParams.set('transmission', transmission);
        if (fuelType !== 'all') recParams.set('fuelType', fuelType);
        if (condition !== 'all') recParams.set('condition', condition);
        if (stateName !== 'All') recParams.set('state', stateName);
        if (yearMin) recParams.set('yearMin', yearMin);
        if (yearMax) recParams.set('yearMax', yearMax);
        if (includeNearbyAlternatives) recParams.set('includeNearbyAlternatives', 'true');
        recParams.set('limit', '40');

        const res = await apiRequest<{
          recommendations: ListingSummaryItem[];
          totalMatched: number;
          serverTimeMs: number;
        }>(`/discovery/recommendations?${recParams.toString()}`);

        setItems(res.recommendations ?? []);
        setTotalCount(res.totalMatched ?? 0);
        if (res.serverTimeMs) setServerClockOffset(res.serverTimeMs);
      } else {
        const apiParams = new URLSearchParams(params);
        apiParams.delete('mode');
        if (minPriceNaira && Number(minPriceNaira) > 0) {
          apiParams.delete('minPrice');
          apiParams.set('priceMinKobo', String(nairaToKobo(Number(minPriceNaira))));
        }
        if (maxPriceNaira && Number(maxPriceNaira) > 0) {
          apiParams.delete('maxPrice');
          apiParams.set('priceMaxKobo', String(nairaToKobo(Number(maxPriceNaira))));
        }
        apiParams.set('limit', '40');

        const res = await apiRequest<{
          items: ListingSummaryItem[];
          totalCount: number;
          serverTimeMs: number;
        }>(`/search?${apiParams.toString()}`);
        setItems(res.items ?? []);
        setTotalCount(res.totalCount ?? 0);
        if (res.serverTimeMs) setServerClockOffset(res.serverTimeMs);
      }
    } catch {
      setItems([]);
      setTotalCount(0);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void syncUrlAndFetch();
  }, [
    mode,
    make,
    model,
    stateName,
    condition,
    selectedBodyTypes.join(','),
    selectedPrefs.join(','),
    transmission,
    fuelType,
    minPriceNaira,
    maxPriceNaira,
    yearMin,
    yearMax,
    includeNearbyAlternatives,
    vinChecked,
    customsReviewed,
    verifiedSeller,
    auctionOnly,
    sort,
  ]);

  const handleResetFilters = () => {
    setQ('');
    setMake('All');
    setModel('All');
    setStateName('All');
    setCondition('all');
    setSelectedBodyTypes([]);
    setSelectedPrefs([]);
    setTransmission('all');
    setFuelType('all');
    setMinPriceNaira('');
    setMaxPriceNaira('');
    setYearMin('');
    setYearMax('');
    setIncludeNearbyAlternatives(false);
    setVinChecked(false);
    setCustomsReviewed(false);
    setVerifiedSeller(false);
    setAuctionOnly(false);
    setSort('newest');
  };

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6">
      {/* Discovery Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Tabs
          tabs={[
            { id: 'browse', label: 'Roadworthy Inventory' },
            { id: 'smart_budget', label: 'Smart Budget Finder' },
            { id: 'salvage', label: 'Salvage, Accident & Parts' },
          ]}
          activeTab={mode}
          onChange={(next) => {
            const nextMode = next as SearchMode;
            setMode(nextMode);
            if (nextMode !== 'salvage' && ['accident_damaged', 'salvage', 'scrap_parts_only'].includes(condition)) {
              setCondition('all');
            }
          }}
        />

        <Link to="/verify" className="text-xs font-semibold text-brand-600 hover:underline">
          Check a 17-Digit VIN Before Buying →
        </Link>
      </div>

      {/* Salvage Category Warning Banner */}
      {mode === 'salvage' && (
        <Card className="bg-red-500/10 border-red-500/35 flex items-start gap-3 p-4">
          <AlertTriangle className="w-5 h-5 text-signal-danger shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <p className="font-bold text-ink text-sm">
              Salvage, Accident-Damaged & Spare Parts Marketplace
            </p>
            <p className="text-ink-secondary">
              Vehicles in this section have declared structural/mechanical damage or are listed
              strictly for dismantling, spare parts, or specialist restoration. They are isolated
              from standard roadworthy vehicle searches.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Chip
                label="All Salvage & Parts"
                active={condition === 'all'}
                onClick={() => setCondition('all')}
              />
              <Chip
                label="Accident-Damaged"
                active={condition === 'accident_damaged'}
                onClick={() =>
                  setCondition(condition === 'accident_damaged' ? 'all' : 'accident_damaged')
                }
              />
              <Chip
                label="Salvage Only"
                active={condition === 'salvage'}
                onClick={() => setCondition(condition === 'salvage' ? 'all' : 'salvage')}
              />
              <Chip
                label="Scrap / Parts Only"
                active={condition === 'scrap_parts_only'}
                onClick={() =>
                  setCondition(condition === 'scrap_parts_only' ? 'all' : 'scrap_parts_only')
                }
              />
            </div>
          </div>
        </Card>
      )}

      {/* SMART BUDGET FINDER PANEL (MODULE 2) */}
      {mode === 'smart_budget' ? (
        <Card padding="lg" className="space-y-5 border-brand-500/35">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-600">
              <Compass className="w-4 h-4" />
              Intelligent Budget-Based Car Discovery
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink">
              Enter your budget & vehicle lifestyle — we’ll rank the best matches
            </h1>
            <p className="text-xs text-ink-secondary">
              Know your budget (e.g. ₦60,000,000) but unsure whether to pick an SUV, Saloon,
              Hatchback, or Crossover? Narrow down your preferences step by step.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Input
              label="Minimum Budget (NGN)"
              type="number"
              value={minPriceNaira}
              onChange={(e) => setMinPriceNaira(e.target.value)}
              placeholder="e.g. 10000000"
              leftAddon="₦"
              tabular
            />
            <Input
              label="Maximum Budget Ceiling (NGN)"
              type="number"
              value={maxPriceNaira}
              onChange={(e) => setMaxPriceNaira(e.target.value)}
              placeholder="e.g. 60000000"
              leftAddon="₦"
              tabular
            />
            <Select
              label="Transmission"
              value={transmission}
              onChange={(e) => setTransmission(e.target.value)}
              options={[
                { value: 'all', label: 'Any Transmission' },
                { value: 'automatic', label: 'Automatic' },
                { value: 'manual', label: 'Manual' },
                { value: 'cvt', label: 'CVT' },
              ]}
            />
            <Select
              label="Fuel Type"
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              options={[
                { value: 'all', label: 'Any Fuel Type' },
                { value: 'petrol', label: 'Petrol' },
                { value: 'diesel', label: 'Diesel' },
                { value: 'hybrid', label: 'Hybrid' },
                { value: 'electric', label: 'Electric' },
              ]}
            />
          </div>

          {/* Quick Budget Presets */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-ink-muted font-medium">Quick Budget:</span>
            {[10_000_000, 20_000_000, 35_000_000, 60_000_000].map((amt) => (
              <Chip
                key={amt}
                label={`Up to ${formatKobo(nairaToKobo(amt), { compact: true })}`}
                active={Number(maxPriceNaira) === amt}
                onClick={() => setMaxPriceNaira(String(amt))}
              />
            ))}
          </div>

          {/* Multi-Select Body Types */}
          <div className="space-y-2 pt-2 border-t border-line">
            <label className="block text-xs font-semibold text-ink">
              1. Body Classifications (Select one or multiple)
            </label>
            <div className="flex flex-wrap gap-2">
              {BODY_TYPE_CATALOG.slice(0, 8).map((bt) => (
                <Chip
                  key={bt.id}
                  label={bt.label}
                  active={selectedBodyTypes.includes(bt.id)}
                  onClick={() => toggleBodyType(bt.id)}
                />
              ))}
            </div>
          </div>

          {/* Structured Vehicle Preferences */}
          <div className="space-y-2 pt-2 border-t border-line">
            <label className="block text-xs font-semibold text-ink">
              2. Vehicle Character & Driving Preference
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {VEHICLE_PREFERENCE_CATALOG.map((pref) => {
                const active = selectedPrefs.includes(pref.id);
                return (
                  <button
                    key={pref.id}
                    type="button"
                    onClick={() => togglePreference(pref.id)}
                    className={`p-3 rounded-control border text-left transition-all ${
                      active
                        ? 'bg-brand-600/10 border-brand-600 ring-1 ring-brand-600'
                        : 'bg-surface border-line hover:border-brand-500/50'
                    }`}
                  >
                    <span className="text-xs font-bold text-ink block">{pref.label}</span>
                    <span className="text-[11px] text-ink-secondary mt-0.5 line-clamp-2 block">
                      {pref.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Strict Budget vs Nearby Alternatives Toggle */}
          <div className="pt-2 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={includeNearbyAlternatives}
                onChange={(e) => setIncludeNearbyAlternatives(e.target.checked)}
                className="rounded border-line text-brand-600 focus:ring-brand-500"
              />
              <span>
                Include nearby alternatives (up to +15% above maximum budget ceiling)
              </span>
            </label>

            <Button variant="ghost" size="sm" onClick={handleResetFilters}>
              <RotateCcw className="w-3.5 h-3.5 mr-1" /> Reset Discovery
            </Button>
          </div>
        </Card>
      ) : (
        /* STANDARD SEARCH & FILTER BAR */
        <Card padding="md" className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void syncUrlAndFetch();
            }}
            className="space-y-3"
          >
            <div>
              <Input
                label="Search Make, Model, Nickname or Location"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder='Try "Benz C300", "Camry Muscle", "Tokunbo Hilux", or "Lekki"...'
                leftAddon={<Search className="w-4 h-4" />}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
              <Select
                label="Make"
                value={make}
                onChange={(e) => {
                  setMake(e.target.value);
                  setModel('All');
                }}
                options={[
                  { value: 'All', label: 'All Makes' },
                  ...VEHICLE_CATALOG.map((v) => ({ value: v.make, label: v.make })),
                ]}
              />

              <Select
                label="State"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                options={[
                  { value: 'All', label: 'All Nigeria' },
                  ...Object.keys(NIGERIA_STATES_LGAS).map((s) => ({ value: s, label: s })),
                ]}
              />

              <Select
                label="Sort By"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                options={[
                  { value: 'newest', label: 'Newest First' },
                  { value: 'price_asc', label: 'Price: Low to High' },
                  { value: 'price_desc', label: 'Price: High to Low' },
                  { value: 'mileage_asc', label: 'Lowest Mileage' },
                  { value: 'year_desc', label: 'Newest Year' },
                  { value: 'ending_soonest', label: 'Auctions Ending Soon' },
                ]}
              />

              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-2">
                <Button type="submit" variant="primary" className="flex-1">
                  Search
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  leftIcon={<SlidersHorizontal className="w-4 h-4" />}
                  onClick={() => setMobileFilterOpen(true)}
                >
                  More Filters
                </Button>
              </div>
            </div>
          </form>

          {/* Body Style & Preference Quick Chips */}
          <div className="pt-3 border-t border-line space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mr-1">
                Body:
              </span>
              {['suv', 'sedan', 'hatchback', 'crossover', 'pickup', 'coupe', 'minivan'].map(
                (bt) => {
                  const label = BODY_TYPE_CATALOG.find((b) => b.id === bt)?.label || bt;
                  return (
                    <Chip
                      key={bt}
                      label={label}
                      active={selectedBodyTypes.includes(bt)}
                      onClick={() => toggleBodyType(bt)}
                    />
                  );
                },
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mr-1">
                  Style & Trust:
                </span>
                {VEHICLE_PREFERENCE_CATALOG.map((p) => (
                  <Chip
                    key={p.id}
                    label={p.label.split(' ')[0]!}
                    active={selectedPrefs.includes(p.id)}
                    onClick={() => togglePreference(p.id)}
                  />
                ))}
                {mode !== 'salvage' && (
                  <>
                    <Chip
                      label="Foreign Used"
                      active={condition === 'foreign_used'}
                      onClick={() =>
                        setCondition(condition === 'foreign_used' ? 'all' : 'foreign_used')
                      }
                    />
                    <Chip
                      label="Nigerian Used"
                      active={condition === 'nigerian_used'}
                      onClick={() =>
                        setCondition(condition === 'nigerian_used' ? 'all' : 'nigerian_used')
                      }
                    />
                  </>
                )}
                <Chip
                  label="VIN Checked"
                  active={vinChecked}
                  onClick={() => setVinChecked(!vinChecked)}
                />
              </div>

              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs font-medium text-ink-secondary hover:text-ink inline-flex items-center gap-1 py-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset all</span>
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Results Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium text-ink-secondary">
            Showing <strong className="text-ink tabular-nums">{totalCount}</strong>{' '}
            {mode === 'salvage'
              ? 'salvage & spare-parts listings'
              : mode === 'smart_budget'
                ? 'relevance-ranked recommendations'
                : 'verified vehicles'}
          </p>
          {mode === 'salvage' && <Badge variant="salvage_warning">Salvage View</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<BellPlus className="w-4 h-4" />}
            onClick={async () => {
              if (!user) {
                navigate('/auth');
                return;
              }
              try {
                const alertName = [
                  make !== 'All' ? make : selectedPrefs.length ? selectedPrefs.join('/') : 'Vehicles',
                  selectedBodyTypes.length ? selectedBodyTypes.join('/') : '',
                  stateName !== 'All' ? `in ${stateName}` : 'Nigeria',
                ]
                  .filter(Boolean)
                  .join(' ');
                await apiRequest('/saved-searches', {
                  method: 'POST',
                  body: JSON.stringify({
                    name: alertName,
                    filters: {
                      ...(q.trim() ? { q: q.trim() } : {}),
                      ...(make !== 'All' ? { make } : {}),
                      ...(model !== 'All' ? { model } : {}),
                      ...(stateName !== 'All' ? { state: stateName } : {}),
                      ...(condition !== 'all' ? { condition } : {}),
                      ...(selectedBodyTypes.length > 0 ? { bodyTypes: selectedBodyTypes } : {}),
                      ...(selectedPrefs.length > 0 ? { preferences: selectedPrefs } : {}),
                      ...(mode === 'salvage' ? { salvageOnly: true } : {}),
                      ...(minPriceNaira && Number(minPriceNaira) > 0
                        ? { minPriceKobo: nairaToKobo(Number(minPriceNaira)) }
                        : {}),
                      ...(maxPriceNaira && Number(maxPriceNaira) > 0
                        ? { maxPriceKobo: nairaToKobo(Number(maxPriceNaira)) }
                        : {}),
                      ...(auctionOnly ? { auctionOnly: true } : {}),
                    },
                  }),
                });
                pushToast({
                  type: 'success',
                  title: 'Saved Search Alert Created',
                  message: `We will notify you when matching "${alertName}" vehicles are listed.`,
                });
              } catch (err) {
                pushToast({
                  type: 'error',
                  title: 'Could Not Save Search',
                  message: err instanceof Error ? err.message : 'Try again.',
                });
              }
            }}
          >
            Save Search Alert
          </Button>

          <Link
            to={
              compareIds.length > 0
                ? `/compare?ids=${compareIds.join(',')}`
                : items.length >= 2
                  ? `/compare?ids=${items
                      .slice(0, 3)
                      .map((i) => i.id)
                      .join(',')}`
                  : '/compare'
            }
          >
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<ArrowLeftRight className="w-4 h-4" />}
            >
              Compare ({compareIds.length > 0 ? `${compareIds.length}/4` : 'Side-by-Side'})
            </Button>
          </Link>
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Card key={idx} padding="none" className="overflow-hidden space-y-3 pb-4">
              <Skeleton className="aspect-[4/3] w-full rounded-none" />
              <div className="px-4 space-y-2">
                <Skeleton className="h-6 w-1/2" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </Card>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={mode === 'salvage' ? <Wrench className="w-6 h-6" /> : <CarFront className="w-6 h-6" />}
          title="No matching vehicles found"
          description={
            mode === 'smart_budget' && !includeNearbyAlternatives && maxPriceNaira
              ? 'No vehicles matched strictly within your maximum budget. Try enabling "Include nearby alternatives" or widening your body/preference filters.'
              : 'Try broadening your budget range, switching state to All Nigeria, or clearing a filter chip.'
          }
          actionLabel="Reset All Filters"
          onAction={handleResetFilters}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {items.map((item) =>
            item.isAuction && item.auction ? (
              <AuctionCard key={item.id} item={item} />
            ) : (
              <ListingCard key={item.id} item={item} />
            ),
          )}
        </div>
      )}

      {/* Advanced Filter Modal */}
      <Modal
        open={mobileFilterOpen}
        onClose={() => setMobileFilterOpen(false)}
        title="Advanced Vehicle Filters"
        description="Filter by model, budget range, year, fuel type, and transmission."
        footer={
          <div className="flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={handleResetFilters}>
              Clear All
            </Button>
            <Button variant="primary" onClick={() => setMobileFilterOpen(false)}>
              Show {totalCount} Vehicles
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {availableModels.length > 0 && (
            <Select
              label="Model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              options={[
                { value: 'All', label: `All ${make} Models` },
                ...availableModels.map((m) => ({ value: m, label: m })),
              ]}
            />
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Min Price (NGN)"
              type="number"
              value={minPriceNaira}
              onChange={(e) => setMinPriceNaira(e.target.value)}
              placeholder="e.g. 5000000"
              leftAddon="₦"
            />
            <Input
              label="Max Budget (NGN)"
              type="number"
              value={maxPriceNaira}
              onChange={(e) => setMaxPriceNaira(e.target.value)}
              placeholder="e.g. 60000000"
              leftAddon="₦"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Min Year"
              type="number"
              value={yearMin}
              onChange={(e) => setYearMin(e.target.value)}
              placeholder="2014"
            />
            <Input
              label="Max Year"
              type="number"
              value={yearMax}
              onChange={(e) => setYearMax(e.target.value)}
              placeholder="2026"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Transmission"
              value={transmission}
              onChange={(e) => setTransmission(e.target.value)}
              options={[
                { value: 'all', label: 'Any Transmission' },
                { value: 'automatic', label: 'Automatic' },
                { value: 'manual', label: 'Manual' },
                { value: 'cvt', label: 'CVT' },
              ]}
            />
            <Select
              label="Fuel Type"
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              options={[
                { value: 'all', label: 'Any Fuel Type' },
                { value: 'petrol', label: 'Petrol' },
                { value: 'diesel', label: 'Diesel' },
                { value: 'hybrid', label: 'Hybrid' },
                { value: 'electric', label: 'Electric' },
              ]}
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={includeNearbyAlternatives}
              onChange={(e) => setIncludeNearbyAlternatives(e.target.checked)}
            />
            <span>Include nearby alternatives (+15% above max budget)</span>
          </label>
        </div>
      </Modal>
    </div>
  );
};
