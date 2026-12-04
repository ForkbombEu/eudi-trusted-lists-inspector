# Deployed build provenance: live verification, 2026-12-04

- Task: Prompt 04 (`trust-inspector/04-repair-deployed-provenance-issue-4.md`), tracking issue #4. Follows `20261202_04_deployed_provenance.md`, which left the live check as the outstanding deployment action.
- Observed: 2026-12-04, `https://trust-inspector.credimi.io`.
- Deployed revision: `0ec1d1a8b3d60cbf6f95664a60214ac9c131d3bb`, the CI commit `chore(release): 0.4.2`, whose parent is `5e5a5c9` (`fix(docker): keep coolify's injected source commit for the build`). Confirmed through the GitHub commits API.
- The November 30 WG report (`docs/wp4-idunion-technical-report.md`) is unchanged; it stays a historical snapshot.

## Why 0.4.1 still reported `revisionSource: environment`

With **Source commit availability → Available during build**, Coolify does not pass the commit as a `--build-arg`. It inserts `ARG SOURCE_COMMIT=<commit>` after each `FROM` in the Dockerfile (`ApplicationDeploymentJob::add_build_env_variables_to_dockerfile`, Coolify v4.7.10). The Dockerfile then declared `ARG SOURCE_COMMIT=` with an empty default, which Docker applies over the injected value, so `embed-build-revision.mjs` saw no commit and wrote no `dist/build-revision.json`. At runtime the Coolify variable `BUILD_REVISION=$SOURCE_COMMIT` resolved, so `/health` showed the right commit labelled `environment`.

`5e5a5c9` declares `ARG BUILD_REVISION` and `ARG SOURCE_COMMIT` without defaults. A local build of the `build` stage with Coolify's injected line reproduced the fix: `dist/build-revision.json` held the commit with `"source": "embedded_build"`. A runtime `BUILD_REVISION` variable in Coolify is no longer needed; the README says not to set one, so a future embedding failure shows as `unavailable` instead of `environment`.

## Live results

Every output names the same build and the same three pinned schemas:

| Output | Revision | Source label | Schema SHA-256 values |
| --- | --- | --- | --- |
| `GET /health` | `0ec1d1a…` | `embedded_build` | all 3 |
| `GET /healthz` | `0ec1d1a…` | `embedded_build` | identical body to `/health` |
| `POST /api/v1/artifact/assess-url` (Credimi EAA list) `result.provenance` | `0ec1d1a…` | `embedded_build` | all 3 |
| `POST /api/v1/audit/url` (WE BUILD JSON LoTL) `report.provenance` | `0ec1d1a…` | `embedded_build` | all 3 |
| LoTL report Markdown | `0ec1d1a…` | "embedded in the build" | all 3 |
| Artifact export JSON (`export.tool`) | `0ec1d1a…` | `embedded_build` | — (in `export.standards`) |
| Artifact export Markdown | `0ec1d1a…` | `embedded_build` | all 3 |
| Artifact export PDF (extracted text) | `0ec1d1a…` | `embedded_build` | all 3 |

Schema SHA-256 values: TS 119 612 XML `0cb6ac0e96f9600934d216513f21e4cc5b41f8c8c28a8e42102a8135b24df3e1`; TS 119 602 JSON `f16d60477359b936cefe0c74d5f1c598e3346daf84a6bad1846c712381ca36b4`; TS 119 602 XML `61def65d304ca5357d745f273c3db2efae8b00de8d857abbaba78725bf690d4e`.

Application profile in `/health`: `aptitude-pr135-1941b7f`, specification revision `1941b7f7bae424ca99fb7365ab771ef8eff367f7`, state `open_draft`. That is the pinned specification revision, a different identity from the deployed code revision. Its TS 119 605 V0.0.3 coverage stays recorded as unverified against an independent draft source.

## Acceptance checklist

| Requirement | Evidence |
| --- | --- |
| Health and every report show the same correct revision and schema identities for a known image | Table above |
| A source change gives a different revision | Live 0.4.1 reported `713b33d…` (2026-12-04, `environment`); live 0.4.2 reports `0ec1d1a…` (`embedded_build`) |
| An unknown local build says unavailable | `test/provenance.test.ts` ("honest unknown revision", "removes a stale embedded revision"); `npm run build` without either variable leaves no `dist/build-revision.json` |
| A runtime value cannot mislabel an embedded image | The embedded revision takes precedence (`src/provenance.ts`, `createBuildInfo`); a runtime value is labelled `environment` |
| Deployment setting documented | README "Docker and Coolify" |
| Application-profile identity reported | `/health` `applicationProfiles` |
| November 30 report kept as history | `docs/wp4-idunion-technical-report.md` unchanged |

## Evidence files

Saved under `artifacts/evidence/20261204_04_deployed_provenance/` (git-ignored, local only):

| File | SHA-256 |
| --- | --- |
| `health.json` | `26ef8790a9b5daa0361bce7308e3356e49b5359d0b7ccdf47d400eb3b5503b80` |
| `healthz.json` | `26ef8790a9b5daa0361bce7308e3356e49b5359d0b7ccdf47d400eb3b5503b80` |
| `artifact-credimi-eaa.json` | `3f87da63ec83a31b5828625f3bf9d88feb75965e9b3bae3866430ce6d8009733` |
| `lotl-webuild.json` | `c86add70b8384ed4cd1f6a60298d3b35e71fc53db5997ba9ea099f75e2e995ca` |
| `lotl-webuild.md` | `74aba8f0e1c6973c0842f1a36890fea743127c2aac250cd139db75cf45780e71` |
| `export-artifact.json` | `751acd7b410b249b75fd6fb4402499b5636abc839c6b3e14c5ae1042b3b44f64` |
| `export-artifact.md` | `a67457a27adcca39960305a4f511ad1e22ff7d3879e19308ffcba7714c7394df` |
| `export-artifact.pdf` | `990f54ba7b0e7fd9af487ae9f7fafb281d6ad1c569d354535265556adf85ac3e` |

## Limitations

- The report Markdown labels the source "embedded in the build" while the exports print `embedded_build`; both name the same value.
- The Coolify application settings were not inspected from this session; the live responses are the evidence.
- No WG message was sent and issue #4 was not closed.
