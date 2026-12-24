import { Address, generateKeyPairSigner } from '@solana/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { setListBuffersCommand } from '../src/cli/commands/list-buffers';
import { setGlobalOptions } from '../src/cli/options';
import * as cliUtils from '../src/cli/utils';
import { ACCOUNT_HEADER_LENGTH } from '../src/utils';

function mockReadonlyClient(accounts: Array<{ account: { space: bigint }; pubkey: Address }>): void {
    const send = vi.fn(() => Promise.resolve(accounts));
    const getProgramAccounts = vi.fn(() => ({ send }));
    vi.spyOn(cliUtils, 'getReadonlyClient').mockReturnValue({
        configs: {},
        rpc: { getProgramAccounts } as unknown as cliUtils.ReadonlyClient['rpc'],
        rpcSubscriptions: {} as cliUtils.ReadonlyClient['rpcSubscriptions'],
    });
}

async function runListBuffers(args: string[]) {
    const program = new cliUtils.CustomCommand().exitOverride().tap(setGlobalOptions).tap(setListBuffersCommand);
    await program.parseAsync(['list-buffers', ...args], { from: 'user' });
}

describe('list-buffers', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('outputs buffer accounts as valid JSON when --json is passed', async () => {
        const [authority, buffer1, buffer2] = await Promise.all([
            generateKeyPairSigner(),
            generateKeyPairSigner(),
            generateKeyPairSigner(),
        ]);
        mockReadonlyClient([
            { account: { space: BigInt(ACCOUNT_HEADER_LENGTH + 256) }, pubkey: buffer1.address },
            { account: { space: BigInt(ACCOUNT_HEADER_LENGTH + 2048) }, pubkey: buffer2.address },
        ]);
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        await runListBuffers([authority.address, '--json']);

        expect(logSpy).toHaveBeenCalledTimes(1);
        expect(logSpy.mock.calls[0][0]).toBe(
            JSON.stringify([
                { address: buffer1.address, size: 256 },
                { address: buffer2.address, size: 2048 },
            ]),
        );
    });

    it('outputs an empty JSON array when --json is passed and no buffers exist', async () => {
        const authority = await generateKeyPairSigner();
        mockReadonlyClient([]);
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        await runListBuffers([authority.address, '--json']);

        expect(logSpy).toHaveBeenCalledTimes(1);
        expect(logSpy.mock.calls[0][0]).toBe('[]');
    });

    it('outputs a human-readable table when --json is omitted', async () => {
        const [authority, buffer1] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
        mockReadonlyClient([{ account: { space: BigInt(ACCOUNT_HEADER_LENGTH + 2048) }, pubkey: buffer1.address }]);
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        await runListBuffers([authority.address]);

        const output = logSpy.mock.calls.map(args => args.join(' ')).join('\n');
        expect(output).toContain('Listing buffer accounts for...');
        expect(output).toContain(buffer1.address);
        expect(output).toContain('2.0 KiB');
    });

    it('prints a plain message when --json is omitted and no buffers exist', async () => {
        const authority = await generateKeyPairSigner();
        mockReadonlyClient([]);
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

        await runListBuffers([authority.address]);

        const output = logSpy.mock.calls.map(args => args.join(' ')).join('\n');
        expect(output).toContain('No buffer accounts found.');
    });
});
