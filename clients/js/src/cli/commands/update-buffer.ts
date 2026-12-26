import { Address } from '@solana/kit';

import { fetchBuffer, fetchMaybeBuffer } from '../../generated';
import { bufferArgument, fileArgument } from '../arguments';
import { logCommand, logErrorAndExit } from '../logs';
import { GlobalOptions, setWriteOptions, WriteOptions } from '../options';
import { assertValidBufferUpdate, CustomCommand, getClient, getWriteInput } from '../utils';

export function setUpdateBufferCommand(program: CustomCommand): void {
    program
        .command('update-buffer')
        .description('Update an existing buffer account.')
        .addArgument(bufferArgument)
        .addArgument(fileArgument)
        .tap(setWriteOptions)
        .action(doUpdateBuffer);
}

type Options = WriteOptions;
export async function doUpdateBuffer(buffer: Address, file: string | undefined, _: Options, cmd: CustomCommand) {
    const options = cmd.optsWithGlobals() as GlobalOptions & Options;
    const client = await getClient(options);

    logCommand(`Updating buffer...`, { buffer });
    const [bufferAccount, sourceBuffer] = await Promise.all([
        fetchMaybeBuffer(client.rpc, buffer),
        options.buffer ? fetchBuffer(client.rpc, options.buffer) : Promise.resolve(undefined),
    ]);
    const writeInput = getWriteInput(file, options, sourceBuffer);

    if (!bufferAccount.exists) {
        logErrorAndExit(`Buffer account not found: "${buffer}"`);
    }

    const currentData = bufferAccount.data.data;
    const newData = writeInput.buffer?.data.data ?? writeInput.data;
    const sizeDifference = newData.length - currentData.length;
    if (!writeInput.buffer) {
        // The compression of a source buffer is unknown.
        assertValidBufferUpdate(sizeDifference, writeInput.compression);
    }

    await client.runOrExport(
        client.programMetadata.instructions.updateBuffer({
            buffer,
            authority: client.identity,
            sizeDifference,
            sourceBuffer: writeInput.buffer,
            closeSourceBuffer: writeInput.closeBuffer,
            data: newData,
            singleExtendPerTransaction: options.singleExtendPerTx,
        }),
    );
}
