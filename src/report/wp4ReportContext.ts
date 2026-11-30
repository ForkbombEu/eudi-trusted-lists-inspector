/**
 * Static, attributable context for the WP4 IDunion technical report.
 *
 * These records are not fresh observations. They are quoted public records or
 * earlier supplied material, and the report keeps them separate from the
 * freshly collected evidence directory that the generator hashes and verifies.
 */

export interface Wp4ServiceCounts {
  PID: number | null;
  Wallet: number | null;
  WRPAC: number | null;
  WRPRC: number | null;
  PubEAA: number | null;
}

export interface Wp4HistoricalObservation {
  id: string;
  measure: "services" | "empty_x509_subject_or_ski";
  attributedTo: string;
  recordedAt: string;
  source: string;
  counts: Wp4ServiceCounts;
  observedStatus: string;
  signatures: string;
  rawHashAvailable: false;
  notes: string[];
}

export interface Wp4CommunicationRecord {
  id: string;
  url: string;
  occurredAt: string;
  author: string;
  kind: "issue" | "comment" | "pull-request";
  scope: string;
  limitation: string;
}

export interface Wp4Control {
  id: string;
  path: string;
  label: string;
  purpose: string;
}

export interface Wp4MigrationRequirement {
  annexes: string[];
  required: string;
  note: string;
}

export const WP4_HISTORICAL_OBSERVATIONS: readonly Wp4HistoricalObservation[] = [
  {
    id: "earlier-inspector-api-run",
    measure: "services",
    attributedTo: "Earlier Inspector API run recorded in the Trust Inspector #5 prompt",
    recordedAt: "2026-11-30 (time of day not retained in this repository)",
    source: "Trust Inspector issue #5 evidence context",
    counts: { PID: 14, Wallet: 25, WRPAC: 12, WRPRC: 4, PubEAA: 17 },
    observedStatus: "All five lists reported non_conformant.",
    signatures:
      "Original XML signatures reported as cryptographically valid for all five lists.",
    rawHashAvailable: false,
    notes: [
      "The earlier raw API responses and hashes were not retained in this repository.",
      "These counts are historical observations, not assertions about the fresh snapshot.",
      "Missing hashes are recorded as unavailable rather than reconstructed.",
    ],
  },
  {
    id: "wp4-165-pseudobun",
    measure: "empty_x509_subject_or_ski",
    attributedTo: "pseudobun, WP4 issue #165 (opened 2026-11-23T10:50:22Z)",
    recordedAt: "2026-11-23T10:50:22Z",
    source: "https://github.com/webuild-consortium/wp4-trust-group/issues/165",
    counts: { PID: 14, Wallet: null, WRPAC: 12, WRPRC: 4, PubEAA: 16 },
    observedStatus:
      "Reported empty X509SubjectName/X509SKI siblings beside certificates; Wallet was not among the four lists inspected.",
    signatures: "The issue did not assert signature verification results.",
    rawHashAvailable: false,
    notes: [
      "The issue covers PID, PubEAA, WRPAC and WRPRC, not Wallet.",
      "These are counts of DigitalId entries with empty X509 siblings, not service counts; they are not comparable with the service-count rows.",
      "The issue body is public record, but its original fetched bytes are not retained here.",
    ],
  },
  {
    id: "earlier-supplied-docx",
    measure: "services",
    attributedTo: "Earlier supplied attachment named LoTE_WEBUILD_EN.docx",
    recordedAt: "Date not recorded in this repository",
    source: "LoTE_WEBUILD_EN.docx (not available locally)",
    counts: { PID: null, Wallet: null, WRPAC: null, WRPRC: null, PubEAA: 16 },
    observedStatus:
      "The attachment described DSS 6.5.1 parsing tests: wrong root prevented parsing, correcting the wrapper let entries load, direct-text names restored names, and original signatures were separately checked.",
    signatures: "The attachment reported separate signature checks; the details are not retained.",
    rawHashAvailable: false,
    notes: [
      "The attachment is not available in this repository and was not independently re-read.",
      "Its PubEAA service count was 16.",
      "No DSS command, parser version output or log is available from that report here.",
    ],
  },
] as const;

export const WP4_COMMUNICATION_RECORDS: readonly Wp4CommunicationRecord[] = [
  {
    id: "wp4-154",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/154",
    occurredAt: "2026-11-05T10:30:29Z",
    author: "leifj",
    kind: "issue",
    scope: "Opened as 'IDunion-generated LoTE lists have empty ServiceName values'.",
    limitation: "The issue was not opened by Forkbomb.",
  },
  {
    id: "wp4-154-comment",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/154#issuecomment-6850150689",
    occurredAt: "2026-11-13T10:18:55Z",
    author: "andrea-dintino",
    kind: "comment",
    scope: "Comment text: 'Our Trust Inspector detects the issue, see screenshot'.",
    limitation:
      "The record is a screenshot comment, not a written rule identifier, evidence index or conformance statement.",
  },
  {
    id: "wp4-155",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/155",
    occurredAt: "2026-11-05T10:30:30Z",
    author: "leifj",
    kind: "issue",
    scope:
      "Opened as 'TEInformationURI[0] is a per-country scheme URI shared by all entities of a country'.",
    limitation: "The issue was not opened by Forkbomb.",
  },
  {
    id: "wp4-155-comment",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/155#issuecomment-6850172788",
    occurredAt: "2026-11-13T10:20:29Z",
    author: "andrea-dintino",
    kind: "comment",
    scope:
      "Comment text: the Inspector 'detects the issue and marks it as \"Warning\"'.",
    limitation:
      "The record is a screenshot comment. It establishes a warning observation, not a normative failure or complete conformance.",
  },
  {
    id: "wp4-165",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/165",
    occurredAt: "2026-11-23T10:50:22Z",
    author: "pseudobun",
    kind: "issue",
    scope:
      "Opened as '[BUG] IDunion LoTE XML: unqualified root, empty X509/supply-point elements, no self-pointer' for PID, PubEAA, WRPAC and WRPRC.",
    limitation:
      "This record belongs to pseudobun. The Inspector's later observation is independent and may differ because the snapshots differ.",
  },
  {
    id: "wp4-164",
    url: "https://github.com/webuild-consortium/wp4-trust-group/issues/164",
    occurredAt: "2026-11-23T10:35:29Z",
    author: "pseudobun",
    kind: "issue",
    scope: "Opened for the list sequence number not being incremented.",
    limitation:
      "The Inspector does not currently report a sequence-monotonicity rule; this report does not assess that defect.",
  },
  {
    id: "wp4-173",
    url: "https://github.com/webuild-consortium/wp4-trust-group/pull/173",
    occurredAt: "2026-11-30T11:53:22Z",
    author: "peppelinux",
    kind: "pull-request",
    scope:
      "Open, unmerged WP4 CI pull request adding LoTE XML root/namespace, non-empty LOTETag, Name-structure and pinned-XSD checks, and JSON + JAdES binding gating for Annex D/E/F/G/I participant lists.",
    limitation:
      "Its state was observed on 2026-11-30; merge status may change and is not part of this report's evidence.",
  },
] as const;

export const WP4_CONTROLS: readonly Wp4Control[] = [
  {
    id: "local-idunion-unqualified-root",
    path: "test/fixtures/ts119602-idunion-unqualified-root.xml",
    label:
      "Local control only: a small synthetic/derived fixture. It is not an IDunion republished artifact and must not be cited as one.",
    purpose:
      "Exercises the unqualified root and empty name mechanics without claiming to reproduce a live snapshot.",
  },
  {
    id: "local-pub-eaa-signed",
    path: "test/fixtures/ts119602-pub-eaa-signed.xml",
    label:
      "Local signed control only: a synthetic fixture re-signed with throwaway test key material. It is not an IDunion republished artifact.",
    purpose:
      "Exercises Annex H.4 profile and signature checks on controlled bytes.",
  },
  {
    id: "local-pub-eaa-signed-territory-de",
    path: "test/fixtures/ts119602-pub-eaa-signed-territory-de.xml",
    label:
      "Local negative control only: a synthetic fixture with a signer country mismatch. It is not an IDunion republished artifact.",
    purpose:
      "Exercises the separation between cryptographic signature validity and scheme-territory agreement.",
  },
] as const;

export const WP4_MIGRATION_REQUIREMENTS: readonly Wp4MigrationRequirement[] = [
  {
    annexes: ["Annex D (PID providers)", "Annex E (Wallet providers)", "Annex F (WRPAC providers)", "Annex G (WRPRC providers)"],
    required:
      "The scheme-explicit JSON binding with a JAdES signature remains required even if the XML serialization is repaired.",
    note:
      "Annex D-G permit scheme_explicit_json only. A valid XML schema result cannot substitute for the permitted binding.",
  },
  {
    annexes: ["Annex I (Registrars and registers)"],
    required:
      "The scheme-explicit JSON binding with a JAdES signature is required.",
    note:
      "This report does not assess a registrar list; the requirement is recorded to keep the Annex D-G/I binding boundary clear.",
  },
  {
    annexes: ["Annex H (Pub-EAA providers)"],
    required:
      "The JSON binding, the scheme-explicit XML binding, or the ETSI TS 119 612 alternative XML binding is permitted.",
    note:
      "PubEAA XML is permitted, but XML permission does not establish profile conformance, schema validity or authorised trust.",
  },
  {
    annexes: ["ETSI TS 119 612 EAA and QEAA roles"],
    required:
      "Keep the EAA and QEAA roles distinct; do not infer QEAA from a generic pointer.",
    note:
      "The Inspector reports exact current-service EAA and EAA/Q observations separately when fetched XML evidence is available.",
  },
] as const;

export const WP4_DSS_ATTRIBUTION = {
  executed: false,
  attributedVersion: "DSS 6.5.1",
  attributedReport: "LoTE_WEBUILD_EN.docx (earlier supplied attachment; not available locally)",
  note:
    "The earlier supplied analysis reported DSS 6.5.1 tests. This implementation did not run or rerun DSS, has no pinned DSS version command or parser output, and preserves the DSS conclusions only as attributed findings from that earlier report.",
} as const;

export const WP4_CERTIFICATE_PURPOSE_INTERPRETATION = {
  source: "Trust Inspector #2, documented in STANDARDS.md (Annex D and Annex E service certificate roles)",
  policy:
    "KeyUsage role mapping is local Inspector policy, not an additional ETSI text requirement. Annex D/E tables require certificates that can verify signatures or authenticate/validate wallet components; they do not prescribe a KeyUsage combination, certificate-policy OID or direct-signer-versus-certification-path choice.",
  rules: [
    "PID direct signing certificate with digitalSignature or nonRepudiation: pass.",
    "PID CA-only certificate (CA=true and keyCertSign) with no direct signing certificate: inconclusive, with bounded evidence that a certification path is possible but not established by the artifact.",
    "Wallet direct component-authentication certificate with digitalSignature or nonRepudiation: pass.",
    "Wallet issuing CA with keyCertSign and CA=true: pass.",
    "Missing KeyUsage: inconclusive rather than a positive role finding.",
  ],
} as const;

export const WP4_REVIEWED_SOURCE_REVISIONS = {
  inspector:
    "4302158a41762ada3f167191ad315f04cd59c677 (reviewed source revision cited by the task; not a deployed-build identity)",
  publisher:
    "54a1d914723715b699f3db00d575e6380fd494f4 (reviewed source revision cited by the task; not a deployed-build identity)",
} as const;
