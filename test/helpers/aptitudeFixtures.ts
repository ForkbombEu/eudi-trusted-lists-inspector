import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { AptitudeProfileSelection, ExternalSignerCertificateSet } from "../../src/types.js";
import {
  APTITUDE_PR135_PROFILE_ID,
  type AptitudeLoteTypeProfile,
} from "../../src/profiles/aptitudePr135.js";

export const OJA_SOURCE = "https://oja.aptitude.example/publications/pid-providers";
export const ISSUE_TIME = "2026-11-01T10:00:00Z";
export const NEXT_UPDATE = "2027-02-01T10:00:00Z";
export const IAT = 1_796_205_600;

export interface TestCertificate {
  privateKey: KeyObject;
  publicKey: KeyObject;
  der: Buffer;
  base64: string;
  fingerprintSha256: string;
  x5tS256: string;
  subject: string;
}

export interface TestCertificateOptions {
  curve?: "P-256" | "P-384";
  serial?: number;
  notBefore?: Date;
  notAfter?: Date;
  commonName?: string;
  organization?: string;
  country?: string;
  subjectKeyId?: Buffer;
}

export function createTestCertificate(options: TestCertificateOptions = {}): TestCertificate {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: options.curve ?? "P-256" });
  return issueTestCertificate(privateKey, publicKey, options);
}

export function issueTestCertificate(
  privateKey: KeyObject,
  publicKey: KeyObject,
  options: TestCertificateOptions = {},
): TestCertificate {
  const certificateDer = createSelfSignedCertificateDer(privateKey, publicKey, options);
  const fingerprintSha256 = createHash("sha256").update(certificateDer).digest("hex");
  const x5tS256 = createHash("sha256").update(certificateDer).digest("base64url");
  return {
    privateKey,
    publicKey,
    der: certificateDer,
    base64: certificateDer.toString("base64"),
    fingerprintSha256,
    x5tS256,
    subject: `CN=${options.commonName ?? "APTITUDE Test Signer"},O=${options.organization ?? "APTITUDE Test Operator"},C=${options.country ?? "EU"}`,
  };
}

export function signCompactJws(
  protectedHeader: Record<string, unknown>,
  payload: unknown,
  certificate: TestCertificate,
): string {
  const protectedSegment = Buffer.from(JSON.stringify(protectedHeader)).toString("base64url");
  const payloadSegment = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signingInput = Buffer.from(`${protectedSegment}.${payloadSegment}`, "ascii");
  const signature = sign("sha256", signingInput, { key: certificate.privateKey, dsaEncoding: "ieee-p1363" });
  return `${protectedSegment}.${payloadSegment}.${signature.toString("base64url")}`;
}

export function createSignerMaterial(
  certificate: TestCertificate,
  typeProfile: AptitudeLoteTypeProfile,
  overrides: Partial<ExternalSignerCertificateSet> = {},
): ExternalSignerCertificateSet {
  return {
    profileId: APTITUDE_PR135_PROFILE_ID,
    requestedLoteType: typeProfile.loteType,
    source: OJA_SOURCE,
    origin: "test fixture",
    independentlyAuthenticated: false,
    certificates: [certificate.base64],
    ...overrides,
  };
}

export function createSelection(
  certificate: TestCertificate,
  typeProfile: AptitudeLoteTypeProfile,
  materialOverrides: Partial<ExternalSignerCertificateSet> = {},
): AptitudeProfileSelection {
  return {
    id: APTITUDE_PR135_PROFILE_ID,
    requestedLoteType: typeProfile.loteType,
    signerMaterial: createSignerMaterial(certificate, typeProfile, materialOverrides),
  };
}

export interface PilotPayloadOptions {
  includeTrustedEntities?: boolean;
  serviceTypeIdentifier?: string;
  serviceStatus?: string;
  nextUpdate?: string | null;
  includeWalletExtension?: boolean;
  includeHistory?: boolean;
}

export function createPilotLoTE(
  typeProfile: AptitudeLoteTypeProfile,
  certificate: TestCertificate,
  options: PilotPayloadOptions = {},
): Record<string, unknown> {
  const includeEntities = options.includeTrustedEntities ?? true;
  const serviceTypeIdentifier = options.serviceTypeIdentifier
    ?? typeProfile.supportedServiceTypeIdentifiers[0]
    ?? "http://aptitude-consortium.github.io/SvcType/ExampleAttestation/Issuance";
  const information: Record<string, unknown> = {
    LoTEVersionIdentifier: 1,
    LoTESequenceNumber: 1,
    LoTEType: typeProfile.loteType,
    SchemeOperatorName: [{ lang: "en", value: "APTITUDE Test Operator" }],
    SchemeOperatorAddress: {
      SchemeOperatorPostalAddress: [{ lang: "en", StreetAddress: "1 Example Street", Country: "BE" }],
      SchemeOperatorElectronicAddress: [{ lang: "en", uriValue: "mailto:operator@example.test" }],
    },
    SchemeName: [{ lang: "en", value: "APTITUDE Test Scheme" }],
    SchemeInformationURI: [{ lang: "en", uriValue: OJA_SOURCE }],
    StatusDeterminationApproach: typeProfile.statusDeterminationApproach,
    SchemeTypeCommunityRules: [{ lang: "en", uriValue: typeProfile.schemeTypeCommunityRules }],
    SchemeTerritory: "EU",
    PolicyOrLegalNotice: [{ LoTELegalNotice: "https://example.test/legal-notice" }],
    ListIssueDateTime: ISSUE_TIME,
    NextUpdate: options.nextUpdate === undefined ? NEXT_UPDATE : options.nextUpdate,
  };
  if (typeProfile.historicalInformationPeriod === 65535) information.HistoricalInformationPeriod = 65535;

  const serviceInformation: Record<string, unknown> = {
    ServiceName: [{ lang: "en", value: "Example service" }],
    ServiceDigitalIdentity: {
      X509Certificates: [{ encoding: "urn:ietf:rfc:5280", specRef: "RFC 5280", val: certificate.base64 }],
    },
    ServiceTypeIdentifier: serviceTypeIdentifier,
  };
  if (typeProfile.serviceStatus === "pub_eaa") {
    serviceInformation.ServiceStatus = options.serviceStatus ?? typeProfile.allowedServiceStatuses[0];
    serviceInformation.StatusStartingTime = "2026-11-15T10:00:00Z";
  }
  if (typeProfile.serviceInformationExtensions === "wallet_service_unique_identifier" || options.includeWalletExtension) {
    serviceInformation.ServiceInformationExtensions = [{ Critical: true, ServiceUniqueIdentifier: "https://example.test/wallet-solutions/001" }];
  }
  if (typeProfile.serviceSupplyPoints === "required") {
    serviceInformation.ServiceSupplyPoints = [{ ServiceType: "http://uri.etsi.org/19602/SvcType/Register", uriValue: "https://example.test/register" }];
  }
  const service: Record<string, unknown> = { ServiceInformation: serviceInformation };
  if (typeProfile.serviceHistory === "required" && options.includeHistory !== false) {
    service.ServiceHistory = [{
      ServiceName: [{ lang: "en", value: "Example historical service" }],
      ServiceDigitalIdentity: { X509SKIs: [certificateSubjectKeyId(certificate).toString("base64")] },
      ServiceStatus: typeProfile.allowedServiceStatuses[1],
      StatusStartingTime: "2026-09-01T10:00:00Z",
    }];
  }
  const loTE: Record<string, unknown> = { ListAndSchemeInformation: information };
  if (includeEntities) {
    loTE.TrustedEntitiesList = [{
      TrustedEntityInformation: {
        TEName: [{ lang: "en", value: "APTITUDE Test Operator" }],
        TETradeName: [{ lang: "en", value: "BE:TEST-001" }],
        TEAddress: {
          TEPostalAddress: [{ lang: "en", StreetAddress: "1 Example Street", Country: "BE" }],
          TEElectronicAddress: [
            { lang: "en", uriValue: "mailto:provider@example.test" },
            { lang: "en", uriValue: "tel:+3225550100" },
          ],
        },
        TEInformationURI: [
          { lang: "en", uriValue: "https://example.test/policies" },
          { lang: "en", uriValue: "http://uri.etsi.org/19602/ListOfTrustedEntities/PIDProvider/BE" },
        ],
      },
      TrustedEntityServices: [service],
    }];
  }
  return loTE;
}

export function pilotCompactJws(
  loTE: Record<string, unknown>,
  certificate: TestCertificate,
  headerOverrides: Record<string, unknown> = {},
): string {
  return signCompactJws({
    alg: "ES256",
    iat: IAT,
    "x5t#S256": certificate.x5tS256,
    ...headerOverrides,
  }, { LoTE: loTE }, certificate);
}

export function certificateSubjectKeyId(certificate: TestCertificate): Buffer {
  return createHash("sha1").update(certificate.der).digest().subarray(0, 20);
}

// Minimal deterministic DER certificate builder. Tests need real P-256 keys and
// DER-bound thumbprints; committing private keys or requiring openssl would be
// worse, so this builds a self-signed X.509 v3 certificate with node:crypto.
function createSelfSignedCertificateDer(
  privateKey: KeyObject,
  publicKey: KeyObject,
  options: TestCertificateOptions,
): Buffer {
  const signatureAlgorithm = der(0x30, oid("1.2.840.10045.4.3.2"));
  const name = der(0x30, Buffer.concat([
    rdn("2.5.4.6", der(0x13, utf8(options.country ?? "EU"))),
    rdn("2.5.4.10", der(0x0c, utf8(options.organization ?? "APTITUDE Test Operator"))),
    rdn("2.5.4.3", der(0x0c, utf8(options.commonName ?? "APTITUDE Test Signer"))),
  ]));
  const spki = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const subjectKeyId = options.subjectKeyId ?? createHash("sha1").update(spki).digest();
  const extensions = der(0x30, der(0x30, Buffer.concat([
    oid("2.5.29.14"),
    der(0x04, der(0x04, subjectKeyId)),
  ])));
  const tbs = der(0x30, Buffer.concat([
    der(0xa0, der(0x02, integer(2))),
    der(0x02, integer(options.serial ?? 1)),
    signatureAlgorithm,
    name,
    der(0x30, Buffer.concat([
      timeDer(options.notBefore ?? new Date("2020-01-01T00:00:00Z")),
      timeDer(options.notAfter ?? new Date("2120-01-01T00:00:00Z")),
    ])),
    name,
    spki,
    der(0xa3, extensions),
  ]));
  const signature = sign("sha256", tbs, { key: privateKey, dsaEncoding: "der" });
  return der(0x30, Buffer.concat([tbs, signatureAlgorithm, der(0x03, Buffer.concat([Buffer.from([0]), signature]))]));
}

function rdn(oidValue: string, value: Buffer): Buffer {
  return der(0x31, der(0x30, Buffer.concat([oid(oidValue), value])));
}

function der(tag: number, content: Buffer | string): Buffer {
  const bytes = typeof content === "string" ? Buffer.from(content, "latin1") : content;
  return Buffer.concat([Buffer.from([tag]), derLength(bytes.length), bytes]);
}

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function oid(value: string): Buffer {
  const parts = value.split(".").map(Number);
  const bytes = [40 * parts[0] + parts[1]];
  for (const part of parts.slice(2)) {
    const encoded: number[] = [];
    let value = part;
    do {
      encoded.unshift(value & 0x7f);
      value >>= 7;
    } while (value > 0);
    for (let index = 0; index < encoded.length - 1; index += 1) encoded[index] |= 0x80;
    bytes.push(...encoded);
  }
  return Buffer.from([0x06, bytes.length, ...bytes]);
}

function utf8(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

function integer(value: number): Buffer {
  const bytes: number[] = [];
  let remaining = value;
  if (remaining === 0) return Buffer.from([0]);
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  if ((bytes[0] & 0x80) !== 0) bytes.unshift(0);
  return Buffer.from(bytes);
}

function timeDer(date: Date): Buffer {
  const iso = date.toISOString();
  const year = date.getUTCFullYear();
  const utc = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  if (year >= 1950 && year <= 2049) return der(0x17, Buffer.from(utc));
  const generalized = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  return der(0x18, Buffer.from(generalized));
}
