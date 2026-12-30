// Single source of truth for the product's feature catalogue (#584/#587).
// Both the landing page cards (featured subset) and the /features catalogue
// page read from here — update THIS list when a new feature ships (see the
// convention in CLAUDE.md, next to the changelog/releaseNotes discipline).
//
// Titles/descriptions live in the i18n dictionary: the nine original landing
// features keep their `landing.f*` keys (several e2e specs assert those exact
// strings), newer entries use the `featureCatalog` block. Both namespaces are
// server-only, so consumers must be server components (landing and /features
// both are).
//
// CAPABILITY TAGS (#2500 for the landing grid, #2475 for the catalogue).
// `capability` answers exactly one question: does this card's PROMISE still hold
// for a vertical that does not have that module? Both readers — the landing's
// featured grid and the /features catalogue — drop a card whose capability the
// request's vertical lacks, so a marketing visitor is never sold mentors,
// evaluations, placements or intern projects.
//
// A card that is true for EVERY vertical carries NO capability. That is the
// default on purpose: the core CRM cards (pipeline, companies, messaging,
// documents), the platform cards and the privacy cards must survive into every
// vertical, and a catalogue where everything is tagged would make each new
// vertical start from an almost empty page. Untagged is therefore a claim —
// "this holds wherever coreCRM runs" — not an omission.
//
// Tag by what the card DESCRIBES, not by which module happens to ship it. The
// career newsletter is delivered by `messaging`, which MARKETING has, but what
// the card promises (CV and interview advice written for mentees) only exists
// inside a mentoring programme, so it carries `mentorship`. Same for the pricing
// card: the published price list has one metering unit, the active matched PAIR,
// which is a statement about the internship product alone. And the public live
// demo: one instance, running the internship product with mentor/mentee accounts.
//
// A tag is not the only tool. A card whose feature IS core but whose WORDING is
// internship-specific keeps its (absent) tag and gets a marketing sentence in
// the vertical overlay instead — `featureCatalog.items.messaging.d` is the
// worked example. Deleting a core card from a vertical's catalogue to fix a
// noun would be the wrong repair.

import type { LucideIcon } from 'lucide-react';
import {
  MessageSquareWarning,
  GitBranch, Users, Building2, CalendarClock, FileText, Target,
  BarChart3, ShieldCheck, ShieldAlert, Sparkles, MessageCircle, Activity,
  Search, Bot, KeyRound, Link2, List, MessageSquareHeart, UserPlus, Users2, Share2, CalendarDays, ListChecks, GraduationCap, Sprout, Globe,
  Briefcase, NotebookPen, BriefcaseBusiness, CalendarCheck, Video, FlaskConical, Quote, MailMinus,
  MailQuestion, MailOpen, Fingerprint, Palette, Eye, HeartPulse, MailCheck, Accessibility, ScrollText, Repeat2,
  FolderKanban, BadgeEuro, Award, Send, ImagePlus, FileSignature, Presentation, BellRing, Puzzle, Compass,
} from 'lucide-react';
import type { Dictionary } from '@/i18n/dictionaries';
import type { VerticalCapability } from '@/lib/verticals';

export type FeatureCategory = 'tracking' | 'collaboration' | 'companies' | 'insights' | 'trust' | 'platform';

export interface Feature {
  key: string;
  category: FeatureCategory;
  icon: LucideIcon;
  color: string;
  // Featured entries render as the landing page's feature cards.
  featured?: boolean;
  // The vertical capability this card's promise depends on — see the tagging
  // rule at the top of this file (#2500/#2475). Untagged = shown to every
  // vertical. Both the landing grid and /features filter on it.
  capability?: VerticalCapability;
  // The opposite tag (#2422): the card's promise holds only for a vertical that
  // does NOT carry this module. Used where a feature exists precisely because
  // the module is absent — the sales-side estimated deal value is shown where
  // there is a pipeline and no mentorship, the same rule as `/sales`. Rare on
  // purpose; everything in the tagging note above still applies.
  withoutCapability?: VerticalCapability;
  title: string;
  desc: string;
}

/**
 * Whether a card's promise holds for a vertical carrying `caps` — the one
 * filter both readers (the landing grid and /features) apply.
 */
export function isFeatureShown(feature: Pick<Feature, 'capability' | 'withoutCapability'>, caps: readonly VerticalCapability[]): boolean {
  if (feature.capability && !caps.includes(feature.capability)) return false;
  if (feature.withoutCapability && caps.includes(feature.withoutCapability)) return false;
  return true;
}

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  'tracking', 'collaboration', 'companies', 'insights', 'trust', 'platform',
];

// Resolved against the server dictionary so both pages localize identically.
export function getFeatures(t: Dictionary): Feature[] {
  const L = t.landing;
  const C = t.featureCatalog.items;
  return [
    // Featured (the original landing cards — exact strings asserted in e2e).
    { key: 'pipeline', category: 'tracking', icon: GitBranch, color: 'blue', featured: true, title: L.fPipelineT, desc: L.fPipelineD },
    { key: 'mentors', category: 'collaboration', icon: Users, color: 'green', featured: true, capability: 'mentorship', title: L.fMentorT, desc: L.fMentorD },
    { key: 'companies', category: 'companies', icon: Building2, color: 'purple', featured: true, capability: 'companies', title: L.fCompanyT, desc: L.fCompanyD },
    { key: 'comms', category: 'collaboration', icon: CalendarClock, color: 'amber', featured: true, title: L.fCommsT, desc: L.fCommsD },
    { key: 'docs', category: 'platform', icon: FileText, color: 'teal', featured: true, title: L.fDocsT, desc: L.fDocsD },
    { key: 'growth', category: 'collaboration', icon: Target, color: 'orange', featured: true, capability: 'mentorship', title: L.fGrowthT, desc: L.fGrowthD },
    { key: 'analytics', category: 'insights', icon: BarChart3, color: 'sky', featured: true, title: L.fAnalyticsT, desc: L.fAnalyticsD },
    { key: 'privacy', category: 'trust', icon: ShieldCheck, color: 'rose', featured: true, title: L.fPrivacyT, desc: L.fPrivacyD },
    { key: 'platform', category: 'platform', icon: Sparkles, color: 'indigo', featured: true, title: L.fPlatformT, desc: L.fPlatformD },
    // Catalogue-only (newer features; strings in featureCatalog.items).
    { key: 'messaging', category: 'collaboration', icon: MessageCircle, color: 'blue', title: C.messaging.t, desc: C.messaging.d },
    { key: 'activityReport', category: 'insights', icon: Activity, color: 'green', capability: 'mentorship', title: C.activityReport.t, desc: C.activityReport.d },
    { key: 'menteeInsights', category: 'insights', icon: Eye, color: 'teal', capability: 'mentorship', title: C.menteeInsights.t, desc: C.menteeInsights.d },
    { key: 'menteeOwnProject', category: 'collaboration', icon: FolderKanban, color: 'purple', capability: 'projects', title: C.menteeOwnProject.t, desc: C.menteeOwnProject.d },
    { key: 'skillsGap', category: 'insights', icon: Puzzle, color: 'sky', capability: 'mentorship', title: C.skillsGap.t, desc: C.skillsGap.d },
    { key: 'talentPool', category: 'companies', icon: Search, color: 'purple', capability: 'placements', title: C.talentPool.t, desc: C.talentPool.d },
    { key: 'aiPackage', category: 'insights', icon: Bot, color: 'indigo', capability: 'mentorship', title: C.aiPackage.t, desc: C.aiPackage.d },
    { key: 'security', category: 'trust', icon: KeyRound, color: 'amber', title: C.security.t, desc: C.security.d },
    { key: 'selfServe', category: 'tracking', icon: UserPlus, color: 'teal', capability: 'mentorship', title: C.selfServe.t, desc: C.selfServe.d },
    { key: 'projectTeams', category: 'collaboration', icon: Users2, color: 'sky', capability: 'projects', title: C.projectTeams.t, desc: C.projectTeams.d },
    { key: 'joinRequests', category: 'tracking', icon: Share2, color: 'rose', capability: 'projects', title: C.joinRequests.t, desc: C.joinRequests.d },
    { key: 'mentorSelfApply', category: 'tracking', icon: GraduationCap, color: 'blue', capability: 'mentorship', title: C.mentorSelfApply.t, desc: C.mentorSelfApply.d },
    { key: 'calendar', category: 'collaboration', icon: CalendarDays, color: 'indigo', title: C.calendar.t, desc: C.calendar.d },
    // Your own Google or Outlook calendar, kept in step with every meeting (#709, #1991).
    { key: 'calendarSync', category: 'collaboration', icon: CalendarCheck, color: 'blue', title: C.calendarSync.t, desc: C.calendarSync.d },
    // Group sessions and office hours (#1856): programme events — mentorship only.
    { key: 'groupSessions', category: 'collaboration', icon: Presentation, color: 'teal', capability: 'mentorship', title: C.groupSessions.t, desc: C.groupSessions.d },
    { key: 'todos', category: 'collaboration', icon: ListChecks, color: 'green', capability: 'mentorship', title: C.todos.t, desc: C.todos.d },
    // The mentee's own completion certificate in the portal + LinkedIn's
    // add-to-profile link. An internship completion certificate: mentorship only.
    { key: 'certificateLinkedIn', category: 'collaboration', icon: Award, color: 'amber', capability: 'mentorship', title: C.certificateLinkedIn.t, desc: C.certificateLinkedIn.d },
    { key: 'dualRole', category: 'collaboration', icon: Sprout, color: 'purple', capability: 'mentorship', title: C.dualRole.t, desc: C.dualRole.d },
    { key: 'timezones', category: 'platform', icon: Globe, color: 'sky', title: C.timezones.t, desc: C.timezones.d },
    { key: 'offers', category: 'tracking', icon: Briefcase, color: 'orange', capability: 'placements', title: C.offers.t, desc: C.offers.d },
    { key: 'weeklyReports', category: 'tracking', icon: NotebookPen, color: 'teal', capability: 'evaluations', title: C.weeklyReports.t, desc: C.weeklyReports.d },
    { key: 'employerPages', category: 'companies', icon: Globe, color: 'purple', capability: 'placements', title: C.employerPages.t, desc: C.employerPages.d },
    { key: 'requisitions', category: 'companies', icon: BriefcaseBusiness, color: 'purple', capability: 'placements', title: C.requisitions.t, desc: C.requisitions.d },
    { key: 'requisitionFit', category: 'companies', icon: Target, color: 'purple', capability: 'placements', title: C.requisitionFit.t, desc: C.requisitionFit.d },
    { key: 'interviewRequests', category: 'companies', icon: CalendarCheck, color: 'blue', capability: 'placements', title: C.interviewRequests.t, desc: C.interviewRequests.d },
    { key: 'videoCalls', category: 'collaboration', icon: Video, color: 'green', title: C.videoCalls.t, desc: C.videoCalls.d },
    // A Meet or Teams room generated on the organiser's own calendar (#2009). Zoom is deferred by
    // decision — docs/conferencing.md — so the card says how Zoom works today.
    { key: 'generatedMeetRooms', category: 'collaboration', icon: Video, color: 'blue', title: C.generatedMeetRooms.t, desc: C.generatedMeetRooms.d },
    { key: 'externalGuests', category: 'collaboration', icon: UserPlus, color: 'amber', title: C.externalGuests.t, desc: C.externalGuests.d },
    // The public demo is ONE instance and it runs the internship product —
    // shared mentor/mentee accounts, an internship pipeline, "create
    // projects". #2501 already drops its footer link on a marketing host for
    // exactly that reason, so a card advertising it there promised something
    // the same page's chrome refuses to link to. Same shape as `pricing`
    // below: a statement about the internship product alone.
    { key: 'demo', category: 'platform', icon: FlaskConical, color: 'amber', capability: 'mentorship', title: C.demo.t, desc: C.demo.d },
    { key: 'publicProfiles', category: 'platform', icon: Share2, color: 'blue', capability: 'mentorship', title: C.publicProfiles.t, desc: C.publicProfiles.d },
    { key: 'stories', category: 'trust', icon: Quote, color: 'rose', capability: 'evaluations', title: C.stories.t, desc: C.stories.d },
    { key: 'newsletter', category: 'collaboration', icon: MailOpen, color: 'indigo', capability: 'mentorship', title: C.newsletter.t, desc: C.newsletter.d },
    // Admin-authored nudges (#1684/#1686): reminders to mentors and mentees — mentorship only.
    { key: 'nudges', category: 'collaboration', icon: BellRing, color: 'amber', capability: 'mentorship', title: C.nudges.t, desc: C.nudges.d },
    { key: 'inviteLinks', category: 'tracking', icon: Link2, color: 'teal', title: C.inviteLinks.t, desc: C.inviteLinks.d },
    { key: 'invitationBoard', category: 'tracking', icon: MailCheck, color: 'blue', title: C.invitationBoard.t, desc: C.invitationBoard.d },
    { key: 'outcomeComms', category: 'trust', icon: MessageSquareHeart, color: 'rose', capability: 'placements', title: C.outcomeComms.t, desc: C.outcomeComms.d },
    { key: 'emailGroups', category: 'trust', icon: MailMinus, color: 'teal', title: C.emailGroups.t, desc: C.emailGroups.d },
    { key: 'trustedDevices', category: 'trust', icon: Fingerprint, color: 'indigo', title: C.trustedDevices.t, desc: C.trustedDevices.d },
    { key: 'dormantCheckIn', category: 'tracking', icon: MailQuestion, color: 'amber', capability: 'mentorship', title: C.dormantCheckIn.t, desc: C.dormantCheckIn.d },
    { key: 'trustCenter', category: 'trust', icon: ScrollText, color: 'sky', title: C.trustCenter.t, desc: C.trustCenter.d },
    { key: 'matchQuality', category: 'insights', icon: Target, color: 'blue', capability: 'mentorship', title: C.matchQuality.t, desc: C.matchQuality.d },
    { key: 'matchingRules', category: 'tracking', icon: Target, color: 'indigo', capability: 'mentorship', title: C.matchingRules.t, desc: C.matchingRules.d },
    { key: 'accessibility', category: 'trust', icon: Accessibility, color: 'sky', title: C.accessibility.t, desc: C.accessibility.d },
    { key: 'multiTenancy', category: 'platform', icon: Building2, color: 'purple', title: C.multiTenancy.t, desc: C.multiTenancy.d },
    { key: 'whiteLabel', category: 'platform', icon: Palette, color: 'rose', title: C.whiteLabel.t, desc: C.whiteLabel.d },
    // #2067 — first-run tours and contextual help, in every role shell that has one.
    { key: 'guidedTours', category: 'platform', icon: Compass, color: 'sky', title: C.guidedTours.t, desc: C.guidedTours.d },
    // #2922 — an organization's uploaded mark becomes every app icon; true in
    // every vertical, so untagged.
    { key: 'brandIcons', category: 'platform', icon: ImagePlus, color: 'purple', title: C.brandIcons.t, desc: C.brandIcons.d },
    { key: 'enterpriseSso', category: 'trust', icon: KeyRound, color: 'indigo', title: C.enterpriseSso.t, desc: C.enterpriseSso.d },
    { key: 'integrations', category: 'platform', icon: Link2, color: 'indigo', title: C.integrations.t, desc: C.integrations.d },
    { key: 'integrationHealth', category: 'platform', icon: HeartPulse, color: 'sky', title: C.integrationHealth.t, desc: C.integrationHealth.d },
    // #2563 — core CRM (a person-written follow-up date on any record), so untagged.
    { key: 'followUps', category: 'tracking', icon: CalendarClock, color: 'amber', title: C.followUps.t, desc: C.followUps.d },
    // #1722/#1723 — stage service levels, their escalation and the breach queue.
    // Every vertical has a pipeline, so untagged.
    { key: 'stageSla', category: 'tracking', icon: CalendarClock, color: 'rose', title: C.stageSla.t, desc: C.stageSla.d },
    // #2580 — each owner's own workspace (a mentor's /mentor, a MARKETING
    // rep's /sales). True in every vertical, so untagged; the rep's wording is a
    // MARKETING overlay sentence, not a second card.
    { key: 'ownWorkspace', category: 'tracking', icon: Users, color: 'green', title: C.ownWorkspace.t, desc: C.ownWorkspace.d },
    // Light gamification (2026-10): a mentor's own impact counts on /mentor —
    // private, never ranked. Exists only inside a mentoring programme.
    { key: 'mentorImpact', category: 'insights', icon: Sprout, color: 'green', capability: 'mentorship', title: C.mentorImpact.t, desc: C.mentorImpact.d },
    // #2560 — the account detail page; every vertical with companies has it.
    { key: 'accountDetail', category: 'companies', icon: Building2, color: 'purple', capability: 'companies', title: C.accountDetail.t, desc: C.accountDetail.d },
    // #2422 — the estimated monthly value of an account, and its monthly series
    // on the analytics page. Sales-side only: an internship programme values a
    // placement through the ROI model instead, so it carries withoutCapability.
    { key: 'dealValue', category: 'insights', icon: BadgeEuro, color: 'green', withoutCapability: 'mentorship', title: C.dealValue.t, desc: C.dealValue.d },
    // Same tag as the deal value: the sales target lives on /sales, which exists
    // only where there is a pipeline and no mentorship (src/lib/salesTargetRule.ts).
    { key: 'salesTarget', category: 'insights', icon: Target, color: 'blue', withoutCapability: 'mentorship', title: C.salesTarget.t, desc: C.salesTarget.d },
    // #4153 — the reps' records as a list next to the board (/sales/leads).
    { key: 'salesLeadList', category: 'companies', icon: List, color: 'blue', withoutCapability: 'mentorship', title: C.salesLeadList.t, desc: C.salesLeadList.d },
    // #4273 — won and lost deals of a period, with reasons (/sales/reports).
    { key: 'salesReport', category: 'insights', icon: Target, color: 'blue', withoutCapability: 'mentorship', title: C.salesReport.t, desc: C.salesReport.d },
    // #2960 — the outbound approval inbox. The setting exists only where there is a
    // pipeline and no mentorship (src/lib/outboundApprovalRule.ts), so the same tag.
    { key: 'outboundApproval', category: 'trust', icon: MailCheck, color: 'amber', withoutCapability: 'mentorship', title: C.outboundApproval.t, desc: C.outboundApproval.d },
    // #2958 — a sales rep types in their own lead on /sales. Same tag as the
    // sales target: the surface exists only where there is no mentorship.
    { key: 'repOwnLeads', category: 'companies', icon: UserPlus, color: 'green', withoutCapability: 'mentorship', title: C.repOwnLeads.t, desc: C.repOwnLeads.d },
    // #2966 — the product a tenant sells reports its accounts' trials, purchases,
    // cancellations and reactivations; replayed in batches with a dry run.
    { key: 'accountEvents', category: 'companies', icon: Link2, color: 'teal', withoutCapability: 'mentorship', title: C.accountEvents.t, desc: C.accountEvents.d },
    // #2569 — the public enquiry / demo form, filed by host into the right org.
    { key: 'webRequests', category: 'companies', icon: Building2, color: 'purple', capability: 'companies', title: C.webRequests.t, desc: C.webRequests.d },
    // #2577 — per-account contact permission with its proof, and the double opt-in.
    { key: 'contactPermission', category: 'trust', icon: MailCheck, color: 'green', capability: 'companies', title: C.contactPermission.t, desc: C.contactPermission.d },
    // #2697 — outbound acquisition by letter, the lawful cold channel.
    { key: 'postalCampaigns', category: 'companies', icon: Send, color: 'blue', capability: 'companies', title: C.postalCampaigns.t, desc: C.postalCampaigns.d },
    // The Klaviyo pull connector — the sales product only (its leads land on a
    // marketing funnel), hence the opposite tag, like the estimated deal value.
    { key: 'klaviyo', category: 'platform', icon: Link2, color: 'indigo', withoutCapability: 'mentorship', title: C.klaviyo.t, desc: C.klaviyo.d },
    // #3111 — the affiliate programme: partners, commission plan, payouts, the
    // partner portal and the migration. It IS a module (`affiliate`), so the tag.
    { key: 'affiliate', category: 'companies', icon: Share2, color: 'purple', capability: 'affiliate', title: C.affiliate.t, desc: C.affiliate.d },
    { key: 'rematch', category: 'collaboration', icon: Repeat2, color: 'amber', capability: 'mentorship', title: C.rematch.t, desc: C.rematch.d },
    { key: 'pricing', category: 'trust', icon: BadgeEuro, color: 'green', capability: 'mentorship', title: C.pricing.t, desc: C.pricing.d },
    // Light gamification: the mentee portal's profile completeness meter. Lives
    // only inside /portal (the mentorship shell), so it carries `mentorship`.
    { key: 'profileProgress', category: 'tracking', icon: ListChecks, color: 'blue', capability: 'mentorship', title: C.profileProgress.t, desc: C.profileProgress.d },
    { key: 'safeguarding', category: 'trust', icon: ShieldAlert, color: 'amber', capability: 'mentorship', title: C.safeguarding.t, desc: C.safeguarding.d },
    { key: 'programJourney', category: 'collaboration', icon: CalendarDays, color: 'indigo', capability: 'mentorship', title: C.programJourney.t, desc: C.programJourney.d },
    // #1840 — a company asks to message a shortlisted candidate; the mentor decides.
    { key: 'candidateOutreach', category: 'companies', icon: Send, color: 'blue', capability: 'placements', title: C.candidateOutreach.t, desc: C.candidateOutreach.d },
    { key: 'mentoringAgreement', category: 'trust', icon: FileSignature, color: 'blue', capability: 'mentorship', title: C.mentoringAgreement.t, desc: C.mentoringAgreement.d },
    // #1920 — every registry report sliced by the org's own attributes, small segments combined.
    { key: 'reportSegments', category: 'insights', icon: BarChart3, color: 'sky', title: C.reportSegments.t, desc: C.reportSegments.d },
    // #3130 — the floating feedback button: screenshot + masked console/network context, triaged by admins.
    { key: 'feedbackReports', category: 'trust', icon: MessageSquareWarning, color: 'blue', title: C.feedbackReports.t, desc: C.feedbackReports.d },
    // Stage automation (#1703/#1704): every vertical has a pipeline; MARKETING overlays the mentor wording.
    { key: 'stageAutomation', category: 'tracking', icon: Repeat2, color: 'indigo', title: C.stageAutomation.t, desc: C.stageAutomation.d },
    { key: 'terminology', category: 'platform', icon: Palette, color: 'violet', capability: 'mentorship', title: C.terminology.t, desc: C.terminology.d },
    { key: 'interestSignup', category: 'platform', icon: MailCheck, color: 'blue', title: t.interest.featureTitle, desc: t.interest.featureBody },
    { key: 'notificationTemplates', category: 'platform', icon: MailCheck, color: 'blue', title: C.notificationTemplates.t, desc: C.notificationTemplates.d },
  ];
}
