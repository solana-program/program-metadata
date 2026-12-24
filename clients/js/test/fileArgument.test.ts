import { SYSTEM_PROGRAM_ADDRESS } from '@solana-program/system';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setCommands } from '../src/cli/commands';
import * as logs from '../src/cli/logs';
import { setGlobalOptions } from '../src/cli/options';
import * as cliUtils from '../src/cli/utils';

describe('CLI file argument', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ['write', 'idl', SYSTEM_PROGRAM_ADDRESS],
        ['create', 'idl', SYSTEM_PROGRAM_ADDRESS],
        ['update', 'idl', SYSTEM_PROGRAM_ADDRESS],
        ['create-buffer'],
        ['update-buffer', SYSTEM_PROGRAM_ADDRESS],
    ])('%s reports a missing file before setting up the RPC client', async (...args) => {
        const program = new cliUtils.CustomCommand().exitOverride().tap(setGlobalOptions).tap(setCommands);
        const getClient = vi.spyOn(cliUtils, 'getClient').mockRejectedValue(new Error('RPC unavailable'));
        vi.spyOn(logs, 'logErrorAndExit').mockImplementation(message => {
            throw new Error(message);
        });

        await expect(program.parseAsync([...args, './missing-idl.json'], { from: 'user' })).rejects.toThrow(
            'File not found: ./missing-idl.json',
        );
        expect(getClient).not.toHaveBeenCalled();
    });
});
