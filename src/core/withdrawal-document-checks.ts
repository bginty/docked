export const identitySources = {
  licence: "Driver licence",
  passport: "Passport",
  proof_of_age: "Proof-of-age card",
  other_photo_id: "Other photo ID",
  unreadable: "Unable to identify the document",
} as const;
export const bankSources = {
  account_confirmation: "Bank-issued account confirmation",
  statement: "Bank statement",
  other_bank_proof: "Other bank-issued proof",
  unreadable: "Unable to identify the document",
  not_checked: "Bank document not assessed",
} as const;
export const matchLabels = {
  name: "Name on the ID matches the submitted name",
  adult: "Date of birth confirms age 18 or older",
  residency: "Evidence confirms Australian residence",
  bank_holder: "Bank account holder matches the verified name",
  bank_numbers: "BSB and account number match the bank document",
} as const;
export const holdLabels = {
  dispute: "Dispute",
  fraud: "Fraud investigation",
  legal: "Legal hold",
} as const;
