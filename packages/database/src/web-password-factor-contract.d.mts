declare const proofBrand: unique symbol;
export type AdminEnrollmentPasswordProof = Readonly<{
  [proofBrand]: true;
}>;
declare const webLoginProofBrand: unique symbol;
export type WebLoginPasswordProof = Readonly<{ [webLoginProofBrand]: true }>;
