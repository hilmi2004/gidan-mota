import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Layers, PlusCircle } from 'lucide-react';
import { nairaToKobo } from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PriceTag,
  Select,
  Skeleton,
  Tabs,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

interface LotSummary {
  id: string;
  lotNumber: string;
  title: string;
  description: string;
  saleMode: 'lot_fixed_price' | 'lot_offers' | 'auction_linked';
  status: string;
  lotPriceKobo: number | null;
  closesAt: string | null;
  vehiclesCount: number;
  vehicles: Array<{
    lotItemRef: string;
    listing?: {
      _id: string;
      title: string;
      coverPhotoUrl: string;
      condition: string;
      priceKobo: number;
      state: string;
    } | null;
  }>;
  participationCount: number;
  highestOfferKobo: number | null;
  followersCount: number;
  isFollowing: boolean;
}

export const LotsPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);

  const [statusTab, setStatusTab] = useState('public');
  const [lots, setLots] = useState<LotSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Lot Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [myListings, setMyListings] = useState<
    Array<{ id: string; title: string; priceKobo: number; lotItemRef?: string | null }>
  >([]);
  const [lotTitle, setLotTitle] = useState('');
  const [lotDescription, setLotDescription] = useState('');
  const [saleMode, setSaleMode] = useState<'lot_offers' | 'lot_fixed_price'>('lot_offers');
  const [lotPriceNaira, setLotPriceNaira] = useState('');
  const [selectedListingIds, setSelectedListingIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const loadLots = async () => {
    setLoading(true);
    try {
      const query =
        statusTab === 'mine' ? '/lots?mine=true' : `/lots?status=${encodeURIComponent(statusTab)}`;
      const res = await apiRequest<{ items: LotSummary[] }>(query);
      setLots(res.items ?? []);
    } catch {
      setLots([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLots();
  }, [statusTab]);

  const openCreateModal = async () => {
    if (!user) {
      navigate('/auth');
      return;
    }
    setCreateOpen(true);
    try {
      const res = await apiRequest<{
        items: Array<{ id: string; title: string; priceKobo: number; lotItemRef?: string | null }>;
      }>(`/search?sellerId=${user.id}&includeSalvage=true&limit=50`);
      setMyListings((res.items ?? []).filter((x) => !x.lotItemRef));
    } catch {
      setMyListings([]);
    }
  };

  const handleCreateLot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedListingIds.length === 0) {
      pushToast({
        type: 'error',
        title: 'Select at least 1 vehicle',
        message: 'Choose one or more of your active vehicles to bundle into this lot.',
      });
      return;
    }
    setCreating(true);
    try {
      const res = await apiRequest<{ message: string; lot: { _id: string } }>('/lots', {
        method: 'POST',
        body: JSON.stringify({
          title: lotTitle,
          description: lotDescription,
          listingIds: selectedListingIds,
          saleMode,
          ...(lotPriceNaira && Number(lotPriceNaira) > 0
            ? { lotPriceKobo: nairaToKobo(Number(lotPriceNaira)) }
            : {}),
          publishImmediately: true,
        }),
      });
      pushToast({
        type: 'success',
        title: 'Vehicle Lot Created',
        message: res.message,
      });
      setCreateOpen(false);
      navigate(`/lots/${res.lot._id}`);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could Not Create Lot',
        message: err instanceof Error ? err.message : 'Check your lot details.',
      });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-600 mb-1">
            <Layers className="w-4 h-4" />
            Fleet, Dealer & Multi-Vehicle Lot Sales
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-ink">Vehicle Lots & Fleet Bundles</h1>
          <p className="text-sm text-ink-secondary mt-1">
            Explore single and multi-vehicle lots with unique lot references, structured buyer
            participations, and transparent lot status tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/auctions">
            <Button variant="outline">Timed Auctions</Button>
          </Link>
          <Button
            variant="primary"
            leftIcon={<PlusCircle className="w-4 h-4" />}
            onClick={openCreateModal}
          >
            Create Vehicle Lot
          </Button>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: 'public', label: 'All Public Lots' },
          { id: 'active', label: 'Active Lots' },
          { id: 'reserved', label: 'Reserved' },
          { id: 'sold', label: 'Sold / Awarded' },
          ...(user ? [{ id: 'mine', label: 'My Lots' }] : []),
        ]}
        activeTab={statusTab}
        onChange={setStatusTab}
      />

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-80 rounded-card" />
          ))}
        </div>
      ) : lots.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-8 h-8 text-brand-600" />}
          title="No vehicle lots found in this view"
          description="Switch tabs above or create a new single or multi-vehicle lot."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {lots.map((lot) => {
            const cover =
              lot.vehicles[0]?.listing?.coverPhotoUrl ||
              'https://images.unsplash.com/photo-1621007947382-bb3c3994e3fb?w=900&q=80';
            return (
              <Card
                key={lot.id}
                padding="none"
                interactive
                onClick={() => navigate(`/lots/${lot.id}`)}
                className="overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[16/10] bg-elevated">
                  <img src={cover} alt={lot.title} className="w-full h-full object-cover" />
                  <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                    <Badge variant="lot_badge">{lot.lotNumber}</Badge>
                    <Badge variant={lot.status === 'active' ? 'phone_verified' : 'neutral'}>
                      {lot.status.replace(/_/g, ' ').toUpperCase()}
                    </Badge>
                  </div>
                  <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/70 text-white text-xs font-semibold">
                    {lot.vehiclesCount} {lot.vehiclesCount === 1 ? 'Vehicle' : 'Vehicles'}
                  </span>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    {lot.lotPriceKobo ? (
                      <div>
                        <span className="text-[11px] uppercase tracking-wider text-ink-muted block">
                          {lot.saleMode === 'lot_fixed_price' ? 'Fixed Lot Price' : 'Lot Guide Price'}
                        </span>
                        <PriceTag kobo={lot.lotPriceKobo} size="lg" />
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-brand-600">
                        Open for Buyer Lot Offers
                      </span>
                    )}
                    <h3 className="text-base font-bold text-ink mt-1.5 line-clamp-2">
                      {lot.title}
                    </h3>
                    <p className="text-xs text-ink-secondary mt-1 line-clamp-2">
                      {lot.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-line flex items-center justify-between text-xs text-ink-secondary">
                    <span>{lot.participationCount} offer(s) submitted</span>
                    <span className="inline-flex items-center gap-1 font-medium text-brand-600">
                      <Bell className="w-3.5 h-3.5" /> {lot.followersCount} following
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Vehicle Lot Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Vehicle Lot"
        description="Group one or more of your active listings into an official numbered vehicle lot."
      >
        <form onSubmit={handleCreateLot} className="space-y-4">
          <Input
            label="Lot Title"
            required
            value={lotTitle}
            onChange={(e) => setLotTitle(e.target.value)}
            placeholder="e.g. Lekki Corporate Fleet Lot (3 Vehicles)"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Purchasing / Sale Mode"
              value={saleMode}
              onChange={(e) => setSaleMode(e.target.value as typeof saleMode)}
              options={[
                { value: 'lot_offers', label: 'Lot Offers / Participations' },
                { value: 'lot_fixed_price', label: 'Fixed Lot Bundle Price' },
              ]}
            />
            <Input
              label="Lot Guide / Bundle Price (NGN)"
              type="number"
              value={lotPriceNaira}
              onChange={(e) => setLotPriceNaira(e.target.value)}
              placeholder="e.g. 28500000"
              leftAddon="₦"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink-secondary">
              Lot Description & Terms
            </label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={lotDescription}
              onChange={(e) => setLotDescription(e.target.value)}
              placeholder="Describe the vehicles included, inspection location, and lot terms..."
              className="w-full rounded-control bg-surface border border-line p-3 text-sm text-ink"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-ink-secondary">
              Select Vehicles to Include ({selectedListingIds.length} selected)
            </label>
            {myListings.length === 0 ? (
              <p className="text-xs text-ink-muted p-3 rounded-control bg-elevated">
                You have no unassigned active listings. Post a vehicle listing first at{' '}
                <Link to="/sell" className="text-brand-600 underline">
                  /sell
                </Link>
                .
              </p>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1.5 border border-line rounded-control p-2.5">
                {myListings.map((car) => {
                  const checked = selectedListingIds.includes(car.id);
                  return (
                    <label
                      key={car.id}
                      className="flex items-center justify-between gap-2 p-2 rounded hover:bg-elevated cursor-pointer text-xs"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedListingIds((prev) =>
                              checked ? prev.filter((x) => x !== car.id) : [...prev, car.id],
                            )
                          }
                        />
                        <span className="font-medium text-ink">{car.title}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={creating}>
              Create Lot
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
