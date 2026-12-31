'use client';

import { useMay } from '@/lib/adminTierClient';
import { useState } from 'react';
import { usePanelData } from '@/lib/usePanelData';
import { sendRequest } from '@/lib/sendRequest';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { AskForFeature } from '@/components/AskForFeature';
import { useLocale, useT } from '@/i18n/client';
import { useVertical } from '@/lib/verticalClient';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { planDisplayName, upgradeOffer, type GateInfo, type GateMetric } from '@/lib/upgradePrompt';
import type { PlanAudience } from '@/lib/plans';

// The one door on every plan wall (#1745): a 403 `plan_limit_reached` or
// `feature_locked`, parsed by src/lib/upgradePrompt.ts, rendered as what is
// blocked, the plan that lifts it with its published price, and the next step.
//
// Every word comes from the dictionary — never from the server's English
// `error` field. Presentation only: POST /api/org/plan-change does its own role
// and org checks, and the gate itself stays on the server.
//
// `viewer` decides the action, never the copy of the blocker:
//   admin   — may file the upgrade request (programme wallet only), or ask
//             for the feature itself where no listed plan includes it
//             (POST /api/org/feature-request);
//   staff   — a mentor or a non-request admin surface: told to ask an admin;
//   company — an employer account: asks for the plan too (POST
//             /api/company/plan-request); an admin answers and switches it on.
// NEVER rendered for a mentee (FREE CORE): the mentee-facing gate answers a
// capacity message instead (POST /api/apply → `program_full`).
// One sentence per thing a cap counts; every other line of the prompt is shared.
const LIMIT_BODY: Record<GateMetric, (u: ReturnType<typeof useT>['upgrade']) => string> = {
  ACTIVE_PAIRS: (u) => u.limitBody,
  ADMIN_SEATS: (u) => u.limitBodySeats,
  COMPANIES: (u) => u.limitBodyCompanies,
  PROGRAMS: (u) => u.limitBodyPrograms,
};

export function UpgradePrompt({
  gate,
  viewer: asked,
  audience = 'PROGRAM',
  className = '',
}: {
  gate: GateInfo;
  viewer: 'admin' | 'staff' | 'company';
  audience?: PlanAudience;
  className?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const u = t.upgrade;
  const [request, setRequest] = useState<'idle' | 'sending' | 'sent' | 'failed' | 'seat'>('idle');
  // An admin account that may not change the plan is told who can, like staff.
  const mayAsk = useMay('org.settings.write');
  const viewer = asked === 'admin' && !mayAsk ? 'staff' : asked;
  const isCompany = viewer === 'company';
  // A request still waiting from an earlier visit.
  const waiting = usePanelData<{ open: boolean }>(isCompany ? '/api/company/plan-request' : null);
  const companySent = isCompany && (request === 'sent' || waiting.data?.open === true);
  // The programme price list means nothing to an organization of the other
  // product: it has its own, and no plan request to file.
  const ownPriceList = useVertical() === 'MARKETING' && !isCompany;
  const offer = ownPriceList ? null : upgradeOffer(gate, audience);
  // A feature no listed plan sells this reader is asked for by name.
  const askFor = viewer === 'admin' && !offer && gate.code === 'feature_locked' ? gate.feature : null;
  const money = (eur: number) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(eur);

  const featureName = gate.code === 'feature_locked' ? t.entitlements.features[gate.feature] : '';
  const title = gate.code === 'feature_locked' ? fillTemplate(isCompany ? u.companyFeatureTitle : u.featureTitle, { feature: featureName }) : u.limitTitle;
  const body =
    gate.code === 'feature_locked'
      ? offer
        ? fillTemplate(u.featureBody, { feature: featureName, plan: offer.planName })
        : ownPriceList ? null : u.featureNoPlan
      : fillTemplate(LIMIT_BODY[gate.metric](u), {
          usage: String(gate.usage ?? '?'),
          limit: String(gate.limit ?? '?'),
          plan: planDisplayName(gate.plan) ?? '?',
        });
  const price = offer
    ? offer.yearly !== null
      ? fillTemplate(u.priceYearly, { plan: offer.planName, price: money(offer.yearly) })
      : offer.monthly !== null
        ? fillTemplate(u.priceMonthly, { plan: offer.planName, price: money(offer.monthly) })
        : null
    : null;

  // The request names the offered plan on its yearly price when it has one
  // (Enterprise is annual-only); the operator confirms the rest.
  const canRequest = !!offer && (isCompany ? audience === 'EMPLOYER' && !companySent : viewer === 'admin' && audience === 'PROGRAM');
  const send = async () => {
    if (!offer) return;
    setRequest('sending');
    try {
      if (isCompany) {
        const res = await sendRequest('/api/company/plan-request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan: offer.planKey }),
        });
        setRequest(res.ok ? 'sent' : res.status === 403 ? 'seat' : 'failed');
        return;
      }
      const res = await fetch('/api/org/plan-change', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedPlan: offer.planKey, billingCycle: offer.yearly !== null ? 'YEARLY' : 'MONTHLY' }),
      });
      setRequest(res.ok ? 'sent' : 'failed');
    } catch {
      setRequest('failed');
    }
  };

  return (
    <Card className={`border-amber-200 dark:border-amber-800 ${className}`} data-testid="upgrade-prompt" data-gate={gate.code}>
      <div className="flex items-start gap-3">
        <Lock className="h-5 w-5 text-amber-500 mt-0.5 flex-shrink-0" />
        <div className="min-w-0 space-y-1.5">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</p>
          {body && <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="upgrade-prompt-body">{body}</p>}
          {price && <p className="text-sm font-medium text-gray-900 dark:text-gray-100" data-testid="upgrade-prompt-price">{price}</p>}
          {gate.code === 'plan_limit_reached' && gate.metric === 'ACTIVE_PAIRS' && <p className="text-xs text-gray-500 dark:text-gray-400">{u.reassurance}</p>}
          {viewer === 'staff' && <p className="text-xs text-gray-500 dark:text-gray-400">{u.askAdmin}</p>}
          {isCompany && !companySent && <p className="text-xs text-gray-500 dark:text-gray-400">{u.contactSales}</p>}
          {askFor && <AskForFeature feature={askFor} />}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {canRequest && request !== 'sent' && (
              <Button type="button" size="sm" onClick={send} disabled={request === 'sending'} data-testid="upgrade-prompt-request">
                {request === 'sending' ? u.requesting : u.request}
              </Button>
            )}
            <Link href="/pricing" className="text-sm text-blue-600 dark:text-blue-400 hover:underline" data-testid="upgrade-prompt-pricing">
              {u.seePricing}
            </Link>
          </div>
          {companySent && (
            <p className="text-sm text-green-700 dark:text-green-400" role="status" data-testid="upgrade-prompt-company-sent">{u.companyRequested}</p>
          )}
          {request === 'seat' && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{u.companySeat}</p>}
          {request === 'sent' && !isCompany && (
            <p className="text-sm text-green-700 dark:text-green-400" role="status">
              {u.requested}{' '}
              <Link href="/admin/billing" className="underline">{u.openBilling}</Link>
            </p>
          )}
          {request === 'failed' && (
            <p className="text-sm text-red-600 dark:text-red-400" role="alert">
              {u.requestFailed}
              {!isCompany && <>{' '}<Link href="/admin/billing" className="underline">{u.openBilling}</Link></>}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
