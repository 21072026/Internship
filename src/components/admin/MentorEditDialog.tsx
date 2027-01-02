'use client';

import { fieldKeys } from '@/components/ui/fieldKeys';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { SkillsField } from '@/components/ui/SkillsField';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useT } from '@/i18n/client';

interface EditedMentor {
  id: string;
  fullName: string;
  skills?: string[] | null;
  mentorCapacity?: number | null;
}

/** What a mentor is good at and how many mentees they take: from the list and from their own page. */
export function MentorEditDialog({ mentor, onClose, onSaved }: { mentor: EditedMentor; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const write = useAdminWrite();
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);
  // A list, not a comma-joined string (@/lib/skills, #2314).
  const [skills, setSkills] = useState<string[]>(mentor.skills ?? []);
  const [capacity, setCapacity] = useState(mentor.mentorCapacity != null ? String(mentor.mentorCapacity) : '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await write(`/api/users/${mentor.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skills, mentorCapacity: capacity.trim() === '' ? null : Number(capacity) }),
      });
      // Refused: the dialog stays open with what was typed.
      if (!res.ok) return;
      onClose();
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        ref={dialogRef}
        onKeyDown={fieldKeys}
        role="dialog"
        aria-modal="true"
        aria-labelledby="mentor-edit-title"
        tabIndex={-1}
        className="bg-white dark:bg-gray-900 rounded-2xl p-6 w-full max-w-md"
      >
        <h2 id="mentor-edit-title" className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-1">{t.mentors.editExpertise}</h2>
        <p className="text-sm text-gray-500 mb-4">{mentor.fullName}</p>
        <div className="space-y-4">
          <SkillsField
            label={t.mentors.skillsLabel}
            hint={t.mentors.skillsHint}
            value={skills}
            onChange={setSkills}
            testId="mentor-skills"
          />
          <Input
            label={t.mentors.capacityLabel}
            hint={t.mentors.capacityHint}
            type="number"
            min={0}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-3 mt-6">
          <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
          <Button data-enter onClick={save} loading={saving}>{t.common.save}</Button>
        </div>
      </div>
    </div>
  );
}
