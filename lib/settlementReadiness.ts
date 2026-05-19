import type { Deal, Expense, Recoup, Settlement, TicketSale } from "@/db/schema";

type Accent = "brand" | "amber" | "rose";

export type ReadinessFlag = {
  label: string;
  detail: string;
  severity: "medium" | "high";
};

export type ReadinessCalculationComparison = {
  recoupAmount: number;
  percentage: number;
  resolvedBasis: number;
  resolvedPayout: number;
  originalVenueBasis: number;
  originalVenuePayout: number;
  concessionRisk: number;
  expenseBucketInResolvedRead: number;
};

export type SettlementReadinessReview = {
  statusLabel: string;
  statusDescription: string;
  accent: Accent;
  detectedDeal: {
    title: string;
    guarantee?: number | null;
    percentage?: number | null;
    basis?: string | null;
    expenseCap?: number | null;
    recoupSummary?: string;
  };
  flags: ReadinessFlag[];
  comparison?: ReadinessCalculationComparison;
  walkthrough: string;
  auditTrail: string[];
};

type Input = {
  deal: Deal;
  ticketSales: TicketSale[];
  expenses: Expense[];
  settlement?: Settlement | null;
  recoups: Recoup[];
};

const SUPPORTED_BY_CURRENT_TOOL = new Set(["flat", "percentage_of_gross"]);

export function buildSettlementReadinessReview(input: Input): SettlementReadinessReview {
  const { deal, ticketSales, expenses, settlement, recoups } = input;

  const gross = settlement?.grossBoxOffice ?? ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const fees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const netAfterFees = gross - fees;
  const passedThroughExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const notes = deal.dealNotesFreetext ?? "";
  const lowerNotes = notes.toLowerCase();

  const disputedRecoups = recoups.filter((r) => r.status === "disputed");
  const marketingRecoups = recoups.filter((r) => r.category === "marketing");
  const marketingRecoupAmount =
    marketingRecoups.reduce((sum, r) => sum + r.amount, 0) ||
    extractMarketingRecoupAmount(notes);

  const mentionsRecoup = lowerNotes.includes("recoup");
  const mentionsAgainstGross = lowerNotes.includes("against gross");
  const mentionsAmbiguity =
    lowerNotes.includes("ambiguous") ||
    lowerNotes.includes("disputed") ||
    lowerNotes.includes("concession");

  const positiveSignoff =
    !!settlement?.signoffText &&
    /looks good|sign off|ok|👍|approved/i.test(settlement.signoffText);

  const flags: ReadinessFlag[] = [];

  if (!SUPPORTED_BY_CURRENT_TOOL.has(deal.dealType)) {
    flags.push({
      label: "Current calculator cannot settle this deal type",
      detail: `${deal.dealType} deals are outside the reliable scope of the existing in-app settlement engine.`,
      severity: "medium",
    });
  }

  if (deal.dealType === "vs" && mentionsRecoup) {
    flags.push({
      label: "Recoup treatment needs confirmation",
      detail: mentionsAgainstGross
        ? `Deal notes mention a marketing recoup "against gross", which can be read as either outside or inside the expense cap.`
        : "Deal notes mention a recoup, but the deduction order is not made explicit.",
      severity: "high",
    });
  }

  if (disputedRecoups.length > 0) {
    const total = disputedRecoups.reduce((sum, r) => sum + r.amount, 0);
    flags.push({
      label: "Disputed recoup line item",
      detail: `${disputedRecoups.length} recoup line item(s) are marked disputed, totaling $${total.toLocaleString()}.`,
      severity: "high",
    });
  }

  if (mentionsAmbiguity) {
    flags.push({
      label: "Deal note was amended after a dispute",
      detail: "The free-text note references ambiguity, dispute, or concession after settlement.",
      severity: "high",
    });
  }

  if (settlement?.status === "disputed" && positiveSignoff) {
    flags.push({
      label: "Lifecycle status conflicts with sign-off language",
      detail: `Settlement status is disputed, but artist-team sign-off says "${settlement.signoffText}".`,
      severity: "medium",
    });
  }

  const comparison = buildVsRecoupComparison({
    deal,
    gross,
    fees,
    settlement,
    marketingRecoupAmount,
  });

  const highRisk = flags.some((f) => f.severity === "high");
  const statusLabel = highRisk ? "Needs review before settlement" : "Ready to settle";
  const statusDescription = highRisk
    ? "Do not treat the final payout as self-explanatory. Mariana should confirm the ambiguous terms and use the walkthrough below before sending the settlement."
    : "No major deal-term or recoup ambiguity detected from the available data.";

  const detectedTitle =
    deal.dealType === "vs" && deal.guaranteeAmount != null && deal.percentage != null
      ? `$${deal.guaranteeAmount.toLocaleString()} guarantee vs ${(deal.percentage * 100).toFixed(0)}% of ${deal.percentageBasis ?? "net"}`
      : `${deal.dealType.replaceAll("_", " ")} deal`;

  const recoupSummary =
    marketingRecoupAmount > 0
      ? `$${marketingRecoupAmount.toLocaleString()} marketing recoup detected`
      : mentionsRecoup
        ? "Recoup mentioned in free-text notes"
        : undefined;

  return {
    statusLabel,
    statusDescription,
    accent: highRisk ? "rose" : "brand",
    detectedDeal: {
      title: detectedTitle,
      guarantee: deal.guaranteeAmount,
      percentage: deal.percentage,
      basis: deal.percentageBasis,
      expenseCap: deal.expenseCap,
      recoupSummary,
    },
    flags,
    comparison,
    walkthrough: buildWalkthrough({
      deal,
      gross,
      fees,
      netAfterFees,
      passedThroughExpenses,
      comparison,
      marketingRecoupAmount,
      highRisk,
    }),
    auditTrail: [
      "Deal notes used as source of truth because structured fields may miss negotiated nuance.",
      "Ticket gross and fees come from integrated ticketing records.",
      "Passed-through expenses come from entered expense rows, excluding absorbed venue costs.",
      recoups.length > 0
        ? "Recoup line items are checked separately because they have their own dispute lifecycle."
        : "No structured recoup line items were found.",
      settlement?.signoffText
        ? "Artist-team sign-off text is checked against lifecycle status."
        : "No artist-team sign-off text found.",
    ],
  };
}

function buildVsRecoupComparison({
  deal,
  gross,
  fees,
  settlement,
  marketingRecoupAmount,
}: {
  deal: Deal;
  gross: number;
  fees: number;
  settlement?: Settlement | null;
  marketingRecoupAmount: number;
}): ReadinessCalculationComparison | undefined {
  if (
    deal.dealType !== "vs" ||
    !deal.percentage ||
    !settlement?.totalToArtist ||
    marketingRecoupAmount <= 0
  ) {
    return undefined;
  }

  const resolvedPayout = settlement.totalToArtist;
  const resolvedBasis = Math.round(resolvedPayout / deal.percentage);
  const concessionRisk = Math.round(marketingRecoupAmount * deal.percentage);
  const originalVenueBasis = resolvedBasis - marketingRecoupAmount;
  const originalVenuePayout = Math.round(originalVenueBasis * deal.percentage);
  const expenseBucketInResolvedRead = Math.round(gross - fees - resolvedBasis);

  return {
    recoupAmount: marketingRecoupAmount,
    percentage: deal.percentage,
    resolvedBasis,
    resolvedPayout,
    originalVenueBasis,
    originalVenuePayout,
    concessionRisk,
    expenseBucketInResolvedRead,
  };
}

function buildWalkthrough({
  deal,
  gross,
  fees,
  netAfterFees,
  passedThroughExpenses,
  comparison,
  marketingRecoupAmount,
  highRisk,
}: {
  deal: Deal;
  gross: number;
  fees: number;
  netAfterFees: number;
  passedThroughExpenses: number;
  comparison?: ReadinessCalculationComparison;
  marketingRecoupAmount: number;
  highRisk: boolean;
}) {
  if (comparison && deal.guaranteeAmount != null) {
    return `The deal is a $${deal.guaranteeAmount.toLocaleString()} guarantee versus ${(comparison.percentage * 100).toFixed(0)}% of net after expenses. Gross box office is $${gross.toLocaleString()} and ticketing fees are $${fees.toLocaleString()}. The ambiguous item is the $${marketingRecoupAmount.toLocaleString()} marketing recoup. This review treats it as part of the capped expense bucket because the logged settlement reflects the resolved interpretation. Artist payout: $${comparison.resolvedPayout.toLocaleString()}. Flag for future deals: marketing recoups should say explicitly whether they are included in the expense cap or in addition to it.`;
  }

  return highRisk
    ? `This settlement has deal-term or recoup risk. Gross box office is $${gross.toLocaleString()}, ticketing fees are $${fees.toLocaleString()}, net after fees is $${netAfterFees.toLocaleString()}, and passed-through expenses currently total $${passedThroughExpenses.toLocaleString()}. Mariana should confirm the ambiguous terms before sharing a final payout.`
    : `Gross box office is $${gross.toLocaleString()}, ticketing fees are $${fees.toLocaleString()}, net after fees is $${netAfterFees.toLocaleString()}, and passed-through expenses total $${passedThroughExpenses.toLocaleString()}. No major readiness flags were detected.`;
}

function extractMarketingRecoupAmount(notes: string): number {
  const patterns = [
    /marketing recoup of \$?([\d,]+)/i,
    /\$?([\d,]+)\s+marketing recoup/i,
  ];

  for (const pattern of patterns) {
    const match = notes.match(pattern);
    if (match?.[1]) {
      return Number(match[1].replaceAll(",", ""));
    }
  }

  return 0;
}
