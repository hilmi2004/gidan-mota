import type { Types } from 'mongoose';
import { BRAND_CONFIG, formatKobo } from '@autodey/shared';
import { emailAdapter, smsAdapter } from '../../adapters/index.js';
import {
  FavoriteModel,
  NotificationModel,
  UserModel,
  VehicleWatchModel,
  type IListing,
  type IUser,
  type IVehicleLot,
} from '../../models/index.js';

export type NotificationTemplateKey =
  | 'new_message'
  | 'offer_received'
  | 'offer_responded'
  | 'inspection_proposed'
  | 'outbid'
  | 'auction_won'
  | 'settlement_reminder'
  | 'listing_reported'
  | 'price_drop'
  | 'saved_vehicle_unavailable'
  | 'saved_search_match'
  | 'lot_update'
  | 'lot_closing_soon'
  | 'purchase_status_changed'
  | 'purchase_enquiry';

const CRITICAL_SMS_TYPES = new Set<NotificationTemplateKey>([
  'outbid',
  'auction_won',
  'settlement_reminder',
  'purchase_status_changed',
]);

function isCategoryEnabledForUser(
  prefs: IUser['notificationPrefs'] | undefined,
  type: NotificationTemplateKey,
): boolean {
  if (!prefs) return true;
  if (type === 'price_drop') return prefs.priceDrops !== false;
  if (type === 'saved_vehicle_unavailable') return prefs.savedVehicleUpdates !== false;
  if (type === 'saved_search_match') return prefs.savedSearchMatches !== false;
  if (type === 'lot_update' || type === 'lot_closing_soon') return prefs.lotUpdates !== false;
  if (
    type === 'offer_received' ||
    type === 'offer_responded' ||
    type === 'outbid' ||
    type === 'auction_won'
  ) {
    return prefs.offersAndBids !== false;
  }
  if (type === 'purchase_status_changed' || type === 'purchase_enquiry') {
    return prefs.purchaseUpdates !== false;
  }
  return true;
}

export async function dispatchNotification(params: {
  userId: string;
  type: NotificationTemplateKey;
  title: string;
  body: string;
  actionUrl?: string;
}): Promise<void> {
  const user = await UserModel.findById(params.userId).lean();
  if (!user || user.deletedAt) return;

  if (!isCategoryEnabledForUser(user.notificationPrefs, params.type)) {
    return;
  }

  // 1. In-app notification center
  if (user.notificationPrefs?.inApp !== false) {
    await NotificationModel.create({
      userId: user._id,
      type: params.type,
      title: params.title,
      body: params.body,
      actionUrl: params.actionUrl,
    });
  }

  // 2. Email notification
  if (user.email && user.notificationPrefs?.email !== false) {
    await emailAdapter.sendEmail({
      to: user.email,
      subject: `[${BRAND_CONFIG.name}] ${params.title}`,
      html: `<div style="font-family:Poppins,sans-serif;color:#0F1419;">
        <h2>${params.title}</h2>
        <p>${params.body}</p>
      </div>`,
    });
  }

  // 3. Critical SMS only
  if (user.phone && CRITICAL_SMS_TYPES.has(params.type) && user.notificationPrefs?.sms !== false) {
    await smsAdapter.sendTransactional(
      user.phone,
      `${BRAND_CONFIG.name}: ${params.title} - ${params.body}`,
    );
  }
}

/**
 * Dispatches price-drop alerts to users who favourited or set a price watch on a vehicle.
 */
export async function notifyPriceDropForListing(params: {
  listing: Pick<IListing, '_id' | 'sellerId' | 'title' | 'state' | 'slug'>;
  oldPriceKobo: number;
  newPriceKobo: number;
}): Promise<number> {
  const { listing, oldPriceKobo, newPriceKobo } = params;
  if (newPriceKobo >= oldPriceKobo) return 0;

  const [favs, watches] = await Promise.all([
    FavoriteModel.find({ listingId: listing._id }).lean(),
    VehicleWatchModel.find({ listingId: listing._id }).lean(),
  ]);

  const recipientIds = new Set<string>();
  const targetHitUsers = new Set<string>();

  for (const fav of favs) {
    const uid = String(fav.userId);
    if (uid !== String(listing.sellerId)) {
      recipientIds.add(uid);
    }
  }

  for (const w of watches) {
    const uid = String(w.userId);
    if (uid === String(listing.sellerId)) continue;
    const hitTarget =
      typeof w.targetPriceKobo === 'number' && w.targetPriceKobo > 0 && newPriceKobo <= w.targetPriceKobo;
    if (w.notifyAnyDrop || hitTarget) {
      recipientIds.add(uid);
      if (hitTarget) targetHitUsers.add(uid);
    }
  }

  const dropAmount = oldPriceKobo - newPriceKobo;
  const actionUrl = `/cars/${listing.state.toLowerCase()}/${listing.slug}`;

  await Promise.all(
    Array.from(recipientIds).map(async (uid) => {
      const hitTarget = targetHitUsers.has(uid);
      await dispatchNotification({
        userId: uid,
        type: 'price_drop',
        title: hitTarget
          ? `Target Price Reached: ${listing.title}`
          : `Price Reduced on ${listing.title}`,
        body: `Price dropped by ${formatKobo(dropAmount)} — from ${formatKobo(oldPriceKobo)} to ${formatKobo(newPriceKobo)}.`,
        actionUrl,
      });
    }),
  );

  if (watches.length > 0) {
    await VehicleWatchModel.updateMany(
      { listingId: listing._id },
      { $set: { lastNotifiedPriceKobo: newPriceKobo } },
    );
  }

  return recipientIds.size;
}

/**
 * Alerts users who saved or watched a vehicle when it becomes unavailable, reserved, or sold.
 */
export async function notifyListingUnavailable(params: {
  listing: {
    _id: Types.ObjectId;
    sellerId: Types.ObjectId;
    title: string;
    state: string;
    slug: string;
  };
  newStatus: string;
  excludeUserId?: string;
}): Promise<number> {
  const { listing, newStatus, excludeUserId } = params;
  const [favs, watches] = await Promise.all([
    FavoriteModel.find({ listingId: listing._id }).lean(),
    VehicleWatchModel.find({ listingId: listing._id }).lean(),
  ]);

  const recipientIds = new Set<string>();
  for (const f of favs) recipientIds.add(String(f.userId));
  for (const w of watches) recipientIds.add(String(w.userId));
  recipientIds.delete(String(listing.sellerId));
  if (excludeUserId) recipientIds.delete(String(excludeUserId));

  const statusLabel =
    newStatus === 'sold'
      ? 'has been sold'
      : newStatus === 'reserved'
        ? 'has been reserved by a buyer'
        : 'is no longer available';

  await Promise.all(
    Array.from(recipientIds).map((uid) =>
      dispatchNotification({
        userId: uid,
        type: 'saved_vehicle_unavailable',
        title: `Saved Vehicle Update: ${listing.title}`,
        body: `${listing.title} ${statusLabel}. Check your saved watchlist for similar alternatives.`,
        actionUrl: '/favorites',
      }),
    ),
  );

  return recipientIds.size;
}

/**
 * Alerts followers of a vehicle lot when it receives an update or approaches closing time.
 */
export async function notifyLotFollowers(params: {
  lot: Pick<IVehicleLot, '_id' | 'lotNumber' | 'title' | 'followers' | 'sellerId'>;
  type?: 'lot_update' | 'lot_closing_soon';
  title: string;
  body: string;
  excludeUserId?: string;
}): Promise<number> {
  const { lot, type = 'lot_update', title, body, excludeUserId } = params;
  const recipientIds = new Set<string>((lot.followers || []).map((id) => String(id)));
  recipientIds.delete(String(lot.sellerId));
  if (excludeUserId) recipientIds.delete(String(excludeUserId));

  await Promise.all(
    Array.from(recipientIds).map((uid) =>
      dispatchNotification({
        userId: uid,
        type,
        title,
        body,
        actionUrl: `/lots/${String(lot._id)}`,
      }),
    ),
  );

  return recipientIds.size;
}
