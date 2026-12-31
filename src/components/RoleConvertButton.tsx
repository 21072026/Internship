'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { PromotionRelationsChoice, type OpenRelationSummary } from '@/components/PromotionRelationsChoice';
import type { PromotionChoice } from '@/lib/promotionRelationsRule';
import { adminFailure } from '@/lib/adminFailure';
import { HandoverFirst } from '@/components/admin/MentorHandover';
import { ShownError, shownMessage } from '@/lib/apiFailure';

// Convert a MENTOR ↔ MENTEE account (#1243), from anywhere an admin looks at
// the person — the users list and both profile pages (#1252). Kept as a
// confirm step: the endpoint revokes every session the person has, which
// deserves a pause. The person is told what happened (in-app + email) by the
// endpoint itself, so callers only need to refresh their own view via onDone.
export function RoleConvertButton({
  userId,
  fullName,
  role,
  onDone,
}: {
  userId: string;
  fullName: string;
  role: string;
  onDone: () => void | Promise<void>;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A mentee still in open relations (#1506): the server answers
  // promotion_choice_required with them, and the panel asks before resending.
  const [openRelations, setOpenRelations] = useState<OpenRelationSummary[] | null>(null);
  const [choice, setChoice] = useState<PromotionChoice | null>(null);
  const [waiting, setWaiting] = useState(0);

  // People-roles only: ADMIN is not grantable through the endpoint, and
  // COMPANY/SOURCE accounts carry structural links (it refuses them too).
  if (role !== 'MENTOR' && role !== 'MENTEE') return null;
  const toMentor = role === 'MENTEE';

  const convert = async () => {
    if (busy) return; // guard against a double-click firing two conversions
    setBusy(true);
    setError(null);
    setWaiting(0);
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: toMentor ? 'MENTOR' : 'MENTEE', ...(choice ? { promotionChoice: choice } : {}) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.code === 'promotion_choice_required' && Array.isArray(data.openRelations)) {
          setOpenRelations(data.openRelations);
          return;
        }
        if (data.code === 'active_mentees') setWaiting(Number(data.activeMentees) || 0);
        throw new ShownError(adminFailure(res, data, t));
      }
      setOpen(false);
      setOpenRelations(null);
      setChoice(null);
      await onDone();
    } catch (e) {
      setError(t.usersAdmin.convertFailed.replace('{e}', shownMessage(e, t.common.error)));
      // Refresh alongside the error: the usual cause is a stale row (another
      // tab or admin already changed the account), and retrying against it
      // would just loop on the same answer.
      await onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    // A fragment, not a wrapper: the button stays an ordinary flex item in the
    // caller's action row, while the open panel takes `basis-full` and wraps
    // onto its own full-width line (every mount site is a flex-wrap row) —
    // instead of inflating one flex item and re-centering its siblings.
    <>
      <Button
        variant="ghost"
        size="sm"
        data-testid={`convert-role-${userId}`}
        onClick={() => { setOpen(!open); setError(null); }}
      >
        {toMentor ? t.usersAdmin.makeMentor : t.usersAdmin.makeMentee}
      </Button>
      {open && (
        <div className="basis-full min-w-0 rounded-lg border border-amber-200 dark:border-amber-900 p-3">
          <p className="text-sm text-gray-700 dark:text-gray-300">
            {(toMentor ? t.usersAdmin.convertToMentorConfirm : t.usersAdmin.convertToMenteeConfirm).replace('{name}', fullName)}
          </p>
          {/* Inside the panel: the panel stays open on error (component state
              survives the onDone reload), so the message is always visible. */}
          {error && (
            <p role="alert" className="text-xs text-red-600 mt-2" data-testid={`convert-role-error-${userId}`}>{error}</p>
          )}
          {waiting > 0 && <HandoverFirst userId={userId} count={waiting} />}
          {openRelations && openRelations.length > 0 && (
            <PromotionRelationsChoice relations={openRelations} choice={choice} onChoice={setChoice} testIdPrefix={`convert-role-${userId}`} />
          )}
          <div className="flex gap-2 mt-3">
            <Button
              size="sm"
              loading={busy}
              // Once the open relations are on screen, no promotion without a choice.
              disabled={!!openRelations?.length && !choice}
              data-testid={`convert-role-confirm-${userId}`}
              onClick={convert}
            >
              {t.usersAdmin.convertConfirm}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { setOpen(false); setError(null); setOpenRelations(null); setChoice(null); }}>
              {t.common.cancel}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
