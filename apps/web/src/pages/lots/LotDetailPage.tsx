import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bell, CheckCircle2, Clock, Layers, Send, ShieldCheck } from 'lucide-react';
import { formatKobo, nairaToKobo } from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PriceTag,
  Select,
  Skeleton,
  useToast,
} from '../../components/ui';
import { formatConditionLabel } from '../../components/listings/ListingCards';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

interface LotDetailResponse {
  lot: {
    id: string;
    lotNumber: string;
    title: string;
    description: string;
    saleMode: string;
    status: string;
    lotPriceKobo: number | null;
    closesAt: string | null;
    awardedAmountKobo: number | null;
    followersCount: number;
    isFollowing: boolean;
    seller?: {
      _id: string;
      displayName: string;
      state?: string;
      lga?: string;
    } | null;
    vehicles: Array<{
      lotItemRef: string;
      listing?: {
        _id: string;
        title: string;
        slug: string;
        year: number;
        make: string;
        model: string;
        condition: string;
        mileageKm: number;
        transmission: string;
        priceKobo: number;
        coverPhotoUrl: string;
        state: string;
        lga: string;
        status: string;
      } | null;
    }>;
    history: Array<{
      event: string;
      statusFrom?: string;
      statusTo?: string;
      notes?: string;
      timestamp: string;
    }>;
  };
  participations: Array<{
    id: string;
    type: string;
    amountKobo: number;
    status: string;
    participantName: string;
    isOwn: boolean;
    message?: string;
    createdAt: string;
  }>;
  canManage: boolean;
}

export const LotDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);

  const [data, setData] = useState<LotDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offerNaira, setOfferNaira] = useState('');
  const [offerMessage, setOfferMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [nextStatus, setNextStatus] = useState('active');

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await apiRequest<LotDetailResponse>(`/lots/${id}`);
      setData(res);
      setNextStatus(res.lot.status);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [id]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-8 space-y-4">
        <Skeleton className="h-44 w-full rounded-card" />
        <Skeleton className="h-72 w-full rounded-card" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          icon={<Layers className="w-6 h-6" />}
          title="Vehicle lot not found"
          description="This lot may have been removed."
          actionLabel="View All Vehicle Lots"
          onAction={() => navigate('/lots')}
        />
      </div>
    );
  }

  const { lot, participations, canManage } = data;

  const handleToggleFollow = async () => {
    if (!user) {
      navigate('/auth');
      return;
    }
    try {
      const res = await apiRequest<{ following: boolean; followersCount: number }>(
        `/lots/${lot.id}/follow`,
        { method: 'POST' },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              lot: {
                ...prev.lot,
                isFollowing: res.following,
                followersCount: res.followersCount,
              },
            }
          : null,
      );
      pushToast({
        type: 'success',
        title: res.following ? 'Following Lot Updates' : 'Unfollowed Lot',
        message: res.following
          ? 'You will receive alerts when this lot updates or approaches closing.'
          : undefined,
      });
    } catch {
      // ignore
    }
  };

  const handleParticipate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/auth');
      return;
    }
    if (!offerNaira || Number(offerNaira) <= 0) return;

    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>(`/lots/${lot.id}/participate`, {
        method: 'POST',
        body: JSON.stringify({
          type: lot.saleMode === 'lot_fixed_price' ? 'buy_request' : 'offer',
          amountKobo: nairaToKobo(Number(offerNaira)),
          message: offerMessage || undefined,
        }),
      });
      pushToast({ type: 'success', title: 'Lot Offer Submitted', message: res.message });
      setOfferNaira('');
      setOfferMessage('');
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could Not Submit',
        message: err instanceof Error ? err.message : 'Unable to submit offer.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async () => {
    try {
      const res = await apiRequest<{ message: string }>(`/lots/${lot.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast({ type: 'success', title: 'Lot Updated', message: res.message });
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Status Update Failed',
        message: err instanceof Error ? err.message : 'Unable to update lot status.',
      });
    }
  };

  const handleRespondParticipation = async (partId: string, action: 'accept' | 'reject') => {
    try {
      const res = await apiRequest<{ message: string }>(
        `/lots/${lot.id}/participations/${partId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ action, markLotAs: 'sold' }),
        },
      );
      pushToast({ type: 'success', title: 'Updated', message: res.message });
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Action Failed',
        message: err instanceof Error ? err.message : 'Unable to respond.',
      });
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="lot_badge">{lot.lotNumber}</Badge>
            <Badge variant={lot.status === 'active' ? 'phone_verified' : 'neutral'}>
              {lot.status.replace(/_/g, ' ').toUpperCase()}
            </Badge>
            {lot.closesAt && (
              <span className="text-xs text-ink-secondary inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Closes{' '}
                {new Date(lot.closesAt).toLocaleString('en-NG')}
              </span>
            )}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-ink">{lot.title}</h1>
          <p className="text-sm text-ink-secondary max-w-3xl">{lot.description}</p>
        </div>

        <Button
          variant={lot.isFollowing ? 'secondary' : 'outline'}
          leftIcon={<Bell className="w-4 h-4 text-brand-600" />}
          onClick={handleToggleFollow}
        >
          {lot.isFollowing ? `Following (${lot.followersCount})` : `Follow Lot (${lot.followersCount})`}
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Vehicles in this Lot */}
        <div className="lg:col-span-2 space-y-5">
          <h2 className="text-lg font-bold text-ink">
            Vehicles Assigned to {lot.lotNumber} ({lot.vehicles.length})
          </h2>
          <div className="space-y-4">
            {lot.vehicles.map((v) => {
              const car = v.listing;
              if (!car) return null;
              return (
                <Card key={v.lotItemRef} className="flex flex-col sm:flex-row gap-4 p-4">
                  <img
                    src={car.coverPhotoUrl}
                    alt={car.title}
                    className="w-full sm:w-44 aspect-[4/3] rounded-control object-cover shrink-0"
                  />
                  <div className="flex-1 flex flex-col justify-between space-y-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-elevated border border-line text-ink">
                          Item Ref: {v.lotItemRef}
                        </span>
                        <Badge variant="neutral">{car.status.toUpperCase()}</Badge>
                      </div>
                      <Link
                        to={`/cars/${car.state.toLowerCase()}/${car.slug}`}
                        className="text-base font-bold text-ink hover:text-brand-600"
                      >
                        {car.title}
                      </Link>
                      <p className="text-xs text-ink-secondary mt-0.5">
                        {formatConditionLabel(car.condition)} • {car.mileageKm.toLocaleString()} km •{' '}
                        {car.transmission.toUpperCase()} • {car.lga}, {car.state}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-line">
                      <PriceTag kobo={car.priceKobo} size="sm" />
                      <Link to={`/cars/${car.state.toLowerCase()}/${car.slug}`}>
                        <Button variant="ghost" size="sm">
                          Inspect Vehicle →
                        </Button>
                      </Link>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Lot Audit & Status History */}
          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-ink">Lot Status & Transaction History</h3>
            <div className="divide-y divide-line text-xs">
              {lot.history.map((h, i) => (
                <div key={i} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-ink">{h.event}</span>
                    {h.notes && <span className="text-ink-secondary ml-2">— {h.notes}</span>}
                  </div>
                  <span className="font-mono text-ink-muted shrink-0">
                    {new Date(h.timestamp).toLocaleDateString('en-NG')}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right Column: Participation & Admin/Seller Controls */}
        <div className="space-y-5">
          <Card padding="lg" className="space-y-4 border-brand-500/30">
            {lot.lotPriceKobo && (
              <div>
                <span className="text-xs text-ink-muted block">
                  {lot.saleMode === 'lot_fixed_price' ? 'Lot Bundle Price' : 'Lot Guide Price'}
                </span>
                <PriceTag kobo={lot.lotPriceKobo} size="xl" />
              </div>
            )}

            {lot.awardedAmountKobo && (
              <div className="p-3 rounded-control bg-emerald-500/10 border border-brand-500/30 text-xs">
                <CheckCircle2 className="w-4 h-4 inline mr-1.5 text-brand-600" />
                Awarded at <strong>{formatKobo(lot.awardedAmountKobo)}</strong>
              </div>
            )}

            {(lot.status === 'active' || lot.status === 'published') && (
              <form onSubmit={handleParticipate} className="space-y-3 pt-2 border-t border-line">
                <Input
                  label="Your Lot Offer Amount (NGN)"
                  type="number"
                  required
                  value={offerNaira}
                  onChange={(e) => setOfferNaira(e.target.value)}
                  leftAddon="₦"
                  placeholder="e.g. 27500000"
                  tabular
                />
                <Input
                  label="Buyer Notes (Optional)"
                  value={offerMessage}
                  onChange={(e) => setOfferMessage(e.target.value)}
                  placeholder="Inspection readiness or payment timeline..."
                />
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  loading={submitting}
                  leftIcon={<Send className="w-4 h-4" />}
                >
                  Submit Lot Participation
                </Button>
              </form>
            )}

            <p className="text-[11px] text-ink-muted flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-brand-600 shrink-0" />
              <span>Seller: {lot.seller?.displayName ?? 'Verified Seller'}</span>
            </p>
          </Card>

          {canManage && (
            <Card className="space-y-3">
              <h3 className="text-sm font-bold text-ink">Lot Management Controls</h3>
              <Select
                label="Transition Lot Status"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value)}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'pending_approval', label: 'Pending Approval' },
                  { value: 'published', label: 'Published' },
                  { value: 'active', label: 'Active' },
                  { value: 'reserved', label: 'Reserved' },
                  { value: 'sold', label: 'Sold / Awarded' },
                  { value: 'closed', label: 'Closed' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
              <Button variant="secondary" size="sm" fullWidth onClick={handleStatusUpdate}>
                Update Lot Status
              </Button>
            </Card>
          )}

          {/* Submitted Participations */}
          <Card className="space-y-3">
            <h3 className="text-sm font-bold text-ink">
              Lot Participations ({participations.length})
            </h3>
            {participations.length === 0 ? (
              <p className="text-xs text-ink-muted">No offers submitted on this lot yet.</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {participations.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 rounded-control bg-elevated border border-line space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">{p.participantName}</span>
                      <span className="font-mono font-bold text-ink">
                        {formatKobo(p.amountKobo)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-ink-muted">
                      <span>Status: {p.status.toUpperCase()}</span>
                      <span>{new Date(p.createdAt).toLocaleDateString('en-NG')}</span>
                    </div>
                    {p.message && <p className="text-ink-secondary italic">"{p.message}"</p>}
                    {canManage && p.status === 'submitted' && (
                      <div className="flex gap-2 pt-1">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleRespondParticipation(p.id, 'accept')}
                        >
                          Accept & Award
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRespondParticipation(p.id, 'reject')}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
