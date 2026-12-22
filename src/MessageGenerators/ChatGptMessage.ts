export const ChatGptRoles = {
  System: 'system',
  User: 'user',
  Assistant: 'assistant',
} as const;

export type ChatGptRole = (typeof ChatGptRoles)[keyof typeof ChatGptRoles];

export type ChatGptMessage =
  | {
      role: typeof ChatGptRoles.System | typeof ChatGptRoles.Assistant;
      content: string;
    }
  | {
      role: typeof ChatGptRoles.User;
      content: string;
      name?: string;
    };
