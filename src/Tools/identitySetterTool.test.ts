import { describe, beforeEach, it, expect } from 'bun:test';

import { createTestToolConfig } from '../Fakes/createTestToolConfig.js';
import { EmulatorIdentity } from '../MessageGenerators/Identities/EmulatorIdentity.js';
import { Identity } from '../MessageGenerators/Identities/Identity.js';
import { IdentityResolverService } from '../MessageGenerators/Identities/IdentityResolverService.js';
import { SchiParmelaeIdentity } from '../MessageGenerators/Identities/SchiParmelaeIdentity.js';
import type { ToolContext } from '../ToolContext.js';
import { identitySetterTool } from './identitySetterTool.js';

const TEST_CHAT_ID_1 = '123456789';
const TEST_CHAT_ID_2 = '987654321';

describe('identitySetterTool', () => {
  let identityByChatId: Map<bigint, Identity>;
  let schiParmelaeIdentity: SchiParmelaeIdentity;
  let emulatorIdentity: EmulatorIdentity;
  let identityResolver: IdentityResolverService;
  let config: { configurable: ToolContext };

  beforeEach(() => {
    identityByChatId = new Map<bigint, Identity>();
    schiParmelaeIdentity = new SchiParmelaeIdentity();
    emulatorIdentity = new EmulatorIdentity();
    identityResolver = new IdentityResolverService(schiParmelaeIdentity, emulatorIdentity);

    config = createTestToolConfig({
      chatId: BigInt(TEST_CHAT_ID_1),
      identityByChatId,
      identities: {
        schiParmelae: schiParmelaeIdentity,
        emulator: emulatorIdentity,
      },
      identityResolver,
    });
  });

  describe('setting valid identities', () => {
    it('should set Schi Parmelä identity successfully', async () => {
      const result = await identitySetterTool.invoke({ identity: 'Schi Parmelä' }, config);

      expect(result).toBe('Success: Schi Parmelä will be used from now on.');
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(schiParmelaeIdentity);
    });

    it('should set Emulator identity successfully', async () => {
      const result = await identitySetterTool.invoke({ identity: 'Emulator' }, config);

      expect(result).toBe('Success: Emulator will be used from now on.');
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(emulatorIdentity);
    });

    it('should trim whitespace from identity name', async () => {
      const result = await identitySetterTool.invoke({ identity: '  Emulator  ' }, config);

      expect(result).toBe('Success: Emulator will be used from now on.');
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(emulatorIdentity);
    });
  });

  describe('setting invalid identities', () => {
    it('should return error message for unknown identity', async () => {
      const result = await identitySetterTool.invoke({ identity: 'Unknown Identity' }, config);

      expect(result).toContain('Error: Unknown identity "Unknown Identity"');
      expect(result).toContain('Available identities:');
      expect(identityByChatId.has(BigInt(TEST_CHAT_ID_1))).toBe(false);
    });

    it('should return error message for empty identity', async () => {
      const result = await identitySetterTool.invoke({ identity: '' }, config);

      expect(result).toContain('Error: Unknown identity ""');
      expect(result).toContain('Available identities:');
      expect(identityByChatId.has(BigInt(TEST_CHAT_ID_1))).toBe(false);
    });

    it('should return error message for whitespace-only identity', async () => {
      const result = await identitySetterTool.invoke({ identity: '   ' }, config);

      expect(result).toContain('Error: Unknown identity ""');
      expect(result).toContain('Available identities:');
      expect(identityByChatId.has(BigInt(TEST_CHAT_ID_1))).toBe(false);
    });

    it('should accept case-insensitive identity names', async () => {
      const result = await identitySetterTool.invoke({ identity: 'schi parmelä' }, config);

      expect(result).toBe('Success: Schi Parmelä will be used from now on.');
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(schiParmelaeIdentity);
    });
  });

  describe('chat-specific behavior', () => {
    it('should set identity only for specific chat ID', async () => {
      await identitySetterTool.invoke({ identity: 'Emulator' }, config);

      const config2 = createTestToolConfig({
        chatId: BigInt(TEST_CHAT_ID_2),
        identityByChatId,
        identities: {
          schiParmelae: schiParmelaeIdentity,
          emulator: emulatorIdentity,
        },
        identityResolver,
      });

      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(emulatorIdentity);

      expect(identityByChatId.has(BigInt(TEST_CHAT_ID_2))).toBe(false);

      await identitySetterTool.invoke({ identity: 'Schi Parmelä' }, config2);

      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(emulatorIdentity);
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_2))).toBe(schiParmelaeIdentity);
    });

    it('should overwrite previous identity for same chat', async () => {
      await identitySetterTool.invoke({ identity: 'Schi Parmelä' }, config);
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(schiParmelaeIdentity);

      const result = await identitySetterTool.invoke({ identity: 'Emulator' }, config);

      expect(result).toBe('Success: Emulator will be used from now on.');
      expect(identityByChatId.get(BigInt(TEST_CHAT_ID_1))).toBe(emulatorIdentity);
    });
  });
});
