import { describe, expect, it } from 'bun:test';

import { GptModels, GptModelsSettings } from './GptModelsProvider.js';

describe('GptModelsSettings', () => {
  it('uses the Responses API for the cheap model', () => {
    expect(GptModelsSettings[GptModels.Cheap].useResponsesApi).toBe(true);
  });

  it('uses the Responses API for the advanced model', () => {
    expect(GptModelsSettings[GptModels.Advanced].useResponsesApi).toBe(true);
  });

  it('streams tokens for the cheap model', () => {
    expect(GptModelsSettings[GptModels.Cheap].streaming).toBe(true);
  });

  it('streams tokens for the advanced model', () => {
    expect(GptModelsSettings[GptModels.Advanced].streaming).toBe(true);
  });

  for (const model of Object.values(GptModels)) {
    it(`limits each ${model} request to two retries`, () => {
      expect(GptModelsSettings[model].maxRetries).toBe(2);
    });
  }
});
