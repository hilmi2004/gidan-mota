import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, CreditCard, PackageCheck, ShoppingBag, XCircle } from 'lucide-react';
import { formatKobo } from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PriceTag,
  Skeleton,
  Tabs,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

interface PurchaseOrderItem {
  _id: string;
  reference: string;
  agreedPriceKobo: number;
  askingPriceKobo: number;
  status: 'payment_pending' | 'completed' | 'cancelled' | 'expired';
  paymentReference: string;
  paymentProvider: string;
  deliveryMethod: string;
  buyerNotes?: string;
  reservationExpiresAt: string;
  completedAt?: string | null;
  createdAt: string;
  listingId?: {
    _id: string;
    title: string;
    slug: string;
    state: string;
    lga: string;
    coverPhotoUrl: string;
    status: string;
  } | null;
  buyerId?: {
    _id: string;
    displayName: string;
    phone?: string;
    email?: string;
  } | null;
  sellerId?: {
    _id: string;
    displayName: string;
    phone?: string;
    email?: string;
  } | null;
}

export const OrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);
  const [orders, setOrders] = useState<PurchaseOrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleTab, setRoleTab] = useState<'buying' | 'selling'>('buying');
  const [busyRef, setBusyRef] = useState<string | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ orders: PurchaseOrderItem[] }>('/purchases');
      setOrders(res.orders ?? []);
    } catch {
      setOrders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    void loadOrders();
  }, [user]);

  const handleVerifyPayment = async (ref: string) => {
    setBusyRef(ref);
    try {
      const res = await apiRequest<{ message: string }>(`/purchases/${ref}/verify-payment`, {
        method: 'POST',
      });
      pushToast({
        type: 'success',
        title: 'Purchase Confirmed!',
        message: res.message,
      });
      await loadOrders();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Payment Verification Failed',
        message: err instanceof Error ? err.message : 'Payment could not be verified yet.',
      });
    } finally {
      setBusyRef(null);
    }
  };

  const handleCancelOrder = async (ref: string) => {
    setBusyRef(ref);
    try {
      const res = await apiRequest<{ message: string }>(`/purchases/${ref}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by user from Orders dashboard' }),
      });
      pushToast({
        type: 'info',
        title: 'Reservation Cancelled',
        message: res.message,
      });
      await loadOrders();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could Not Cancel',
        message: err instanceof Error ? err.message : 'Unable to cancel order.',
      });
    } finally {
      setBusyRef(null);
    }
  };

  const filtered = orders.filter((o) => {
    if (!user) return false;
    const isBuyer = o.buyerId?._id === user.id;
    return roleTab === 'buying' ? isBuyer : !isBuyer;
  });

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-ink">
            Vehicle Purchase Orders & Reservations
          </h1>
          <p className="text-sm text-ink-secondary mt-1">
            Track your Buy Now reservations, transaction references, and verified vehicle purchases.
          </p>
        </div>

        <Tabs
          tabs={[
            {
              id: 'buying',
              label: 'My Purchases',
              badge: orders.filter((o) => o.buyerId?._id === user?.id).length,
            },
            {
              id: 'selling',
              label: 'Incoming Buyer Orders',
              badge: orders.filter((o) => o.sellerId?._id === user?.id).length,
            },
          ]}
          activeTab={roleTab}
          onChange={(id) => setRoleTab(id as 'buying' | 'selling')}
        />
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full rounded-card" />
          <Skeleton className="h-36 w-full rounded-card" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="w-6 h-6" />}
          title={
            roleTab === 'buying'
              ? 'No vehicle purchase orders yet'
              : 'No incoming Buy Now orders yet'
          }
          description="Select Buy Now on any eligible fixed-price vehicle listing to reserve it and receive an official transaction reference."
          actionLabel="Browse Verified Vehicles"
          onAction={() => navigate('/search')}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((order) => {
            const car = order.listingId;
            const isBuyer = order.buyerId?._id === user?.id;
            return (
              <Card key={order._id} className="space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    {car?.coverPhotoUrl && (
                      <img
                        src={car.coverPhotoUrl}
                        alt={car.title}
                        className="w-24 h-20 rounded-control object-cover shrink-0 border border-line"
                      />
                    )}
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded bg-elevated border border-line text-ink">
                          Ref: {order.reference}
                        </span>
                        {order.status === 'completed' && (
                          <Badge variant="id_verified">
                            <PackageCheck className="w-3.5 h-3.5 mr-1 inline" />
                            PAID & CONFIRMED
                          </Badge>
                        )}
                        {order.status === 'payment_pending' && (
                          <Badge variant="urgent">
                            <Clock className="w-3.5 h-3.5 mr-1 inline" />
                            RESERVED — AWAITING PAYMENT VERIFICATION
                          </Badge>
                        )}
                        {(order.status === 'cancelled' || order.status === 'expired') && (
                          <Badge variant="neutral">{order.status.toUpperCase()}</Badge>
                        )}
                      </div>

                      {car ? (
                        <Link
                          to={`/cars/${car.state.toLowerCase()}/${car.slug}`}
                          className="text-base font-bold text-ink hover:text-brand-600 block"
                        >
                          {car.title}
                        </Link>
                      ) : (
                        <p className="text-base font-bold text-ink">Vehicle Listing</p>
                      )}

                      <p className="text-xs text-ink-secondary">
                        {isBuyer
                          ? `Seller: ${order.sellerId?.displayName ?? 'Verified Seller'}`
                          : `Buyer: ${order.buyerId?.displayName ?? 'Verified Buyer'}`}{' '}
                        • Payment Ref: <span className="font-mono">{order.paymentReference}</span>
                      </p>
                    </div>
                  </div>

                  <div className="text-left md:text-right space-y-1">
                    <span className="text-xs text-ink-muted block">Order Amount</span>
                    <PriceTag kobo={order.agreedPriceKobo} size="lg" />
                    <span className="text-[11px] text-ink-muted block">
                      {new Date(order.createdAt).toLocaleString('en-NG')}
                    </span>
                  </div>
                </div>

                {order.status === 'payment_pending' && (
                  <div className="pt-3 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-ink-secondary">
                      Reservation expires at{' '}
                      <strong>
                        {new Date(order.reservationExpiresAt).toLocaleTimeString('en-NG')}
                      </strong>
                      . Vehicle is only marked SOLD once payment verification succeeds.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {isBuyer && (
                        <Button
                          variant="primary"
                          size="sm"
                          loading={busyRef === order.reference}
                          leftIcon={<CreditCard className="w-4 h-4" />}
                          onClick={() => handleVerifyPayment(order.reference)}
                        >
                          Verify & Complete Payment ({formatKobo(order.agreedPriceKobo, { compact: true })})
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        loading={busyRef === order.reference}
                        leftIcon={<XCircle className="w-4 h-4" />}
                        onClick={() => handleCancelOrder(order.reference)}
                      >
                        Cancel Reservation
                      </Button>
                    </div>
                  </div>
                )}

                {order.status === 'completed' && (
                  <div className="pt-3 border-t border-line flex items-center gap-2 text-xs text-brand-700 dark:text-brand-500 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Payment verified on{' '}
                      {order.completedAt
                        ? new Date(order.completedAt).toLocaleString('en-NG')
                        : 'record'}
                      . Proceed with physical handover and original document transfer.
                    </span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
