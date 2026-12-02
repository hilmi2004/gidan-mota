import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IPurchaseOrder extends Document {
  _id: Types.ObjectId;
  reference: string;
  listingId: Types.ObjectId;
  buyerId: Types.ObjectId;
  sellerId: Types.ObjectId;
  lotId?: Types.ObjectId | null;
  askingPriceKobo: number;
  agreedPriceKobo: number;
  currency: 'NGN';
  status:
    | 'payment_pending'
    | 'completed'
    | 'cancelled'
    | 'expired';
  paymentReference: string;
  paymentProvider: 'mock' | 'paystack';
  authorizationUrl?: string;
  deliveryMethod: 'pickup_inspection' | 'dealer_handover';
  buyerNotes?: string;
  reservationExpiresAt: Date;
  completedAt?: Date | null;
  cancelledAt?: Date | null;
  cancellationReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    reference: { type: String, required: true, unique: true, index: true },
    listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true, index: true },
    buyerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    lotId: { type: Schema.Types.ObjectId, ref: 'VehicleLot', default: null },
    askingPriceKobo: { type: Number, required: true, min: 1 },
    agreedPriceKobo: { type: Number, required: true, min: 1 },
    currency: { type: String, enum: ['NGN'], default: 'NGN' },
    status: {
      type: String,
      enum: ['payment_pending', 'completed', 'cancelled', 'expired'],
      default: 'payment_pending',
      index: true,
    },
    paymentReference: { type: String, required: true, unique: true },
    paymentProvider: { type: String, enum: ['mock', 'paystack'], default: 'mock' },
    authorizationUrl: { type: String },
    deliveryMethod: {
      type: String,
      enum: ['pickup_inspection', 'dealer_handover'],
      default: 'pickup_inspection',
    },
    buyerNotes: { type: String, maxlength: 500 },
    reservationExpiresAt: { type: Date, required: true, index: true },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String },
  },
  { timestamps: true },
);

PurchaseOrderSchema.index({ buyerId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ sellerId: 1, createdAt: -1 });
// Prevent multiple simultaneous active reservations on the same vehicle at DB level
PurchaseOrderSchema.index(
  { listingId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: 'payment_pending',
    },
  },
);

export const PurchaseOrderModel = mongoose.model<IPurchaseOrder>(
  'PurchaseOrder',
  PurchaseOrderSchema,
);
