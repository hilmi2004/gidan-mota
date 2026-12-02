import mongoose from 'mongoose';
import { Router, type IRouter } from 'express';
import { z } from 'zod';
import {
  CreateVehicleLotSchema,
  LotStatusSchema,
  ParticipateLotSchema,
  formatKobo,
} from '@autodey/shared';
import {
  optionalAuth,
  requireAuth,
  type AuthenticatedRequest,
} from '../../middleware/auth.js';
import { AppError, asyncHandler } from '../../middleware/errors.js';
import {
  ListingModel,
  LotParticipationModel,
  UserModel,
  VehicleLotModel,
} from '../../models/index.js';
import { createVehicleLot, transitionLotStatus } from './lots.service.js';
import { dispatchNotification } from '../notifications/notifications.service.js';

export const lotsRouter: IRouter = Router();

lotsRouter.get(
  '/lots',
  optionalAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const { status = 'public', saleMode, sellerId, mine } = req.query as Record<
      string,
      string | undefined
    >;

    const filter: Record<string, unknown> = {};
    if (mine === 'true' && req.user) {
      filter.$or = [{ sellerId: req.user.sub }, { createdBy: req.user.sub }];
    } else if (status === 'public') {
      filter.status = { $in: ['published', 'active', 'reserved', 'sold', 'closed'] };
    } else if (status !== 'all') {
      filter.status = status;
    }

    if (saleMode && saleMode !== 'all') {
      filter.saleMode = saleMode;
    }
    if (sellerId && mongoose.isValidObjectId(sellerId)) {
      filter.sellerId = new mongoose.Types.ObjectId(sellerId);
    }

    const lots = await VehicleLotModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(40)
      .populate('sellerId', 'displayName avatarUrl verification state lga')
      .populate(
        'vehicles.listingId',
        'title slug make model year condition mileageKm transmission priceKobo coverPhotoUrl state lga status badges damageDetails',
      )
      .lean();

    const lotIds = lots.map((l) => l._id);
    const partCounts = await LotParticipationModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      count: number;
      highestAmountKobo: number;
    }>([
      { $match: { lotId: { $in: lotIds } } },
      {
        $group: {
          _id: '$lotId',
          count: { $sum: 1 },
          highestAmountKobo: { $max: '$amountKobo' },
        },
      },
    ]);
    const statsByLot = new Map(partCounts.map((p) => [String(p._id), p]));

    res.json({
      items: lots.map((lot) => {
        const pStats = statsByLot.get(String(lot._id));
        const isFollowing = Boolean(
          req.user && (lot.followers || []).some((f) => String(f) === req.user!.sub),
        );
        return {
          id: String(lot._id),
          lotNumber: lot.lotNumber,
          title: lot.title,
          description: lot.description,
          saleMode: lot.saleMode,
          status: lot.status,
          lotPriceKobo: lot.lotPriceKobo ?? null,
          closesAt: lot.closesAt ? new Date(lot.closesAt).toISOString() : null,
          vehiclesCount: lot.vehicles.length,
          vehicles: lot.vehicles.map((v) => ({
            lotItemRef: v.lotItemRef,
            listing: v.listingId,
          })),
          seller: lot.sellerId,
          participationCount: pStats?.count ?? 0,
          highestOfferKobo: pStats?.highestAmountKobo ?? null,
          followersCount: (lot.followers || []).length,
          isFollowing,
          awardedAmountKobo: lot.awardedAmountKobo ?? null,
          createdAt: lot.createdAt.toISOString(),
        };
      }),
    });
  }),
);

lotsRouter.post(
  '/lots',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = CreateVehicleLotSchema.parse(req.body);
    const lot = await createVehicleLot({
      actorId: req.user!.sub,
      title: parsed.title,
      description: parsed.description,
      listingIds: parsed.listingIds,
      saleMode: parsed.saleMode,
      lotPriceKobo: parsed.lotPriceKobo,
      closesAt: parsed.closesAt,
      publishImmediately: parsed.publishImmediately,
      ip: req.ip,
    });

    res.status(201).json({
      message: `Vehicle lot ${lot.lotNumber} created (${lot.status}).`,
      lot,
    });
  }),
);

lotsRouter.get(
  '/lots/:idOrNumber',
  optionalAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const param = String(req.params.idOrNumber);
    const filter = mongoose.isValidObjectId(param)
      ? { $or: [{ _id: new mongoose.Types.ObjectId(param) }, { lotNumber: param.toUpperCase() }] }
      : { lotNumber: param.toUpperCase() };

    const lot = await VehicleLotModel.findOne(filter)
      .populate('sellerId', 'displayName avatarUrl verification ratingStats responseStats state lga')
      .populate(
        'vehicles.listingId',
        'title slug make model trim year condition mileageKm transmission fuelType bodyType priceKobo negotiable coverPhotoUrl state lga status badges damageDetails vin',
      )
      .lean();

    if (!lot) {
      throw AppError.notFound('LOT_NOT_FOUND', 'Vehicle lot not found.');
    }

    const viewerId = req.user?.sub;
    const isAdmin = Boolean(
      req.user?.roles.includes('admin') || req.user?.roles.includes('moderator'),
    );
    const isSeller = Boolean(
      viewerId &&
        ((lot.sellerId &&
          typeof lot.sellerId === 'object' &&
          '_id' in lot.sellerId &&
          String((lot.sellerId as { _id: unknown })._id) === viewerId) ||
          String(lot.createdBy) === viewerId),
    );

    const participations = await LotParticipationModel.find({ lotId: lot._id })
      .sort({ amountKobo: -1, createdAt: -1 })
      .limit(50)
      .populate('userId', 'displayName verification')
      .lean();

    const isFollowing = Boolean(
      viewerId && (lot.followers || []).some((f) => String(f) === viewerId),
    );

    res.json({
      lot: {
        id: String(lot._id),
        lotNumber: lot.lotNumber,
        title: lot.title,
        description: lot.description,
        saleMode: lot.saleMode,
        status: lot.status,
        lotPriceKobo: lot.lotPriceKobo ?? null,
        closesAt: lot.closesAt ? new Date(lot.closesAt).toISOString() : null,
        awardedTo: lot.awardedTo ? String(lot.awardedTo) : null,
        awardedAmountKobo: lot.awardedAmountKobo ?? null,
        awardedAt: lot.awardedAt ? new Date(lot.awardedAt).toISOString() : null,
        followersCount: (lot.followers || []).length,
        isFollowing,
        seller: lot.sellerId,
        vehicles: lot.vehicles.map((v) => ({
          lotItemRef: v.lotItemRef,
          listing: v.listingId,
        })),
        history: lot.history,
        createdAt: lot.createdAt.toISOString(),
      },
      participations: participations.map((p) => {
        const pUser = p.userId as unknown as {
          _id?: mongoose.Types.ObjectId;
          displayName?: string;
          verification?: Record<string, boolean>;
        } | null;
        const isOwn = Boolean(viewerId && pUser?._id && String(pUser._id) === viewerId);
        const rawName = pUser?.displayName || 'Buyer';
        const maskedName =
          isSeller || isAdmin || isOwn
            ? rawName
            : `${rawName.slice(0, 2)}***${rawName.slice(-1)}`;

        return {
          id: String(p._id),
          type: p.type,
          amountKobo: p.amountKobo,
          status: p.status,
          participantName: maskedName,
          isOwn,
          message: isSeller || isAdmin || isOwn ? p.message : undefined,
          createdAt: p.createdAt.toISOString(),
        };
      }),
      canManage: isSeller || isAdmin,
    });
  }),
);

const UpdateStatusBodySchema = z.object({
  status: LotStatusSchema,
  awardParticipationId: z.string().optional(),
  notes: z.string().max(500).optional(),
});

lotsRouter.patch(
  '/lots/:id/status',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = UpdateStatusBodySchema.parse(req.body);
    const isAdmin =
      req.user!.roles.includes('admin') || req.user!.roles.includes('moderator');

    const updated = await transitionLotStatus({
      lotId: String(req.params.id),
      actorId: req.user!.sub,
      isAdmin,
      nextStatus: parsed.status,
      awardParticipationId: parsed.awardParticipationId,
      notes: parsed.notes,
      ip: req.ip,
    });

    res.json({
      message: `Lot ${updated.lotNumber} updated to ${updated.status}.`,
      lot: updated,
    });
  }),
);

lotsRouter.post(
  '/lots/:id/participate',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = ParticipateLotSchema.parse(req.body);
    const userId = req.user!.sub;
    const lot = await VehicleLotModel.findById(req.params.id);

    if (!lot) {
      throw AppError.notFound('LOT_NOT_FOUND', 'Vehicle lot not found.');
    }
    if (String(lot.sellerId) === userId) {
      throw AppError.badRequest(
        'SELF_PARTICIPATION_FORBIDDEN',
        'Sellers cannot submit offers or bids on their own vehicle lot.',
      );
    }
    if (lot.status !== 'active' && lot.status !== 'published') {
      throw AppError.badRequest(
        'LOT_NOT_OPEN',
        `This lot is currently "${lot.status}" and is not accepting new offers.`,
      );
    }
    if (lot.closesAt && new Date(lot.closesAt).getTime() <= Date.now()) {
      throw AppError.badRequest('LOT_CLOSED', 'The closing time for this vehicle lot has passed.');
    }

    const buyer = await UserModel.findById(userId).select('displayName').lean();

    const participation = await LotParticipationModel.create({
      lotId: lot._id,
      userId: new mongoose.Types.ObjectId(userId),
      type: parsed.type,
      amountKobo: parsed.amountKobo,
      message: parsed.message,
      status: 'submitted',
    });

    // Auto-follow lot when participating so buyer gets updates
    if (!lot.followers.some((f) => String(f) === userId)) {
      lot.followers.push(new mongoose.Types.ObjectId(userId));
    }
    lot.history.push({
      event: `lot.participation.${parsed.type}`,
      actorId: new mongoose.Types.ObjectId(userId),
      notes: `Submitted ${parsed.type} of ${formatKobo(parsed.amountKobo)}.`,
      timestamp: new Date(),
    });
    await lot.save();

    await dispatchNotification({
      userId: String(lot.sellerId),
      type: 'purchase_enquiry',
      title: `New Lot ${parsed.type.replace('_', ' ')}: ${lot.lotNumber}`,
      body: `${buyer?.displayName || 'A buyer'} submitted ${formatKobo(parsed.amountKobo)} on "${lot.title}".`,
      actionUrl: `/lots/${String(lot._id)}`,
    });

    res.status(201).json({
      message: 'Your participation has been recorded on this lot.',
      participation,
    });
  }),
);

const RespondParticipationSchema = z.object({
  action: z.enum(['accept', 'reject']),
  markLotAs: z.enum(['reserved', 'sold']).optional().default('reserved'),
  notes: z.string().max(400).optional(),
});

lotsRouter.patch(
  '/lots/:id/participations/:partId',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const parsed = RespondParticipationSchema.parse(req.body);
    const lot = await VehicleLotModel.findById(req.params.id);
    if (!lot) {
      throw AppError.notFound('LOT_NOT_FOUND', 'Vehicle lot not found.');
    }

    const isAdmin =
      req.user!.roles.includes('admin') || req.user!.roles.includes('moderator');
    const isOwner =
      String(lot.sellerId) === req.user!.sub || String(lot.createdBy) === req.user!.sub;

    if (!isOwner && !isAdmin) {
      throw AppError.forbidden('FORBIDDEN', 'Only the seller or admin can respond to lot offers.');
    }

    if (parsed.action === 'accept') {
      const updatedLot = await transitionLotStatus({
        lotId: String(lot._id),
        actorId: req.user!.sub,
        isAdmin,
        nextStatus: parsed.markLotAs,
        awardParticipationId: String(req.params.partId),
        notes: parsed.notes,
        ip: req.ip,
      });
      res.json({ message: 'Lot participation accepted.', lot: updatedLot });
      return;
    }

    const participation = await LotParticipationModel.findOne({
      _id: req.params.partId,
      lotId: lot._id,
    });
    if (!participation) {
      throw AppError.notFound('PARTICIPATION_NOT_FOUND', 'Lot participation not found.');
    }

    participation.status = 'rejected';
    participation.respondedBy = new mongoose.Types.ObjectId(req.user!.sub);
    participation.respondedAt = new Date();
    participation.responseNotes = parsed.notes;
    await participation.save();

    await dispatchNotification({
      userId: String(participation.userId),
      type: 'offer_responded',
      title: `Offer Declined on ${lot.lotNumber}`,
      body: `Your ${participation.type} of ${formatKobo(participation.amountKobo)} on "${lot.title}" was declined.${parsed.notes ? ` Note: ${parsed.notes}` : ''}`,
      actionUrl: `/lots/${String(lot._id)}`,
    });

    res.json({ message: 'Lot participation rejected.', participation });
  }),
);

lotsRouter.post(
  '/lots/:id/follow',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const lot = await VehicleLotModel.findById(req.params.id);
    if (!lot) {
      throw AppError.notFound('LOT_NOT_FOUND', 'Vehicle lot not found.');
    }

    const uid = new mongoose.Types.ObjectId(req.user!.sub);
    const already = lot.followers.some((f) => String(f) === String(uid));
    if (already) {
      lot.followers = lot.followers.filter((f) => String(f) !== String(uid));
    } else {
      lot.followers.push(uid);
    }
    await lot.save();

    res.json({
      following: !already,
      followersCount: lot.followers.length,
    });
  }),
);

export { ListingModel };
