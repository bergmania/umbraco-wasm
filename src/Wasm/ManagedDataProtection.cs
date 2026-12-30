using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.DataProtection;
using Org.BouncyCastle.Crypto;
using Org.BouncyCastle.Crypto.Engines;
using Org.BouncyCastle.Crypto.Modes;
using Org.BouncyCastle.Crypto.Parameters;

namespace UmbracoWasm;

/// <summary>
/// Data protection for a runtime without System.Security.Cryptography.Aes. Uses AES-256-GCM from BouncyCastle
/// with one key per purpose chain, derived from a master key stored next to the database.
/// The master key lives in browser storage, so this protects integrity, not secrecy from the browser's owner.
/// </summary>
public sealed class ManagedDataProtection : IDataProtector
{
    private const int NonceSize = 12;
    private const int TagBits = 128;
    private readonly byte[] _key;

    private ManagedDataProtection(byte[] key) => _key = key;

    public static ManagedDataProtection Load(string path)
    {
        if (!File.Exists(path))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllBytes(path, RandomNumberGenerator.GetBytes(32));
        }

        return new ManagedDataProtection(File.ReadAllBytes(path));
    }

    public IDataProtector CreateProtector(string purpose) =>
        new ManagedDataProtection(HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes(purpose)));

    public byte[] Protect(byte[] plaintext)
    {
        byte[] nonce = RandomNumberGenerator.GetBytes(NonceSize);
        return [.. nonce, .. Transform(true, nonce, plaintext)];
    }

    public byte[] Unprotect(byte[] protectedData)
    {
        if (protectedData.Length < NonceSize + (TagBits / 8))
        {
            throw new CryptographicException("The payload is too short.");
        }

        try
        {
            return Transform(false, protectedData[..NonceSize], protectedData[NonceSize..]);
        }
        catch (InvalidCipherTextException exception)
        {
            throw new CryptographicException("The payload is invalid.", exception);
        }
    }

    private byte[] Transform(bool encrypt, byte[] nonce, byte[] input)
    {
        GcmBlockCipher cipher = new(new AesEngine());
        cipher.Init(encrypt, new AeadParameters(new KeyParameter(_key), TagBits, nonce));
        byte[] output = new byte[cipher.GetOutputSize(input.Length)];
        int length = cipher.ProcessBytes(input, 0, input.Length, output, 0);
        cipher.DoFinal(output, length);
        return output;
    }
}
