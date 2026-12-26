import { generateKeyPairSigner } from '@solana/kit';
import { expect, it } from 'vitest';

import { Compression, fetchMetadataContent, Format, packDirectData } from '../src';
import { assertValidBufferUpdate } from '../src/cli/utils';
import { createDeployedProgram, createTestClient, generateKeyPairSignerWithSol } from './_setup';

it.each([Compression.None, Compression.Gzip])('rejects shorter buffer data with compression %i', compression => {
    expect(() => assertValidBufferUpdate(-5, compression)).toThrow('5 bytes shorter than the buffer');
    expect(() => assertValidBufferUpdate(0, compression)).not.toThrow();
    expect(() => assertValidBufferUpdate(5, compression)).not.toThrow();
});

it('allows shorter buffer data with zlib compression', () => {
    expect(() => assertValidBufferUpdate(-5, Compression.Zlib)).not.toThrow();
});

it('reads zlib content from a buffer updated with shorter data', async () => {
    // Given an existing buffer account with zlib content.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);
    const buffer = await generateKeyPairSigner();
    const { data } = packDirectData({ content: '{"version":"1.0.0","name":"my_program"}' });
    await client.programMetadata.instructions.createBuffer({ newBuffer: buffer, authority, data }).sendTransaction();

    // When we update it with shorter zlib content and use it to write metadata.
    const newContent = '{"version":"1.0.1"}';
    const packedData = packDirectData({ content: newContent });
    const sizeDifference = packedData.data.length - data.length;
    expect(sizeDifference).toBeLessThan(0);
    await client.programMetadata.instructions
        .updateBuffer({ buffer: buffer.address, authority, data: packedData.data, sizeDifference })
        .sendTransaction();
    await client.programMetadata.writeMetadata({
        ...packedData,
        authority,
        buffer: buffer.address,
        data: undefined,
        format: Format.Json,
        program,
        programData,
        seed: 'idl',
    });

    // Then we expect to read the new content.
    expect(await fetchMetadataContent(client.rpc, program, 'idl')).toBe(newContent);
});
