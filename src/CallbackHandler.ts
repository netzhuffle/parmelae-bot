import { BaseCallbackHandler } from '@langchain/core/callbacks/base';

import { ErrorService } from './ErrorService.js';

export class CallbackHandler extends BaseCallbackHandler {
  name = 'CallbackHandler';

  override handleLLMError(err: unknown): void {
    ErrorService.log(err);
  }

  override handleChainError(err: unknown): void {
    ErrorService.log(err);
  }

  override handleToolError(err: unknown): void {
    ErrorService.log(err);
  }

  override handleRetrieverError(err: unknown): void {
    ErrorService.log(err);
  }
}
