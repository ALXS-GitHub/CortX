import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  FileCode2,
  Globe,
  ListChecks,
  MessageCircleQuestion,
  ShieldQuestion,
  SquareTerminal,
  TriangleAlert,
  Workflow,
} from 'lucide-react';
import { MessageResponse } from '@/components/ai-elements/message';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import type { PermissionRequest } from './streamJson';
import { questionAnswers, setModeUpdate } from './streamJson';
import { answerPermission, type PermissionDecision } from './agentGuiStore';
import { workflowMeta } from './workflow';
import { diffLines, toolCardTitle, toolPreview, type ToolPreview } from './pendingTool';

interface PermissionCardProps {
  paneKey: string;
  request: PermissionRequest;
}

function iconFor(name: string) {
  switch (name) {
    case 'Bash':
    case 'PowerShell':
      return SquareTerminal;
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
      return FileCode2;
    case 'ExitPlanMode':
      return ListChecks;
    case 'AskUserQuestion':
      return MessageCircleQuestion;
    case 'WebFetch':
      return Globe;
    default:
      return ShieldQuestion;
  }
}

function Preview({ preview }: { preview: ToolPreview }) {
  switch (preview.kind) {
    case 'command':
      return (
        <div className="space-y-1.5">
          {preview.description && <p className="text-xs text-muted-foreground">{preview.description}</p>}
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words av-code rounded-sm bg-surface-muted px-3 py-2 font-mono text-xs text-foreground">
            <span className="select-none text-faint">$ </span>
            {preview.command}
          </pre>
        </div>
      );
    case 'edit':
      return (
        <div className="space-y-1.5">
          <p className="truncate font-mono text-xs text-muted-foreground" title={preview.path}>
            {preview.path}
          </p>
          <div className="max-h-64 overflow-auto av-code rounded-sm bg-surface-muted py-1.5 font-mono text-xs">
            {preview.hunks.map((hunk, i) => (
              <div key={i} className={cn(i > 0 && 'mt-1.5 border-t border-border/60 pt-1.5')}>
                {diffLines(hunk).map((line, j) => (
                  <div
                    key={j}
                    className={cn(
                      'whitespace-pre-wrap break-words px-3',
                      line.sign === '-' ? 'bg-destructive/10 text-destructive' : 'bg-st-done/10 text-st-done',
                    )}
                  >
                    <span className="mr-2 select-none opacity-60">{line.sign}</span>
                    {line.text}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      );
    case 'write':
      return (
        <div className="space-y-1.5">
          <p className="truncate font-mono text-xs text-muted-foreground" title={preview.path}>
            {preview.path}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words av-code rounded-sm bg-surface-muted px-3 py-2 font-mono text-xs">
            {preview.content}
          </pre>
        </div>
      );
    case 'url':
      return (
        <div className="space-y-1">
          <p className="break-all font-mono text-xs text-foreground">{preview.url}</p>
          {preview.prompt && <p className="text-xs text-muted-foreground">{preview.prompt}</p>}
        </div>
      );
    case 'generic':
      return (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words av-code rounded-sm bg-surface-muted px-3 py-2 font-mono text-xs text-muted-foreground">
          {JSON.stringify(preview.input, null, 2)}
        </pre>
      );
    default:
      return null;
  }
}

/**
 * A card over the composer. Never taller than about half the view (`cqh`:
 * the agent view's column is the container): what it asks scrolls inside,
 * its buttons stay in sight under it, and the conversation above stays
 * readable. **Reduce** folds it to its title line, to read what the agent
 * wrote before answering.
 */
function CardFrame({
  icon: Icon,
  title,
  children,
  footer,
}: {
  icon: typeof ShieldQuestion;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const p = useT().agent.prompt;
  const [folded, setFolded] = useState(false);
  return (
    <div data-agent-view-prompt className="av-card flex max-h-[55cqh] min-h-0 flex-col overflow-hidden rounded-lg border border-border-strong bg-card shadow-pop">
      <div className={cn('flex shrink-0 items-center gap-2.5 px-4 pt-3.5', folded ? 'pb-3.5' : 'pb-1')}>
        <span className="grid size-6 shrink-0 place-items-center rounded-sm bg-accent-text/12 text-primary">
          <Icon className="size-3.5" />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{title}</h3>
        <button
          type="button"
          onClick={() => setFolded((f) => !f)}
          aria-expanded={!folded}
          title={folded ? p.showCardTitle : p.foldCardTitle}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {folded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          {folded ? p.showCard : p.foldCard}
        </button>
      </div>
      {!folded && (
        <>
          <div className="min-h-0 space-y-3 overflow-y-auto px-4 pt-2 pb-3.5 [scrollbar-width:thin]">{children}</div>
          {footer && <div className="shrink-0 border-t border-border/60 px-4 py-2.5">{footer}</div>}
        </>
      )}
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  variant = 'outline',
  hint,
}: {
  children: React.ReactNode;
  onClick: () => void;
  variant?: 'primary' | 'outline' | 'ghost';
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-sm px-3 text-[13px] font-medium transition-colors',
        variant === 'primary' && 'bg-primary text-primary-foreground hover:bg-accent-hover',
        variant === 'outline' && 'border border-border-strong bg-background/60 text-foreground hover:bg-accent',
        variant === 'ghost' && 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
      {hint && <kbd className="kbd">{hint}</kbd>}
    </button>
  );
}

/**
 * What the agent waits on you for, as the Claude desktop app asks it: a
 * card over the composer. The request comes from Claude Code itself (the
 * `can_use_tool` control request of the stream-json protocol), and so does
 * everything it shows; the answer goes back the same way.
 */
export function PermissionCard({ paneKey, request }: PermissionCardProps) {
  if (request.toolName === 'AskUserQuestion') return <QuestionCard paneKey={paneKey} request={request} />;
  if (request.toolName === 'ExitPlanMode') return <PlanCard paneKey={paneKey} request={request} />;
  if (request.toolName === 'Workflow') return <WorkflowCard paneKey={paneKey} request={request} />;
  return <ToolCard paneKey={paneKey} request={request} />;
}

/**
 * A workflow about to start, as the Claude desktop app asks for it: its
 * name, its phases, a word on what it may cost — Once, Always, Deny.
 */
function WorkflowCard({ paneKey, request }: PermissionCardProps) {
  const t = useT();
  const p = t.agent.prompt;
  const meta = workflowMeta(request.input);
  // "Always": Claude Code's own suggestion when it made one, else workflows
  // allowed for the rest of this session.
  const always: PermissionDecision =
    request.suggestions.length > 0 && !request.suppressAlways
      ? { kind: 'allow', always: true }
      : {
          kind: 'allow',
          updatedPermissions: [{ type: 'addRules', rules: [{ toolName: 'Workflow' }], behavior: 'allow', destination: 'session' }],
        };
  return (
    <CardFrame
      icon={Workflow}
      title={p.workflow.title(meta.name)}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ActionButton
            variant="ghost"
            onClick={() => void answerPermission(paneKey, request, { kind: 'deny', message: 'The user chose not to run this workflow.' })}
          >
            {p.deny}
          </ActionButton>
          <ActionButton onClick={() => void answerPermission(paneKey, request, always)}>{p.workflow.always}</ActionButton>
          <ActionButton variant="primary" onClick={() => void answerPermission(paneKey, request, { kind: 'allow' })}>
            {p.workflow.once}
          </ActionButton>
        </div>
      }
    >
      {(meta.description ?? request.description) && (
        <p className="text-xs text-muted-foreground">{meta.description ?? request.description}</p>
      )}
      {meta.phases.length > 0 && (
        <ol className="space-y-1">
          {meta.phases.map((phase, i) => (
            <li key={`${i}:${phase}`} className="flex items-center gap-2 text-xs text-foreground">
              <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-muted text-[10px] leading-none font-medium tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              {phase}
            </li>
          ))}
        </ol>
      )}
      <p className="flex items-start gap-1.5 rounded-md bg-st-progress/10 px-2.5 py-1.5 text-xs text-muted-foreground">
        <TriangleAlert className="mt-px size-3.5 shrink-0 text-st-progress" />
        {p.workflow.warning}
      </p>
    </CardFrame>
  );
}

function ToolCard({ paneKey, request }: PermissionCardProps) {
  const p = useT().agent.prompt;
  const preview = toolPreview({ name: request.toolName, input: request.input });
  const title = request.title ?? toolCardTitle({ name: request.toolName, input: request.input }, 'Claude');
  const canAlways = request.suggestions.length > 0 && !request.suppressAlways;
  return (
    <CardFrame
      icon={iconFor(request.toolName)}
      title={title}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ActionButton
            variant="ghost"
            onClick={() => void answerPermission(paneKey, request, { kind: 'deny', message: 'The user denied this tool call.' })}
          >
            {p.deny}
          </ActionButton>
          {canAlways && (
            <ActionButton onClick={() => void answerPermission(paneKey, request, { kind: 'allow', always: true })}>{p.alwaysAllow}</ActionButton>
          )}
          <ActionButton variant="primary" onClick={() => void answerPermission(paneKey, request, { kind: 'allow' })}>
            {p.allowOnce}
          </ActionButton>
        </div>
      }
    >
      {request.description && <p className="text-xs text-muted-foreground">{request.description}</p>}
      <Preview preview={preview} />
      {request.reason && <p className="text-xs text-faint">{request.reason}</p>}
    </CardFrame>
  );
}

interface AskQuestion {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: { label: string; description?: string }[];
}

function questionsOf(input: unknown): AskQuestion[] {
  const list = (input as { questions?: unknown } | null)?.questions;
  if (!Array.isArray(list)) return [];
  return list
    .filter((q): q is AskQuestion => !!q && typeof q === 'object' && typeof (q as AskQuestion).question === 'string')
    .map((q) => ({ ...q, options: Array.isArray(q.options) ? q.options.filter((o) => o && typeof o.label === 'string') : [] }));
}

/** AskUserQuestion: the questions with their options, answered in place. */
function QuestionCard({ paneKey, request }: PermissionCardProps) {
  const p = useT().agent.prompt;
  const questions = questionsOf(request.input);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});

  const answerOf = (q: AskQuestion): string | string[] | null => {
    const free = other[q.question]?.trim();
    const chosen = picked[q.question] ?? [];
    if (q.multiSelect) {
      const all = free ? [...chosen, free] : chosen;
      return all.length > 0 ? all : null;
    }
    return free || chosen[0] || null;
  };
  const complete = questions.every((q) => answerOf(q) !== null);

  const submit = (override?: Record<string, string[]>) => {
    const answers: Record<string, string | string[]> = {};
    for (const q of questions) {
      const chosen = override?.[q.question];
      const a = chosen ? (q.multiSelect ? chosen : chosen[0]) : answerOf(q);
      if (a !== null && a !== undefined) answers[q.question] = a;
    }
    void answerPermission(paneKey, request, { kind: 'allow', updatedInput: questionAnswers(request, answers) });
  };

  const choose = (q: AskQuestion, label: string) => {
    if (q.multiSelect) {
      setPicked((p) => {
        const cur = p[q.question] ?? [];
        return { ...p, [q.question]: cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label] };
      });
      return;
    }
    const next = { ...picked, [q.question]: [label] };
    setPicked(next);
    setOther((o) => ({ ...o, [q.question]: '' }));
    // One question, one choice: answered on the click, as in the desktop app.
    if (questions.length === 1) submit(next);
  };

  return (
    <CardFrame
      icon={MessageCircleQuestion}
      title={questions.length > 1 ? p.questions.several : p.questions.one}
      footer={
        <div className="flex items-center justify-end gap-2">
          <ActionButton
            variant="ghost"
            onClick={() => void answerPermission(paneKey, request, { kind: 'deny', message: 'The user chose not to answer.' })}
          >
            {p.questions.skip}
          </ActionButton>
          {(questions.length > 1 || questions.some((q) => q.multiSelect || other[q.question])) && (
            <button
              type="button"
              disabled={!complete}
              onClick={() => submit()}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-primary px-3 text-[13px] font-medium text-primary-foreground hover:bg-accent-hover disabled:opacity-50"
            >
              {p.questions.submit}
              <CornerDownLeft className="size-3.5" />
            </button>
          )}
        </div>
      }
    >
      {questions.map((q) => (
        <div key={q.question} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {q.header && <span className="rounded-full bg-accent-text/12 px-2 py-0.5 text-xs font-medium text-primary">{q.header}</span>}
            <p className="text-sm text-foreground">{q.question}</p>
          </div>
          <div className="flex flex-col gap-1">
            {q.options.map((o, i) => {
              const on = (picked[q.question] ?? []).includes(o.label);
              return (
                <button
                  key={o.label}
                  type="button"
                  onClick={() => choose(q, o.label)}
                  className={cn(
                    'flex w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
                    on
                      ? 'border-accent-text/50 bg-accent-text/10'
                      : 'border-border/70 bg-background/40 hover:border-border-strong hover:bg-accent',
                  )}
                >
                  <span
                    className={cn(
                      // Its own line height: the view's (for the text) is taller
                      // than the circle and pushed the number down.
                      'mt-px grid size-[18px] shrink-0 place-items-center border text-[11px] leading-none font-medium tabular-nums',
                      q.multiSelect ? 'rounded-[4px]' : 'rounded-full',
                      on ? 'border-primary bg-primary text-primary-foreground' : 'border-border-strong text-faint',
                    )}
                  >
                    {on ? <Check className="size-3" /> : q.multiSelect ? '' : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-foreground">{o.label}</span>
                    {o.description && <span className="mt-0.5 block text-xs text-muted-foreground">{o.description}</span>}
                  </span>
                </button>
              );
            })}
            <input
              value={other[q.question] ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setOther((o) => ({ ...o, [q.question]: v }));
                if (!q.multiSelect && v) setPicked((p) => ({ ...p, [q.question]: [] }));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && complete) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={p.questions.other}
              className="h-8 rounded-sm border border-border-control bg-background/40 px-3 text-[13px] outline-none placeholder:text-faint focus:border-accent-text/60"
            />
          </div>
        </div>
      ))}
    </CardFrame>
  );
}

/** ExitPlanMode: the plan, to approve (and how edits go next) or to keep refining. */
function PlanCard({ paneKey, request }: PermissionCardProps) {
  const p = useT().agent.prompt;
  const [feedback, setFeedback] = useState('');
  const plan = (request.input as { plan?: unknown } | null)?.plan;
  return (
    <CardFrame
      icon={ListChecks}
      title={p.plan.title}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ActionButton
            variant="ghost"
            onClick={() =>
              void answerPermission(paneKey, request, {
                kind: 'deny',
                message: feedback.trim() || 'The user wants to keep planning.',
              })
            }
          >
            {p.plan.keepPlanning}
          </ActionButton>
          <ActionButton
            onClick={() => void answerPermission(paneKey, request, { kind: 'allow', updatedPermissions: [setModeUpdate('default')] })}
          >
            {p.plan.approveAsk}
          </ActionButton>
          <ActionButton
            variant="primary"
            onClick={() => void answerPermission(paneKey, request, { kind: 'allow', updatedPermissions: [setModeUpdate('acceptEdits')] })}
          >
            {p.plan.approveAccept}
          </ActionButton>
        </div>
      }
    >
      {typeof plan === 'string' && plan.trim() && (
        <div className="agent-prose rounded-md border border-border bg-background/40 px-4 py-3 text-sm leading-7">
          <MessageResponse>{plan}</MessageResponse>
        </div>
      )}
      <input
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        placeholder={p.plan.feedback}
        className="h-8 w-full rounded-sm border border-border-control bg-background/40 px-3 text-[13px] outline-none placeholder:text-faint focus:border-accent-text/60"
      />
    </CardFrame>
  );
}
