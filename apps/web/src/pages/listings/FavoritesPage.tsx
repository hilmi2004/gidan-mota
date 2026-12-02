import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Heart, Trash2, TrendingDown } from 'lucide-react';
import { formatKobo } from '@autodey/shared';
import { Badge, Button, Card, EmptyState, PriceTag, Skeleton, useToast } from '../../components/ui';
import { ListingCard, type ListingSummaryItem } from '../../components/listings/ListingCards';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

export const FavoritesPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);
  const [items, setItems] = useState<ListingSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadFavorites = () => {
    setLoading(true);
    apiRequest<{ items: ListingSummaryItem[] }>('/favorites')
      .then((res) => setItems(res.items ?? []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    loadFavorites();
  }, [user, navigate]);

  const handleExplicitRemove = async (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    try {
      await apiRequest(`/favorites/${id}`, { method: 'DELETE' });
      pushToast({ type: 'info', title: 'Removed from Saved Vehicles' });
    } catch {
      loadFavorites();
    }
  };

  const availableItems = items.filter(
    (i) => !i.availabilityStatus || i.availabilityStatus === 'available',
  );
  const unavailableItems = items.filter(
    (i) => i.availabilityStatus && i.availabilityStatus !== 'available',
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-ink">Favourites & Saved Vehicles</h1>
          <p className="text-sm text-ink-secondary mt-1">
            Vehicles saved to your account across devices, with automatic price-drop and
            availability tracking.
          </p>
        </div>
        {availableItems.length >= 2 && (
          <Link
            to={`/compare?ids=${availableItems
              .slice(0, 4)
              .map((i) => i.id)
              .join(',')}`}
          >
            <Button variant="secondary" size="sm">
              Compare Saved Vehicles
            </Button>
          </Link>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="aspect-[4/3] w-full rounded-card" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Heart className="w-6 h-6" />}
          title="No saved vehicles yet"
          description="Tap the heart icon on any vehicle card or detail page to save it to your favourites list."
          actionLabel="Explore Verified Cars"
          onAction={() => navigate('/search')}
        />
      ) : (
        <div className="space-y-8">
          {availableItems.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {availableItems.map((item) => (
                <div key={item.id} className="space-y-1.5">
                  {item.priceDroppedByKobo && item.priceDroppedByKobo > 0 ? (
                    <div className="px-3 py-1 rounded-control bg-emerald-500/15 border border-brand-500/30 text-xs font-semibold text-brand-700 dark:text-brand-500 flex items-center gap-1.5">
                      <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Price dropped by {formatKobo(item.priceDroppedByKobo, { compact: true })}!
                      </span>
                    </div>
                  ) : null}
                  <ListingCard
                    item={item}
                    onFavoriteToggled={(id, fav) => {
                      if (!fav) {
                        setItems((prev) => prev.filter((i) => i.id !== id));
                      }
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Sold, Reserved, or Unavailable Saved Vehicles */}
          {unavailableItems.length > 0 && (
            <section className="space-y-4 pt-6 border-t border-line">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold text-ink">
                  Previously Saved — Sold, Reserved, or Unavailable ({unavailableItems.length})
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {unavailableItems.map((item) => (
                  <Card
                    key={item.id}
                    className="flex items-center justify-between gap-4 p-4 opacity-80"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={item.coverPhotoUrl}
                        alt={item.title}
                        className="w-20 h-16 rounded-control object-cover grayscale shrink-0"
                      />
                      <div className="min-w-0 space-y-1">
                        <Badge
                          variant={item.availabilityStatus === 'reserved' ? 'urgent' : 'neutral'}
                        >
                          {item.availabilityStatus === 'sold'
                            ? 'SOLD'
                            : item.availabilityStatus === 'reserved'
                              ? 'RESERVED'
                              : 'UNAVAILABLE'}
                        </Badge>
                        <p className="text-sm font-semibold text-ink truncate">{item.title}</p>
                        <PriceTag kobo={item.priceKobo} size="sm" />
                      </div>
                    </div>

                    <Button
                      variant="ghost"
                      size="sm"
                      leftIcon={<Trash2 className="w-4 h-4" />}
                      onClick={() => handleExplicitRemove(item.id)}
                    >
                      Remove
                    </Button>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
