import { expect, spyOn, test } from 'bun:test';

import { CallbackHandler } from './CallbackHandler.js';
import { ErrorService } from './ErrorService.js';

test('handleLLMError logs the original error once', () => {
  const error = new Error('Model failed');
  const log = spyOn(ErrorService, 'log').mockImplementation(() => undefined);
  try {
    new CallbackHandler().handleLLMError(error);

    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).toBe(error);
  } finally {
    log.mockRestore();
  }
});
