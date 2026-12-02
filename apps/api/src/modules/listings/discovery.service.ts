import { SALVAGE_CONDITIONS, type VehiclePreferenceType } from '@autodey/shared';
import { FavoriteModel, ListingModel, UserModel } from '../../models/index.js';

/**
 * Structured vehicle preference classifier.
 * Assigns structured taxonomy tags ('luxury', 'sporty', 'rugged', 'family', 'economy')
 * to listings when created or seeded so searches query structured indexed attributes.
 */
export function classifyVehiclePreferences(input: {
  make: string;
  model: string;
  trim?: string;
  bodyType: string;
  fuelType?: string;
  drivetrain?: string;
  priceKobo?: number;
  existingPreferences?: VehiclePreferenceType[];
}): VehiclePreferenceType[] {
  const tags = new Set<VehiclePreferenceType>(input.existingPreferences ?? []);
  const make = input.make.toLowerCase();
  const model = input.model.toLowerCase();
  const trim = (input.trim || '').toLowerCase();
  const body = input.bodyType.toLowerCase();

  // Luxury classification
  if (
    ['lexus', 'mercedes-benz', 'bmw', 'range rover', 'porsche', 'audi', 'infiniti'].includes(make) ||
    trim.includes('luxury') ||
    trim.includes('platinum') ||
    trim.includes('executive') ||
    trim.includes('xle') ||
    model.includes('avalon') ||
    model.includes('land cruiser')
  ) {
    tags.add('luxury');
  }

  // Sporty classification
  if (
    ['coupe', 'convertible'].includes(body) ||
    trim.includes('sport') ||
    trim.includes('amg') ||
    trim.includes('xse') ||
    trim.includes('sr') ||
    model.includes('mustang') ||
    model.includes('is 250') ||
    model.includes('cla')
  ) {
    tags.add('sporty');
  }

  // Rugged / off-road classification
  if (
    ['pickup', 'truck'].includes(body) ||
    input.drivetrain === '4wd' ||
    input.drivetrain === 'awd' ||
    ['hilux', 'prado', 'land cruiser', 'gx 460', 'lx 570', 'ranger', 'f-150', 'explorer', '4runner'].some((m) =>
      model.includes(m),
    ) ||
    trim.includes('4x4') ||
    trim.includes('4wd') ||
    trim.includes('awd') ||
    trim.includes('adventure') ||
    trim.includes('4matic')
  ) {
    tags.add('rugged');
  }

  // Family-oriented classification
  if (
    ['suv', 'crossover', 'minivan', 'wagon', 'bus'].includes(body) ||
    ['sienna', 'odyssey', 'highlander', 'pilot', 'santa fe', 'sorento', 'pathfinder', 'rav4', 'cr-v'].some((m) =>
      model.includes(m),
    )
  ) {
    tags.add('family');
  }

  // Economy-oriented classification
  if (
    ['hatchback', 'motorcycle'].includes(body) ||
    input.fuelType === 'hybrid' ||
    input.fuelType === 'electric' ||
    input.fuelType === 'cng' ||
    ['corolla', 'rio', 'picanto', 'elantra', 'accent', 'civic', 'city', 'sentra', 'almera', 'golf', '406', 'matrix'].some(
      (m) => model.includes(m),
    ) ||
    trim.includes('eco')
  ) {
    tags.add('economy');
  }

  if (tags.size === 0) {
    tags.add(body === 'suv' || body === 'crossover' ? 'family' : 'economy');
  }

  return Array.from(tags);
}

export function inferDefaultDrivetrain(input: {
  make: string;
  model: string;
  trim?: string;
  bodyType: string;
}): 'fwd' | 'rwd' | 'awd' | '4wd' {
  const combined = `${input.make} ${input.model} ${input.trim || ''}`.toLowerCase();
  if (
    combined.includes('4x4') ||
    combined.includes('4wd') ||
    combined.includes('hilux') ||
    combined.includes('gx 460') ||
    combined.includes('land cruiser') ||
    combined.includes('prado')
  ) {
    return '4wd';
  }
  if (combined.includes('awd') || combined.includes('4matic')) {
    return 'awd';
  }
  if (input.make.toLowerCase() === 'mercedes-benz' || combined.includes('mustang')) {
    return 'rwd';
  }
  return 'fwd';
}

export interface BudgetDiscoveryParams {
  minBudgetKobo?: number;
  maxBudgetKobo?: number;
  bodyTypes?: string[];
  preferences?: VehiclePreferenceType[];
  yearMin?: number;
  yearMax?: number;
  transmission?: string;
  fuelType?: string;
  condition?: string;
  state?: string;
  includeNearbyAlternatives?: boolean;
  includeSalvage?: boolean;
  viewerUserId?: string;
  limit?: number;
}

export async function discoverBudgetRecommendations(params: BudgetDiscoveryParams) {
  const query: Record<string, unknown> = {
    status: 'active',
  };

  // Exclude salvage/accident/scrap from standard recommendations unless explicitly requested
  if (params.condition && params.condition !== 'all') {
    query.condition = params.condition;
  } else if (!params.includeSalvage) {
    query.condition = { $nin: [...SALVAGE_CONDITIONS] };
  }

  const effectiveCeilingKobo =
    typeof params.maxBudgetKobo === 'number' && params.maxBudgetKobo > 0
      ? params.includeNearbyAlternatives
        ? Math.round(params.maxBudgetKobo * 1.15)
        : params.maxBudgetKobo
      : undefined;

  if (
    (typeof params.minBudgetKobo === 'number' && params.minBudgetKobo > 0) ||
    effectiveCeilingKobo !== undefined
  ) {
    const priceCond: Record<string, number> = {};
    if (typeof params.minBudgetKobo === 'number' && params.minBudgetKobo > 0) {
      priceCond.$gte = params.minBudgetKobo;
    }
    if (effectiveCeilingKobo !== undefined) {
      priceCond.$lte = effectiveCeilingKobo;
    }
    query.priceKobo = priceCond;
  }

  const cleanBodyTypes = (params.bodyTypes ?? []).filter((b) => b && b !== 'all');
  if (cleanBodyTypes.length > 0) {
    // When user selects 'suv' or 'crossover', keep exact structured match
    query.bodyType = { $in: cleanBodyTypes };
  }

  if (params.transmission && params.transmission !== 'all') {
    query.transmission = params.transmission;
  }
  if (params.fuelType && params.fuelType !== 'all') {
    query.fuelType = params.fuelType;
  }
  if (params.state && params.state !== 'All') {
    query.state = params.state;
  }
  if (params.yearMin || params.yearMax) {
    const yearCond: Record<string, number> = {};
    if (params.yearMin) yearCond.$gte = params.yearMin;
    if (params.yearMax) yearCond.$lte = params.yearMax;
    query.year = yearCond;
  }

  const cleanPrefs = (params.preferences ?? []).filter(Boolean);
  if (cleanPrefs.length > 0) {
    // Support structured preferences stored on DB OR derived for legacy documents not yet backfilled
    query.$or = [
      { preferences: { $in: cleanPrefs } },
      { preferences: { $size: 0 } },
      { preferences: { $exists: false } },
    ];
  }

  const docs = await ListingModel.find(query)
    .limit(120)
    .populate('sellerId', 'displayName avatarUrl verification responseStats state lga')
    .populate('auctionId')
    .lean();

  let favoriteSet = new Set<string>();
  if (params.viewerUserId) {
    const favs = await FavoriteModel.find({
      userId: params.viewerUserId,
      listingId: { $in: docs.map((d) => d._id) },
    }).lean();
    favoriteSet = new Set(favs.map((f) => String(f.listingId)));
  }

  const scored = docs
    .map((doc) => {
      const effectivePrefs =
        doc.preferences && doc.preferences.length > 0
          ? doc.preferences
          : classifyVehiclePreferences({
              make: doc.make,
              model: doc.model,
              trim: doc.trim,
              bodyType: doc.bodyType,
              fuelType: doc.fuelType,
              drivetrain: doc.drivetrain,
              priceKobo: doc.priceKobo,
            });

      const matchedPrefs = cleanPrefs.filter((p) => effectivePrefs.includes(p));
      if (cleanPrefs.length > 0 && matchedPrefs.length === 0) {
        return null;
      }

      const isNearbyAlternative = Boolean(
        params.maxBudgetKobo && doc.priceKobo > params.maxBudgetKobo,
      );

      // Compute relevance score
      let relevanceScore = 0;
      if (!isNearbyAlternative) relevanceScore += 50; // Strict in-budget priority
      relevanceScore += matchedPrefs.length * 25;
      if (doc.badges?.vinChecked) relevanceScore += 10;
      if (doc.badges?.customsReviewed) relevanceScore += 10;
      if (doc.badges?.inspected) relevanceScore += 12;

      // Prefer vehicles utilizing budget effectively (e.g. ₦45M-₦60M for a ₦60M luxury buyer rather than ₦2M)
      if (params.maxBudgetKobo && params.maxBudgetKobo > 0 && !isNearbyAlternative) {
        const utilization = doc.priceKobo / params.maxBudgetKobo;
        relevanceScore += Math.round(Math.min(1, Math.max(0, utilization)) * 20);
      }

      relevanceScore += Math.max(0, doc.year - 2010);

      const seller =
        doc.sellerId && typeof doc.sellerId === 'object' && 'displayName' in doc.sellerId
          ? (doc.sellerId as unknown as {
              _id: { toString(): string };
              displayName: string;
              avatarUrl?: string;
              verification: {
                phoneVerified: boolean;
                idVerified: boolean;
                dealerVerified: boolean;
              };
              responseStats?: { ratePercent: number };
            })
          : null;

      return {
        relevanceScore,
        matchedPreferences: matchedPrefs,
        isNearbyAlternative,
        budgetDeltaPercent:
          params.maxBudgetKobo && params.maxBudgetKobo > 0
            ? Math.round(((doc.priceKobo - params.maxBudgetKobo) / params.maxBudgetKobo) * 100)
            : null,
        item: {
          id: doc._id.toString(),
          slug: doc.slug,
          title: doc.title,
          category: doc.category,
          make: doc.make,
          model: doc.model,
          trim: doc.trim,
          year: doc.year,
          condition: doc.condition,
          mileageKm: doc.mileageKm,
          transmission: doc.transmission,
          fuelType: doc.fuelType,
          bodyType: doc.bodyType,
          driveSide: doc.driveSide,
          drivetrain:
            doc.drivetrain ||
            inferDefaultDrivetrain({
              make: doc.make,
              model: doc.model,
              trim: doc.trim,
              bodyType: doc.bodyType,
            }),
          engineSize: doc.engineSize,
          preferences: effectivePrefs,
          damageDetails: doc.damageDetails,
          state: doc.state,
          lga: doc.lga,
          priceKobo: doc.priceKobo,
          negotiable: doc.negotiable,
          coverPhotoUrl: doc.coverPhotoUrl,
          badges: doc.badges,
          status: doc.status,
          isAuction: doc.isAuction,
          isFavorited: favoriteSet.has(doc._id.toString()),
          seller: seller
            ? {
                id: seller._id.toString(),
                displayName: seller.displayName,
                avatarUrl: seller.avatarUrl,
                badges: seller.verification,
                responseRatePercent: seller.responseStats?.ratePercent ?? 95,
              }
            : null,
        },
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.relevanceScore - a.relevanceScore);

  const maxLimit = Math.min(Math.max(params.limit ?? 24, 1), 60);
  const sliced = scored.slice(0, maxLimit);

  return {
    totalMatched: scored.length,
    recommendations: sliced.map((s) => ({
      ...s.item,
      relevanceScore: s.relevanceScore,
      matchedPreferences: s.matchedPreferences,
      isNearbyAlternative: s.isNearbyAlternative,
      budgetDeltaPercent: s.budgetDeltaPercent,
    })),
  };
}

export { UserModel };
