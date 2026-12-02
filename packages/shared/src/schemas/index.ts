import { z } from 'zod';
import { normalizeNigerianPhone } from '../utils/index.js';

export const UserRoleSchema = z.enum(['buyer', 'seller', 'dealer', 'moderator', 'admin']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const NigerianPhoneSchema = z
  .string()
  .min(10, 'Enter a valid Nigerian phone number')
  .transform((val) => normalizeNigerianPhone(val))
  .refine((val) => /^\+234[789][01]\d{8}$/.test(val), {
    message: 'Enter a valid Nigerian mobile number (e.g. 0803 123 4567)',
  });

export const RequestOtpSchema = z.object({
  phone: NigerianPhoneSchema,
});

export const VerifyOtpSchema = z.object({
  phone: NigerianPhoneSchema,
  code: z.string().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
  displayName: z.string().min(2).max(60).optional(),
  email: z.string().email().optional().or(z.literal('')),
  password: z.string().min(8).max(72).optional(),
  ndpaConsent: z.boolean().optional().default(true),
  deviceFingerprint: z.string().max(128).optional(),
});

export const EmailSignupSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(72),
  displayName: z.string().min(2, 'Name must be at least 2 characters').max(60),
  phone: z.string().optional().or(z.literal('')),
  deviceFingerprint: z.string().max(128).optional(),
});
export type EmailSignupInput = z.infer<typeof EmailSignupSchema>;

export const EmailLoginSchema = z.object({
  email: z.string().min(3, 'Email or phone number is required'),
  password: z.string().min(1, 'Password is required'),
  deviceFingerprint: z.string().max(128).optional(),
});
export type EmailLoginInput = z.infer<typeof EmailLoginSchema>;

export const PasswordLoginSchema = z.object({
  phone: z.string().optional(),
  email: z.string().optional(),
  password: z.string().min(1, 'Password is required'),
  deviceFingerprint: z.string().max(128).optional(),
});

export const UpdateProfileSchema = z.object({
  displayName: z.string().min(2, 'Display name must be at least 2 characters').max(60),
  email: z.string().email().optional().or(z.literal('')),
  bio: z.string().max(400).optional(),
  state: z.string().min(2).max(40).optional(),
  lga: z.string().min(2).max(60).optional(),
  whatsappNumber: z.string().optional(),
  avatarUrl: z.string().url().optional().or(z.literal('')),
  notificationPrefs: z
    .object({
      inApp: z.boolean().default(true),
      email: z.boolean().default(true),
      sms: z.boolean().default(true),
      webPush: z.boolean().default(true),
      priceDrops: z.boolean().optional(),
      savedVehicleUpdates: z.boolean().optional(),
      savedSearchMatches: z.boolean().optional(),
      lotUpdates: z.boolean().optional(),
      offersAndBids: z.boolean().optional(),
      purchaseUpdates: z.boolean().optional(),
    })
    .optional(),
});

export const SubmitKycSchema = z.object({
  documentType: z.enum(['nin', 'bvn', 'voters_card', 'drivers_license', 'international_passport']),
  /**
   * Raw ID number is passed once to the KYC adapter to obtain a verification reference
   * and is NEVER persisted in MongoDB or logs (NDPA 2023 compliance).
   */
  idNumber: z.string().min(8).max(20),
  firstName: z.string().min(2).max(50),
  lastName: z.string().min(2).max(50),
});

export const SubmitDealerApplicationSchema = z.object({
  businessName: z.string().min(3).max(100),
  cacNumber: z.string().regex(/^(RC|BN)[-\s]?\d{4,10}$/i, 'Enter a valid CAC RC or BN number (e.g. RC-1482910)'),
  address: z.string().min(10).max(200),
  state: z.string().min(2),
  lga: z.string().min(2),
  shopPhotos: z.array(z.string().url()).min(1, 'Upload at least 1 photo of your car lot/office'),
  openingHours: z.string().max(120).optional().default('Mon–Sat: 8:00 AM – 6:00 PM'),
});

export const ListingCategorySchema = z.enum([
  'cars',
  'suvs',
  'buses_vans',
  'trucks',
  'motorcycles',
  'salvage',
]);

export const VehicleConditionSchema = z.enum([
  'brand_new',
  'foreign_used',
  'nigerian_used',
  'accident_damaged',
  'salvage',
  'scrap_parts_only',
]);

export const TransmissionSchema = z.enum(['automatic', 'manual', 'cvt']);
export const FuelTypeSchema = z.enum(['petrol', 'diesel', 'hybrid', 'electric', 'cng']);
export const BodyTypeSchema = z.enum([
  'sedan',
  'suv',
  'hatchback',
  'crossover',
  'coupe',
  'wagon',
  'convertible',
  'pickup',
  'minivan',
  'bus',
  'truck',
  'motorcycle',
]);
export const DriveSideSchema = z.enum(['lhd', 'rhd']);
export const DrivetrainSchema = z.enum(['fwd', 'rwd', 'awd', '4wd']);
export const VehiclePreferenceSchema = z.enum(['sporty', 'luxury', 'rugged', 'family', 'economy']);
export const CustomsStatusSchema = z.enum(['yes', 'no', 'unsure']);

export const SalvageClassificationSchema = z.enum(['repairable', 'salvage_only', 'parts_only']);

export const DamageDetailsSchema = z.object({
  damageDescription: z.string().min(10, 'Provide a clear description of the vehicle damage (at least 10 characters)').max(2000),
  salvageClassification: SalvageClassificationSchema,
  drivable: z.boolean().default(false),
  airbagsDeployed: z.boolean().optional(),
});

export const CreateListingSchema = z
  .object({
    category: ListingCategorySchema,
    make: z.string().min(1),
    model: z.string().min(1),
    trim: z.string().max(50).optional(),
    year: z.number().int().min(1985).max(new Date().getFullYear() + 1),
    condition: VehicleConditionSchema,
    mileageKm: z.number().int().min(0).max(2_000_000),
    transmission: TransmissionSchema,
    fuelType: FuelTypeSchema,
    bodyType: BodyTypeSchema,
    driveSide: DriveSideSchema.default('lhd'),
    drivetrain: DrivetrainSchema.optional(),
    engineSize: z.string().max(30).optional(),
    exteriorColor: z.string().min(2).max(30),
    interiorColor: z.string().min(2).max(30).optional().default('Black'),
    ownersCount: z.number().int().min(0).max(20).optional().default(1),
    state: z.string().min(2),
    lga: z.string().min(2),
    vin: z.string().max(17).optional().or(z.literal('')),
    customsStatus: CustomsStatusSchema,
    accidentHistory: z.enum(['none', 'minor_repaired', 'major_repaired', 'salvage_title', 'unknown']).default('none'),
    preferences: z.array(VehiclePreferenceSchema).default([]),
    damageDetails: DamageDetailsSchema.optional(),
    priceKobo: z.number().int().min(1_000_000, 'Minimum price is ₦10,000'),
    negotiable: z.boolean().default(true),
    swapAccepted: z.boolean().default(false),
    description: z.string().min(20).max(4000),
    features: z.array(z.string()).default([]),
    videoUrl: z.string().url().optional().or(z.literal('')),
    photos: z
      .array(
        z.object({
          url: z.string().url(),
          angle: z
            .enum(['front', 'rear', 'left', 'right', 'interior', 'dashboard', 'engine', 'boot', 'damage', 'other'])
            .default('other'),
          order: z.number().int().min(0),
          perceptualHash: z.string().optional(),
        }),
      )
      .min(1),
    isDraft: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    const isSalvageCondition = ['accident_damaged', 'salvage', 'scrap_parts_only'].includes(data.condition);
    if (isSalvageCondition) {
      if (!data.damageDetails) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['damageDetails'],
          message: 'Accident-damaged, salvage, and scrap vehicles must include damage details and repairability classification.',
        });
      }
    } else if (data.priceKobo < 5_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['priceKobo'],
        message: 'Minimum price for roadworthy vehicles is ₦50,000.',
      });
    }
  });

export const VehicleVerificationRequestSchema = z.object({
  vin: z.string().min(11, 'Enter a valid VIN or chassis number').max(20),
  listingId: z.string().optional(),
  customsReferenceNumber: z.string().max(80).optional(),
});

export const InitiatePurchaseSchema = z.object({
  listingId: z.string().min(1),
  deliveryMethod: z.enum(['pickup_inspection', 'dealer_handover']).default('pickup_inspection'),
  buyerNotes: z.string().max(500).optional(),
  idempotencyKey: z.string().min(4).max(128).optional(),
});

export const LotStatusSchema = z.enum([
  'draft',
  'pending_approval',
  'published',
  'active',
  'reserved',
  'sold',
  'closed',
  'cancelled',
]);

export const CreateVehicleLotSchema = z.object({
  title: z.string().min(3).max(140),
  description: z.string().min(10).max(3000),
  listingIds: z.array(z.string().min(1)).min(1, 'A vehicle lot must contain at least one vehicle'),
  saleMode: z.enum(['lot_fixed_price', 'lot_offers', 'auction_linked']).default('lot_offers'),
  lotPriceKobo: z.number().int().positive().optional(),
  closesAt: z.string().datetime().optional(),
  publishImmediately: z.boolean().optional().default(false),
});

export const ParticipateLotSchema = z.object({
  type: z.enum(['offer', 'bid', 'buy_request']).default('offer'),
  amountKobo: z.number().int().positive('Offer/bid amount must be positive in kobo'),
  message: z.string().max(500).optional(),
});

export const SetPriceWatchSchema = z.object({
  targetPriceKobo: z.number().int().positive().optional().nullable(),
  notifyAnyDrop: z.boolean().default(true),
  notifyOffers: z.boolean().default(true),
});

export const PlaceBidSchema = z.object({
  maxBidKobo: z.number().int().positive('Bid amount must be a positive integer in kobo'),
  deviceFingerprint: z.string().max(128).optional(),
});

export const CreateAuctionSchema = z.object({
  listingId: z.string().min(1),
  startPriceKobo: z.number().int().min(10_000_000),
  reservePriceKobo: z.number().int().min(10_000_000).optional(),
  buyNowPriceKobo: z.number().int().min(10_000_000).optional(),
  durationDays: z.enum(['1', '3', '5', '7', '10']).transform(Number),
  scheduledStartAt: z.string().datetime().optional(),
});

export type RequestOtpInput = z.infer<typeof RequestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof VerifyOtpSchema>;
export type PasswordLoginInput = z.infer<typeof PasswordLoginSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
export type SubmitKycInput = z.infer<typeof SubmitKycSchema>;
export type SubmitDealerApplicationInput = z.infer<typeof SubmitDealerApplicationSchema>;
export type CreateListingInput = z.infer<typeof CreateListingSchema>;
export type PlaceBidInput = z.infer<typeof PlaceBidSchema>;
export type CreateAuctionInput = z.infer<typeof CreateAuctionSchema>;
export type VehicleVerificationRequestInput = z.infer<typeof VehicleVerificationRequestSchema>;
export type InitiatePurchaseInput = z.infer<typeof InitiatePurchaseSchema>;
export type CreateVehicleLotInput = z.infer<typeof CreateVehicleLotSchema>;
export type ParticipateLotInput = z.infer<typeof ParticipateLotSchema>;
export type SetPriceWatchInput = z.infer<typeof SetPriceWatchSchema>;

