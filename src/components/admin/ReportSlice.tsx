'use client';

import { useMemo } from 'react';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useLocale, useT } from '@/i18n/client';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { useOptions } from '@/lib/useOptions';

// One slice of a report by an attribute of the org (#1920): the pickers of the
// report screen and of a scheduled report, and the slice in words.

export interface SliceAttribute {
  key: string;
  labelEn: string;
  labelTr: string;
  labelDe: string;
  type: string;
  options: string[];
  isSegmentable: boolean;
}

const TENURE = ['lt1y', '1to3y', '3to5y', 'gte5y'];

/** The attributes reports can be sliced by. */
export function useSliceAttributes(enabled = true) {
  const options = useOptions<SliceAttribute>(enabled ? '/api/admin/attributes' : null, 'attributes');
  const attributes = useMemo(() => options.items.filter((a) => a.isSegmentable), [options.items]);
  return { options, attributes };
}

export function ReportSlicePickers({ attributes, sliceable, segmentBy, segment, onChange }: {
  attributes: SliceAttribute[];
  /** Whether the chosen report can be sliced at all. */
  sliceable: boolean;
  segmentBy: string;
  segment: string;
  onChange: (slice: { segmentBy: string; segment: string }) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const L = t.reportsExplorer;
  const attr = attributes.find((a) => a.key === segmentBy);
  const tenure = t.reports.segment.tenure as Record<string, string>;
  const values = attr?.type === 'SELECT' ? attr.options : attr?.type === 'DATE' ? TENURE : null;
  const pickSegment = (value: string) => onChange({ segmentBy, segment: value });
  return (
    <>
      <Select
        label={L.sliceBy}
        options={[{ value: '', label: L.noSlice }, ...attributes.map((a) => ({ value: a.key, label: attributeLabel(a, locale) }))]}
        value={segmentBy}
        disabled={!sliceable}
        hint={sliceable ? undefined : L.notSliceable}
        onChange={(e) => onChange({ segmentBy: e.target.value, segment: '' })}
        data-testid="segment-by-picker"
      />
      {values ? (
        <Select
          label={L.segment}
          options={[{ value: '', label: L.allSegments }, ...values.map((v) => ({ value: v, label: attr?.type === 'DATE' ? tenure[v] ?? v : v }))]}
          value={segment}
          disabled={!segmentBy || !sliceable}
          onChange={(e) => pickSegment(e.target.value)}
          data-testid="segment-picker"
        />
      ) : (
        <Input
          label={L.segment}
          placeholder={L.allSegments}
          value={segment}
          maxLength={191}
          disabled={!segmentBy || !sliceable}
          onChange={(e) => pickSegment(e.target.value)}
          data-testid="segment-input"
        />
      )}
    </>
  );
}

/** "Department: Engineering", or "Department: all segments side by side". */
export function useSliceText(attributes: SliceAttribute[]) {
  const t = useT();
  const locale = useLocale();
  return (params: unknown): string | null => {
    const { segmentBy, segment } = (params ?? {}) as { segmentBy?: string; segment?: string };
    if (!segmentBy) return null;
    const attr = attributes.find((a) => a.key === segmentBy);
    const tenure = t.reports.segment.tenure as Record<string, string>;
    const value = segment ? (attr?.type === 'DATE' ? tenure[segment] ?? segment : segment) : t.reportsExplorer.allSegments;
    return `${attr ? attributeLabel(attr, locale) : segmentBy}: ${value}`;
  };
}
