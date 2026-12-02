import mongoose, { Schema, type Document, type Types } from 'mongoose';
import type { LotStatusType } from '@autodey/shared';

export interface ILotVehicleItem {
  listingId: Types.ObjectId;
  lotItemRef: string;
}

export interface ILotHistoryEntry {
  event: string;
  actorId: Types.ObjectId;
  statusFrom?: string;
  statusTo?: string;
  notes?: string;
  timestamp: Date;
}

export interface IVehicleLot extends Document {
  _id: Types.ObjectId;
  lotNumber: string;
  title: string;
  description: string;
  createdBy: Types.ObjectId;
  sellerId: Types.ObjectId;
  saleMode: 'lot_fixed_price' | 'lot_offers' | 'auction_linked';
  status: LotStatusType;
  vehicles: ILotVehicleItem[];
  lotPriceKobo?: number | null;
  auctionId?: Types.ObjectId | null;
  followers: Types.ObjectId[];
  closesAt?: Date | null;
  closingSoonNotified: boolean;
  awardedTo?: Types.ObjectId | null;
  awardedParticipationId?: Types.ObjectId | null;
  awardedAmountKobo?: number | null;
  awardedAt?: Date | null;
  history: ILotHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const VehicleLotSchema = new Schema<IVehicleLot>(
  {
    lotNumber: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    saleMode: {
      type: String,
      enum: ['lot_fixed_price', 'lot_offers', 'auction_linked'],
      default: 'lot_offers',
    },
    status: {
      type: String,
      enum: [
        'draft',
        'pending_approval',
        'published',
        'active',
        'reserved',
        'sold',
        'closed',
        'cancelled',
      ],
      default: 'pending_approval',
      index: true,
    },
    vehicles: [
      {
        listingId: { type: Schema.Types.ObjectId, ref: 'Listing', required: true },
        lotItemRef: { type: String, required: true },
      },
    ],
    lotPriceKobo: { type: Number, default: null },
    auctionId: { type: Schema.Types.ObjectId, ref: 'Auction', default: null },
    followers: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
    closesAt: { type: Date, default: null },
    closingSoonNotified: { type: Boolean, default: false },
    awardedTo: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    awardedParticipationId: { type: Schema.Types.ObjectId, ref: 'LotParticipation', default: null },
    awardedAmountKobo: { type: Number, default: null },
    awardedAt: { type: Date, default: null },
    history: [
      {
        event: { type: String, required: true },
        actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        statusFrom: { type: String },
        statusTo: { type: String },
        notes: { type: String },
        timestamp: { type: Date, default: () => new Date() },
      },
    ],
  },
  { timestamps: true },
);

VehicleLotSchema.index({ status: 1, closesAt: 1 });
VehicleLotSchema.index({ 'vehicles.lotItemRef': 1 }, { unique: true, sparse: true });

export const VehicleLotModel = mongoose.model<IVehicleLot>('VehicleLot', VehicleLotSchema);

export interface ILotParticipation extends Document {
  _id: Types.ObjectId;
  lotId: Types.ObjectId;
  userId: Types.ObjectId;
  type: 'offer' | 'bid' | 'buy_request';
  amountKobo: number;
  message?: string;
  status: 'submitted' | 'accepted' | 'rejected' | 'withdrawn';
  respondedBy?: Types.ObjectId | null;
  respondedAt?: Date | null;
  responseNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const LotParticipationSchema = new Schema<ILotParticipation>(
  {
    lotId: { type: Schema.Types.ObjectId, ref: 'VehicleLot', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['offer', 'bid', 'buy_request'],
      default: 'offer',
    },
    amountKobo: { type: Number, required: true, min: 1 },
    message: { type: String, maxlength: 500 },
    status: {
      type: String,
      enum: ['submitted', 'accepted', 'rejected', 'withdrawn'],
      default: 'submitted',
    },
    respondedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    respondedAt: { type: Date, default: null },
    responseNotes: { type: String },
  },
  { timestamps: true },
);

LotParticipationSchema.index({ lotId: 1, amountKobo: -1, createdAt: -1 });

export const LotParticipationModel = mongoose.model<ILotParticipation>(
  'LotParticipation',
  LotParticipationSchema,
);
