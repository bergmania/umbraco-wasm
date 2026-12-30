using System.Security.Cryptography;

namespace Shims;

/// <summary>
/// Stands in for the RSA key Umbraco registers with OpenIddict. OpenIddict requires a signing key to be present,
/// but Umbraco issues data protection tokens, so the key never signs anything. Any attempt to use it throws.
/// </summary>
public sealed class PlaceholderRsa : RSA
{
    private readonly RSAParameters _parameters;

    private PlaceholderRsa(int keySizeInBits)
    {
        LegalKeySizesValue = [new KeySizes(keySizeInBits, keySizeInBits, 0)];
        KeySizeValue = keySizeInBits;
        byte[] modulus = RandomNumberGenerator.GetBytes(keySizeInBits / 8);
        modulus[0] |= 0x80;
        _parameters = new RSAParameters { Modulus = modulus, Exponent = [1, 0, 1] };
    }

    public static new RSA Create(int keySizeInBits) => new PlaceholderRsa(keySizeInBits);

    public override RSAParameters ExportParameters(bool includePrivateParameters) =>
        includePrivateParameters ? throw new CryptographicException("The placeholder key has no private part.") : _parameters;

    public override void ImportParameters(RSAParameters parameters) => throw new NotSupportedException();
}
