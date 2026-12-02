import mongoose from 'mongoose';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { SetPriceWatchSchema } from '@autodey/shared';
import { requireAuth } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errors.js';
import {
  ListingModel,
  NotificationModel,
  UserModel,
  VehicleWatchModel,
} from '../../models/index.js';

export const notificationsRouter = Router();

const NotificationPrefsPatchSchema = z.object({
  inApp: z.boolean().optional(),
  email: z.boolean().optional(),
  sms: z.boolean().optional(),
  webPush: z.boolean().optional(),
  priceDrops: z.boolean().optional(),
  savedVehicleUpdates: z.boolean().optional(),
  savedSearchMatches: z.boolean().optional(),
  lotUpdates: z.boolean().optional(),
  offersAndBids: z.boolean().optional(),
  purchaseUpdates: z.boolean().optional(),
});

notificationsRouter.get(
  '/notifications',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const typeFilter = req.query.type as string | undefined;
      const filter: Record<string, unknown> = { userId };
      if (typeFilter && typeFilter !== 'all') {
        filter.type = typeFilter;
      }

      const [items, unreadCount] = await Promise.all([
        NotificationModel.find(filter).sort({ createdAt: -1 }).limit(80).lean(),
        NotificationModel.countDocuments({ userId, readAt: null }),
      ]);

      res.status(200).json({
        unreadCount,
        items: items.map((n) => ({
          id: n._id.toString(),
          type: n.type,
          title: n.title,
          body: n.body,
          actionUrl: n.actionUrl,
          readAt: n.readAt ? n.readAt.toISOString() : null,
          createdAt: n.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.get(
  '/notifications/preferences',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await UserModel.findById(req.user!.sub).select('notificationPrefs').lean();
      if (!user) {
        throw AppError.notFound('USER_NOT_FOUND', 'User not found.');
      }
      res.status(200).json({
        preferences: {
          inApp: user.notificationPrefs?.inApp ?? true,
          email: user.notificationPrefs?.email ?? true,
          sms: user.notificationPrefs?.sms ?? true,
          webPush: user.notificationPrefs?.webPush ?? true,
          priceDrops: user.notificationPrefs?.priceDrops ?? true,
          savedVehicleUpdates: user.notificationPrefs?.savedVehicleUpdates ?? true,
          savedSearchMatches: user.notificationPrefs?.savedSearchMatches ?? true,
          lotUpdates: user.notificationPrefs?.lotUpdates ?? true,
          offersAndBids: user.notificationPrefs?.offersAndBids ?? true,
          purchaseUpdates: user.notificationPrefs?.purchaseUpdates ?? true,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.patch(
  '/notifications/preferences',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = NotificationPrefsPatchSchema.parse(req.body);
      const user = await UserModel.findById(req.user!.sub);
      if (!user) {
        throw AppError.notFound('USER_NOT_FOUND', 'User not found.');
      }

      user.notificationPrefs = {
        inApp: parsed.inApp ?? user.notificationPrefs?.inApp ?? true,
        email: parsed.email ?? user.notificationPrefs?.email ?? true,
        sms: parsed.sms ?? user.notificationPrefs?.sms ?? true,
        webPush: parsed.webPush ?? user.notificationPrefs?.webPush ?? true,
        priceDrops: parsed.priceDrops ?? user.notificationPrefs?.priceDrops ?? true,
        savedVehicleUpdates:
          parsed.savedVehicleUpdates ?? user.notificationPrefs?.savedVehicleUpdates ?? true,
        savedSearchMatches:
          parsed.savedSearchMatches ?? user.notificationPrefs?.savedSearchMatches ?? true,
        lotUpdates: parsed.lotUpdates ?? user.notificationPrefs?.lotUpdates ?? true,
        offersAndBids: parsed.offersAndBids ?? user.notificationPrefs?.offersAndBids ?? true,
        purchaseUpdates: parsed.purchaseUpdates ?? user.notificationPrefs?.purchaseUpdates ?? true,
      };
      await user.save();

      res.status(200).json({
        message: 'Notification preferences updated.',
        preferences: user.notificationPrefs,
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.post(
  '/notifications/:id/read',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await NotificationModel.findOneAndUpdate(
        { _id: req.params.id, userId: req.user!.sub },
        { $set: { readAt: new Date() } },
      );
      res.status(200).json({ message: 'Notification marked as read.' });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.post(
  '/notifications/read-all',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await NotificationModel.updateMany(
        { userId: req.user!.sub, readAt: null },
        { $set: { readAt: new Date() } },
      );
      res.status(200).json({ message: 'All notifications marked as read.' });
    } catch (err) {
      next(err);
    }
  },
);

// ============================================================================
// PRICE & OFFER MONITORING (VEHICLE WATCHES)
// ============================================================================
notificationsRouter.get(
  '/watches',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const watches = await VehicleWatchModel.find({ userId: req.user!.sub })
        .sort({ createdAt: -1 })
        .populate('listingId', 'title slug state lga priceKobo status coverPhotoUrl make model year')
        .lean();

      res.status(200).json({
        watches: watches.map((w) => ({
          id: w._id.toString(),
          listing: w.listingId,
          initialPriceKobo: w.initialPriceKobo,
          targetPriceKobo: w.targetPriceKobo ?? null,
          notifyAnyDrop: w.notifyAnyDrop,
          notifyOffers: w.notifyOffers,
          createdAt: w.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.get(
  '/listings/:id/watch-price',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listingId = String(req.params.id);
      if (!mongoose.isValidObjectId(listingId)) {
        res.status(200).json({ watch: null });
        return;
      }
      const watch = await VehicleWatchModel.findOne({
        userId: req.user!.sub,
        listingId,
      }).lean();

      res.status(200).json({
        watch: watch
          ? {
              id: watch._id.toString(),
              initialPriceKobo: watch.initialPriceKobo,
              targetPriceKobo: watch.targetPriceKobo ?? null,
              notifyAnyDrop: watch.notifyAnyDrop,
              notifyOffers: watch.notifyOffers,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.post(
  '/listings/:id/watch-price',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listingId = String(req.params.id);
      if (!mongoose.isValidObjectId(listingId)) {
        throw AppError.badRequest('INVALID_LISTING_ID', 'Invalid listing ID.');
      }

      const listing = await ListingModel.findById(listingId).lean();
      if (!listing) {
        throw AppError.notFound('LISTING_NOT_FOUND', 'Vehicle listing not found.');
      }

      const parsed = SetPriceWatchSchema.parse(req.body ?? {});

      const watch = await VehicleWatchModel.findOneAndUpdate(
        { userId: req.user!.sub, listingId: listing._id },
        {
          $set: {
            targetPriceKobo: parsed.targetPriceKobo ?? null,
            notifyAnyDrop: parsed.notifyAnyDrop,
            notifyOffers: parsed.notifyOffers,
          },
          $setOnInsert: {
            initialPriceKobo: listing.priceKobo,
          },
        },
        { upsert: true, new: true },
      );

      res.status(200).json({
        message: 'Price and offer monitoring enabled for this vehicle.',
        watch: {
          id: watch._id.toString(),
          listingId: listing._id.toString(),
          initialPriceKobo: watch.initialPriceKobo,
          targetPriceKobo: watch.targetPriceKobo ?? null,
          notifyAnyDrop: watch.notifyAnyDrop,
          notifyOffers: watch.notifyOffers,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

notificationsRouter.delete(
  '/listings/:id/watch-price',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const listingId = String(req.params.id);
      await VehicleWatchModel.findOneAndDelete({
        userId: req.user!.sub,
        listingId,
      });
      res.status(200).json({ removed: true });
    } catch (err) {
      next(err);
    }
  },
);
