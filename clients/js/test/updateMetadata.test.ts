import {
    address,
    flattenTransactionPlanResult,
    generateKeyPairSigner,
    getUtf8Encoder,
    isSolanaError,
    lamports,
    none,
    SOLANA_ERROR__ACCOUNTS__ACCOUNT_NOT_FOUND,
    some,
} from '@solana/kit';
import { expect, it } from 'vitest';

import {
    AccountDiscriminator,
    ALLOCATE_DISCRIMINATOR,
    Compression,
    DataSource,
    Encoding,
    findCanonicalPda,
    findNonCanonicalPda,
    Format,
    Metadata,
    PROGRAM_METADATA_PROGRAM_ADDRESS,
} from '../src';
import {
    createDeployedProgram,
    createTestClient,
    generateKeyPairSignerWithSol,
    getBalance,
    REALLOC_LIMIT,
} from './_setup';

it('updates a canonical metadata account', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account with new data.
    const newData = getUtf8Encoder().encode('NEW DATA WITH MORE BYTES');
    await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        data: newData,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: none(),
        mutable: true,
        canonical: true,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it('updates a canonical metadata account with data larger than a transaction size', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account with new data with a lot of data.
    const newData = getUtf8Encoder().encode('x'.repeat(3_000));
    await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        data: newData,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: none(),
        mutable: true,
        canonical: true,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it('updates a canonical metadata account using an existing buffer', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // And an existing buffer with the following data.
    const newData = getUtf8Encoder().encode('NEW DATA WITH MORE BYTES');
    const buffer = await generateKeyPairSigner();
    await client.programMetadata.instructions
        .createBuffer({ newBuffer: buffer, authority: buffer, data: newData })
        .sendTransaction();

    // When we update the metadata account using the existing buffer.
    await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        buffer: buffer.address,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: none(),
        mutable: true,
        canonical: true,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it.each([
    { singleExtendPerTransaction: false, label: 'densely packed extend instructions' },
    { singleExtendPerTransaction: true, label: 'a single extend instruction per transaction' },
])(
    'updates a canonical metadata account using an existing buffer larger than the realloc limit using $label',
    async ({ singleExtendPerTransaction }) => {
        // Given the following authority and deployed program.
        const client = await createTestClient();
        const authority = await generateKeyPairSignerWithSol(client);
        const [program, programData] = await createDeployedProgram(client, authority);

        // And the following existing canonical metadata account.
        await client.programMetadata.createMetadata({
            authority,
            program,
            programData,
            seed: 'idl',
            encoding: Encoding.Utf8,
            compression: Compression.None,
            dataSource: DataSource.Direct,
            format: Format.Json,
            data: getUtf8Encoder().encode('OLD'),
        });

        // And an existing buffer holding more data than the realloc limit.
        const newData = getUtf8Encoder().encode('x'.repeat(2 * REALLOC_LIMIT + 4_520));
        const buffer = await generateKeyPairSigner();
        await client.programMetadata.instructions
            .createBuffer({ newBuffer: buffer, authority: buffer, data: newData })
            .sendTransactions();

        // When we update the metadata account using the existing buffer.
        await client.programMetadata.updateMetadata({
            authority,
            program,
            programData,
            seed: 'idl',
            encoding: Encoding.Base58,
            compression: Compression.Gzip,
            dataSource: DataSource.Url,
            format: Format.Toml,
            buffer: buffer.address,
            singleExtendPerTransaction,
        });

        // Then we expect the metadata account to be updated.
        const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
        const account = await client.programMetadata.accounts.metadata.fetch(metadata);
        expect(account.data).toMatchObject(<Metadata>{
            discriminator: AccountDiscriminator.Metadata,
            program,
            authority: none(),
            mutable: true,
            canonical: true,
            seed: 'idl',
            encoding: Encoding.Base58,
            compression: Compression.Gzip,
            dataSource: DataSource.Url,
            format: Format.Toml,
            dataLength: newData.length,
            data: newData,
        });
    },
);

it('updates a non-canonical metadata account', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And the following existing non-canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account with new data.
    const newData = getUtf8Encoder().encode('NEW DATA WITH MORE BYTES');
    await client.programMetadata.updateMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        data: newData,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findNonCanonicalPda({ program, authority: authority.address, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: some(authority.address),
        mutable: true,
        canonical: false,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it('updates a non-canonical metadata account with data larger than a transaction size', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And the following existing non-canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account with new data.
    const newData = getUtf8Encoder().encode('x'.repeat(3_000));
    await client.programMetadata.updateMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        data: newData,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findNonCanonicalPda({ program, authority: authority.address, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: some(authority.address),
        mutable: true,
        canonical: false,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it('updates a non-canonical metadata account using an existing buffer', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And the following existing non-canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // And an existing buffer with the following data.
    const newData = getUtf8Encoder().encode('NEW DATA WITH MORE BYTES');
    const buffer = await generateKeyPairSigner();
    await client.programMetadata.instructions
        .createBuffer({ newBuffer: buffer, authority: buffer, data: newData })
        .sendTransaction();

    // When we update the metadata account using the existing buffer.
    await client.programMetadata.updateMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        buffer: buffer.address,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findNonCanonicalPda({ program, authority: authority.address, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: some(authority.address),
        mutable: true,
        canonical: false,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });
});

it('cannot update a metadata account if no data or buffer is provided', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const program = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we try to update a metadata account without providing data or buffer.
    const promise = client.programMetadata.updateMetadata({
        authority,
        program,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
    });

    // Then we expect the following error to be thrown.
    await expect(promise).rejects.toThrow('Either `buffer` or `data` must be provided to update a metadata account.');
});

it('can keep the new buffer after using it to update a new metadata account', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account and keep the new buffer.
    const newData = getUtf8Encoder().encode('x'.repeat(3_000));
    const result = await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        data: newData,
        closeBuffer: false,
    });

    // Then we expect the metadata account to be updated.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    const account = await client.programMetadata.accounts.metadata.fetch(metadata);
    expect(account.data).toMatchObject(<Metadata>{
        discriminator: AccountDiscriminator.Metadata,
        program,
        authority: none(),
        mutable: true,
        canonical: true,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        dataLength: newData.length,
        data: newData,
    });

    // And we expect the buffer created along the way to still exist.
    const allocate = flattenTransactionPlanResult(result)
        .flatMap(({ plannedMessage }) => plannedMessage.instructions)
        .find(
            ({ data, programAddress }) =>
                programAddress === PROGRAM_METADATA_PROGRAM_ADDRESS && data?.[0] === ALLOCATE_DISCRIMINATOR,
        );
    const bufferAccount = await client.programMetadata.accounts.buffer.fetchMaybe(allocate!.accounts![0].address);
    expect(bufferAccount.exists).toBe(true);
});

it('closes the buffer it creates for data larger than a transaction size by default', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // When we update the metadata account with data that needs a buffer.
    const result = await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('x'.repeat(3_000)),
    });

    // Then we expect the buffer created along the way to no longer exist.
    const allocate = flattenTransactionPlanResult(result)
        .flatMap(({ plannedMessage }) => plannedMessage.instructions)
        .find(
            ({ data, programAddress }) =>
                programAddress === PROGRAM_METADATA_PROGRAM_ADDRESS && data?.[0] === ALLOCATE_DISCRIMINATOR,
        );
    const bufferAccount = await client.programMetadata.accounts.buffer.fetchMaybe(allocate!.accounts![0].address);
    expect(bufferAccount.exists).toBe(false);
});

it('can close an existing buffer after using it to update a new metadata account', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And the following existing canonical metadata account.
    await client.programMetadata.createMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('OLD'),
    });

    // And an existing buffer with the following data and the same authority.
    const newData = getUtf8Encoder().encode('NEW DATA WITH MORE BYTES');
    const buffer = await generateKeyPairSigner();
    await client.programMetadata.instructions
        .createBuffer({ newBuffer: buffer, authority, data: newData })
        .sendTransaction();

    // When we update the metadata account using
    // the existing buffer and the `closeBuffer` option.
    await client.programMetadata.updateMetadata({
        authority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Base58,
        compression: Compression.Gzip,
        dataSource: DataSource.Url,
        format: Format.Toml,
        buffer: buffer.address,
        closeBuffer: true,
    });

    // Then we expect the buffer account to no longer exist.
    const bufferAccount = await client.programMetadata.accounts.buffer.fetchMaybe(buffer.address);
    expect(bufferAccount.exists).toBe(false);
});

it('cannot update a pre-allocated buffer left by an interrupted create', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And given an interrupted create left a fully written pre-allocated buffer
    // at the canonical metadata PDA.
    await client.programMetadata.instructions
        .createCanonicalBuffer({ authority, program, programData, seed: 'idl', data: getUtf8Encoder().encode('OLD') })
        .sendTransaction();
    const balanceBefore = await getBalance(client, client.payer.address);

    // When we try to update it, then we expect an error.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    await expect(
        client.programMetadata.updateMetadata({
            authority,
            program,
            programData,
            seed: 'idl',
            encoding: Encoding.Utf8,
            compression: Compression.None,
            dataSource: DataSource.Direct,
            format: Format.Json,
            data: new Uint8Array(REALLOC_LIMIT).fill(42),
        }),
    ).rejects.toThrow(
        `The metadata account at ${metadata} holds a pre-allocated buffer left by an interrupted create.`,
    );

    // And no transaction was sent, so no new buffer was paid for.
    expect(await getBalance(client, client.payer.address)).toBe(balanceBefore);
});

it('cannot update a metadata PDA owned by another program', async () => {
    // Given the following authority and deployed program.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // And given the canonical metadata PDA holds an account owned by another program.
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    const owner = address('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
    client.svm.setAccount({
        address: metadata,
        data: new Uint8Array(96),
        executable: false,
        lamports: lamports(client.svm.minimumBalanceForRentExemption(96n)),
        programAddress: owner,
        space: 96n,
    });

    // When we try to update it, then we expect an error.
    await expect(
        client.programMetadata.updateMetadata({
            authority,
            program,
            programData,
            seed: 'idl',
            encoding: Encoding.Utf8,
            compression: Compression.None,
            dataSource: DataSource.Direct,
            format: Format.Json,
            data: getUtf8Encoder().encode('NEW'),
        }),
    ).rejects.toThrow(`The account at ${metadata} is owned by ${owner}`);
});

it('cannot update a metadata account that does not exist', async () => {
    // Given the following authority and deployed program without metadata.
    const client = await createTestClient();
    const authority = await generateKeyPairSignerWithSol(client);
    const [program, programData] = await createDeployedProgram(client, authority);

    // When we try to update its canonical metadata account, then we expect an error.
    await expect(
        client.programMetadata.updateMetadata({
            authority,
            program,
            programData,
            seed: 'idl',
            encoding: Encoding.Utf8,
            compression: Compression.None,
            dataSource: DataSource.Direct,
            format: Format.Json,
            data: getUtf8Encoder().encode('NEW'),
        }),
    ).rejects.toSatisfy(error => isSolanaError(error, SOLANA_ERROR__ACCOUNTS__ACCOUNT_NOT_FOUND));
});
