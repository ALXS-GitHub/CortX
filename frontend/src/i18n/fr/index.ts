/** The fr messages, by area (see ../index.ts). */
import { common } from './common.ts';
import { settings } from './settings.ts';
import { main } from './main.ts';
import { tools } from './tools.ts';
import { terminal } from './terminal.ts';
import { agent } from './agent.ts';
import { agentPanels } from './agentPanels.ts';
import { lib } from './lib.ts';
import { screen } from './screen.ts';
import { cursors } from './cursors.ts';
import { orchestrator } from './orchestrator.ts';

import type { en } from '../en/index.ts';

export const fr: typeof en = {
  common,
  settings,
  main,
  tools,
  terminal,
  agent,
  agentPanels,
  lib,
  screen,
  cursors,
  orchestrator,
};
