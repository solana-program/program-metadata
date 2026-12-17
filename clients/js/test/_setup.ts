import path from 'node:path';

import { systemProgram } from '@solana-program/system';
import {
    Address,
    address,
    createClient,
    generateKeyPairSigner,
    getAddressEncoder,
    getOptionEncoder,
    getStructEncoder,
    getU32Encoder,
    getU64Encoder,
    getUtf8Encoder,
    HasAddress,
    KeyPairSigner,
    lamports,
    Lamports,
    none,
    sol,
    solToLamports,
    some,
} from '@solana/kit';
import { litesvm } from '@solana/kit-plugin-litesvm';
import { airdropSigner, generatedSigner } from '@solana/kit-plugin-signer';

import {
    Compression,
    DataSource,
    Encoding,
    findCanonicalPda,
    Format,
    getProgramDataPda as getLoaderV3ProgramDataPda,
    LOADER_V3_PROGRAM_ADDRESS,
    PROGRAM_METADATA_PROGRAM_ADDRESS,
    programMetadataProgram,
} from '../src';
import { toAddress } from '../src/internals';

export { REALLOC_LIMIT } from '../src';

export const PROGRAM_METADATA_BINARY_PATH = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    'target',
    'deploy',
    'spl_program_metadata.so',
);

export const createTestClient = () => {
    return createClient()
        .use(generatedSigner())
        .use(litesvm())
        .use(airdropSigner(solToLamports(sol('1'))))
        .use(systemProgram())
        .use(client => {
            // Load the program-metadata program into the LiteSVM instance from
            // its compiled `.so` file. This must run after the `litesvm()`
            // plugin so that `client.svm` is available.
            client.svm.addProgramFromFile(PROGRAM_METADATA_PROGRAM_ADDRESS, PROGRAM_METADATA_BINARY_PATH);
            return client;
        })
        .use(programMetadataProgram());
};

export type TestClient = Awaited<ReturnType<typeof createTestClient>>;

export const generateKeyPairSignerWithSol = async (
    client: TestClient,
    putativeLamports: bigint = 1_000_000_000n,
): Promise<KeyPairSigner> => {
    const signer = await generateKeyPairSigner();
    await client.airdrop(signer.address, putativeLamports as Lamports);
    return signer;
};

export const getBalance = async (client: TestClient, address: Address) =>
    (await client.rpc.getBalance(address, { commitment: 'confirmed' }).send()).value;

/**
 * Encoders mirroring the on-chain loader-v3 account layouts. See
 * {@link getProgramAuthority} in `src/utils.ts` for the corresponding
 * decoders.
 */
const getLoaderV3ProgramAccountEncoder = () =>
    getStructEncoder([
        ['discriminator', getU32Encoder()],
        ['programData', getAddressEncoder()],
    ]);

const getLoaderV3ProgramDataAccountEncoder = () =>
    getStructEncoder([
        ['discriminator', getU32Encoder()],
        ['slot', getU64Encoder()],
        ['authority', getOptionEncoder(getAddressEncoder())],
    ]);

/**
 * Fabricates a "deployed" loader-v3 program inside the LiteSVM instance by
 * writing the `program` and `programData` accounts directly. The deployed
 * program is never actually invoked — only its account data is read, by the
 * program-metadata program for the canonicity check and by client helpers such
 * as `fetchProgramUpgradeAuthority`.
 */
export const createDeployedProgram = async (
    client: TestClient,
    authority: Address | HasAddress | null,
    slot: bigint = 0n,
): Promise<[Address, Address]> => {
    const program = await generateKeyPairSigner();
    const [programData] = await getLoaderV3ProgramDataPda(program.address);

    const programAccountData = getLoaderV3ProgramAccountEncoder().encode({
        discriminator: 2,
        programData,
    });
    const programDataAccountData = getLoaderV3ProgramDataAccountEncoder().encode({
        discriminator: 3,
        slot,
        authority: authority ? some(toAddress(authority)) : none(),
    });

    const programSpace = BigInt(programAccountData.length);
    const programDataSpace = BigInt(programDataAccountData.length);

    client.svm.setAccount({
        address: program.address,
        data: programAccountData,
        executable: true,
        lamports: lamports(client.svm.minimumBalanceForRentExemption(programSpace)),
        programAddress: LOADER_V3_PROGRAM_ADDRESS,
        space: programSpace,
    });

    client.svm.setAccount({
        address: programData,
        data: programDataAccountData,
        executable: false,
        lamports: lamports(client.svm.minimumBalanceForRentExemption(programDataSpace)),
        programAddress: LOADER_V3_PROGRAM_ADDRESS,
        space: programDataSpace,
    });

    return [program.address, programData];
};

/**
 * Deploys a loader-v3 program and creates its canonical `idl` metadata account
 * as the program upgrade authority. It then delegates the metadata account to
 * a separate additional authority via the `SetAuthority` instruction.
 */
export const createCanonicalMetadataWithAuthority = async (client: TestClient) => {
    const [programAuthority, additionalAuthority] = await Promise.all([
        generateKeyPairSignerWithSol(client),
        generateKeyPairSignerWithSol(client),
    ]);
    const [program, programData] = await createDeployedProgram(client, programAuthority);
    await client.programMetadata.createMetadata({
        authority: programAuthority,
        program,
        programData,
        seed: 'idl',
        encoding: Encoding.Utf8,
        compression: Compression.None,
        dataSource: DataSource.Direct,
        format: Format.Json,
        data: getUtf8Encoder().encode('{"name":"original"}'),
    });
    const [metadata] = await findCanonicalPda({ program, seed: 'idl' });
    await client.programMetadata.instructions
        .setAuthority({
            account: metadata,
            authority: programAuthority,
            newAuthority: additionalAuthority.address,
            program,
            programData,
        })
        .sendTransaction();
    return { additionalAuthority, metadata, program, programAuthority, programData };
};

export const NATIVE_LOADER_PROGRAM_ADDRESS = address('NativeLoader1111111111111111111111111111111');

/**
 * Fabricates a native (built-in) program inside the LiteSVM instance — i.e. an
 * executable account owned by the native loader, like `ComputeBudget111...`.
 * The program is never actually invoked — only its account is read by the
 * client for the canonicity check.
 */
export const createNativeProgram = async (client: TestClient): Promise<Address> => {
    const program = await generateKeyPairSigner();
    const data = getUtf8Encoder().encode('native_program');
    const space = BigInt(data.length);

    client.svm.setAccount({
        address: program.address,
        data,
        executable: true,
        lamports: lamports(client.svm.minimumBalanceForRentExemption(space)),
        programAddress: NATIVE_LOADER_PROGRAM_ADDRESS,
        space,
    });

    return program.address;
};
