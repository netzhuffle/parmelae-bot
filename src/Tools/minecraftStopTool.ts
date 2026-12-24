import { tool } from '@langchain/core/tools';
import type { LangGraphRunnableConfig } from '@langchain/langgraph';
import * as z from 'zod';

import { getToolContext } from '../ToolContext.js';
import { runMinecraftServerCommand } from './minecraftServerCommand.js';

/**
 * Tool for stopping the Minecraft server.
 *
 * **Security Note:** No user input accepted to prevent shell injection.
 * Only executes a fixed server stop command.
 */
export const minecraftStopTool = tool(
  async (_, config: LangGraphRunnableConfig): Promise<string> => {
    return runMinecraftServerCommand('stop', getToolContext(config).runCommand);
  },
  {
    name: 'minecraft-stop',
    description: 'Stops the minecraft server and returns the console output.',
    schema: z.strictObject({}),
  },
);
