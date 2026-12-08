import { toast } from 'sonner';
import { useAppStore } from '@/stores/appStore';
import { getAgentResumeCommand, openInExplorer, resumeAgentSession } from '@/lib/tauri';
import { msg } from '@/i18n';
import type { AgentSession } from '@/types';
import type { AgentActionHandlers } from './agentUtils';

/**
 * Row / detail actions bound to the store. `onRename` is owned by the view so a
 * single rename dialog can serve every row.
 */
export function useAgentActions(onRename: (session: AgentSession) => void): AgentActionHandlers {
  const updateAgentAnnotations = useAppStore((s) => s.updateAgentAnnotations);

  const patch = async (session: AgentSession, changes: Partial<AgentSession['annotations']>, okMessage?: string) => {
    try {
      await updateAgentAnnotations(session.id, {
        ...session.annotations,
        ...changes,
        updatedAt: new Date().toISOString(),
      });
      if (okMessage) toast.success(okMessage);
    } catch (e) {
      toast.error(msg().tools.agents.actions.updateFailed, { description: String(e) });
    }
  };

  const launch = async (session: AgentSession, fork: boolean) => {
    try {
      await resumeAgentSession(session.id, fork);
      toast.success(fork ? msg().tools.agents.actions.forked : msg().tools.agents.actions.resumed, {
        description: session.title,
      });
    } catch (e) {
      toast.error(fork ? msg().tools.agents.actions.forkFailed : msg().tools.agents.actions.resumeFailed, { description: String(e) });
    }
  };

  return {
    resume: (session) => void launch(session, false),
    fork: (session) => void launch(session, true),
    copyResumeCommand: async (session) => {
      try {
        const cmd = await getAgentResumeCommand(session.id, false);
        await navigator.clipboard.writeText(cmd);
        toast.success(msg().tools.agents.actions.resumeCopied, { description: cmd });
      } catch (e) {
        toast.error(msg().tools.agents.actions.copyResumeFailed, { description: String(e) });
      }
    },
    togglePin: (session) => void patch(session, { pinned: !session.annotations.pinned }),
    toggleHidden: (session) =>
      void patch(
        session,
        { hidden: !session.annotations.hidden },
        session.annotations.hidden ? msg().tools.agents.actions.unhidden : msg().tools.agents.actions.hidden,
      ),
    rename: onRename,
    openFolder: (session) => {
      openInExplorer(session.cwd).catch((e) => toast.error(msg().tools.agents.actions.openFolderFailed, { description: String(e) }));
    },
  };
}
