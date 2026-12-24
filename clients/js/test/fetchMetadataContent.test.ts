import { address, generateKeyPairSigner, getUtf8Encoder } from '@solana/kit';
import { afterEach, expect, it, vi } from 'vitest';

import {
    Compression,
    Encoding,
    fetchAndParseAllMetadataContent,
    fetchAndParseMetadataContent,
    fetchMetadataContent,
    Format,
    packDirectData,
    packExternalData,
    packUrlData,
} from '../src';
import { createDeployedProgram, createTestClient, generateKeyPairSignerWithSol } from './_setup';

afterEach(() => {
    vi.unstubAllGlobals();
});

it('fetches and parses direct IDLs from canonical metadata accounts', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And given the following IDL exists for the program.
    const idl = '{"kind":"rootNode","standard":"codama","version":"1.0.0"}';
    await client.programMetadata.writeMetadata({
        ...packDirectData({ content: idl }),
        authority,
        program,
        programData,
        seed: 'idl',
        format: Format.Json,
    });

    // When we fetch the canonical IDL for the program.
    const result = await fetchAndParseMetadataContent(client.rpc, program, 'idl');

    // Then we expect the following IDL to be fetched and parsed.
    expect(result).toEqual({
        kind: 'rootNode',
        standard: 'codama',
        version: '1.0.0',
    });
});

it('fetches and parses direct IDLs from non-canonical metadata accounts', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And given the following IDL exists for the program.
    const idl = '{"kind":"rootNode","standard":"codama","version":"1.0.0"}';
    await client.programMetadata.writeMetadata({
        ...packDirectData({ content: idl }),
        authority,
        program,
        seed: 'idl',
        format: Format.Json,
    });

    // When we fetch the non-canonical IDL for the program.
    const result = await fetchAndParseMetadataContent(client.rpc, program, 'idl', authority.address);

    // Then we expect the following IDL to be fetched and parsed.
    expect(result).toEqual({
        kind: 'rootNode',
        standard: 'codama',
        version: '1.0.0',
    });
});

it('fetches and parses multiple direct IDLs from metadata accounts', async () => {
    // Given the following deployed program.
    const client = await createTestClient();
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    const metadata1 = await generateKeyPairSigner();
    const metadata2 = await generateKeyPairSigner();

    // And given the following IDLs exist for the programs.
    const idl1 = '{"kind":"rootNode","standard":"codama","version":"1.0.0"}';
    const idl2 = '{"kind":"rootNode","standard":"codama","version":"1.0.1"}';

    // We create a buffer account to hold the IDL data
    const buffer = await generateKeyPairSigner();
    await client.programMetadata.instructions
        .createBuffer({ newBuffer: buffer, authority: buffer, data: getUtf8Encoder().encode(idl2) })
        .sendTransaction();

    // And we create metadata accounts for direct and external data
    await Promise.all([
        client.programMetadata.writeMetadata({
            ...packDirectData({ content: idl1 }),
            authority: metadata1,
            program,
            seed: 'idl',
            format: Format.Json,
        }),
        client.programMetadata.writeMetadata({
            ...packExternalData({
                address: buffer.address,
                offset: 96,
                length: idl2.length,
                compression: Compression.None,
                encoding: Encoding.Utf8,
            }),
            authority: metadata2,
            program,
            seed: 'idl',
            format: Format.Json,
        }),
    ]);

    // When we fetch the IDLs for the programs.
    const result = await fetchAndParseAllMetadataContent(client.rpc, [
        {
            program,
            seed: 'idl',
            authority: metadata1.address,
        },
        {
            program,
            seed: 'idl',
            authority: metadata2.address,
        },
    ]);

    // Then we expect the following IDLs to be fetched and parsed.
    expect(result).toEqual([
        {
            kind: 'rootNode',
            standard: 'codama',
            version: '1.0.0',
        },
        {
            kind: 'rootNode',
            standard: 'codama',
            version: '1.0.1',
        },
    ]);
}, 30_000);

it('fetches metadata content using address wrappers for the program and authority', async () => {
    // Given the following authority and program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And given the following non-canonical IDL exists for the program.
    const idl = '{"kind":"rootNode","standard":"codama","version":"1.0.0"}';
    await client.programMetadata.writeMetadata({
        ...packDirectData({ content: idl }),
        authority,
        program: { address: program },
        seed: 'idl',
        format: Format.Json,
    });

    // When we fetch it using address wrappers.
    const [content, parsed] = await Promise.all([
        fetchMetadataContent(client.rpc, { address: program }, 'idl', { address: authority.address }),
        fetchAndParseMetadataContent(client.rpc, { address: program }, 'idl', { address: authority.address }),
    ]);

    // Then we expect the IDL to be fetched and parsed.
    expect(content).toBe(idl);
    expect(parsed).toEqual({ kind: 'rootNode', standard: 'codama', version: '1.0.0' });
});

it('fetches the content of URL metadata accounts', async () => {
    // Given a metadata account that points to a URL.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    const url = 'https://example.com/idl.json';
    await client.programMetadata.writeMetadata({
        ...packUrlData({ url }),
        authority,
        program,
        seed: 'idl',
        format: Format.Json,
    });

    // And given the URL responds with the following IDL.
    const idl = '{"kind":"rootNode","standard":"codama","version":"1.0.0"}';
    const fetchMock = vi.fn(() => Promise.resolve(new Response(idl)));
    vi.stubGlobal('fetch', fetchMock);

    // When we fetch the content of the metadata account.
    const content = await fetchMetadataContent(client.rpc, program, 'idl', authority.address);

    // Then we expect the IDL behind the URL.
    expect(content).toBe(idl);
    expect(fetchMock).toHaveBeenCalledWith(url);
});

it('fails when the URL of a metadata account responds with an error', async () => {
    // Given a metadata account that points to a URL.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    const url = 'https://example.com/moved.json';
    await client.programMetadata.writeMetadata({
        ...packUrlData({ url }),
        authority,
        program,
        seed: 'idl',
        format: Format.Json,
    });

    // And given there is nothing at this URL anymore.
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('404: Not Found', { status: 404 })));

    // When we fetch the content of the metadata account.
    const promise = fetchMetadataContent(client.rpc, program, 'idl', authority.address);

    // Then we expect an error instead of the content of the error page.
    await expect(promise).rejects.toThrow(`Failed to fetch ${url}: HTTP 404`);
});
