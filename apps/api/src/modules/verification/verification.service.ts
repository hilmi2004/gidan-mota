import mongoose from 'mongoose';
import { validateVinFormat } from '@autodey/shared';
import { AppError } from '../../middleware/errors.js';
import {
  customsVerificationAdapter,
  policeVerificationAdapter,
  vinAdapter,
} from '../../adapters/index.js';
import {
  AuditLogModel,
  ListingModel,
  ReportModel,
  VehicleDocumentModel,
  VehicleVerificationModel,
  type IVerificationDiscrepancy,
  type IVehicleVerification,
} from '../../models/index.js';

export interface RunVehicleVerificationParams {
  userId: string;
  vin: string;
  listingId?: string;
  customsReferenceNumber?: string;
  ip?: string;
}

export async function runComprehensiveVehicleVerification(
  params: RunVehicleVerificationParams,
): Promise<{
  verification: IVehicleVerification;
  matchedListing: {
    id: string;
    title: string;
    slug: string;
    state: string;
    make: string;
    model: string;
    year: number;
    condition: string;
    customsStatus: string;
  } | null;
}> {
  const vinValidation = validateVinFormat(params.vin);
  if (!vinValidation.valid) {
    throw AppError.badRequest(
      'INVALID_VIN_FORMAT',
      vinValidation.reason || 'VIN must be 17 valid characters (excluding I, O, Q).',
    );
  }

  const normalizedVin = vinValidation.normalized;

  // Locate target listing if listingId is supplied or if a listing on the platform carries this VIN
  let targetListing = null;
  if (params.listingId && mongoose.isValidObjectId(params.listingId)) {
    targetListing = await ListingModel.findById(params.listingId).lean();
  }
  if (!targetListing) {
    targetListing = await ListingModel.findOne({
      vin: normalizedVin,
      status: { $in: ['active', 'reserved', 'pending_review', 'sold'] },
    })
      .sort({ createdAt: -1 })
      .lean();
  }

  const [decoded, activeVins, platformDocs, policeResult] = await Promise.all([
    vinAdapter.decodeVin(normalizedVin),
    ListingModel.countDocuments({
      vin: normalizedVin,
      status: { $in: ['active', 'reserved', 'pending_review'] },
    }),
    targetListing
      ? VehicleDocumentModel.find({
          listingId: targetListing._id,
          type: 'customs_duty',
        })
          .sort({ createdAt: -1 })
          .lean()
      : Promise.resolve([]),
    policeVerificationAdapter.checkStolenStatus(normalizedVin),
  ]);

  let communityFlaggedAlertsCount = 0;
  if (targetListing) {
    communityFlaggedAlertsCount = await ReportModel.countDocuments({
      targetType: 'listing',
      targetId: targetListing._id,
      status: { $ne: 'dismissed' },
    });
  }

  const customsResult = await customsVerificationAdapter.inquireCustomsClearance({
    vin: normalizedVin,
    customsReferenceNumber: params.customsReferenceNumber,
    platformDocuments: platformDocs.map((d) => ({
      status: d.status,
      customsReferenceNumber: d.customsReferenceNumber,
      summary: d.summary,
      reviewedAt: d.reviewedAt,
    })),
  });

  // Compare decoded VIN attributes against target listing if available
  let listingComparison: IVehicleVerification['listingComparison'] = null;
  if (targetListing) {
    const discrepancies: IVerificationDiscrepancy[] = [];

    if (
      decoded.make &&
      targetListing.make.trim().toLowerCase() !== decoded.make.trim().toLowerCase()
    ) {
      discrepancies.push({
        field: 'make',
        listingValue: targetListing.make,
        decodedValue: decoded.make,
        message: `Listing declares make "${targetListing.make}", while VIN decodes to "${decoded.make}".`,
      });
    }

    if (
      decoded.model &&
      !decoded.model.toLowerCase().includes(targetListing.model.trim().toLowerCase()) &&
      !targetListing.model.trim().toLowerCase().includes(decoded.model.toLowerCase())
    ) {
      discrepancies.push({
        field: 'model',
        listingValue: targetListing.model,
        decodedValue: decoded.model,
        message: `Listing declares model "${targetListing.model}", while VIN decodes to "${decoded.model}".`,
      });
    }

    if (decoded.year && Math.abs(targetListing.year - decoded.year) > 1) {
      discrepancies.push({
        field: 'year',
        listingValue: String(targetListing.year),
        decodedValue: String(decoded.year),
        message: `Listing declares manufacturing year ${targetListing.year}, while VIN model year is ${decoded.year}.`,
      });
    }

    listingComparison = {
      comparedListingId: targetListing._id,
      listingTitle: targetListing.title,
      mismatchFlag: discrepancies.length > 0,
      discrepancies,
    };
  }

  const verification = await VehicleVerificationModel.create({
    requestedBy: new mongoose.Types.ObjectId(params.userId),
    vin: normalizedVin,
    listingId: targetListing ? targetListing._id : null,
    vinFormatValid: vinValidation.valid,
    checkDigitValid: vinValidation.checkDigitValid,
    decodedVehicle: {
      make: decoded.make,
      model: decoded.model,
      year: decoded.year,
      bodyClass: decoded.bodyClass,
      engineInfo: decoded.engineInfo,
      driveType: decoded.driveType,
      fuelTypePrimary: decoded.fuelTypePrimary,
      plantCountry: decoded.plantCountry,
      manufacturer: decoded.manufacturer,
      provider: decoded.provider,
    },
    listingComparison,
    duplicateActiveListingsCount: activeVins,
    communityFlaggedAlertsCount,
    policeCheck: {
      provider: policeResult.provider,
      status: policeResult.status,
      officialPoliceConfirmation: policeResult.officialPoliceConfirmation,
      alertDetails: policeResult.alertDetails ?? null,
      message: policeResult.message,
      checkedAt: new Date(policeResult.checkedAt),
    },
    customsCheck: {
      provider: customsResult.provider,
      officialApiVerified: customsResult.officialApiVerified,
      officialApiStatus: customsResult.officialApiStatus,
      platformDocumentStatus: customsResult.platformDocumentStatus,
      customsReferenceNumber: customsResult.customsReferenceNumber,
      dutyPaymentRecord: customsResult.dutyPaymentRecord ?? null,
      message: customsResult.message,
      checkedAt: new Date(customsResult.checkedAt),
    },
  });

  await AuditLogModel.create({
    actorId: new mongoose.Types.ObjectId(params.userId),
    action: 'vehicle.verification.requested',
    entityType: 'VehicleVerification',
    entityId: String(verification._id),
    after: {
      vin: normalizedVin,
      listingId: targetListing ? String(targetListing._id) : null,
      mismatchFlag: listingComparison?.mismatchFlag ?? false,
      policeStatus: policeResult.status,
      customsStatus: customsResult.platformDocumentStatus,
    },
    ip: params.ip,
  });

  return {
    verification,
    matchedListing: targetListing
      ? {
          id: String(targetListing._id),
          title: targetListing.title,
          slug: targetListing.slug,
          state: targetListing.state,
          make: targetListing.make,
          model: targetListing.model,
          year: targetListing.year,
          condition: targetListing.condition,
          customsStatus: targetListing.customsStatus,
        }
      : null,
  };
}
