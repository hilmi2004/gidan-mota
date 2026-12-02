import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface PoliceVerificationResult {
  provider: 'npf_cmr_live' | 'unconfigured';
  status: 'clear' | 'stolen_alert' | 'unavailable_unconfigured' | 'provider_error';
  /**
   * Strictly false unless verified directly against an authorized Nigeria Police Force
   * Central Motor Registry (NPF e-CMR) endpoint. Never simulated or faked.
   */
  officialPoliceConfirmation: boolean;
  alertDetails?: {
    caseReference?: string;
    reportedState?: string;
    reportedAt?: string;
    summary?: string;
  } | null;
  message: string;
  checkedAt: string;
}

export interface PoliceVerificationAdapter {
  checkStolenStatus(vin: string): Promise<PoliceVerificationResult>;
}

const ExternalPoliceResponseSchema = z.object({
  stolen: z.boolean(),
  officialConfirmation: z.literal(true),
  caseReference: z.string().optional(),
  reportedState: z.string().optional(),
  reportedAt: z.string().optional(),
  summary: z.string().optional(),
});

/**
 * Default adapter when official NPF Central Motor Registry API credentials are not configured.
 * Never simulates or fabricates police database clearance.
 */
export class UnconfiguredPoliceAdapter implements PoliceVerificationAdapter {
  async checkStolenStatus(_vin: string): Promise<PoliceVerificationResult> {
    return {
      provider: 'unconfigured',
      status: 'unavailable_unconfigured',
      officialPoliceConfirmation: false,
      alertDetails: null,
      message:
        'Direct Nigeria Police Force (NPF e-CMR) database integration requires official law-enforcement API credentials (NPF_CMR_API_URL & NPF_CMR_API_KEY). Do not treat unverified status as official police clearance; verify physical e-CMR certificate independently.',
      checkedAt: new Date().toISOString(),
    };
  }
}

/**
 * Live adapter for authorized Nigeria Police Force Central Motor Registry (NPF e-CMR) integration.
 */
export class AuthorizedNpfPoliceAdapter implements PoliceVerificationAdapter {
  async checkStolenStatus(vin: string): Promise<PoliceVerificationResult> {
    const normalizedVin = vin.trim().toUpperCase();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(
        `${env.NPF_CMR_API_URL.replace(/\/+$/, '')}/vehicles/stolen-check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.NPF_CMR_API_KEY}`,
          },
          body: JSON.stringify({ vin: normalizedVin }),
          signal: controller.signal,
        },
      );
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`NPF CMR API returned HTTP ${response.status}`);
      }

      const rawJson = await response.json();
      const parsed = ExternalPoliceResponseSchema.parse(rawJson);

      return {
        provider: 'npf_cmr_live',
        status: parsed.stolen ? 'stolen_alert' : 'clear',
        officialPoliceConfirmation: true,
        alertDetails: parsed.stolen
          ? {
              caseReference: parsed.caseReference,
              reportedState: parsed.reportedState,
              reportedAt: parsed.reportedAt,
              summary: parsed.summary || 'Active stolen/flagged vehicle alert on NPF registry.',
            }
          : null,
        message: parsed.stolen
          ? 'ALERT: Vehicle has an active flag in the connected police registry.'
          : 'No stolen vehicle record found in the connected NPF registry at the time of inquiry.',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      logger.error({ err, vin: normalizedVin }, '[AuthorizedNpfPoliceAdapter] Registry query failed');
      return {
        provider: 'npf_cmr_live',
        status: 'provider_error',
        officialPoliceConfirmation: false,
        alertDetails: null,
        message:
          'Unable to retrieve live response from the configured police registry provider. Status could not be confirmed.',
        checkedAt: new Date().toISOString(),
      };
    }
  }
}

export const policeVerificationAdapter: PoliceVerificationAdapter =
  env.POLICE_VERIFICATION_PROVIDER === 'npf_cmr'
    ? new AuthorizedNpfPoliceAdapter()
    : new UnconfiguredPoliceAdapter();
