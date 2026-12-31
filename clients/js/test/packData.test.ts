import { getUtf8Encoder } from '@solana/kit';
import { expect, test } from 'vitest';

import { Compression, Encoding, packDirectData, packUrlData, unpackDirectData, unpackUrlData } from '../src';

test('unpacking ignores bytes past dataLength, as in an extended metadata account', () => {
    // Given packed content followed by the zero padding of an account that
    // was extended past its content, with the header recording the
    // content length.
    const packed = packDirectData({
        content: 'hello',
        compression: Compression.None,
        encoding: Encoding.Utf8,
    });
    const data = new Uint8Array(packed.data.length + 100);
    data.set(packed.data);

    // When we unpack it with the recorded length, the padding is ignored.
    expect(
        unpackDirectData({
            compression: packed.compression,
            encoding: packed.encoding,
            data,
            dataLength: packed.data.length,
        }),
    ).toBe('hello');
});

test('unpacking a URL ignores bytes past dataLength', () => {
    const packed = packUrlData({
        url: 'https://example.com/idl.json',
        compression: Compression.None,
        encoding: Encoding.Utf8,
    });
    const data = new Uint8Array(packed.data.length + 100);
    data.set(packed.data);

    expect(
        unpackUrlData({
            compression: packed.compression,
            encoding: packed.encoding,
            data,
            dataLength: packed.data.length,
        }),
    ).toBe('https://example.com/idl.json');
});

test('unpacking without dataLength reads the whole data', () => {
    expect(
        unpackDirectData({
            compression: Compression.None,
            encoding: Encoding.Utf8,
            data: getUtf8Encoder().encode('hello'),
        }),
    ).toBe('hello');
});
