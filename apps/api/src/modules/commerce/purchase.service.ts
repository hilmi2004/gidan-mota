import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { formatKobo } from '@autodey/shared';
import { acquireDistributedLock } from '../../config/redis.js';
import { paymentAdapter } from '../../adapters/index.js';
import { AppError } from '../../middleware/errors.js';
import {
  AuditLogModel,
  ListingModel,
  PaymentModel,
  PurchaseOrderModel,
  UserModel,
  type IPurchaseOrder,
} from '../../models/index.js';
import {
  dispatchNotification,
  notifyListingUnavailable,
} from '../notifications/notifications.service.js';

const RESERVATION_WINDOW_MS = 30 * 60 * 1000; // 30 minutes exclusive checkout window

/**
 * Releases any expired unpaid reservations for a given listing (or globally)
 * so stale checkouts do not permanently block a vehicle.
 */
export async function releaseExpiredReservations(listingId?: string): Promise<void> {
  const now = new Date();
  const filter: Record<string, unknown> = {
    status: 'payment_pending',
    reservationExpiresAt: { $lte: now },
  };
  if (listingId && mongoose.isValidObjectId(listingId)) {
    filter.listingId = new mongoose.Types.ObjectId(listingId);
  }

  const expiredOrders = await PurchaseOrderModel.find(filter).lean();
  for (const order of expiredOrders) {
    await PurchaseOrderModel.updateOne(
      { _id: order._id, status: 'payment_pending' },
      {
        $set: {
          status: 'expired',
          cancelledAt: now,
          cancellationReason: 'Reservation window expired before payment confirmation.',
        },
      },
    );
    await PaymentModel.updateOne(
      { reference: order.paymentReference, status: 'pending' },
      { $set: { status: 'failed' } },
    );
    await ListingModel.updateOne(
      { _id: order.listingId, status: 'reserved' },
      { $set: { status: 'active' } },
    );
  }
}

export async function initiateVehiclePurchase(params: {
  buyerId: string;
  listingId: string;
  deliveryMethod: 'pickup_inspection' | 'dealer_handover';
  buyerNotes?: string;
  idempotencyKey?: string;
  ip?: string;
}): Promise<{
  order: IPurchaseOrder;
  authorizationUrl: string;
  paymentReference: string;
  provider: 'mock' | 'paystack';
}> {
  if (!mongoose.isValidObjectId(params.listingId)) {
    throw AppError.badRequest('INVALID_LISTING_ID', 'Invalid vehicle listing ID.');
  }

  const lock = await acquireDistributedLock(`lock:purchase:${params.listingId}`);
  try {
    await releaseExpiredReservations(params.listingId);

    // Check if this same buyer already has an active pending reservation on this vehicle
    const existingBuyerOrder = await PurchaseOrderModel.findOne({
      listingId: params.listingId,
      buyerId: params.buyerId,
      status: 'payment_pending',
      reservationExpiresAt: { $gt: new Date() },
    });
    if (existingBuyerOrder) {
      return {
        order: existingBuyerOrder,
        authorizationUrl: existingBuyerOrder.authorizationUrl || '',
        paymentReference: existingBuyerOrder.paymentReference,
        provider: existingBuyerOrder.paymentProvider,
      };
    }

    const [listingSnapshot, buyer] = await Promise.all([
      ListingModel.findById(params.listingId).lean(),
      UserModel.findById(params.buyerId).lean(),
    ]);

    if (!listingSnapshot) {
      throw AppError.notFound('LISTING_NOT_FOUND', 'Vehicle listing not found.');
    }
    if (!buyer) {
      throw AppError.notFound('USER_NOT_FOUND', 'Buyer account not found.');
    }
    if (String(listingSnapshot.sellerId) === String(params.buyerId)) {
      throw AppError.badRequest(
        'SELF_PURCHASE_FORBIDDEN',
        'You cannot purchase your own vehicle listing.',
      );
    }
    if (listingSnapshot.isAuction) {
      throw AppError.badRequest(
        'AUCTION_LISTING',
        'This vehicle is listed as a timed auction. Use the Auction Room to bid or Buy Now.',
      );
    }
    if (listingSnapshot.status === 'sold') {
      throw AppError.conflict('VEHICLE_ALREADY_SOLD', 'This vehicle has already been sold.');
    }
    if (listingSnapshot.status === 'reserved') {
      throw AppError.conflict(
        'VEHICLE_CURRENTLY_RESERVED',
        'Another buyer is currently completing a purchase reservation on this vehicle.',
      );
    }
    if (listingSnapshot.status !== 'active') {
      throw AppError.badRequest(
        'VEHICLE_UNAVAILABLE',
        `This vehicle is currently unavailable (${listingSnapshot.status}).`,
      );
    }

    // Atomically claim the listing from 'active' -> 'reserved'
    const reservedListing = await ListingModel.findOneAndUpdate(
      { _id: listingSnapshot._id, status: 'active', isAuction: false },
      { $set: { status: 'reserved' } },
      { new: true },
    );

    if (!reservedListing) {
      throw AppError.conflict(
        'VEHICLE_UNAVAILABLE',
        'This vehicle was just reserved or sold by another buyer.',
      );
    }

    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const orderReference = `GM-ORD-${dateTag}-${randSuffix}`;
    const paymentReference = `ADY_PUR_${Date.now()}_${randSuffix}`;
    const idempotencyKey =
      params.idempotencyKey || `purchase:${params.buyerId}:${params.listingId}:${Date.now()}`;

    try {
      const initPay = await paymentAdapter.initializeTransaction({
        email:
          buyer.email || `${(buyer.phone || buyer._id.toString()).replace('+', '')}@gidanmota.ng`,
        amountKobo: reservedListing.priceKobo,
        reference: paymentReference,
        metadata: {
          userId: params.buyerId,
          purpose: 'vehicle_purchase',
          orderReference,
          listingId: String(reservedListing._id),
        },
      });

      await PaymentModel.create({
        userId: buyer._id,
        reference: paymentReference,
        idempotencyKey,
        purpose: 'vehicle_purchase',
        amountKobo: reservedListing.priceKobo,
        status: 'pending', // NEVER mark paid on Buy Now click; requires verification
        provider: initPay.provider,
        metadata: {
          orderReference,
          listingId: String(reservedListing._id),
        },
      });

      const reservationExpiresAt = new Date(Date.now() + RESERVATION_WINDOW_MS);

      const order = await PurchaseOrderModel.create({
        reference: orderReference,
        listingId: reservedListing._id,
        buyerId: buyer._id,
        sellerId: reservedListing.sellerId,
        lotId: reservedListing.lotId ?? null,
        askingPriceKobo: reservedListing.priceKobo,
        agreedPriceKobo: reservedListing.priceKobo,
        currency: 'NGN',
        status: 'payment_pending',
        paymentReference,
        paymentProvider: initPay.provider,
        authorizationUrl: initPay.authorizationUrl,
        deliveryMethod: params.deliveryMethod,
        buyerNotes: params.buyerNotes,
        reservationExpiresAt,
      });

      await AuditLogModel.create({
        actorId: buyer._id,
        action: 'purchase.order.initiated',
        entityType: 'PurchaseOrder',
        entityId: String(order._id),
        after: {
          reference: orderReference,
          listingId: String(reservedListing._id),
          agreedPriceKobo: reservedListing.priceKobo,
          status: 'payment_pending',
        },
        ip: params.ip,
      });

      // Notify seller, buyer, and saved-vehicle watchers asynchronously
      await Promise.all([
        dispatchNotification({
          userId: String(reservedListing.sellerId),
          type: 'purchase_enquiry',
          title: `New Buy Now Order (${orderReference})`,
          body: `${buyer.displayName} initiated a Buy Now purchase for ${reservedListing.title} at ${formatKobo(reservedListing.priceKobo)}. Vehicle is reserved pending payment verification.`,
          actionUrl: '/orders',
        }),
        dispatchNotification({
          userId: String(buyer._id),
          type: 'purchase_status_changed',
          title: `Order Reserved: ${orderReference}`,
          body: `Your reservation for ${reservedListing.title} (${formatKobo(reservedListing.priceKobo)}) is active for 30 minutes. Complete payment verification to finalize purchase.`,
          actionUrl: `/orders`,
        }),
        notifyListingUnavailable({
          listing: reservedListing,
          newStatus: 'reserved',
          excludeUserId: params.buyerId,
        }),
      ]);

      return {
        order,
        authorizationUrl: initPay.authorizationUrl,
        paymentReference,
        provider: initPay.provider,
      };
    } catch (innerErr) {
      // Roll back listing reservation if order creation failed
      await ListingModel.updateOne(
        { _id: reservedListing._id, status: 'reserved' },
        { $set: { status: 'active' } },
      );
      throw innerErr;
    }
  } finally {
    await lock.release();
  }
}

/**
 * Verifies payment via the configured payment provider before marking a purchase order completed
 * and transitioning the vehicle listing to 'sold'.
 */
export async function verifyAndCompletePurchaseOrder(params: {
  orderIdOrRef: string;
  actorId?: string;
  isAdmin?: boolean;
  verifiedViaWebhook?: boolean;
  ip?: string;
}): Promise<{ order: IPurchaseOrder; alreadyCompleted: boolean }> {
  const filter = mongoose.isValidObjectId(params.orderIdOrRef)
    ? {
        $or: [
          { _id: new mongoose.Types.ObjectId(params.orderIdOrRef) },
          { reference: params.orderIdOrRef },
          { paymentReference: params.orderIdOrRef },
        ],
      }
    : {
        $or: [{ reference: params.orderIdOrRef }, { paymentReference: params.orderIdOrRef }],
      };

  const order = await PurchaseOrderModel.findOne(filter);
  if (!order) {
    throw AppError.notFound('ORDER_NOT_FOUND', 'Purchase order not found.');
  }

  if (
    params.actorId &&
    !params.isAdmin &&
    String(order.buyerId) !== String(params.actorId) &&
    String(order.sellerId) !== String(params.actorId)
  ) {
    throw AppError.forbidden('FORBIDDEN', 'You do not have permission to access this order.');
  }

  if (order.status === 'completed') {
    return { order, alreadyCompleted: true };
  }

  if (order.status !== 'payment_pending') {
    throw AppError.badRequest(
      'INVALID_ORDER_STATE',
      `Cannot verify payment for an order in status "${order.status}".`,
    );
  }

  const lock = await acquireDistributedLock(`lock:purchase:${String(order.listingId)}`);
  try {
    const freshOrder = await PurchaseOrderModel.findById(order._id);
    if (!freshOrder) {
      throw AppError.notFound('ORDER_NOT_FOUND', 'Purchase order not found.');
    }
    if (freshOrder.status === 'completed') {
      return { order: freshOrder, alreadyCompleted: true };
    }

    if (!params.verifiedViaWebhook) {
      const verification = await paymentAdapter.verifyTransaction(freshOrder.paymentReference);
      if (verification.status !== 'success') {
        throw AppError.badRequest(
          'PAYMENT_NOT_CONFIRMED',
          'Payment provider has not confirmed payment for this transaction yet.',
        );
      }
      if (
        verification.provider === 'paystack' &&
        verification.amountKobo < freshOrder.agreedPriceKobo
      ) {
        throw AppError.badRequest(
          'PAYMENT_AMOUNT_MISMATCH',
          'Verified payment amount does not match the vehicle purchase price.',
        );
      }
    }

    const now = new Date();
    await PaymentModel.updateOne(
      { reference: freshOrder.paymentReference },
      { $set: { status: 'success', paidAt: now } },
    );

    freshOrder.status = 'completed';
    freshOrder.completedAt = now;
    await freshOrder.save();

    const soldListing = await ListingModel.findByIdAndUpdate(
      freshOrder.listingId,
      { $set: { status: 'sold' } },
      { new: true },
    );

    await AuditLogModel.create({
      actorId: params.actorId
        ? new mongoose.Types.ObjectId(params.actorId)
        : freshOrder.buyerId,
      action: 'purchase.order.completed',
      entityType: 'PurchaseOrder',
      entityId: String(freshOrder._id),
      after: {
        reference: freshOrder.reference,
        paymentReference: freshOrder.paymentReference,
        agreedPriceKobo: freshOrder.agreedPriceKobo,
        status: 'completed',
      },
      ip: params.ip,
    });

    if (soldListing) {
      await Promise.all([
        dispatchNotification({
          userId: String(freshOrder.buyerId),
          type: 'purchase_status_changed',
          title: `Purchase Confirmed (${freshOrder.reference})`,
          body: `Payment of ${formatKobo(freshOrder.agreedPriceKobo)} for ${soldListing.title} is verified. Coordinate handover with the seller.`,
          actionUrl: '/orders',
        }),
        dispatchNotification({
          userId: String(freshOrder.sellerId),
          type: 'purchase_status_changed',
          title: `Vehicle Sold! (${freshOrder.reference})`,
          body: `Buyer payment of ${formatKobo(freshOrder.agreedPriceKobo)} for ${soldListing.title} has been verified.`,
          actionUrl: '/orders',
        }),
        notifyListingUnavailable({
          listing: soldListing,
          newStatus: 'sold',
          excludeUserId: String(freshOrder.buyerId),
        }),
      ]);
    }

    return { order: freshOrder, alreadyCompleted: false };
  } finally {
    await lock.release();
  }
}

export async function cancelPurchaseOrder(params: {
  orderIdOrRef: string;
  actorId: string;
  isAdmin: boolean;
  reason?: string;
  ip?: string;
}): Promise<IPurchaseOrder> {
  const filter = mongoose.isValidObjectId(params.orderIdOrRef)
    ? { $or: [{ _id: new mongoose.Types.ObjectId(params.orderIdOrRef) }, { reference: params.orderIdOrRef }] }
    : { reference: params.orderIdOrRef };

  const order = await PurchaseOrderModel.findOne(filter);
  if (!order) {
    throw AppError.notFound('ORDER_NOT_FOUND', 'Purchase order not found.');
  }

  const isParticipant =
    String(order.buyerId) === params.actorId || String(order.sellerId) === params.actorId;
  if (!isParticipant && !params.isAdmin) {
    throw AppError.forbidden('FORBIDDEN', 'Not authorized to cancel this purchase order.');
  }

  if (order.status !== 'payment_pending') {
    throw AppError.badRequest(
      'CANNOT_CANCEL_ORDER',
      `Only unpaid pending orders can be cancelled (current status: ${order.status}).`,
    );
  }

  const lock = await acquireDistributedLock(`lock:purchase:${String(order.listingId)}`);
  try {
    order.status = 'cancelled';
    order.cancelledAt = new Date();
    order.cancellationReason = params.reason || 'Cancelled prior to payment completion';
    await order.save();

    await PaymentModel.updateOne(
      { reference: order.paymentReference, status: 'pending' },
      { $set: { status: 'failed' } },
    );

    const restoredListing = await ListingModel.findOneAndUpdate(
      { _id: order.listingId, status: 'reserved' },
      { $set: { status: 'active' } },
      { new: true },
    );

    await AuditLogModel.create({
      actorId: new mongoose.Types.ObjectId(params.actorId),
      action: 'purchase.order.cancelled',
      entityType: 'PurchaseOrder',
      entityId: String(order._id),
      after: { status: 'cancelled', reason: order.cancellationReason },
      ip: params.ip,
    });

    const notifyRecipient =
      String(order.buyerId) === params.actorId
        ? String(order.sellerId)
        : String(order.buyerId);

    await dispatchNotification({
      userId: notifyRecipient,
      type: 'purchase_status_changed',
      title: `Reservation Cancelled (${order.reference})`,
      body: `Purchase reservation on ${restoredListing?.title || 'vehicle'} was cancelled. Listing is active again.`,
      actionUrl: '/orders',
    });

    return order;
  } finally {
    await lock.release();
  }
}
