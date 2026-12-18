import React, { useState } from 'react';
import {
  CheckSquare,
  Clock,
  Compass,
  FileText,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { ProposedWorkspaceAction } from '../types/aranya';

interface ChatActionProposalCardProps {
  actions: ProposedWorkspaceAction[];
  onApplyAction: (action: ProposedWorkspaceAction) => Promise<void>;
  onApplyAll?: (actions: ProposedWorkspaceAction[]) => Promise<void>;
  disabled?: boolean;
}

const KIND_META: Record<
  ProposedWorkspaceAction['kind'],
  {
    label: string;
    badgeClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  create_task: {
    label: 'Task',
    badgeClass: 'bg-[#E5EFE9] text-[#2D4A3E] border-[#2D4A3E]/20',
    icon: CheckSquare,
  },
  schedule_focus_block: {
    label: 'Focus Block',
    badgeClass: 'bg-[#F6E9E4] text-[#A84B2F] border-[#A84B2F]/25',
    icon: Clock,
  },
  save_life_lesson: {
    label: 'Life Lesson',
    badgeClass: 'bg-[#F9F0DF] text-[#8F5F10] border-[#C2851E]/30',
    icon: Compass,
  },
  create_note: {
    label: 'Note',
    badgeClass: 'bg-[#EFEAE0] text-[#1E221F] border-[#E2DBD0]',
    icon: FileText,
  },
};

function describeActionMeta(action: ProposedWorkspaceAction): string[] {
  switch (action.kind) {
    case 'create_task':
      return [
        action.pillar || 'Vidya',
        action.horizon || 'today',
        action.dueDate ? `Due ${action.dueDate}` : '',
      ].filter(Boolean);
    case 'schedule_focus_block':
      return [
        action.dateKey || 'Today',
        action.startTime,
        `${action.durationMins}m`,
      ].filter(Boolean);
    case 'save_life_lesson':
      return [action.pillar, action.sourceKind || ''].filter(Boolean);
    case 'create_note':
      return [action.collection || 'Course Notes'].filter(Boolean);
  }
}

function getActionPreviewText(action: ProposedWorkspaceAction): string | undefined {
  switch (action.kind) {
    case 'create_task':
      return action.notes;
    case 'schedule_focus_block':
      return undefined;
    case 'save_life_lesson':
      return action.insight;
    case 'create_note':
      return action.content;
  }
}

export function ChatActionProposalCard({
  actions,
  onApplyAction,
  onApplyAll,
  disabled = false,
}: ChatActionProposalCardProps) {
  const [applyingIds, setApplyingIds] = useState<string[]>([]);
  const [applyingAll, setApplyingAll] = useState(false);

  if (!actions || actions.length === 0) return null;

  const unapplied = actions.filter((a) => !a.applied);
  const isBusy = disabled || applyingAll || applyingIds.length > 0;

  const handleApplyOne = async (action: ProposedWorkspaceAction) => {
    if (action.applied || isBusy) return;
    setApplyingIds((prev) => [...prev, action.id]);
    try {
      await onApplyAction(action);
    } finally {
      setApplyingIds((prev) => prev.filter((id) => id !== action.id));
    }
  };

  const handleApplyAllClick = async () => {
    if (unapplied.length < 2 || isBusy) return;
    setApplyingAll(true);
    try {
      if (onApplyAll) {
        await onApplyAll(unapplied);
      } else {
        for (const action of unapplied) {
          await onApplyAction(action);
        }
      }
    } finally {
      setApplyingAll(false);
    }
  };

  return (
    <div className="mt-3 p-3.5 rounded-xl bg-[#F7F4EC] border border-[#E2DBD0] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5E635C]">
          <Sparkles className="w-3.5 h-3.5 text-[#2D4A3E]" aria-hidden="true" />
          <span>Proposed Workspace Actions</span>
        </div>

        {unapplied.length >= 2 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleApplyAllClick()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#FFFDF9] bg-[#2D4A3E] hover:bg-[#223A30] active:scale-[0.96] rounded-lg transition-[background-color,transform] disabled:opacity-50 tabular-nums-mono focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
          >
            {applyingAll && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
            Apply All ({unapplied.length})
          </button>
        )}
      </div>

      <div className="space-y-2">
        {actions.map((action) => {
          const meta = KIND_META[action.kind];
          const Icon = meta.icon;
          const details = describeActionMeta(action);
          const preview = getActionPreviewText(action);
          const isApplyingThis = applyingIds.includes(action.id) || (applyingAll && !action.applied);

          return (
            <div
              key={action.id}
              className="rounded-lg bg-[#FFFDF9] border border-[#E2DBD0] p-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${meta.badgeClass}`}
                  >
                    <Icon className="w-3 h-3" aria-hidden="true" />
                    {meta.label}
                  </span>
                  {details.map((chip) => (
                    <span
                      key={chip}
                      className="text-[11px] text-[#5E635C] tabular-nums-mono"
                    >
                      · {chip}
                    </span>
                  ))}
                </div>

                <p className="text-xs font-semibold text-[#1E221F] break-words">
                  {action.title}
                </p>

                {preview && (
                  <p className="text-[11px] text-[#5E635C] line-clamp-2 break-words">
                    {preview}
                  </p>
                )}
              </div>

              {action.applied ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#E5EFE9] text-[#2E6F40] border border-[#2E6F40]/20 shrink-0 whitespace-nowrap">
                  ✓ Added
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleApplyOne(action)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-[#2D4A3E] bg-[#E5EFE9] hover:bg-[#D5E6DC] active:scale-[0.96] border border-[#2D4A3E]/25 rounded-lg shrink-0 whitespace-nowrap transition-[background-color,transform] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D4A3E]"
                >
                  {isApplyingThis && (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  )}
                  Apply
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
