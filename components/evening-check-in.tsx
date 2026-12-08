'use client';

import React from 'react';
import { useMatrixStore } from '@/lib/store';
import { BLOCKER_CATEGORIES } from '@/lib/constants';
import { dayBounds, dayKey } from '@/lib/day-plan';
import type { BlockerCategory, MissReason, Task } from '@/types/matrix';
import { Check, X } from 'lucide-react';

const REASONS: { id: MissReason; label: string }[] = [
  ...(Object.keys(BLOCKER_CATEGORIES) as BlockerCategory[]).map((id) => ({
    id,
    label: SHORT_LABELS[id],
  })),
  { id: 'not_needed', label: "Didn't need doing" },
];

// Defined before use by REASONS via hoisting of the const below.
var SHORT_LABELS: Record<BlockerCategory, string>;
SHORT_LABELS = {
  poor_clarity: 'Unclear next step',
  underestimated_time: 'Bigger than I thought',
  distracted_procrastination: 'Got distracted',
  low_energy_burnout: 'Low energy',
  external_dependency: 'Waiting on someone',
  scope_creep: 'Kept growing',
  other: 'Something came up',
};
