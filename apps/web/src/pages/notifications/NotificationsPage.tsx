import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Settings, Trash2, TrendingDown } from 'lucide-react';
import { formatKobo } from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
  Tabs,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  actionUrl?: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationPreferences {
  inApp: boolean;
  email: boolean;
  sms: boolean;
  webPush: boolean;
  priceDrops: boolean;
  savedVehicleUpdates: boolean;
  savedSearchMatches: boolean;
  lotUpdates: boolean;
  offersAndBids: boolean;
  purchaseUpdates: boolean;
}

interface VehicleWatchItem {
  id: string;
  initialPriceKobo: number;
  targetPriceKobo: number | null;
  notifyAnyDrop: boolean;
  notifyOffers: boolean;
  listing?: {
    _id: string;
    title: string;
    slug: string;
    state: string;
    priceKobo: number;
    status: string;
    coverPhotoUrl: string;
  } | null;
}

export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);

  const [tab, setTab] = useState<'feed' | 'watches' | 'settings'>('feed');
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [watches, setWatches] = useState<VehicleWatchItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [notifRes, watchRes, prefRes] = await Promise.all([
        apiRequest<{ unreadCount: number; items: NotificationItem[] }>('/notifications'),
        apiRequest<{ watches: VehicleWatchItem[] }>('/watches'),
        apiRequest<{ preferences: NotificationPreferences }>('/notifications/preferences'),
      ]);
      setItems(notifRes.items ?? []);
      setUnreadCount(notifRes.unreadCount ?? 0);
      setWatches(watchRes.watches ?? []);
      setPrefs(prefRes.preferences);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    void loadAll();
  }, [user]);

  const handleMarkAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    await loadAll();
    pushToast({ type: 'success', title: 'All notifications marked as read' });
  };

  const handleTogglePref = async (key: keyof NotificationPreferences) => {
    if (!prefs) return;
    const nextVal = !prefs[key];
    const optimistic = { ...prefs, [key]: nextVal };
    setPrefs(optimistic);
    try {
      await apiRequest('/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: nextVal }),
      });
      pushToast({ type: 'success', title: 'Alert preference saved' });
    } catch {
      setPrefs(prefs);
    }
  };

  const handleRemoveWatch = async (listingId: string) => {
    setWatches((prev) => prev.filter((w) => w.listing?._id !== listingId));
    try {
      await apiRequest(`/listings/${listingId}/watch-price`, { method: 'DELETE' });
      pushToast({ type: 'info', title: 'Price alert removed' });
    } catch {
      void loadAll();
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Notifications & Price Monitoring</h1>
          <p className="text-xs text-ink-secondary mt-0.5">
            {unreadCount} unread updates across price drops, saved searches, lots, offers, and
            purchases.
          </p>
        </div>
        {unreadCount > 0 && tab === 'feed' && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<CheckCheck className="w-4 h-4" />}
            onClick={handleMarkAllRead}
          >
            Mark All Read
          </Button>
        )}
      </div>

      <Tabs
        tabs={[
          { id: 'feed', label: 'Activity Alerts', badge: unreadCount || undefined },
          { id: 'watches', label: 'Monitored Vehicles', badge: watches.length || undefined },
          { id: 'settings', label: 'Alert Preferences' },
        ]}
        activeTab={tab}
        onChange={(id) => setTab(id as typeof tab)}
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full rounded-card" />
          <Skeleton className="h-20 w-full rounded-card" />
        </div>
      ) : tab === 'feed' ? (
        items.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-6 h-6" />}
            title="No notifications yet"
            description="You’ll receive alerts here when a saved car drops in price, a lot updates, an offer is answered, or a purchase changes status."
          />
        ) : (
          <div className="space-y-2.5">
            {items.map((n) => (
              <Card
                key={n.id}
                interactive={Boolean(n.actionUrl)}
                onClick={async () => {
                  if (!n.readAt) {
                    void apiRequest(`/notifications/${n.id}/read`, { method: 'POST' }).catch(
                      () => null,
                    );
                  }
                  if (n.actionUrl) navigate(n.actionUrl);
                }}
                className={`flex items-start justify-between gap-4 ${
                  !n.readAt ? 'border-brand-500/40 bg-emerald-500/5' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">{n.title}</span>
                    {!n.readAt && <Badge variant="phone_verified">New</Badge>}
                    <Badge variant="neutral">{n.type.replace(/_/g, ' ')}</Badge>
                  </div>
                  <p className="text-xs text-ink-secondary">{n.body}</p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-ink-muted shrink-0">
                  {new Date(n.createdAt).toLocaleDateString('en-NG')}
                </span>
              </Card>
            ))}
          </div>
        )
      ) : tab === 'watches' ? (
        watches.length === 0 ? (
          <EmptyState
            icon={<TrendingDown className="w-6 h-6" />}
            title="No monitored vehicles yet"
            description="Open any vehicle detail page and click 'Monitor Price' to get alerted when a seller lowers the price."
            actionLabel="Browse Cars"
            onAction={() => navigate('/search')}
          />
        ) : (
          <div className="space-y-3">
            {watches.map((w) => {
              const car = w.listing;
              if (!car) return null;
              return (
                <Card key={w.id} className="flex items-center justify-between gap-4 p-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={car.coverPhotoUrl}
                      alt={car.title}
                      className="w-20 h-16 rounded-control object-cover shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <Link
                        to={`/cars/${car.state.toLowerCase()}/${car.slug}`}
                        className="text-sm font-bold text-ink hover:text-brand-600 truncate block"
                      >
                        {car.title}
                      </Link>
                      <p className="text-xs text-ink-secondary">
                        Current: <strong>{formatKobo(car.priceKobo)}</strong>
                        {w.targetPriceKobo
                          ? ` • Target Alert: ≤ ${formatKobo(w.targetPriceKobo)}`
                          : ' • Alerting on any price reduction'}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Trash2 className="w-4 h-4" />}
                    onClick={() => handleRemoveWatch(car._id)}
                  >
                    Stop
                  </Button>
                </Card>
              );
            })}
          </div>
        )
      ) : (
        prefs && (
          <Card padding="lg" className="space-y-5">
            <div className="flex items-center gap-2">
              <Settings className="w-5 h-5 text-brand-600" />
              <h2 className="text-base font-bold text-ink">
                Control Your Marketplace Alerts & Channels
              </h2>
            </div>

            <div className="divide-y divide-line text-sm">
              {[
                {
                  key: 'priceDrops' as const,
                  title: 'Price Drop Alerts',
                  desc: 'Notify me when a favourited or monitored vehicle has its price reduced.',
                },
                {
                  key: 'savedVehicleUpdates' as const,
                  title: 'Saved Vehicle Availability',
                  desc: 'Notify me if a saved vehicle is reserved, sold, or becomes unavailable.',
                },
                {
                  key: 'savedSearchMatches' as const,
                  title: 'Saved Search Matches',
                  desc: 'Alert me when newly listed vehicles match my saved search criteria.',
                },
                {
                  key: 'lotUpdates' as const,
                  title: 'Vehicle Lot & Closing Reminders',
                  desc: 'Notify me when lots I follow receive updates or approach closing time.',
                },
                {
                  key: 'offersAndBids' as const,
                  title: 'Offers & Auction Bids',
                  desc: 'Notify me when an offer or bid is received, accepted, countered, or outbid.',
                },
                {
                  key: 'purchaseUpdates' as const,
                  title: 'Purchase & Reservation Updates',
                  desc: 'Notify me about Buy Now orders, reservations, and buyer enquiries.',
                },
                {
                  key: 'inApp' as const,
                  title: 'In-App Notification Center',
                  desc: 'Deliver notifications inside the web application.',
                },
                {
                  key: 'email' as const,
                  title: 'Email Notifications',
                  desc: 'Send important updates to my registered email address.',
                },
              ].map((row) => (
                <label
                  key={row.key}
                  className="py-3.5 flex items-center justify-between gap-4 cursor-pointer"
                >
                  <div>
                    <p className="font-semibold text-ink text-xs sm:text-sm">{row.title}</p>
                    <p className="text-xs text-ink-secondary">{row.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[row.key])}
                    onChange={() => handleTogglePref(row.key)}
                    className="w-4 h-4 rounded border-line text-brand-600 focus:ring-brand-500"
                  />
                </label>
              ))}
            </div>
          </Card>
        )
      )}
    </div>
  );
};
