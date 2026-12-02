import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { formatKobo, type LotStatusType } from '@autodey/shared';
import { AppError } from '../../middleware/errors.js';
import {
  AuditLogModel,
  ListingModel,
  LotParticipationModel,
  UserModel,
  VehicleLotModel,
  type IVehicleLot,
} from '../../models/index.js';
import {
  dispatchNotification,
  notifyListingUnavailable,
  notifyLotFollowers,
} from '../notifications/notifications.service.js';

function generateLotNumber(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  const seq = String(Math.floor(100 + Math.random() * 900));
  return `LOT-${year}-${seq}${suffix.slice(0, 2)}`;
}

export async function createVehicleLot(params: {
  actorId: string;
  title: string;
  description: string;
  listingIds: string[];
  saleMode: 'lot_fixed_price' | 'lot_offers' | 'auction_linked';
  lotPriceKobo?: number;
  closesAt?: string;
  publishImmediately?: boolean;
  ip?: string;
}): Promise<IVehicleLot> {
  const actor = await UserModel.findById(params.actorId).lean();
  if (!actor) {
    throw AppError.notFound('USER_NOT_FOUND', 'User not found.');
  }

  const isAdmin = actor.roles.includes('admin') || actor.roles.includes('moderator');
  const isAuthorizedSeller =
    isAdmin ||
    actor.verification?.dealerVerified ||
    actor.verification?.idVerified ||
    actor.roles.includes('dealer') ||
    actor.roles.includes('seller');

  if (!isAuthorizedSeller) {
    throw AppError.forbidden(
      'LOT_CREATION_UNAUTHORIZED',
      'Only authorized sellers, verified dealers, or administrators can create vehicle lots.',
    );
  }

  const uniqueIds = Array.from(new Set(params.listingIds));
  for (const id of uniqueIds) {
    if (!mongoose.isValidObjectId(id)) {
      throw AppError.badRequest('INVALID_LISTING_ID', `Invalid listing ID: ${id}`);
    }
  }

  const listings = await ListingModel.find({
    _id: { $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) },
  });

  if (listings.length !== uniqueIds.length) {
    throw AppError.notFound('LISTING_NOT_FOUND', 'One or more selected vehicles do not exist.');
  }

  for (const l of listings) {
    if (!isAdmin && String(l.sellerId) !== params.actorId) {
      throw AppError.forbidden(
        'NOT_VEHICLE_OWNER',
        `You can only add your own vehicles to a lot ("${l.title}").`,
      );
    }
    if (l.status === 'sold' || l.status === 'removed') {
      throw AppError.badRequest(
        'INVALID_VEHICLE_STATUS',
        `Vehicle "${l.title}" cannot be added to a lot in "${l.status}" status.`,
      );
    }
    if (l.lotId) {
      throw AppError.conflict(
        'VEHICLE_ALREADY_IN_LOT',
        `Vehicle "${l.title}" is already assigned to lot reference ${l.lotItemRef || String(l.lotId)}.`,
      );
    }
  }

  const lotNumber = generateLotNumber();
  const vehiclesPayload = listings.map((l, idx) => ({
    listingId: l._id,
    lotItemRef: `${lotNumber}-${String(idx + 1).padStart(2, '0')}`,
  }));

  const canDirectPublish = isAdmin || Boolean(actor.verification?.dealerVerified);
  let initialStatus: LotStatusType = 'draft';
  if (params.publishImmediately) {
    initialStatus = canDirectPublish ? 'active' : 'pending_approval';
  }

  const sellerId = listings[0]!.sellerId;

  const lot = await VehicleLotModel.create({
    lotNumber,
    title: params.title.trim(),
    description: params.description.trim(),
    createdBy: new mongoose.Types.ObjectId(params.actorId),
    sellerId,
    saleMode: params.saleMode,
    status: initialStatus,
    vehicles: vehiclesPayload,
    lotPriceKobo: params.lotPriceKobo ?? null,
    closesAt: params.closesAt ? new Date(params.closesAt) : null,
    history: [
      {
        event: 'lot.created',
        actorId: new mongoose.Types.ObjectId(params.actorId),
        statusTo: initialStatus,
        notes: `Created lot ${lotNumber} with ${vehiclesPayload.length} vehicle(s).`,
        timestamp: new Date(),
      },
    ],
  });

  // Assign unique lot reference to each vehicle without breaking normal listing visibility
  await Promise.all(
    vehiclesPayload.map((v) =>
      ListingModel.updateOne(
        { _id: v.listingId },
        { $set: { lotId: lot._id, lotItemRef: v.lotItemRef } },
      ),
    ),
  );

  await AuditLogModel.create({
    actorId: new mongoose.Types.ObjectId(params.actorId),
    action: 'lot.created',
    entityType: 'VehicleLot',
    entityId: String(lot._id),
    after: {
      lotNumber,
      vehicleCount: vehiclesPayload.length,
      status: initialStatus,
    },
    ip: params.ip,
  });

  return lot;
}

export async function transitionLotStatus(params: {
  lotId: string;
  actorId: string;
  isAdmin: boolean;
  nextStatus: LotStatusType;
  awardParticipationId?: string;
  notes?: string;
  ip?: string;
}): Promise<IVehicleLot> {
  const lot = await VehicleLotModel.findById(params.lotId);
  if (!lot) {
    throw AppError.notFound('LOT_NOT_FOUND', 'Vehicle lot not found.');
  }

  const isOwner =
    String(lot.sellerId) === params.actorId || String(lot.createdBy) === params.actorId;
  if (!isOwner && !params.isAdmin) {
    throw AppError.forbidden('FORBIDDEN', 'Not authorized to manage this vehicle lot.');
  }

  // Only admins/moderators can approve a pending_approval lot directly to published/active
  if (
    lot.status === 'pending_approval' &&
    (params.nextStatus === 'published' || params.nextStatus === 'active') &&
    !params.isAdmin
  ) {
    throw AppError.forbidden(
      'ADMIN_APPROVAL_REQUIRED',
      'Only a platform administrator or moderator can approve a pending vehicle lot.',
    );
  }

  const prevStatus = lot.status;
  lot.status = params.nextStatus;

  if (params.awardParticipationId && mongoose.isValidObjectId(params.awardParticipationId)) {
    const participation = await LotParticipationModel.findOne({
      _id: params.awardParticipationId,
      lotId: lot._id,
    });
    if (!participation) {
      throw AppError.notFound('PARTICIPATION_NOT_FOUND', 'Selected lot offer/participation not found.');
    }

    participation.status = 'accepted';
    participation.respondedBy = new mongoose.Types.ObjectId(params.actorId);
    participation.respondedAt = new Date();
    participation.responseNotes = params.notes;
    await participation.save();

    // Reject other open participations on this lot
    const otherParticipations = await LotParticipationModel.find({
      lotId: lot._id,
      _id: { $ne: participation._id },
      status: 'submitted',
    });
    for (const other of otherParticipations) {
      other.status = 'rejected';
      other.respondedBy = new mongoose.Types.ObjectId(params.actorId);
      other.respondedAt = new Date();
      other.responseNotes = 'Lot awarded to another buyer';
      await other.save();

      await dispatchNotification({
        userId: String(other.userId),
        type: 'offer_responded',
        title: `Lot ${lot.lotNumber} Offer Update`,
        body: `Your offer of ${formatKobo(other.amountKobo)} on ${lot.title} was not selected as the lot has been awarded.`,
        actionUrl: `/lots/${String(lot._id)}`,
      });
    }

    lot.awardedTo = participation.userId;
    lot.awardedParticipationId = participation._id;
    lot.awardedAmountKobo = participation.amountKobo;
    lot.awardedAt = new Date();

    await dispatchNotification({
      userId: String(participation.userId),
      type: 'offer_responded',
      title: `Lot Awarded: ${lot.lotNumber}`,
      body: `Congratulations! Your ${participation.type} of ${formatKobo(participation.amountKobo)} on "${lot.title}" has been accepted.`,
      actionUrl: `/lots/${String(lot._id)}`,
    });
  }

  lot.history.push({
    event: `lot.status.${params.nextStatus}`,
    actorId: new mongoose.Types.ObjectId(params.actorId),
    statusFrom: prevStatus,
    statusTo: params.nextStatus,
    notes: params.notes,
    timestamp: new Date(),
  });

  await lot.save();

  // Synchronize vehicle listing records when lot is reserved, sold, or cancelled
  const listingIds = lot.vehicles.map((v) => v.listingId);
  if (params.nextStatus === 'sold') {
    const affected = await ListingModel.find({ _id: { $in: listingIds } }).lean();
    await ListingModel.updateMany({ _id: { $in: listingIds } }, { $set: { status: 'sold' } });
    for (const item of affected) {
      await notifyListingUnavailable({
        listing: item,
        newStatus: 'sold',
        excludeUserId: lot.awardedTo ? String(lot.awardedTo) : undefined,
      });
    }
  } else if (params.nextStatus === 'reserved') {
    await ListingModel.updateMany(
      { _id: { $in: listingIds }, status: 'active' },
      { $set: { status: 'reserved' } },
    );
  } else if (params.nextStatus === 'cancelled') {
    await ListingModel.updateMany(
      { _id: { $in: listingIds } },
      { $set: { lotId: null, lotItemRef: null, status: 'active' } },
    );
  }

  await notifyLotFollowers({
    lot,
    type: 'lot_update',
    title: `Lot ${lot.lotNumber} Updated: ${params.nextStatus.replace(/_/g, ' ').toUpperCase()}`,
    body: `${lot.title} transitioned from ${prevStatus.replace(/_/g, ' ')} to ${params.nextStatus.replace(/_/g, ' ')}.`,
    excludeUserId: params.actorId,
  });

  await AuditLogModel.create({
    actorId: new mongoose.Types.ObjectId(params.actorId),
    action: `lot.status.${params.nextStatus}`,
    entityType: 'VehicleLot',
    entityId: String(lot._id),
    before: { status: prevStatus },
    after: { status: params.nextStatus, awardedTo: lot.awardedTo ? String(lot.awardedTo) : null },
    ip: params.ip,
  });

  return lot;
}

/**
 * Checks for active lots approaching their closing time (within 60 minutes)
 * and dispatches one-time closing-soon notifications to followers.
 */
export async function checkAndNotifyClosingSoonLots(): Promise<number> {
  const now = new Date();
  const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);

  const closingSoonLots = await VehicleLotModel.find({
    status: { $in: ['active', 'published'] },
    closingSoonNotified: false,
    closesAt: { $gt: now, $lte: oneHourFromNow },
  });

  let notified = 0;
  for (const lot of closingSoonLots) {
    lot.closingSoonNotified = true;
    await lot.save();
    notified += await notifyLotFollowers({
      lot,
      type: 'lot_closing_soon',
      title: `Closing Soon: ${lot.lotNumber}`,
      body: `Vehicle lot "${lot.title}" closes in less than 1 hour.`,
    });
  }
  return notified;
}
