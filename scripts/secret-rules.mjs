// Secret patterns shared by scripts/secret-scan.mjs and scripts/pack-check.mjs.
export const RULES = [
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["Private key block", /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ["OpenAI-style key", /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{32,}\b/],
  ["Stripe live key", /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Postgres URL with password", /postgres(ql)?:\/\/[^\s:@/]+:[^\s@/]{6,}@[^\s/]+/i],
  ["Vercel token", /\bvercel_[A-Za-z0-9]{20,}\b|\bVERCEL_TOKEN\s*=\s*['"]?[A-Za-z0-9]{20,}/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["ElevenLabs key", /\bsk_[a-f0-9]{48}\b/],
  ["Generic assigned secret", /\b(api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*['"][A-Za-z0-9_\-+/=]{24,}['"]/i],
];
export const ALLOW = [/test-token-not-real/, /ZZZ-unique-page-text-ZZZ/];
