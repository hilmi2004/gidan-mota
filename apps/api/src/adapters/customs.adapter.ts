import crypto from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SubmitCustomsVerificationInput {
  listingId: string;
  sellerId: string;
  fileUrl: string;
  customsReferenceNumber?: string;
}

export interface SubmitCustomsVerificationResult {
  adapterReference: string;
  initialStatus: 'pending' | 'approved' | 'rejected';
  provider: 'manual_admin' | 'authorized_ncs' | 'mock';
  notes: string;
}

export interface CustomsClearanceInquiryInput {
  vin: string;
  customsReferenceNumber?: string;
  platformDocuments?: Array<{
    status: 'pending' | 'approved' | 'rejected';
    customsReferenceNumber?: string;
    summary?: string;
    reviewedAt?: Date;
  }>;
}

export interface CustomsClearanceInquiryResult {
  provider: 'manual_admin' | 'authorized_ncs' | 'mock';
  officialApiVerified: boolean;
  officialApiStatus: 'verified_cleared' | 'flagged_unpaid' | 'not_found' | 'unconfigured' | 'provider_error';
  platformDocumentStatus: 'moderator_approved' | 'pending_review' | 'rejected' | 'not_submitted';
  customsReferenceNumber?: string;
  dutyPaymentRecord?: {
    dutyPaid: boolean;
    commandOffice?: string;
    assessmentDate?: string;
    sgdNumber?: string;
  } | null;
  message: string;
  checkedAt: string;
}

export interface CustomsVerificationAdapter {
  submitCustomsDocument(
    input: SubmitCustomsVerificationInput,
  ): Promise<SubmitCustomsVerificationResult>;
  inquireCustomsClearance(
    input: CustomsClearanceInquiryInput,
  ): Promise<CustomsClearanceInquiryResult>;
}

function resolvePlatformDocStatus(
  docs?: CustomsClearanceInquiryInput['platformDocuments'],
): {
  status: CustomsClearanceInquiryResult['platformDocumentStatus'];
  ref?: string;
} {
  if (!docs || docs.length === 0) {
    return { status: 'not_submitted' };
  }
  const approved = docs.find((d) => d.status === 'approved');
  if (approved) {
    return { status: 'moderator_approved', ref: approved.customsReferenceNumber };
  }
  const pending = docs.find((d) => d.status === 'pending');
  if (pending) {
    return { status: 'pending_review', ref: pending.customsReferenceNumber };
  }
  return { status: 'rejected', ref: docs[0]?.customsReferenceNumber };
}

const ExternalNcsResponseSchema = z.object({
  cleared: z.boolean(),
  dutyPaid: z.boolean(),
  commandOffice: z.string().optional(),
  assessmentDate: z.string().optional(),
  sgdNumber: z.string().optional(),
});

export class ManualAdminCustomsAdapter implements CustomsVerificationAdapter {
  async submitCustomsDocument(
    input: SubmitCustomsVerificationInput,
  ): Promise<SubmitCustomsVerificationResult> {
    const adapterReference = `MAN_CUST_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    logger.info(
      {
        listingId: input.listingId,
        customsReferenceNumber: input.customsReferenceNumber,
        adapterReference,
      },
      '[ManualAdminCustomsAdapter] Queued customs duty document for moderator review',
    );
    return {
      adapterReference,
      initialStatus: 'pending',
      provider: 'manual_admin',
      notes: 'Queued for human moderator inspection of Nigeria Customs Service duty papers.',
    };
  }

  async inquireCustomsClearance(
    input: CustomsClearanceInquiryInput,
  ): Promise<CustomsClearanceInquiryResult> {
    const docSummary = resolvePlatformDocStatus(input.platformDocuments);
    const refNumber = input.customsReferenceNumber || docSummary.ref;

    let message =
      'Direct Nigeria Customs Service (NCS) electronic database API is not connected (NCS_API_URL / NCS_API_KEY unconfigured). ';
    if (docSummary.status === 'moderator_approved') {
      message +=
        'However, uploaded customs duty documents on this listing have been reviewed by a platform moderator. Always inspect original physical NCS papers before payment.';
    } else if (docSummary.status === 'pending_review') {
      message +=
        'Seller has uploaded customs documentation which is currently awaiting moderator review.';
    } else {
      message += 'No verified customs clearance documents were found on file for this vehicle.';
    }

    return {
      provider: 'manual_admin',
      officialApiVerified: false,
      officialApiStatus: 'unconfigured',
      platformDocumentStatus: docSummary.status,
      customsReferenceNumber: refNumber,
      dutyPaymentRecord: null,
      message,
      checkedAt: new Date().toISOString(),
    };
  }
}

export class AuthorizedNcsCustomsAdapter implements CustomsVerificationAdapter {
  private fallback = new ManualAdminCustomsAdapter();

  async submitCustomsDocument(
    input: SubmitCustomsVerificationInput,
  ): Promise<SubmitCustomsVerificationResult> {
    return this.fallback.submitCustomsDocument(input);
  }

  async inquireCustomsClearance(
    input: CustomsClearanceInquiryInput,
  ): Promise<CustomsClearanceInquiryResult> {
    const docSummary = resolvePlatformDocStatus(input.platformDocuments);
    const refNumber = input.customsReferenceNumber || docSummary.ref;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(`${env.NCS_API_URL.replace(/\/+$/, '')}/v1/clearance/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.NCS_API_KEY}`,
        },
        body: JSON.stringify({
          vin: input.vin.trim().toUpperCase(),
          customsReferenceNumber: refNumber,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`NCS API HTTP ${response.status}`);
      }

      const raw = await response.json();
      const parsed = ExternalNcsResponseSchema.parse(raw);

      return {
        provider: 'authorized_ncs',
        officialApiVerified: true,
        officialApiStatus: parsed.cleared ? 'verified_cleared' : 'flagged_unpaid',
        platformDocumentStatus: docSummary.status,
        customsReferenceNumber: parsed.sgdNumber || refNumber,
        dutyPaymentRecord: {
          dutyPaid: parsed.dutyPaid,
          commandOffice: parsed.commandOffice,
          assessmentDate: parsed.assessmentDate,
          sgdNumber: parsed.sgdNumber,
        },
        message: parsed.cleared
          ? 'Customs clearance and import duty verified via authorized NCS provider.'
          : 'Authorized NCS provider indicates incomplete or unpaid duty clearance.',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      logger.error({ err, vin: input.vin }, '[AuthorizedNcsCustomsAdapter] NCS API inquiry failed');
      return {
        provider: 'authorized_ncs',
        officialApiVerified: false,
        officialApiStatus: 'provider_error',
        platformDocumentStatus: docSummary.status,
        customsReferenceNumber: refNumber,
        dutyPaymentRecord: null,
        message:
          'Could not retrieve live customs duty record from NCS provider. Only platform document review status is shown.',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}

export class MockCustomsAdapter implements CustomsVerificationAdapter {
  private manual = new ManualAdminCustomsAdapter();

  async submitCustomsDocument(
    input: SubmitCustomsVerificationInput,
  ): Promise<SubmitCustomsVerificationResult> {
    const adapterReference = `MOCK_CUST_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const autoApprove = Boolean(
      input.customsReferenceNumber &&
        input.customsReferenceNumber.trim().toUpperCase().startsWith('NCS-AUTO'),
    );
    return {
      adapterReference,
      initialStatus: autoApprove ? 'approved' : 'pending',
      provider: 'mock',
      notes: autoApprove
        ? 'Mock auto-approved via NCS-AUTO test prefix'
        : 'Queued for moderator review',
    };
  }

  async inquireCustomsClearance(
    input: CustomsClearanceInquiryInput,
  ): Promise<CustomsClearanceInquiryResult> {
    return this.manual.inquireCustomsClearance(input);
  }
}

export const customsVerificationAdapter: CustomsVerificationAdapter =
  env.CUSTOMS_VERIFICATION_PROVIDER === 'authorized_ncs'
    ? new AuthorizedNcsCustomsAdapter()
    : env.CUSTOMS_VERIFICATION_PROVIDER === 'mock'
      ? new MockCustomsAdapter()
      : new ManualAdminCustomsAdapter();
