//! Deterministic SHA-256 Verification Certificates for Jiku v2 specifications.
//!
//! Pure Rust with zero external cryptography dependencies (self-contained FIPS 180-4
//! SHA-256). Contains no wall-clock timestamps inside hashed fields so Native Rust,
//! WASM, and TypeScript produce byte-for-byte identical `source_sha256` and
//! `certificate_sha256` digests for the same input specification.

use crate::logic::repair::build_formal_verification_summary_native_with_related;
use crate::model::SpecDocument;
use crate::{Locale, ValidationResult, validate_jiku_with_locale, validate_markdown_jiku_with_locale};
use jiku_core::extract_embedded_jiku;
use serde::{Deserialize, Serialize};

// ============================================================================
// 1. Self-contained FIPS 180-4 SHA-256 (zero external crates)
// ============================================================================

const SHA256_H0: [u32; 8] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// Computes the standard FIPS 180-4 SHA-256 digest of `data` as a 64-character lowercase hex string.
pub fn sha256_hex(data: &[u8]) -> String {
    let mut state = SHA256_H0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 64];
    for chunk in padded.chunks_exact(64) {
        for (i, word) in chunk.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([word[0], word[1], word[2], word[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let mut a = state[0];
        let mut b = state[1];
        let mut c = state[2];
        let mut d = state[3];
        let mut e = state[4];
        let mut f = state[5];
        let mut g = state[6];
        let mut h = state[7];

        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(64);
    for word in state {
        for byte in word.to_be_bytes() {
            out.push(HEX[(byte >> 4) as usize] as char);
            out.push(HEX[(byte & 0x0f) as usize] as char);
        }
    }
    out
}

// ============================================================================
// 2. Deterministic Verification Certificate Schema
// ============================================================================

pub const CERTIFICATE_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CertificateSolverInfo {
    pub decision_engine: String,
    pub state_engine: String,
    pub cross_block_engine: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CertificateDecisionTableProof {
    pub block_id: String,
    pub method: String,
    pub complete: bool,
    pub truncated: bool,
    pub domain_size: u64,
    pub conflict_count: usize,
    pub uncovered_count: u64,
    pub subsumed_rule_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CertificateStateMachineProof {
    pub block_id: String,
    pub method: String,
    pub complete: bool,
    pub truncated: bool,
    pub reachable_state_count: u64,
    pub invariants_proved: Vec<String>,
    pub violation_count: usize,
    pub deadlock_count: usize,
    pub unreachable_transition_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VerificationCertificate {
    pub certificate_version: u32,
    pub jiku_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spec_key: Option<String>,
    pub source_sha256: String,
    pub verdict: String, // "verified" | "failed" | "incomplete"
    pub complete: bool,
    pub valid: bool,
    pub solver: CertificateSolverInfo,
    pub diagnostics_count: usize,
    pub warning_count: usize,
    pub decision_tables: Vec<CertificateDecisionTableProof>,
    pub state_machines: Vec<CertificateStateMachineProof>,
    pub cross_block_findings: usize,
    pub checked_guards: usize,
    pub checked_permissions: usize,
    pub checked_enums: usize,
    pub unchecked: Vec<String>,
    pub certificate_sha256: String,
}

/// Canonical unhashed payload used to compute `certificate_sha256`.
/// All fields have fixed struct field ordering and zero non-deterministic map iteration.
#[derive(Serialize)]
struct CertificateDigestPayload<'a> {
    certificate_version: u32,
    jiku_version: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    spec_key: &'a Option<String>,
    source_sha256: &'a str,
    verdict: &'a str,
    complete: bool,
    valid: bool,
    solver: &'a CertificateSolverInfo,
    diagnostics_count: usize,
    warning_count: usize,
    decision_tables: &'a [CertificateDecisionTableProof],
    state_machines: &'a [CertificateStateMachineProof],
    cross_block_findings: usize,
    checked_guards: usize,
    checked_permissions: usize,
    checked_enums: usize,
    unchecked: &'a [String],
}

fn compute_certificate_digest(cert: &VerificationCertificate) -> String {
    let payload = CertificateDigestPayload {
        certificate_version: cert.certificate_version,
        jiku_version: &cert.jiku_version,
        spec_key: &cert.spec_key,
        source_sha256: &cert.source_sha256,
        verdict: &cert.verdict,
        complete: cert.complete,
        valid: cert.valid,
        solver: &cert.solver,
        diagnostics_count: cert.diagnostics_count,
        warning_count: cert.warning_count,
        decision_tables: &cert.decision_tables,
        state_machines: &cert.state_machines,
        cross_block_findings: cert.cross_block_findings,
        checked_guards: cert.checked_guards,
        checked_permissions: cert.checked_permissions,
        checked_enums: cert.checked_enums,
        unchecked: &cert.unchecked,
    };
    let canonical = serde_json::to_vec(&payload).unwrap_or_default();
    sha256_hex(&canonical)
}

fn is_truncation_warning(rule: &str) -> bool {
    matches!(
        rule,
        "state_space_truncated" | "decision_table_gap_truncated"
    )
}

fn build_certificate_from_validation(
    source: &str,
    validation: &ValidationResult,
    related_docs: &[&SpecDocument],
) -> VerificationCertificate {
    let source_sha256 = sha256_hex(source.as_bytes());
    let solver = CertificateSolverInfo {
        decision_engine: "symbolic_partition_v1".to_owned(),
        state_engine: "hybrid_bfs_robdd_v1".to_owned(),
        cross_block_engine: "cross_block_v1".to_owned(),
    };
    let diagnostics_count = validation
        .diagnostics
        .iter()
        .filter(|d| d.severity == "error")
        .count();
    let warning_count = validation.warnings.len();

    let Some(doc) = validation.document.as_ref().filter(|_| validation.valid) else {
        let mut cert = VerificationCertificate {
            certificate_version: CERTIFICATE_VERSION,
            jiku_version: env!("CARGO_PKG_VERSION").to_owned(),
            spec_key: validation.document.as_ref().map(|d| d.spec_key.clone()),
            source_sha256,
            verdict: "failed".to_owned(),
            complete: false,
            valid: false,
            solver,
            diagnostics_count,
            warning_count,
            decision_tables: Vec::new(),
            state_machines: Vec::new(),
            cross_block_findings: 0,
            checked_guards: 0,
            checked_permissions: 0,
            checked_enums: 0,
            unchecked: vec!["invalid_source".to_owned()],
            certificate_sha256: String::new(),
        };
        cert.certificate_sha256 = compute_certificate_digest(&cert);
        return cert;
    };

    let summary = build_formal_verification_summary_native_with_related(doc, related_docs, false);

    let decision_tables: Vec<CertificateDecisionTableProof> = summary
        .decision_tables
        .into_iter()
        .map(|dt| CertificateDecisionTableProof {
            block_id: dt.block_id,
            method: dt.method,
            complete: dt.complete,
            truncated: dt.truncated,
            domain_size: dt.domain_size,
            conflict_count: dt.conflict_count,
            uncovered_count: dt.uncovered_count,
            subsumed_rule_count: dt.subsumed_rule_count,
        })
        .collect();

    let state_machines: Vec<CertificateStateMachineProof> = summary
        .state_machines
        .into_iter()
        .map(|sm| CertificateStateMachineProof {
            block_id: sm.block_id,
            method: sm.method,
            complete: sm.complete,
            truncated: sm.truncated,
            reachable_state_count: sm.reachable_state_count,
            invariants_proved: sm.invariants_proved,
            violation_count: sm.violation_count,
            deadlock_count: sm.deadlock_count,
            unreachable_transition_count: sm.unreachable_transition_count,
        })
        .collect();

    let mut unchecked = summary.unchecked;
    for w in &validation.warnings {
        if is_truncation_warning(&w.rule) {
            let tag = format!("{}#{} (truncated)", w.block_type, w.block_id);
            if !unchecked.contains(&tag) {
                unchecked.push(tag);
            }
        }
    }

    let non_trunc_warnings = validation
        .warnings
        .iter()
        .filter(|w| !is_truncation_warning(&w.rule))
        .count();

    let complete = unchecked.is_empty();
    let has_failure = summary.verdict == "failed" || non_trunc_warnings > 0;
    let verdict = if has_failure {
        "failed"
    } else if !complete {
        "incomplete"
    } else {
        "verified"
    };

    let mut cert = VerificationCertificate {
        certificate_version: CERTIFICATE_VERSION,
        jiku_version: env!("CARGO_PKG_VERSION").to_owned(),
        spec_key: Some(doc.spec_key.clone()),
        source_sha256,
        verdict: verdict.to_owned(),
        complete,
        valid: true,
        solver,
        diagnostics_count,
        warning_count,
        decision_tables,
        state_machines,
        cross_block_findings: summary.cross_block.findings.len(),
        checked_guards: summary.cross_block.checked_guards,
        checked_permissions: summary.cross_block.checked_permissions,
        checked_enums: summary.cross_block.checked_enums,
        unchecked,
        certificate_sha256: String::new(),
    };
    cert.certificate_sha256 = compute_certificate_digest(&cert);
    cert
}

fn validate_auto_for_cert(source: &str, filename: Option<&str>, allow_tbd: bool) -> ValidationResult {
    let is_md = filename.is_some_and(|name| {
        let lower = name.to_ascii_lowercase();
        lower.ends_with(".md") || lower.ends_with(".markdown")
    }) || extract_embedded_jiku(source).has_jiku;
    if is_md {
        validate_markdown_jiku_with_locale(source, filename, allow_tbd, Locale::En)
    } else {
        validate_jiku_with_locale(source, allow_tbd, Locale::En)
    }
}

/// Verifies standalone `.jiku` source and emits a deterministic SHA-256 certificate.
pub fn verify_certificate_jiku(source: &str, allow_tbd: bool) -> VerificationCertificate {
    let validation = validate_jiku_with_locale(source, allow_tbd, Locale::En);
    build_certificate_from_validation(source, &validation, &[])
}

/// Verifies Markdown-embedded ` ```jiku ` blocks and emits a deterministic SHA-256 certificate.
pub fn verify_certificate_markdown(
    markdown: &str,
    filename: Option<&str>,
    allow_tbd: bool,
) -> VerificationCertificate {
    let validation = validate_markdown_jiku_with_locale(markdown, filename, allow_tbd, Locale::En);
    build_certificate_from_validation(markdown, &validation, &[])
}

/// Auto-detects standalone `.jiku` vs Markdown-embedded ` ```jiku ` input and emits a certificate.
pub fn verify_certificate_auto(
    source: &str,
    filename: Option<&str>,
    allow_tbd: bool,
) -> VerificationCertificate {
    let validation = validate_auto_for_cert(source, filename, allow_tbd);
    build_certificate_from_validation(source, &validation, &[])
}

/// Verifies a multi-file project with full cross-page formal verification (`decision_ref`,
/// `permission_matrix`, and `data_model` column `ref` links resolved across all valid peers).
pub fn verify_certificates_project(
    inputs: &[(&str, Option<&str>)],
    allow_tbd: bool,
) -> Vec<VerificationCertificate> {
    let validations: Vec<ValidationResult> = inputs
        .iter()
        .map(|(src, fname)| validate_auto_for_cert(src, *fname, allow_tbd))
        .collect();
    let all_docs: Vec<&SpecDocument> = validations
        .iter()
        .filter(|v| v.valid)
        .filter_map(|v| v.document.as_ref())
        .collect();
    inputs
        .iter()
        .zip(validations.iter())
        .map(|((src, _), val)| build_certificate_from_validation(src, val, &all_docs))
        .collect()
}

/// Recomputes `certificate_sha256` from the certificate body and checks exact integrity.
pub fn verify_certificate_integrity(cert: &VerificationCertificate) -> bool {
    if cert.certificate_sha256.len() != 64 {
        return false;
    }
    let expected = compute_certificate_digest(cert);
    // Constant-length byte-wise check.
    let mut diff = 0u8;
    for (a, b) in expected.bytes().zip(cert.certificate_sha256.bytes()) {
        diff |= a ^ b;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_fips_180_4_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn certificate_verifies_valid_spec_and_detects_tampering() {
        let src = r#"[spec CERT-1] "Verified Order Spec"
version = 1

[[decision_table #shipping]] "Shipping"
hit_policy = unique
condition_domains.Tier = ["pro", "free"]
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |

[[state_transitions #order]] "Order"
mode = single
initial = draft
terminal = [done]
draft -> done : "complete"
"#;
        let cert1 = verify_certificate_auto(src, Some("order.jiku"), false);
        let cert2 = verify_certificate_auto(src, Some("order.jiku"), false);
        assert_eq!(cert1, cert2);
        assert_eq!(cert1.verdict, "verified");
        assert!(cert1.complete);
        assert!(cert1.valid);
        assert_eq!(cert1.decision_tables.len(), 1);
        assert_eq!(cert1.state_machines.len(), 1);
        assert!(verify_certificate_integrity(&cert1));

        let mut tampered = cert1.clone();
        tampered.verdict = "failed".to_owned();
        assert!(!verify_certificate_integrity(&tampered));
    }

    #[test]
    fn certificate_reports_failed_on_invariant_violation() {
        let src = r#"[spec CERT-FAIL] "Broken Spec"
version = 1

[[state_transitions #order]] "Order"
mode = multi

[axis #order] "Order"
initial = draft
terminal = [shipped]
draft -> shipped : "ship"

[axis #payment] "Payment"
initial = unpaid
terminal = [paid]
unpaid -> paid : "pay"

[invariant #no_unpaid_ship] "No unpaid ship"
forbid.axes.order = [shipped]
forbid.axes.payment = [unpaid]
"#;
        let cert = verify_certificate_auto(src, None, false);
        assert_eq!(cert.verdict, "failed");
        assert!(cert.complete);
        assert!(cert.valid);
        assert_eq!(cert.state_machines[0].violation_count, 1);
        assert!(verify_certificate_integrity(&cert));
    }
}
