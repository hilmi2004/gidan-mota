import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  History,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { validateVinFormat } from '@autodey/shared';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../lib/api';
import { useAppStore } from '../../stores/useAppStore';

interface VerificationRecord {
  _id: string;
  vin: string;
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
    comparedListingId: string;
    listingTitle: string;
    mismatchFlag: boolean;
    discrepancies: Array<{
      field: string;
      listingValue: string;
      decodedValue: string;
      message: string;
    }>;
  } | null;
  duplicateActiveListingsCount: number;
  communityFlaggedAlertsCount: number;
  policeCheck: {
    provider: 'npf_cmr_live' | 'unconfigured';
    status: 'clear' | 'stolen_alert' | 'unavailable_unconfigured' | 'provider_error';
    officialPoliceConfirmation: boolean;
    alertDetails?: {
      caseReference?: string;
      reportedState?: string;
      reportedAt?: string;
      summary?: string;
    } | null;
    message: string;
    checkedAt: string;
  };
  customsCheck: {
    provider: 'manual_admin' | 'authorized_ncs' | 'mock';
    officialApiVerified: boolean;
    officialApiStatus: string;
    platformDocumentStatus:
      | 'moderator_approved'
      | 'pending_review'
      | 'rejected'
      | 'not_submitted';
    customsReferenceNumber?: string;
    dutyPaymentRecord?: {
      dutyPaid?: boolean;
      commandOffice?: string;
      assessmentDate?: string;
      sgdNumber?: string;
    } | null;
    message: string;
    checkedAt: string;
  };
  createdAt: string;
}

export const VehicleVerificationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const user = useAppStore((s) => s.user);

  const [vinInput, setVinInput] = useState(searchParams.get('vin') || '');
  const [customsRef, setCustomsRef] = useState('');
  const [listingId] = useState(searchParams.get('listingId') || '');

  const [submitting, setSubmitting] = useState(false);
  const [activeReport, setActiveReport] = useState<VerificationRecord | null>(null);
  const [history, setHistory] = useState<VerificationRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadHistory = async () => {
    if (!user) return;
    setLoadingHistory(true);
    try {
      const res = await apiRequest<{ verifications: VerificationRecord[] }>(
        '/verifications/history',
      );
      setHistory(res.verifications ?? []);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [user]);

  const vinFormatPreview = vinInput.trim() ? validateVinFormat(vinInput) : null;

  const handleRunVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      pushToast({
        type: 'info',
        title: 'Sign in required',
        message: 'Sign in to run a vehicle authenticity check and save your verification report.',
      });
      navigate('/auth');
      return;
    }

    const check = validateVinFormat(vinInput);
    if (!check.valid) {
      pushToast({
        type: 'error',
        title: 'Invalid VIN Format',
        message: check.reason || 'Enter a valid 17-character VIN (excluding I, O, Q).',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ verification: VerificationRecord }>('/verifications/check', {
        method: 'POST',
        body: JSON.stringify({
          vin: check.normalized,
          ...(listingId ? { listingId } : {}),
          ...(customsRef.trim() ? { customsReferenceNumber: customsRef.trim() } : {}),
        }),
      });
      setActiveReport(res.verification);
      void loadHistory();
      pushToast({
        type: 'success',
        title: 'Verification Report Generated',
        message: `Completed VIN, Customs & Registry check for ${check.normalized}.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Verification Failed',
        message: err instanceof Error ? err.message : 'Unable to complete verification.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-600">
          <ShieldCheck className="w-4 h-4" />
          Vehicle Authenticity & Documentation Center
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-ink">
          VIN, Customs Clearance & Stolen Registry Check
        </h1>
        <p className="text-sm text-ink-secondary max-w-3xl">
          Verify a vehicle’s 17-character chassis/VIN against manufacturer records, cross-check
          seller listing claims for year/model tampering, inspect Nigeria Customs Service (NCS)
          clearance records, and check law-enforcement stolen vehicle alert status.
        </p>
      </div>

      {/* Verification Input Form */}
      <Card padding="lg" className="border-brand-500/30">
        <form onSubmit={handleRunVerification} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <div className="md:col-span-2">
              <Input
                label="17-Character VIN / Chassis Number"
                value={vinInput}
                onChange={(e) => setVinInput(e.target.value.toUpperCase())}
                placeholder="e.g. 4T1BF1FK5JU123456"
                maxLength={17}
                tabular
                error={
                  vinFormatPreview && !vinFormatPreview.valid ? vinFormatPreview.reason : undefined
                }
                helperText="Found on the driver-side dashboard windshield base, door jamb sticker, or customs papers."
              />
            </div>
            <div>
              <Input
                label="Customs SGD / Reference No. (Optional)"
                value={customsRef}
                onChange={(e) => setCustomsRef(e.target.value)}
                placeholder="e.g. NCS-APAPA-2026-1001"
                helperText="Optional Nigeria Customs duty reference."
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
              <span>Sample VIN:</span>
              <button
                type="button"
                onClick={() => setVinInput('4T1BF1FK5JU123456')}
                className="font-mono underline text-brand-600 hover:text-brand-700"
              >
                4T1BF1FK5JU123456
              </button>
            </div>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              leftIcon={<Search className="w-4 h-4" />}
            >
              Verify Vehicle Now
            </Button>
          </div>
        </form>
      </Card>

      {/* Active Verification Report */}
      {activeReport && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-ink font-mono">{activeReport.vin}</h2>
              <p className="text-xs text-ink-secondary">
                Checked on {new Date(activeReport.createdAt).toLocaleString('en-NG')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant={activeReport.vinFormatValid ? 'vin_checked' : 'neutral'}>
                ISO-3779 VIN Valid
              </Badge>
              {activeReport.checkDigitValid && (
                <Badge variant="phone_verified">Check-Digit Passed</Badge>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 1. Decoded Vehicle Identity */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-ink">
                  1. Manufacturer VIN Identification
                </h3>
                <Badge variant="neutral">
                  Source: {activeReport.decodedVehicle.provider.toUpperCase()}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-control bg-elevated">
                  <span className="text-ink-muted block">Make & Model</span>
                  <span className="font-bold text-ink text-sm">
                    {activeReport.decodedVehicle.make} {activeReport.decodedVehicle.model}
                  </span>
                </div>
                <div className="p-3 rounded-control bg-elevated">
                  <span className="text-ink-muted block">Manufacturing Year</span>
                  <span className="font-bold font-mono text-ink text-sm">
                    {activeReport.decodedVehicle.year}
                  </span>
                </div>
                <div className="p-3 rounded-control bg-elevated">
                  <span className="text-ink-muted block">Body Class</span>
                  <span className="font-semibold text-ink">
                    {activeReport.decodedVehicle.bodyClass || 'Standard Passenger'}
                  </span>
                </div>
                <div className="p-3 rounded-control bg-elevated">
                  <span className="text-ink-muted block">Engine / Powertrain</span>
                  <span className="font-semibold text-ink">
                    {activeReport.decodedVehicle.engineInfo || 'Not specified in WMI'}
                  </span>
                </div>
                {activeReport.decodedVehicle.plantCountry && (
                  <div className="p-3 rounded-control bg-elevated col-span-2">
                    <span className="text-ink-muted block">Assembly Country</span>
                    <span className="font-semibold text-ink">
                      {activeReport.decodedVehicle.plantCountry}
                    </span>
                  </div>
                )}
              </div>
            </Card>

            {/* 2. Listing Discrepancy Check */}
            <Card className="space-y-4">
              <h3 className="text-base font-semibold text-ink">
                2. Marketplace Listing Discrepancy Audit
              </h3>
              {activeReport.listingComparison ? (
                <div className="space-y-3 text-xs">
                  <p className="text-ink-secondary">
                    Compared against listing:{' '}
                    <strong className="text-ink">
                      {activeReport.listingComparison.listingTitle}
                    </strong>
                  </p>
                  {activeReport.listingComparison.mismatchFlag ? (
                    <div className="p-3.5 rounded-control bg-red-500/10 border border-red-500/30 space-y-2">
                      <div className="flex items-center gap-2 text-signal-danger font-bold">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Discrepancies Detected Between VIN & Listing!</span>
                      </div>
                      <ul className="list-disc pl-5 space-y-1 text-ink">
                        {activeReport.listingComparison.discrepancies.map((d, i) => (
                          <li key={i}>{d.message}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-control bg-emerald-500/10 border border-brand-500/30 flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-ink">
                          Listing Specifications Match Decoded VIN
                        </p>
                        <p className="text-ink-secondary mt-0.5">
                          Make, model, and manufacturing year align with manufacturer VIN records.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-ink-secondary">
                  No active marketplace listing is currently bound to this VIN, or verification was
                  run standalone. Active listings with this VIN:{' '}
                  <strong>{activeReport.duplicateActiveListingsCount}</strong>.
                </p>
              )}

              {activeReport.communityFlaggedAlertsCount > 0 && (
                <div className="p-3 rounded-control bg-amber-500/15 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                  <strong>Community Caution:</strong> This listing has{' '}
                  {activeReport.communityFlaggedAlertsCount} user report(s) pending moderator review.
                </div>
              )}
            </Card>

            {/* 3. Police Stolen Vehicle Database Check */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-ink">
                  3. Police Stolen Vehicle Registry (NPF e-CMR)
                </h3>
                {activeReport.policeCheck.officialPoliceConfirmation ? (
                  <Badge
                    variant={
                      activeReport.policeCheck.status === 'stolen_alert'
                        ? 'salvage_warning'
                        : 'id_verified'
                    }
                  >
                    {activeReport.policeCheck.status === 'stolen_alert'
                      ? 'STOLEN ALERT'
                      : 'OFFICIAL NPF CLEAR'}
                  </Badge>
                ) : (
                  <Badge variant="neutral">Unverified / Adapter Unconfigured</Badge>
                )}
              </div>

              <div
                className={`p-3.5 rounded-control border text-xs space-y-1.5 ${
                  activeReport.policeCheck.status === 'stolen_alert'
                    ? 'bg-red-500/10 border-red-500/40'
                    : activeReport.policeCheck.officialPoliceConfirmation
                      ? 'bg-emerald-500/10 border-brand-500/30'
                      : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-ink">
                  <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {activeReport.policeCheck.officialPoliceConfirmation
                      ? 'Official Law-Enforcement Registry Response'
                      : 'Official Police Database Not Connected — Not Official Clearance'}
                  </span>
                </div>
                <p className="text-ink-secondary leading-relaxed">
                  {activeReport.policeCheck.message}
                </p>
              </div>
            </Card>

            {/* 4. Nigeria Customs Service Verification */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-ink">
                  4. Nigeria Customs Service (NCS) Clearance
                </h3>
                {activeReport.customsCheck.officialApiVerified ? (
                  <Badge variant="customs_reviewed">Official NCS Verified</Badge>
                ) : activeReport.customsCheck.platformDocumentStatus === 'moderator_approved' ? (
                  <Badge variant="customs_reviewed">Moderator-Reviewed Papers</Badge>
                ) : (
                  <Badge variant="neutral">Unverified</Badge>
                )}
              </div>

              <div className="p-3.5 rounded-control bg-elevated border border-line text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Direct NCS API Status:</span>
                  <span className="font-semibold text-ink uppercase">
                    {activeReport.customsCheck.officialApiStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">Uploaded Duty Papers:</span>
                  <span className="font-semibold text-ink uppercase">
                    {activeReport.customsCheck.platformDocumentStatus.replace(/_/g, ' ')}
                  </span>
                </div>
                {activeReport.customsCheck.customsReferenceNumber && (
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Reference / SGD No:</span>
                    <span className="font-mono font-semibold text-ink">
                      {activeReport.customsCheck.customsReferenceNumber}
                    </span>
                  </div>
                )}
                <p className="text-ink-secondary pt-1 border-t border-line leading-relaxed">
                  <FileCheck2 className="w-3.5 h-3.5 inline mr-1 text-brand-600" />
                  {activeReport.customsCheck.message}
                </p>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Previous Verification Requests History */}
      <section className="space-y-4 pt-4 border-t border-line">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-brand-600" />
            <h2 className="text-lg font-bold text-ink">Your Saved Verification History</h2>
          </div>
          {!user && (
            <Link to="/auth" className="text-xs font-semibold text-brand-600 hover:underline">
              Sign in to view history →
            </Link>
          )}
        </div>

        {!user ? (
          <Card className="text-xs text-ink-secondary">
            Sign in to persist and review all your previous VIN and customs verification checks.
          </Card>
        ) : loadingHistory ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full rounded-card" />
            <Skeleton className="h-16 w-full rounded-card" />
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-6 h-6" />}
            title="No verification checks yet"
            description="Enter any 17-character VIN above to run your first vehicle authenticity check."
          />
        ) : (
          <div className="space-y-2.5">
            {history.map((rec) => (
              <Card
                key={rec._id}
                interactive
                onClick={() => setActiveReport(rec)}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-sm text-ink">{rec.vin}</span>
                    <span className="text-xs font-semibold text-ink-secondary">
                      • {rec.decodedVehicle.year} {rec.decodedVehicle.make}{' '}
                      {rec.decodedVehicle.model}
                    </span>
                    {rec.listingComparison?.mismatchFlag && (
                      <Badge variant="salvage_warning">Spec Mismatch</Badge>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Customs: {rec.customsCheck.platformDocumentStatus.replace(/_/g, ' ')} • Police
                    Registry:{' '}
                    {rec.policeCheck.officialPoliceConfirmation
                      ? rec.policeCheck.status
                      : 'Unconfigured'}
                  </p>
                </div>
                <span className="text-xs font-mono text-ink-muted shrink-0">
                  {new Date(rec.createdAt).toLocaleDateString('en-NG')}
                </span>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
