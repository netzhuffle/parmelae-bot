export class UnknownLangChainMessageRoleError extends Error {
  constructor(role: string) {
    super(`Unknown LangChain ChatMessage role: ${role}`);
  }
}
