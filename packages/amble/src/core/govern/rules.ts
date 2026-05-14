/**
 * Governance risk tier rules for AMBLE.
 *
 * PURPOSE:
 *   Every feature is assigned a risk tier before code is written.
 *   The tier drives the review intensity in Phase 4 (adversarial review)
 *   and determines which validation checks are mandatory vs. advisory.
 *
 * TIERS (ordered highest → lowest risk):
 *   Critical  — Bugs have legal, financial, or security consequences.
 *               Examples: auth flows, payment processing, encryption, GDPR/HIPAA compliance.
 *               Phase 4 review: sequential deepening (3-pass adversarial).
 *
 *   Important — Bugs significantly harm users but are recoverable.
 *               Examples: user account management, notifications, third-party integrations.
 *               Phase 4 review: checklist-driven (2-pass).
 *
 *   Standard  — Normal business logic with typical risk profile.
 *               Examples: search, CRUD workflows, file handling.
 *               Phase 4 review: single-pass.
 *
 *   Routine   — Presentational or low-blast-radius changes.
 *               Examples: UI display, formatting, help text.
 *               Phase 4 review: optional.
 *
 * DESIGN:
 *   Rules are purely keyword-based — deterministic, offline, zero LLM calls.
 *   Each tier has multiple TierRules. The classifier checks from Critical → Routine
 *   and returns the first tier with any keyword match.
 *
 * EXTENDING:
 *   Add keywords to existing rules or add new TierRules within a tier.
 *   Tier ordering is fixed (Critical always wins over Important, etc.).
 *   Future: allow project-local overrides via .amble/govern-rules.yaml.
 *
 * ACCURACY NOTE:
 *   Keyword matching has known false-positive/negative cases (e.g., "balance"
 *   in "work-life balance" would trigger Critical). Phase 4+ will add
 *   semantic classification via LLM as a second-pass validator.
 *   See ADR-015 for the planned hybrid approach.
 */

/** The four risk tiers — ordered from highest to lowest risk */
export type RiskTier = "Critical" | "Important" | "Standard" | "Routine";

/** A single rule within a tier: a human reason + keywords that trigger it */
export interface TierRule {
  /** Short human-readable phrase describing what risk this rule captures */
  readonly reason: string;
  /**
   * Keywords to match against the lowercased full text of a SpecFragment.
   * All keywords are checked; multiple hits increase confidence.
   * Use specific multi-word phrases (e.g. "rate limit") alongside single words
   * to reduce false positives.
   */
  readonly keywords: readonly string[];
}

/**
 * Default tier rules.
 *
 * Keyword selection rationale:
 * - Critical: legal liability (GDPR, HIPAA, PCI), money movement, access control, crypto
 * - Important: user-visible personal data, alerting channels, external system coupling
 * - Standard: core CRUD and workflow operations (catch-all for business logic)
 * - Routine: presentational concerns with minimal blast radius
 *
 * Rules within a tier are OR'd together (any match triggers the tier).
 * Rules across tiers are checked in order (Critical first — stops at first match).
 */
export const TIER_RULES: Readonly<Record<RiskTier, readonly TierRule[]>> = {
  Critical: [
    {
      // WHY specific phrases: standalone "auth"/"authentication" appear in every feature
      // as a Given precondition ("Given the user is authenticated"). Only match when
      // the feature IS an auth feature, not when it merely requires auth.
      reason: "authentication or authorization feature",
      keywords: [
        "login flow", "logout flow", "sign in flow", "sign out flow",
        "password reset", "forgot password", "change password",
        "credential management", "credential storage",
        "oauth flow", "oauth integration", "oauth provider",
        "mfa", "two-factor", "2fa", "totp",
        "sso", "single sign-on", "saml",
        "jwt generation", "token rotation", "token revocation", "token refresh",
        "session management", "session expiry", "session invalidation",
        "authentication service", "auth service", "auth module",
        "identity provider", "identity verification",
        "user authentication", "user authorization",
        "login page", "login screen", "login attempt",
      ],
    },
    {
      // WHY specific phrases: in a fintech/trading platform "transaction", "financial",
      // "bank", "balance", "funds" appear everywhere as domain vocabulary, not as signals
      // that a feature is specifically about payment processing.
      reason: "payment processing or billing",
      keywords: [
        "payment gateway", "payment processing", "payment method",
        "billing system", "billing cycle", "invoice generation",
        "checkout flow", "checkout process",
        "stripe", "paypal", "razorpay", "braintree",
        "credit card processing", "card payment",
        "refund processing", "chargeback",
        "subscription billing", "recurring payment",
        "wire transfer", "bank transfer",
      ],
    },
    {
      reason: "encryption, hashing, or cryptography",
      keywords: [
        "encrypt", "decrypt", "encryption", "decryption",
        "password hash", "bcrypt", "argon2", "pbkdf2",
        "ssl", "tls", "certificate management",
        "cryptograph", "digital signature", "signing key",
        "key management", "private key", "public key",
        "end-to-end encryption", "at-rest encryption",
      ],
    },
    {
      reason: "security vulnerability surface",
      keywords: [
        "sql injection", "nosql injection", "xss", "csrf", "cross-site",
        "vulnerability", "exploit", "malicious input",
        "sanitize input", "sanitization", "unsanitized input", "input validation security",
        "security audit", "penetration test", "security scan",
        "hardcoded credentials", "credentials in source", "plaintext password",
        "exposed credentials", "credentials hardcoded",
        "missing authentication", "missing authorization", "unauthenticated endpoint",
        "mongodb credentials", "database credentials",
        "injection attack", "injection vulnerability",
      ],
    },
    {
      reason: "regulatory or compliance requirement",
      keywords: [
        "gdpr", "hipaa", "pci dss", "sox", "sebi",
        "compliance requirement", "audit trail", "regulatory",
        "data protection law", "data residency",
        "pii", "personally identifiable",
        "right to erasure", "right to be forgotten",
        "data retention policy", "consent management",
      ],
    },
    {
      // WHY specific phrases: "role", "permission", "scope", "policy" appear generically
      // in business logic. Only flag when feature is specifically about managing access.
      reason: "access control or privilege management",
      keywords: [
        "rbac", "role-based access", "access control list", "acl",
        "privilege escalation", "least privilege",
        "admin panel", "admin dashboard", "superuser",
        "permission management", "permission system",
        "entitlement management", "resource authorization",
      ],
    },
    {
      reason: "fraud detection or abuse prevention",
      keywords: [
        "fraud detection", "fraud prevention", "fraud scoring",
        "abuse detection", "abuse prevention",
        "anomaly detection", "suspicious activity",
        "account takeover", "brute force protection",
        "bot detection", "captcha",
      ],
    },
  ],

  Important: [
    {
      reason: "user account or profile management",
      keywords: [
        "user account", "account management", "user profile",
        "user registration", "account registration",
        "onboarding flow", "user onboarding",
        "kyc", "know your customer", "identity verification",
      ],
    },
    {
      // WHY specific phrases: standalone "alert", "notification" appear everywhere in
      // trading platforms (price alert, risk alert, system alert). Only flag when the
      // feature is specifically about the notification/alerting delivery system.
      reason: "notification delivery or alerting system",
      keywords: [
        "notification service", "notification system", "notification center",
        "push notification", "email notification", "sms notification",
        "telegram notification", "slack notification", "webhook notification",
        "alert subscription", "alert management", "alert delivery",
        "unsubscribe", "notification preference",
      ],
    },
    {
      // WHY specific phrases: standalone "integration" and "api" appear in every
      // trading feature (every feature integrates with something). Only flag when
      // specifically about a third-party data or service integration.
      reason: "external data or third-party service integration",
      keywords: [
        "third-party integration", "third party api", "external data feed",
        "data provider", "market data provider", "broker integration",
        "fyers", "zerodha", "upstox", "angel broking", "kite",
        "yahoo finance", "quandl", "bloomberg",
        "api key management", "api credential",
        "oauth provider integration",
      ],
    },
    {
      reason: "reporting or business analytics",
      keywords: [
        "report generation", "business report", "performance report",
        "analytics dashboard", "kpi dashboard",
        "business metrics", "executive dashboard",
      ],
    },
    {
      reason: "data backup, recovery, or migration",
      keywords: [
        "backup", "recovery", "restore", "archive",
        "disaster recovery", "data migration", "schema migration",
      ],
    },
    {
      reason: "user data export or deletion",
      keywords: [
        "data export", "download my data", "delete account",
        "account deletion", "data portability",
      ],
    },
  ],

  Standard: [
    {
      reason: "core business workflow",
      keywords: [
        "workflow", "process", "manage", "create", "update", "delete",
        "submit", "approve", "reject", "assign", "schedule", "publish",
        "unpublish", "archive",
      ],
    },
    {
      reason: "search, filter, or browse",
      keywords: [
        "search", "filter", "sort", "query", "find", "list", "browse",
        "paginate", "pagination",
      ],
    },
    {
      reason: "file or media handling",
      keywords: [
        "upload", "download", "file", "image", "video", "audio",
        "attachment", "document", "pdf",
      ],
    },
    {
      reason: "configuration or settings",
      keywords: [
        "configuration", "settings", "preferences", "toggle", "feature flag",
        "enable", "disable",
      ],
    },
  ],

  Routine: [
    {
      reason: "UI display or visual formatting",
      keywords: [
        "display", "format", "style", "layout", "color", "colour",
        "label", "tooltip", "message text", "icon", "theme", "appearance",
        "placeholder", "hint",
      ],
    },
    {
      reason: "help content or documentation",
      keywords: [
        "help text", "documentation", "faq", "tutorial", "onboarding tour",
        "guide", "walkthrough",
      ],
    },
    {
      reason: "language or localisation",
      keywords: [
        "localisation", "localization", "i18n", "translation", "locale",
        "language selection",
      ],
    },
  ],
} as const;

/** Tier ordering — lower index = higher risk (Critical=0, Routine=3) */
export const TIER_ORDER: readonly RiskTier[] = [
  "Critical",
  "Important",
  "Standard",
  "Routine",
];

/**
 * Returns true if tierA is higher risk than tierB.
 *
 * @example
 * isHigherRisk("Critical", "Standard") // true
 * isHigherRisk("Routine", "Important") // false
 */
export function isHigherRisk(tierA: RiskTier, tierB: RiskTier): boolean {
  return TIER_ORDER.indexOf(tierA) < TIER_ORDER.indexOf(tierB);
}
