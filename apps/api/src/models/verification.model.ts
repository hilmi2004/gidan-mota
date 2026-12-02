import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IVerificationDiscrepancy {
  field: string;
  listingValue: string;
  decodedValue: string;
  message: string;
}

export interface IVehicleVerification extends Document {
  _id: Types.ObjectId;
  requestedBy: Types.ObjectId;
  vin: string;
  listingId?: Types.ObjectId | null;
  vinFormatValid: boolean;
  checkDigitValid: boolean;
  decodedVehicle: {
    make: string;
    model: string;
    year: number;
    bodyClass?: string;
    engineInfo?: string;
    driveType?: string;
    fuelTypePrimary?: string;
    plantCountry?: string;
    manufacturer?: string;
    provider: 'mock' | 'nhtsa';
  };
  listingComparison?: {
    comparedListingId: Types.ObjectId;
    listingTitle: string;
    mismatchFlag: boolean;
    discrepancies: IVerificationDiscrepancy[];
  } | null;
  duplicateActiveListingsCount: number;
  communityFlaggedAlertsCount: number;
  policeCheck: {
    provider: 'npf_cmr_live' | 'unconfigured';
    status: 'clear' | 'stolen_alert' | 'unavailable_unconfigured' | 'provider_error';
    officialPoliceConfirmation: boolean;
    alertDetails?: Record<string, unknown> | null;
    message: string;
    checkedAt: Date;
  };
  customsCheck: {
    provider: 'manual_admin' | 'authorized_ncs' | 'mock';
    officialApiVerified: boolean;
    officialApiStatus:
      | 'verified_cleared'
      | 'flagged_unpaid'
      | 'not_found'
      | 'unconfigured'
      | 'provider_error';
    platformDocumentStatus:
      | 'moderator_approved'
      | 'pending_review'
      | 'rejected'
      | 'not_submitted';
    customsReferenceNumber?: string;
    dutyPaymentRecord?: Record<string, unknown> | null;
    message: string;
    checkedAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const VehicleVerificationSchema = new Schema<IVehicleVerification>(
  {
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    vin: { type: String, required: true, uppercase: true, trim: true, index: true },
    listingId: { type: Schema.Types.ObjectId, ref: 'Listing', default: null },
    vinFormatValid: { type: Boolean, required: true },
    checkDigitValid: { type: Boolean, required: true },
    decodedVehicle: {
      make: { type: String, required: true },
      model: { type: String, required: true },
      year: { type: Number, required: true },
      bodyClass: { type: String },
      engineInfo: { type: String },
      driveType: { type: String },
      fuelTypePrimary: { type: String },
      plantCountry: { type: String },
      manufacturer: { type: String },
      provider: { type: String, enum: ['mock', 'nhtsa'], required: true },
    },
    listingComparison: {
      type: {
        comparedListingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
        listingTitle: { type: String, required: true },
        mismatchFlag: { type: Boolean, required: true },
        discrepancies: [
          {
            field: { type: String, required: true },
            listingValue: { type: String, required: true },
            decodedValue: { type: String, required: true },
            message: { type: String, required: true },
          },
        ],
      },
      default: null,
    },
    duplicateActiveListingsCount: { type: Number, default: 0 },
    communityFlaggedAlertsCount: { type: Number, default: 0 },
    policeCheck: {
      provider: { type: String, enum: ['npf_cmr_live', 'unconfigured'], required: true },
      status: {
        type: String,
        enum: ['clear', 'stolen_alert', 'unavailable_unconfigured', 'provider_error'],
        required: true,
      },
      officialPoliceConfirmation: { type: Boolean, required: true, default: false },
      alertDetails: { type: Schema.Types.Mixed, default: null },
      message: { type: String, required: true },
      checkedAt: { type: Date, required: true },
    },
    customsCheck: {
      provider: { type: String, enum: ['manual_admin', 'authorized_ncs', 'mock'], required: true },
      officialApiVerified: { type: Boolean, required: true, default: false },
      officialApiStatus: {
        type: String,
        enum: ['verified_cleared', 'flagged_unpaid', 'not_found', 'unconfigured', 'provider_error'],
        required: true,
      },
      platformDocumentStatus: {
        type: String,
        enum: ['moderator_approved', 'pending_review', 'rejected', 'not_submitted'],
        required: true,
      },
      customsReferenceNumber: { type: String },
      dutyPaymentRecord: { type: Schema.Types.Mixed, default: null },
      message: { type: String, required: true },
      checkedAt: { type: Date, required: true },
    },
  },
  { timestamps: true },
);

VehicleVerificationSchema.index({ requestedBy: 1, createdAt: -1 });
VehicleVerificationSchema.index({ vin: 1, createdAt: -1 });

export const VehicleVerificationModel = mongoose.model<IVehicleVerification>(
  'VehicleVerification',
  VehicleVerificationSchema,
);
