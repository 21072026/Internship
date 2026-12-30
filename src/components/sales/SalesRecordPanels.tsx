'use client';

import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FollowUpPanel } from '@/components/FollowUpPanel';
import { TrialEndPanel } from '@/components/TrialEndPanel';
import { ContractEndPanel } from '@/components/ContractEndPanel';
import { WinBackPanel } from '@/components/WinBackPanel';
import { DealValuePanel, type DealValueState } from '@/components/DealValuePanel';
import { LostTrialOpenNotice } from '@/components/LostTrialOpen';
import { openInteractionDraft } from './interactionDraft';
import type { InteractionType } from '@/lib/interactionTypes';

// The editors a sales rep has on their own record (#2580): the follow-up
// (#2563, PUT /api/mentorship/[id] — owner or ADMIN) and the trial end (#2553,
// PATCH /api/mentorship/[id]/trial — owner or ADMIN, `pipeline` capability).
// The page around them is a server component, so a save refreshes it — the
// badges and the attention queue are server-rendered.
//
// Layout (#3737, two columns since #3803): the left column is what the rep does —
// the follow-up (what comes next) and the interactions (what already happened,
// `interactions`), the "action strip". The right column is what the record is —
// the date and value panels (trial end, win-back, contract end, estimated value)
// and the contact card (`contact`), stacked. The columns grow independently, so a
// long interaction list leaves no hole beside the short cards. On a phone it is
// one column in that order. A panel that does not render for the record's stage
// is `empty:hidden`, so it leaves no gap in its column.
// The follow-up offers quick dates (#3739) and "Complete" (#3740), which opens
// the interaction form with the follow-up's note, typed after the hand-off's pick (#3821).
export function SalesRecordPanels({
  relationId,
  status,
  lifecycleState,
  pipelineStatus,
  nextActionAt,
  nextActionNote,
  nextActionTime = null,
  nextActionType = null,
  followUpType = 'Call',
  trialStartedAt,
  trialEndsAt,
  contractEndsAt,
  canEditTrial,
  stageName,
  dealValue,
  interactions,
  note,
  todos,
  contact,
  followUpNotifyRecipients,
  readOnly = false,
  showFollowUp = true,
}: {
  relationId: string;
  status: string;
  lifecycleState: string | null;
  pipelineStatus: string;
  nextActionAt: string | null;
  nextActionNote: string | null;
  /** Optional time of day of the follow-up (#3901). */
  nextActionTime?: string | null;
  /** The stored pick of the follow-up (#3900); the panel offers the same picks as the hand-off (#3903). */
  nextActionType?: string | null;
  /**
   * The type "Complete follow-up" opens the interaction form with: the board
   * hand-off's pick when the note came from one, else a call (#3821). Read on
   * the server, where every locale's pick labels are at hand.
   */
  followUpType?: InteractionType;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  contractEndsAt: string | null;
  /** Who may move the trial end, decided on the server (owner, dispatcher, admin — the trial route's rule). */
  canEditTrial: boolean;
  /** The current stage as the tenant labels it (the trial end's lock reason). */
  stageName: string;
  /** Absent where the reader may not see the figure (#4105). */
  dealValue?: DealValueState;
  /** The interactions card, beside the follow-up. */
  interactions: ReactNode;
  /** The note card (#4049), in the right column above the estimated value. */
  note?: ReactNode;
  /** What else is to be done about this lead (#4273), under the note card. */
  todos?: ReactNode;
  /** The contact card, last cell of the grid below. */
  contact?: ReactNode;
  /** Colleagues the follow-up form may let know (#4051); absent = no such option. */
  followUpNotifyRecipients?: { id: string; fullName: string }[];
  /**
   * The team view's colleague record (decided on the server, salesBookWriteAllowed):
   * the values it may see read and no editor or action renders. The deal value
   * shows read-only only where the whole record is readable (`showFollowUp`,
   * #4105); otherwise it is the owner's, like on GET /api/sales/team-book. The
   * routes refuse every write anyway.
   */
  readOnly?: boolean;
  /** The follow-up and the notice period are the owner's (canSeeNextAction): hidden, not shown empty, for anyone else. */
  showFollowUp?: boolean;
}) {
  const router = useRouter();
  const refresh = () => router.refresh();
  return (
    <div className="mb-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6" data-testid="sales-lead-action-strip">
        {/* Marked lost while the trial still runs (#3813): first, it decides what the rest means. */}
        <div className="empty:hidden">
          <LostTrialOpenNotice
            relationId={relationId}
            record={{ pipelineStatus, status, lifecycleState, trialEndsAt }}
            canRestore={!readOnly}
            onRestored={refresh}
          />
        </div>
        {showFollowUp && (
        <FollowUpPanel
          relationId={relationId}
          nextActionAt={nextActionAt}
          nextActionNote={nextActionNote}
          nextActionTime={nextActionTime}
          pipelineStatus={pipelineStatus}
          onSaved={refresh}
          quickDates
          actionPicks
          nextActionType={nextActionType}
          images
          emphasis
          readOnly={readOnly}
          notifyRecipients={followUpNotifyRecipients}
          onComplete={
            !readOnly && status === 'ACTIVE'
              ? (note, clear) => openInteractionDraft({ type: followUpType, notes: note ?? '', onLogged: clear })
              : undefined
          }
        />
        )}
        {interactions}
      </div>
      <div className="flex min-w-0 flex-col gap-6" data-testid="sales-record-panels-grid">
        {/* Nothing renders outside a trial. */}
        <div className="empty:hidden">
          <TrialEndPanel
            relationId={relationId}
            pipelineStatus={pipelineStatus}
            trialStartedAt={trialStartedAt}
            trialEndsAt={trialEndsAt}
            canEdit={!readOnly && canEditTrial}
            readFirst
            status={status}
            stageName={stageName}
            onSaved={refresh}
          />
        </div>
        {/* A lost customer came back (#2842); renders on a DEAL_LOST record nobody won back yet. */}
        {!readOnly && (
        <div className="empty:hidden">
          <WinBackPanel
            relationId={relationId}
            pipelineStatus={pipelineStatus}
            status={status}
            lifecycleState={lifecycleState}
            hrefFor={(id) => `/sales/leads/${id}`}
          />
        </div>
        )}
        {/* A won customer's notice period (#2841); renders on DEAL_WON only — the owner's, like the follow-up. */}
        {showFollowUp && (
        <div className="empty:hidden">
          <ContractEndPanel
            relationId={relationId}
            pipelineStatus={pipelineStatus}
            contractEndsAt={contractEndsAt}
            canEdit={!readOnly && status === 'ACTIVE'}
            onSaved={refresh}
          />
        </div>
        )}
        {note && <div className="empty:hidden">{note}</div>}
        {todos}
        {/* The estimated monthly value (#2422, PUT /api/mentorship/[id]/value —
            owner or ADMIN). */}
        {/* A reader shown the whole record (#4105) reads the figure, no editor. */}
        {(!readOnly || (showFollowUp && dealValue)) && (
          <div>
            <DealValuePanel relationId={relationId} initial={dealValue} onSaved={refresh} readOnly={readOnly} />
          </div>
        )}
        {contact && <div className="empty:hidden">{contact}</div>}
      </div>
    </div>
  );
}
