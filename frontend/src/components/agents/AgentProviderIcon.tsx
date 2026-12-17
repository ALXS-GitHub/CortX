import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { AgentProvider } from '@/types';
import { PROVIDER_LABEL } from './agentUtils';
import { ClaudeLogo, CodexLogo } from './ProviderLogos';

interface AgentProviderIconProps {
  provider: AgentProvider;
  className?: string;
  /** Skip the tooltip (when a label is displayed next to it). */
  plain?: boolean;
}

export function AgentProviderIcon({ provider, className, plain = false }: AgentProviderIconProps) {
  // The agent's own mark: Claude's for Claude Code, Codex's for Codex.
  const Logo = provider === 'codex' ? CodexLogo : ClaudeLogo;
  const icon = <Logo className={cn('size-3.5 shrink-0', className)} aria-label={PROVIDER_LABEL[provider]} role="img" aria-hidden={undefined} />;

  if (plain) return icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{icon}</TooltipTrigger>
      <TooltipContent>{PROVIDER_LABEL[provider]}</TooltipContent>
    </Tooltip>
  );
}
